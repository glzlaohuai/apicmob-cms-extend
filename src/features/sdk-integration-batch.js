(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./sdk-group-tools'), require('./sdk-integration'), require('./sdk-resource-replace'));
    }
})(function createSdkIntegrationBatch(groups, integration, resources) {
    'use strict';

    const id = value => String(value ?? '');
    const clone = value => JSON.parse(JSON.stringify(value));
    const label = field => field.names.join(' / ');
    const errorText = error => error.message || '请求失败';
    const CHANNELS = '/sdk/integration/detail/list';
    const CHANNEL_MODULE = '/sdk/integration/channel/module_config';
    const MODULE = '/system/module_config';
    const TEMPLATE = '/system/config_template';

    function list(body) {
        const rows = Array.isArray(body.result) ? body.result : body.result?.list;
        if (!Array.isArray(rows)) throw new Error('返回的列表格式异常，请重新读取');
        return rows;
    }

    // An absent/ambiguous reference isn't proof of an empty channel.
    function emptyChannel(channel) {
        const config = channel.module_config_json;
        return channel.module_config_id === '' && !channel.module_config_name
            && !channel.module_config_template_id && !channel.module_config_template_name
            && (config == null || (typeof config === 'object' && !Array.isArray(config) && !Object.keys(config).length));
    }

    // Only an identified module can be replaced. Keep the visible values too, so a
    // change to the same instance invalidates both the selection and the preview.
    function existingModule(channel) {
        const key = channel.module_config_id;
        const config = channel.module_config_json;
        const validId = typeof key === 'string' ? key !== '0' && /^\S+$/.test(key) : Number.isSafeInteger(key) && key > 0;
        if (!validId || (config != null && (typeof config !== 'object' || Array.isArray(config)))) return null;
        return Object.freeze({
            id: id(key), name: id(channel.module_config_name),
            templateId: id(channel.module_config_template_id), templateName: id(channel.module_config_template_name),
            config: config ?? {}
        });
    }

    const sameModule = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    async function readChannels(request, integrationId) {
        const rows = list(await request('sdk', CHANNELS, { params: { id: integrationId } }));
        const seen = new Set();
        for (const row of rows) {
            const key = id(row?.id);
            if (!key || seen.has(key) || id(row.integration_id) !== integrationId) {
                throw new Error('渠道归属或标识异常');
            }
            seen.add(key);
        }
        return rows;
    }

    function targetOf(row, channel, existing) {
        return {
            key: JSON.stringify([id(row.id), id(channel.id)]),
            integrationId: id(row.id), channelId: id(channel.id), cohortId: id(channel.cohort_id),
            channel: integration.channelName(channel), supplyId: id(row.supply_id), supply: row.supply_name,
            appId: id(row.supply_app_id), app: row.supply_app_name, placementId: id(row.supply_placement_id),
            displayId: id(row.supply_placement_placement_id), placement: row.supply_placement_name,
            type: row.supply_placement_type, existing, checked: false, custom: null
        };
    }

    async function scan(request, apps, types, progress, stopped, overwrite = false) {
        if (!apps.length || !types.length) throw new Error('请选择应用和位置类型');
        const sets = await groups.mapLimit(apps, 4, async app => {
            const rows = await resources.allRows((path, options) => {
                if (stopped()) throw new Error('已停止读取');
                return request('sdk', path, options);
            }, '/sdk/integration/index',
                { supply_id: app.supplyId, supply_app_id: app.id, placement_type: types.join(',') });
            return rows.filter(row => {
                if (id(row.supply_id) !== app.supplyId || id(row.supply_app_id) !== app.id) return false;
                if (!types.includes(row.supply_placement_type)) return false;
                if (!row.supply_placement_name || !id(row.supply_placement_id) || !id(row.supply_placement_placement_id)) {
                    throw new Error('集成位置缺少名称或位置 ID，请重新查询');
                }
                return true;
            });
        }, stopped);
        const positions = sets.flat();
        if (new Set(positions.map(row => id(row.id))).size !== positions.length) throw new Error('集成 ID 重复，请重新查询');
        let done = 0;
        let excluded = 0;
        const failures = [];
        const batches = await groups.mapLimit(positions, 4, async row => {
            try {
                const channels = await readChannels(request, id(row.id));
                const targets = [];
                for (const channel of channels) {
                    const existing = overwrite ? existingModule(channel) : null;
                    if (existing || emptyChannel(channel)) targets.push(targetOf(row, channel, existing));
                    else excluded++;
                }
                return targets;
            } catch (error) {
                if (error.auth) throw error;
                failures.push(`${row.supply_placement_name}（${row.id}）${errorText(error)}`);
                return [];
            } finally {
                progress(++done, positions.length);
            }
        }, stopped);
        return { rows: batches.flat(), failures, excluded };
    }

    async function readTemplate(request, templateId) {
        const nodes = list(await request('cms', TEMPLATE + '/module/index', { params: { id: templateId } }));
        const { tree, fields } = groups.buildFieldTree(nodes);
        // A path is also the key for overrides, including when a template is refreshed.
        const keys = new Set();
        function check(items) {
            for (const item of items) {
                if (keys.has(item.key)) throw new Error(`模组字段路径重复：${item.key}`);
                keys.add(item.key);
                if (item.container) check(item.children);
            }
        }
        check(tree);
        if (!nodes.length || !fields.size) throw new Error('该模板没有可配置字段');
        const choices = [...fields.values()].map(field => {
            const value = groups.presetValue(field);
            return { ...field, id: field.key, name: label(field) + ' · ' + field.key,
                presetText: groups.displayValue(field, value), ui: groups.uiValueOf(field, value) };
        });
        return { nodes, choices };
    }

    function serialized(fields) {
        return fields.map(field => {
            const result = groups.serializeValue(field, field.ui);
            if (result.error) throw new Error(`${label(field)}：${result.error}`);
            if (field.type === 'range' && result.value.split(',').includes('')) {
                throw new Error(`${label(field)}：请填写基础值和步长`);
            }
            return { path: field.path, type: field.type, value: result.value };
        });
    }

    // The template lists array members in children, a new instance in template_object_array.
    // Like the native editor's “+”, create a row only for a list with a chosen descendant.
    function ensureRows(nodes, fields, depth = 0) {
        for (const node of nodes) {
            const selected = fields.filter(field => field.path[depth] === groups.segmentOf(node));
            if (!selected.length) continue;
            if (node.type === 'object') ensureRows(node.children || [], selected, depth + 1);
            if (node.type === 'object_array') {
                if (!node.children_object_array?.length) {
                    const template = node.template_object_array?.length ? node.template_object_array : node.children;
                    if (!template?.length) throw new Error(`列表「${node.name}」缺少行模板`);
                    node.children_object_array = [clone(template)];
                }
                node.children_object_array.forEach(row => ensureRows(row, selected, depth + 1));
            }
        }
    }

    function prepare(nodes, fields) {
        const source = clone(nodes);
        ensureRows(source, fields);
        const change = groups.applyFieldChanges(source, fields);
        for (const { field, status } of change.report) {
            if (status !== 'same' && status !== 'change') throw new Error(`无法匹配字段：${field.path.join('/')}`);
        }
        groups.fillPresets(change.fieldList, new Set(fields.map(field => field.path.join('/'))));
        const missing = groups.emptyMandatory(change.fieldList);
        if (missing.length) throw new Error(`请独立填写缺少默认值的必填字段：${missing.join('、')}`);
        return groups.toSaveShape(change.fieldList);
    }

    function valuesOf(nodes) {
        return nodes.map(node => [groups.segmentOf(node), node.type, Number(node.optional_value || 0),
            node.type === 'object' ? valuesOf(node.children || [])
                : node.type === 'object_array' ? (node.children_object_array || []).map(valuesOf) : id(node.field_value)]);
    }

    async function checkTarget(request, row) {
        const detail = (await request('sdk', '/sdk/integration/detail', { params: { id: row.integrationId } })).result;
        if (id(detail?.id) !== row.integrationId || id(detail.supply_app_id) !== row.appId
            || (detail.supply_id !== '' && id(detail.supply_id) !== row.supplyId)
            || id(detail.supply_placement_id) !== row.placementId || detail.supply_placement_type !== row.type
            || id(detail.supply_placement_placement_id) !== row.displayId || detail.supply_placement_name !== row.placement) {
            throw new Error('集成位置或归属已变化，请重新查询');
        }
    }

    async function readBackup(request, row) {
        const { existing } = row;
        const { result } = await request('cms', MODULE + '/detail', { params: { id: existing.id } });
        if (id(result?.id) !== existing.id || typeof result.name !== 'string' || (existing.name && result.name !== existing.name)
            || !result.module_config_template_id || (existing.templateId && id(result.module_config_template_id) !== existing.templateId)
            || !Array.isArray(result.field_list)) {
            throw new Error('原模组信息不符，未覆盖');
        }
        if (![0, '0'].includes(result.encrypted)) throw new Error('原模组已加密或加密状态不明，未覆盖');
        return Object.freeze({
            savedAt: new Date().toISOString(), supplyId: row.supplyId, appId: row.appId, placementId: row.placementId,
            integrationId: row.integrationId, channelId: row.channelId, channel: row.channel, module: result
        });
    }

    async function applyOne(request, row, templateId, stopped, overwrite = false) {
        let pending = '';
        let backup = null;
        let moduleId = '';
        const name = `${row.placement}_${row.displayId}_${row.channel}`;
        const readChannel = async () => {
            const channels = await readChannels(request, row.integrationId);
            const channel = channels.find(item => id(item.id) === row.channelId);
            if (!channel || id(channel.cohort_id) !== row.cohortId || integration.channelName(channel) !== row.channel) {
                throw new Error('渠道已变化，请重新查询');
            }
            if (pending && channel.module_config_id && channels.some(other =>
                other !== channel && id(other.module_config_id) === id(channel.module_config_id))) {
                throw new Error('新模组与其他渠道共用，已停止设置');
            }
            return channel;
        };
        const readModule = async () => {
            const { result } = await request('cms', MODULE + '/detail', { params: { id: moduleId } });
            if (id(result?.id) !== moduleId || result.name !== name || id(result.module_config_template_id) !== templateId
                || Number(result.encrypted || 0) !== 0 || !Array.isArray(result.field_list) || !result.field_list.length) {
                throw new Error('新模组标识、名称、模板或字段异常');
            }
            return result.field_list;
        };
        try {
            await checkTarget(request, row);
            const channel = await readChannel();
            if (row.existing) {
                const changed = { status: '跳过', message: '原模组已变化，请重新查询' };
                if (!overwrite) return { status: '跳过', message: '未允许覆盖已有模组' };
                if (!sameModule(row.existing, existingModule(channel))) return changed;
                if (name.length > 200 || /[\x00-\x1f\x7f]/.test(name)) {
                    throw new Error('新模组名称超过 200 个字符或包含控制字符，未解绑原模组');
                }
                const original = await readBackup(request, row);
                // Delete takes just the channel ID. Recheck the binding after reading the backup.
                if (!sameModule(row.existing, existingModule(await readChannel()))) return changed;
                if (stopped()) return { status: '未执行' };
                backup = original;
                pending = '原模组解绑结果待核对。';
                await request('sdk', CHANNEL_MODULE + '/delete', { data: { id: row.channelId } });
                if (!emptyChannel(await readChannel())) throw new Error('渠道未清空，未创建新模组');
                // Stopping applies to the next channel once the first write has started.
                pending = '原模组已解绑，新模组添加结果待核对。';
            } else {
                if (!emptyChannel(channel)) return { status: '跳过', message: '该渠道已配置模组或状态不明' };
                if (stopped()) return { status: '未执行' };
                pending = '添加结果待核对。';
            }
            await request('sdk', CHANNEL_MODULE + '/add', { data: {
                integration_id: row.integrationId, id: row.channelId, module_config_template_id: templateId, name
            } });
            const created = await readChannel();
            const createdId = id(created.module_config_id);
            if (!createdId || createdId === row.existing?.id || id(created.module_config_template_id) !== templateId) {
                throw new Error('未读到匹配的新模组');
            }
            moduleId = createdId;
            const fieldList = prepare(await readModule(), row.fields);
            // sdk_integration has no delid. The native editor omits link_id here.
            await request('cms', MODULE + '/update', { data: { id: moduleId, name, field_list: fieldList } });
            const saved = await readModule();
            const verified = await readChannel();
            if (id(verified.module_config_id) !== moduleId || id(verified.module_config_template_id) !== templateId
                || JSON.stringify(valuesOf(saved)) !== JSON.stringify(valuesOf(fieldList))) {
                throw new Error('回读的渠道模组或字段值不一致');
            }
            return { status: '成功', message: moduleId, backup };
        } catch (error) {
            const message = moduleId ? `模组 ${moduleId}，请核对字段。${errorText(error)}` : pending + errorText(error);
            return { status: pending ? '待核对' : '失败', message, auth: Boolean(error.auth), backup };
        }
    }

    const ChooseMany = {
        props: ['rows', 'value', 'label', 'disabled'],
        data: () => ({ query: '' }),
        computed: {
            menu() { return groups.scopeMenu(this.rows, row => row.name, this.query, this.value); }
        },
        methods: {
            selectAll(checked) {
                this.$emit('input', groups.toggleMenuSelection(this.value, this.menu.options, checked));
            }
        },
        template: `
        <el-select :value="value" @input="$emit('input', $event)" multiple collapse-tags filterable clearable
            size="small" reserve-keyword :placeholder="'选择' + label" :disabled="disabled"
            :filter-method="q => query = q" @visible-change="query = ''">
          <li v-if="menu.options.length" class="aim-select-all" @mousedown.prevent @click.stop>
            <el-checkbox :value="menu.all" :indeterminate="menu.some" @change="selectAll">
              {{ query ? '全选搜索结果' : '全选' + label }}（{{ menu.count }} / {{ menu.options.length }}）
            </el-checkbox>
          </li>
          <el-option v-for="item in menu.options" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>`
    };

    const FieldEditors = {
        props: ['fields'], components: { ChooseMany },
        template: `
        <div class="aim-fields">
          <div v-for="field in fields" :key="field.key" class="aim-field">
            <div>
              <strong>{{ field.names.join(' / ') }}</strong>
              <small>{{ field.key }} · 默认值 {{ field.presetText }}</small>
              <small v-if="field.description">{{ field.description }}</small>
              <small v-if="field.inArray">将设置列表每一行，空列表会新增一行</small>
              <small v-if="field.optional || field.underOptional">同时启用该字段及其上级可选分组</small>
            </div>
            <div>
              <choose-many v-if="field.type === 'select' && field.options.length" v-model="field.ui" label="选项"
                  :rows="field.options.map(name => ({ id: name, name }))" />
              <template v-else>${groups.FIELD_INPUTS}</template>
            </div>
          </div>
        </div>`
    };

    const STYLE = `
        .aim-dialog.el-dialog { width: min(1060px, 94vw); max-height: 90vh; display:flex; flex-direction:column; margin-bottom:0; }
        .aim-dialog .el-dialog__body { padding: 16px 24px; overflow:auto; }
        .aim-dialog .el-dialog__footer { border-top:1px solid var(--apic-line,#ebeef5); padding:14px 24px; }
        .aim-dialog .el-dialog__header { padding:20px 24px 12px; }
        .aim-dialog .aim-scope { display:grid; grid-template-columns:1fr 1.35fr .85fr; gap:16px; }
        .aim-dialog .aim-scope + .aim-scope { margin-top:16px; grid-template-columns:1fr 1.4fr; }
        .aim-dialog .aim-scope > div, .aim-dialog .aim-field > div { min-width:0; }
        .aim-dialog .aim-label { font-weight:500; display:block; margin:0 0 7px; }
        .aim-dialog .el-select, .aim-dialog .el-input-number { width:100%; }
        .aim-dialog .aim-bar { display:flex; align-items:center; flex-wrap:wrap; gap:12px; }
        .aim-dialog .aim-bar .el-button { margin:0; }
        .aim-dialog .aim-bar > .el-select, .aim-dialog .aim-bar > .el-input { width:240px; }
        .aim-dialog .aim-info, .aim-dialog small { color:var(--apic-muted,#667489); font-size:12px; line-height:1.65; }
        .aim-dialog small { display:block; }
        .aim-dialog .aim-info { margin:12px 0; }
        .aim-dialog .aim-push { margin-right:auto; text-align:left; }
        .aim-dialog .aim-fields { margin-top:16px; border-top:1px solid var(--apic-line,#ebeef5); }
        .aim-dialog .aim-field { display:grid; grid-template-columns:1fr 1fr; align-items:center; gap:24px; padding:12px; border-bottom:1px solid var(--apic-line,#ebeef5); overflow-wrap:anywhere; }
        .aim-dialog .apicmob-gt-range { display:flex; align-items:center; gap:8px; white-space:nowrap; }
        .aim-dialog .apicmob-gt-range .el-input-number { flex:1; min-width:0; }
        .aim-dialog .el-alert, .aim-dialog .el-table, .aim-dialog .el-pagination { margin-top:12px; }
        .aim-dialog .el-pagination { text-align:right; }
        .aim-dialog .aim-note { padding:12px; border-radius:6px; background:var(--apic-wash,#f2f7ff); line-height:1.65; overflow-wrap:anywhere; }
        .aim-dialog .aim-warn { color:#b45309; margin-top:10px; overflow-wrap:anywhere; }
        .aim-dialog .aim-success { color:#198754; }
        .aim-dialog .aim-failure { color:#c45656; }
        .aim-select-all { position:sticky; top:0; z-index:1; background:white; border-bottom:1px solid var(--apic-line,#ebeef5); }
        .aim-select-all .el-checkbox { display:block; padding:0 20px; line-height:36px; }
        @media(max-width:740px) {
            .aim-dialog .aim-scope, .aim-dialog .aim-scope + .aim-scope, .aim-dialog .aim-field { grid-template-columns:1fr; gap:8px; }
        }
    `;

    const DIALOG = `
    <el-dialog :visible.sync="visible" custom-class="aim-dialog" top="5vh" :title="'批量设置模组 · ' + title"
        :close-on-click-modal="false" :close-on-press-escape="!running" :show-close="!running" @closed="dispose">
      <div v-if="step === 0" v-loading="loading">
        <div class="aim-scope">
          <div><span class="aim-label">媒体</span>
            <choose-many label="媒体" :value="supplyIds" :rows="supplies" @input="changeSupplies" />
          </div>
          <div><span class="aim-label">应用</span>
            <choose-many label="应用" v-model="appIds" :rows="apps" :disabled="!supplyIds.length" />
          </div>
          <div><span class="aim-label">位置类型</span>
            <choose-many label="位置类型" v-model="types" :rows="typeOptions" />
          </div>
        </div>
        <div class="aim-scope">
          <div><span class="aim-label">集成模组模板</span>
            <el-select size="small" filterable placeholder="选择一个模组模板" :value="templateId" @input="changeTemplate">
              <el-option v-for="t in templates" :key="t.id" :label="t.name" :value="String(t.id)" />
            </el-select>
          </div>
          <div><span class="aim-label">独立配置字段（可选）</span>
            <choose-many label="字段" v-model="keys" :rows="choices" :disabled="!choices.length" />
          </div>
        </div>
        <div class="aim-info">
          <el-checkbox v-model="overwrite">允许覆盖已配置模组的渠道</el-checkbox>
          <div v-if="overwrite" class="aim-warn">仅覆盖下一步勾选的渠道。覆盖时先解绑原模组，再按所选模板重建，原字段值不保留。</div>
          <div v-else>只列出未配置模组的渠道。</div>
          未选字段使用模板默认值，已选字段可在下一步按渠道调整。
        </div>
        <div v-if="fetching">正在读取模板字段…</div>
        <el-button v-if="loadFailed" size="small" @click="initialize">重新读取</el-button>
        <el-button v-if="templateFailed" size="small" @click="changeTemplate(templateId)">重新读取字段</el-button>
        <field-editors v-if="fields.length" :fields="fields" />
      </div>
      <div v-else-if="editing">
        <div class="aim-note">{{ editing.placement }}（{{ editing.displayId }}） · {{ editing.channel }}<br>
          {{ editing.supply }} / {{ editing.app }} · {{ editing.type }}</div>
        <field-editors :fields="draft" />
      </div>
      <div v-else>
        <div v-if="step === 1">
          <div class="aim-bar">
            <choose-many label="渠道" v-model="cohorts" :rows="channelOptions" />
            <el-input size="small" clearable v-model="query" prefix-icon="el-icon-search" placeholder="搜索位置、ID、渠道或应用" />
            <el-button size="small" icon="el-icon-refresh" @click="search" :loading="searching">重新查询</el-button>
            <el-button type="text" size="small" :disabled="!selected.length" @click="rows.forEach(r => r.checked = false)">清空选择</el-button>
          </div>
          <div class="aim-info" v-if="!searching">
            <template v-if="overwrite">共 {{ rows.length }} 个渠道，其中 {{ existingCount }} 个已有模组，已排除 {{ excluded }} 个状态不明的渠道。</template>
            <template v-else>共 {{ rows.length }} 个未配置渠道，已排除 {{ excluded }} 个已有模组或状态不明的渠道。</template>
            全选包含筛选结果的所有页，修改筛选会保留已选项。
          </div>
          <details class="aim-warn" v-if="failures.length">
            <summary>{{ failures.length }} 个位置读取失败，未列入候选</summary>
            <div v-for="item in failures" :key="item">{{ item }}</div>
          </details>
        </div>
        <div v-if="step === 2" class="aim-note">
          将为 <strong>{{ positionCount }} 个位置的 {{ jobs.length }} 个渠道</strong> 应用「{{ templateName }}」模板，保存后立即生效。
          <div v-if="overwriteCount" class="aim-warn">
            新增 {{ jobs.length - overwriteCount }} 个，<strong>覆盖 {{ overwriteCount }} 个</strong>。覆盖会先解绑原模组，再创建新模组，原字段值不保留。若中途失败，渠道可能暂时没有模组。
          </div>
          <div>执行前会再次检查，配置已变化的渠道将跳过。{{ fields.length ? '下表列出独立配置值，其他字段使用模板默认值。' : '所有字段使用模板默认值。' }}</div>
        </div>
        <div v-if="step === 3">
          <div class="aim-note">{{ templateName }} · {{ summary }}</div>
          <el-progress v-if="running" :percentage="Math.floor(completed * 100 / jobs.length)" />
          <el-button v-if="!running && backups.length" type="text" size="small" @click="downloadBackups">下载原模组备份（{{ backups.length }} 个，关闭后清除）</el-button>
        </div>
        <el-table :data="pageRows" row-key="key" size="small" max-height="420" border
            :empty-text="searching ? progress : (overwrite ? '没有符合条件的渠道' : '没有符合条件的未配置渠道')">
          <el-table-column v-if="step === 1" key="check" width="50" align="center">
            <template slot="header" slot-scope="scope">
              <el-checkbox :value="all" :indeterminate="some" :disabled="!filtered.length" @change="toggleAll" title="全选筛选结果" />
            </template>
            <template slot-scope="{row}"><el-checkbox v-model="row.checked" :title="row.channel" /></template>
          </el-table-column>
          <el-table-column label="媒体 / 应用" min-width="150">
            <template slot-scope="{row}">{{ row.app }}<small>{{ row.supply }}</small></template>
          </el-table-column>
          <el-table-column label="集成位置 / 位置 ID" min-width="174">
            <template slot-scope="{row}">{{ row.placement }}<small>{{ row.displayId }}</small></template>
          </el-table-column>
          <el-table-column label="位置类型" prop="type" width="114" />
          <el-table-column label="渠道" min-width="128">
            <template slot-scope="{row}">{{ row.channel }}<small>{{ row.channelId }}</small></template>
          </el-table-column>
          <el-table-column v-if="overwrite" key="action" label="操作 / 原模组" min-width="140">
            <template slot-scope="{row}">
              <template v-if="row.existing">
                <strong class="aim-warn">覆盖</strong> {{ row.existing.templateName || row.existing.name }}
                <small>{{ row.existing.id }}</small>
              </template>
              <span v-else>新增</span>
            </template>
          </el-table-column>
          <el-table-column v-if="fields.length && step !== 3" key="values" label="独立配置值" min-width="190">
            <template slot-scope="{row}">
              <div v-for="item in valueLabels(row)" :key="item">{{ item }}</div>
              <template v-if="step === 1">
                <el-button type="text" size="mini" @click="edit(row)">单独调整</el-button>
                <el-button v-if="row.custom" type="text" size="mini" @click="row.custom = null">恢复统一值</el-button>
              </template>
            </template>
          </el-table-column>
          <el-table-column v-if="step === 3" key="result" label="结果 / 模组 ID" min-width="220">
            <template slot-scope="{row}">
              <strong :class="{'aim-success':row.status === '成功','aim-failure':['失败','待核对'].includes(row.status)}">{{ row.status }}</strong>
              <div>{{ row.message }}</div>
            </template>
          </el-table-column>
        </el-table>
        <el-pagination v-if="displayRows.length > pageSize" layout="total, prev, pager, next" :page-size="pageSize"
          :total="displayRows.length" :current-page.sync="page" small />
      </div>
      <el-alert v-if="error" type="error" :closable="false" show-icon :title="error" />
      <div slot="footer" class="aim-bar">
        <span class="aim-push">{{ footer }}</span>
        <template v-if="editing">
          <el-button size="small" @click="endEdit(false)">取消</el-button>
          <el-button type="primary" size="small" @click="endEdit(true)">应用到该渠道</el-button>
        </template>
        <template v-else-if="step === 3">
          <el-button v-if="running" size="small" :disabled="stopping" @click="stopping = true">{{ stopping ? '正在完成当前渠道…' : '停止后续设置' }}</el-button>
          <el-button v-else type="primary" size="small" @click="visible = false">完成</el-button>
        </template>
        <template v-else>
          <el-button size="small" @click="visible = false">取消</el-button>
          <el-button v-if="step" size="small" :disabled="searching" @click="back">上一步</el-button>
          <el-button v-if="step === 0" type="primary" size="small" :disabled="!ready" @click="search">{{ overwrite ? '查询渠道' : '查询未配置渠道' }}</el-button>
          <el-button v-if="step === 1" type="primary" size="small" :disabled="!selected.length" @click="review">预览设置</el-button>
          <el-button v-if="step === 2" type="primary" size="small" @click="execute">确认设置 {{ jobs.length }} 个渠道</el-button>
        </template>
      </div>
    </el-dialog>`;

    function createDialog({ request, typeRows, dispose, refresh, active }) {
        let version = 0;
        const groupKey = row => row.cohortId ? 'cohort:' + row.cohortId : 'default';
        return {
            template: DIALOG, components: { ChooseMany, FieldEditors },
            data: () => ({
                visible: true, step: 0, loading: false, loadFailed: false, fetching: false, templateFailed: false,
                supplies: [], allApps: [], typeOptions: [], templates: [], choices: [], nodes: [],
                supplyIds: [], appIds: [], types: [], templateId: '', keys: [], overwrite: false,
                searching: false, progress: '', rows: [], excluded: 0, failures: [], query: '', cohorts: [],
                page: 1, pageSize: 25, editing: null, draft: [], error: '',
                jobs: [], running: false, stopping: false, completed: 0
            }),
            created() { this.initialize(); },
            computed: {
                title() { return this.editing ? '单独调整' : ['选择范围和字段', this.overwrite ? '选择渠道' : '选择未配置渠道', '确认设置', '执行结果'][this.step]; },
                apps() {
                    const selected = new Set(this.supplyIds);
                    return this.allApps.filter(app => selected.has(app.supplyId));
                },
                selectedApps() {
                    const selected = new Set(this.appIds);
                    return this.apps.filter(app => selected.has(app.id));
                },
                fields() {
                    const keys = new Set(this.keys);
                    return this.choices.filter(field => keys.has(field.key));
                },
                templateName() { return this.templates.find(t => id(t.id) === this.templateId)?.name; },
                ready() { return !this.loading && !this.fetching && this.selectedApps.length && this.types.length && this.choices.length; },
                channelOptions() {
                    return [...new Map(this.rows.map(row => [groupKey(row), { id: groupKey(row), name: row.channel }])).values()];
                },
                selected() { return this.rows.filter(row => row.checked); },
                existingCount() { return this.rows.filter(row => row.existing).length; },
                overwriteCount() { return this.jobs.filter(job => job.existing).length; },
                backups() { return this.jobs.map(job => job.backup).filter(Boolean); },
                filtered() {
                    const term = this.query.trim().toLowerCase();
                    const cohorts = new Set(this.cohorts);
                    return this.rows.filter(row => (!cohorts.size || cohorts.has(groupKey(row)))
                        && (!term || [row.placement, row.displayId, row.channel, row.channelId, row.app, row.supply, row.integrationId]
                            .some(v => id(v).toLowerCase().includes(term))));
                },
                all() { return this.filtered.length > 0 && this.filtered.every(row => row.checked); },
                some() { return !this.all && this.filtered.some(row => row.checked); },
                displayRows() { return this.step === 1 ? this.filtered : this.jobs; },
                pageRows() { return this.displayRows.slice((this.page - 1) * this.pageSize, this.page * this.pageSize); },
                positionCount() { return new Set(this.jobs.map(job => job.integrationId)).size; },
                summary() {
                    const counts = new Map();
                    this.jobs.forEach(job => counts.set(job.status, (counts.get(job.status) || 0) + 1));
                    return [...counts].map(([status, count]) => status + ' ' + count).join('　');
                },
                footer() {
                    if (this.editing) return '仅调整当前渠道，确认批量设置后生效';
                    if (!this.step) return this.fields.length ? `独立配置 ${this.fields.length} 个字段` : '全部使用默认值';
                    if (this.step === 1) return this.searching ? this.progress : `已选 ${this.selected.length} 个渠道 · ${this.templateName}`;
                    if (this.step === 2) return '确认后将逐个创建并核对模组';
                    if (this.running) return `已处理 ${this.completed} / ${this.jobs.length}`;
                    return this.jobs.every(job => job.status === '成功') ? '所有渠道的模组和字段值均已核对' : '执行结束，请查看各渠道的处理结果';
                }
            },
            watch: {
                query() { this.page = 1; },
                cohorts() { this.page = 1; }
            },
            methods: {
                dispose,
                async initialize() {
                    this.loading = true;
                    this.error = '';
                    this.loadFailed = false;
                    try {
                        const [supplies, templates, types] = await Promise.all([
                            request('sdk', '/sdk/supply/all').then(list),
                            request('cms', TEMPLATE + '/all').then(list),
                            typeRows?.length ? typeRows : request('sdk', '/sdk/supply/placement/all').then(list)
                        ]);
                        const apps = await groups.readScopeApps({ request }, supplies, supplies.map(item => id(item.id)));
                        this.supplies = supplies;
                        this.templates = templates;
                        this.typeOptions = [...new Set(types.map(row => row.type).filter(Boolean))].map(name => ({ id: name, name }));
                        this.allApps = apps.map(app => ({ ...app, name: [app.name, app.os, app.supplyName, app.bundle_id].filter(Boolean).join(' · ') }));
                    } catch (error) {
                        this.loadFailed = true;
                        this.error = errorText(error);
                    } finally {
                        this.loading = false;
                    }
                },
                changeSupplies(ids) {
                    this.supplyIds = ids;
                    this.appIds = this.selectedApps.map(row => row.id);
                },
                async changeTemplate(templateId) {
                    const current = ++version;
                    this.templateId = templateId;
                    this.choices = [];
                    this.keys = [];
                    this.nodes = [];
                    this.fetching = true;
                    this.error = '';
                    this.templateFailed = false;
                    try {
                        const { nodes, choices } = await readTemplate(request, templateId);
                        if (current !== version) return;
                        this.nodes = nodes;
                        this.choices = choices;
                    } catch (error) {
                        if (current !== version) return;
                        this.templateFailed = true;
                        this.error = errorText(error);
                    } finally {
                        if (current === version) this.fetching = false;
                    }
                },
                toggleAll(checked) { this.filtered.forEach(row => { row.checked = checked; }); },
                async search() {
                    if (!this.ready || this.searching) return;
                    this.error = '';
                    try {
                        prepare(this.nodes, serialized(this.fields));
                        const previous = new Map();
                        if (this.step === 1) this.rows.forEach(row => previous.set(row.key, row));
                        this.step = 1;
                        this.searching = true;
                        this.progress = '正在读取集成位置…';
                        this.rows = [];
                        this.failures = [];
                        this.excluded = 0;
                        this.page = 1;
                        this.cohorts = [];
                        this.query = '';
                        const result = await scan(request, this.selectedApps, this.types,
                            (done, total) => { this.progress = `已检查 ${done} / ${total} 个集成位置`; },
                            () => !this.visible || !active(), this.overwrite);
                        if (!this.visible || !active()) return;
                        for (const row of result.rows) {
                            const old = previous.get(row.key);
                            if (old && old.cohortId === row.cohortId && old.placementId === row.placementId && old.appId === row.appId
                                && sameModule(old.existing, row.existing)) {
                                row.checked = old.checked;
                                row.custom = old.custom;
                            }
                        }
                        Object.assign(this, result);
                    } catch (error) {
                        this.error = errorText(error);
                    } finally {
                        this.searching = false;
                    }
                },
                edit(row) {
                    this.draft = clone(row.custom || this.fields);
                    this.editing = row;
                    this.error = '';
                },
                endEdit(save) {
                    if (save) {
                        try { prepare(this.nodes, serialized(this.draft)); }
                        catch (error) { this.error = errorText(error); return; }
                        this.editing.custom = this.draft;
                        this.editing.checked = true;
                    }
                    this.editing = null;
                    this.draft = [];
                    this.error = '';
                },
                valueLabels(row) {
                    const values = row.fields || serialized(row.custom || this.fields);
                    return values.map((item, index) => `${label(this.fields[index])}：${groups.displayValue(item, item.value)}`);
                },
                back() {
                    this.error = '';
                    this.step--;
                    this.page = 1;
                },
                review() {
                    if (this.step !== 1 || !this.selected.length) return;
                    const shared = serialized(this.fields);
                    this.jobs = this.selected.map(row => ({ ...row, fields: row.custom ? serialized(row.custom) : shared,
                        status: '等待中', message: '', backup: null }));
                    this.step = 2;
                    this.page = 1;
                    this.error = '';
                },
                async execute() {
                    if (this.running || this.step !== 2 || !this.jobs.length) return;
                    this.running = true;
                    this.step = 3;
                    this.page = 1;
                    const stopped = () => this.stopping || !active();
                    try {
                        const { nodes } = await readTemplate(request, this.templateId);
                        if (JSON.stringify(nodes) !== JSON.stringify(this.nodes)) throw new Error('模板已变化，请重新打开并核对字段');
                        for (const job of this.jobs) {
                            if (stopped()) break;
                            job.status = '执行中';
                            const result = await applyOne(request, job, this.templateId, stopped, this.overwrite);
                            Object.assign(job, result);
                            this.completed++;
                            if (result.auth) throw new Error(result.message);
                            if (result.status === '待核对' && this.completed < this.jobs.length) {
                                throw new Error('当前渠道写入结果不确定，已停止后续设置。请先到集成详情核对。');
                            }
                        }
                    } catch (error) {
                        this.error = errorText(error);
                    } finally {
                        this.jobs.forEach(job => { if (job.status === '等待中') job.status = '未执行'; });
                        this.running = false;
                        if (this.completed) refresh();
                    }
                },
                downloadBackups() {
                    const link = document.createElement('a');
                    const url = URL.createObjectURL(new Blob([JSON.stringify(this.backups, null, 2)], { type: 'application/json' }));
                    link.href = url;
                    link.download = `集成渠道模组备份-${Date.now()}.json`;
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 5000);
                }
            }
        };
    }

    function boot(win, runtime) {
        const doc = win.document;
        let button, style, dialog;
        const active = () => runtime.isEnabled() && integration.OVERVIEW.test(win.location.hash);
        function dispose() {
            if (!dialog) return;
            dialog.$destroy();
            dialog.$el.remove();
            dialog = null;
        }
        function open() {
            if (dialog || !active()) return;
            const page = integration.findComponents(win, 'sdk-integration-overview')[0];
            dialog = new win.Vue(createDialog({
                request: groups.createRequest(win, runtime.getCmsVersion),
                typeRows: page?.publisherPlacementTypeList, active, dispose,
                refresh() {
                    if (active() && !page?._isDestroyed) page?.GetTableDatas?.();
                }
            }));
            doc.body.appendChild(dialog.$mount().$el);
        }
        function tick() {
            if (!active()) {
                button?.remove();
                style?.remove();
                if (dialog) {
                    dialog.stopping = true;
                    dialog.visible = false;
                }
                return;
            }
            if (button?.isConnected || !win.Vue || !doc.body) return;
            const page = integration.findComponents(win, 'sdk-integration-overview')[0];
            const form = page?.$refs?.integrationForm?.$el
                || integration.findIntegrationTable(win)?.$el?.closest('.appic-content')?.parentElement?.querySelector('.appic-table-form-header .el-form');
            if (!form) return;
            if (!style?.isConnected) {
                style = doc.createElement('style');
                style.textContent = STYLE;
                doc.head.appendChild(style);
            }
            button = doc.createElement('button');
            button.type = 'button';
            button.className = 'el-button el-button--primary el-button--medium is-plain is-round';
            button.textContent = '批量设置模组';
            button.addEventListener('click', open);
            form.insertBefore(button, form.querySelector(':scope > .appic-right-search'));
        }
        win.addEventListener('beforeunload', event => {
            if (!dialog?.running) return;
            event.preventDefault();
            event.returnValue = '';
        });
        runtime.watch(tick);
        tick();
    }

    return { emptyChannel, scan, readTemplate, serialized, prepare, applyOne, createDialog, boot };
});
