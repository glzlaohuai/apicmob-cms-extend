(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) module.exports = factory();
})(function createSdkGroupTools() {
    'use strict';

    // Saved 功能组 live in this browser only, like the feature switches.
    const STORAGE_KEY = 'apicmob-sdk-feature-groups';
    const STORAGE_VERSION = 1;
    // SDK_CONFIG_TYPES_SELECT in the CMS: 1 调试, 2 离线, 3 活跃, 4 默认.
    const ACTIVE_CONFIG_TYPE = 3;
    const CONFIG_TYPE_LABELS = Object.freeze({ 1: '调试', 2: '离线', 3: '活跃', 4: '默认' });
    const PAGE_SIZE = 100;
    const MAX_PAGES = 200;
    const CONCURRENCY = 4;
    // APPIC_MIN / APPIC_MAX: a template limit of ±1e11 means "no limit".
    const NO_LIMIT = 1e11;
    const MENU_MARK = '__apicmobSdkGroupTools';
    const STYLE_ID = 'apicmob-sdk-group-tools-style';
    const PARENT_PATH = '/apicmob-cms-extensions';
    const PAGES = Object.freeze([
        Object.freeze({ key: 'groups', name: 'apicmob-sdk-feature-groups', path: '/sdk/apicmob-feature-groups', title: '功能组', icon: 'el-icon-s-operation' }),
        Object.freeze({ key: 'network', name: 'apicmob-sdk-network-setup', path: '/sdk/apicmob-network-setup', title: '联盟应用与位置', icon: 'el-icon-connection' })
    ]);
    const CHANNELS = Object.freeze([
        Object.freeze({ key: 'resource', label: '辅料' }),
        Object.freeze({ key: 'resource2', label: '辅料2' })
    ]);
    const FIELD_TYPE_LABELS = Object.freeze({
        object: '分组', object_array: '列表', number: '数字', number_array: '数字列表', range: '区间', string: '字符串',
        string_array: '字符串列表', text: '多行文本', switch: '开关', select: '多选', single_select: '单选'
    });
    const CONTAINER_TYPES = Object.freeze(['object', 'object_array']);
    const OP_STATUS = Object.freeze({
        change: Object.freeze({ label: '将修改', tag: 'warning' }),
        same: Object.freeze({ label: '无需修改', tag: 'info' }),
        skip: Object.freeze({ label: '跳过', tag: 'info' }),
        error: Object.freeze({ label: '无法处理', tag: 'danger' })
    });
    const RUN_STATUS = Object.freeze({
        waiting: Object.freeze({ label: '等待中', tag: 'info' }),
        running: Object.freeze({ label: '执行中', tag: '' }),
        success: Object.freeze({ label: '成功', tag: 'success' }),
        same: Object.freeze({ label: '无需修改', tag: 'info' }),
        partial: Object.freeze({ label: '部分完成', tag: 'warning' }),
        failed: Object.freeze({ label: '失败', tag: 'danger' }),
        unrun: Object.freeze({ label: '未执行', tag: 'info' })
    });

    const id = (value) => String(value ?? '');
    const text = (value) => String(value ?? '').trim();
    const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
    const versionText = (value) => (text(value) ? '版本 ' + text(value) : '空版本');

    // ── Requests ──────────────────────────────────────────────────────────

    function createRequest(win, getCmsVersion, onAuthFailure) {
        return async (service, path, { params, data, timeout = 20000 } = {}) => {
            const base = service === 'cms' ? 'https://cmsapi.apicmob.com' : 'https://cms-sdk-api.apicmob.com';
            const url = new URL(base + '/api/cms2' + path);
            Object.entries(params || {}).forEach(([key, value]) => {
                if (value !== undefined && value !== null) url.searchParams.set(key, value);
            });
            let token = '';
            try { token = getCmsVersion ? getCmsVersion() : ''; } catch { token = ''; }
            if (!token) {
                const cookie = String(win.document.cookie || '').match(/(?:^|;\s*)appic_cms_main_version=([^;]+)/);
                token = cookie ? decodeURIComponent(cookie[1]) : '';
            }
            if (!token) throw new Error('未找到 CMS 版本，请刷新页面后重试。');
            const headers = { accept: 'application/json, text/plain, */*', 'x-token': token };
            if (data) headers['content-type'] = 'application/json;charset=UTF-8';
            const authError = () => {
                const error = new Error('登录状态或 CMS 版本已失效（401），已停止。请刷新页面或重新登录后再试。');
                error.auth = true;
                if (onAuthFailure) onAuthFailure(error);
                return error;
            };
            let response;
            try {
                response = await win.fetch(url.toString(), {
                    method: data ? 'POST' : 'GET', credentials: 'include', headers,
                    body: data ? JSON.stringify(data) : undefined,
                    signal: win.AbortSignal.timeout(timeout)
                });
            } catch (error) {
                throw new Error(error && error.name === 'TimeoutError' ? `请求超时：${path}` : `网络请求失败：${path}`);
            }
            if (response.status === 401) throw authError();
            if (!response.ok) throw new Error(`请求失败（HTTP ${response.status}）：${path}`);
            let body;
            try { body = await response.json(); } catch { throw new Error(`返回的不是有效 JSON：${path}`); }
            if (body && body.code === 401) throw authError();
            if (!body || (body.code !== 200 && body.code !== 0)) {
                throw new Error(`${(body && (body.msg || body.message)) || 'CMS 返回异常'}（${path}）`);
            }
            return body;
        };
    }

    function listOf(body) {
        const result = body && body.result;
        if (Array.isArray(result)) return result;
        if (result && Array.isArray(result.list)) return result.list;
        return [];
    }

    // Some list counts are unreliable (config/all can report 0), so pages are read until a short page.
    async function readAll(request, service, path, params = {}) {
        const rows = [];
        const seen = new Set();
        for (let page = 1; page <= MAX_PAGES; page++) {
            const body = await request(service, path, { params: { ...params, page, size: PAGE_SIZE } });
            const list = body && body.result && body.result.list;
            if (!Array.isArray(list)) throw new Error(`列表返回格式异常：${path}`);
            let added = 0;
            for (const row of list) {
                const key = id(row && row.id);
                if (key && seen.has(key)) continue;
                if (key) seen.add(key);
                rows.push(row);
                added++;
            }
            const count = Number(body.count);
            if (list.length < PAGE_SIZE || !added || (Number.isSafeInteger(count) && count > 0 && rows.length >= count)) return rows;
        }
        throw new Error(`列表超过 ${MAX_PAGES * PAGE_SIZE} 条，未能读取完整：${path}`);
    }

    async function mapLimit(items, limit, worker, shouldStop = () => false) {
        const results = new Array(items.length);
        let next = 0;
        let failure = null;
        async function run() {
            while (next < items.length && !failure && !shouldStop()) {
                const index = next++;
                try {
                    results[index] = await worker(items[index], index);
                } catch (error) {
                    failure = failure || error;
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
        if (failure) throw failure;
        return results;
    }

    // ── Module fields ─────────────────────────────────────────────────────
    // Fields are matched by their export path, falling back to the name for fields without an export,
    // the same rule the template migration feature uses.

    const segmentOf = (node) => (node && text(node.export) ? text(node.export) : '#' + text(node && node.name));

    function presetOptions(node) {
        return text(node && node.preset) ? String(node.preset).split(',').filter((value) => value !== '') : [];
    }

    function fieldLimit(value) {
        const number = Number.parseFloat(value);
        return Number.isFinite(number) && Math.abs(number) < NO_LIMIT ? number : undefined;
    }

    // config_template/module/index: an object_array keeps its row template in `children`.
    function buildFieldTree(nodes) {
        const fields = new Map();
        function walk(list, path, names, inArray) {
            return (Array.isArray(list) ? list : []).filter((node) => node && node.type).map((node) => {
                const type = String(node.type);
                const nextPath = [...path, segmentOf(node)];
                const nextNames = [...names, text(node.name) || text(node.export)];
                const key = nextPath.join('/');
                const item = {
                    key, name: text(node.name) || text(node.export), export: text(node.export), type,
                    typeLabel: FIELD_TYPE_LABELS[type] || type
                };
                if (CONTAINER_TYPES.includes(type)) {
                    const nested = inArray || type === 'object_array';
                    return { ...item, container: true, children: walk(node.children, nextPath, nextNames, nested) };
                }
                if (!fields.has(key)) {
                    fields.set(key, {
                        key, path: nextPath, names: nextNames, type, inArray,
                        optional: Boolean(node.optional), mandatory: Number(node.mandatory) === 1,
                        preset: node.preset == null ? '' : String(node.preset), options: presetOptions(node),
                        min: fieldLimit(node.min), max: fieldLimit(node.max), description: text(node.description)
                    });
                }
                return item;
            });
        }
        return { tree: walk(nodes, [], [], false), fields };
    }

    function numberOrUndefined(value) {
        if (value === '' || value === null || value === undefined) return undefined;
        const number = Number(value);
        return Number.isFinite(number) ? number : undefined;
    }

    // The editor keeps a UI value; a 功能组 stores the string the module edit page would save.
    function uiValueOf(field, serialized) {
        const raw = serialized == null ? '' : String(serialized);
        switch (field.type) {
        case 'switch': return raw === '1' || raw === '0' ? raw : '0';
        case 'number': return numberOrUndefined(Number.parseFloat(raw));
        case 'select':
        case 'string_array':
        case 'number_array': return raw === '' ? [] : raw.split(',');
        case 'range': {
            const [base, step] = raw.split(',');
            return { base: numberOrUndefined(Number.parseFloat(base)), step: numberOrUndefined(Number.parseFloat(step)) };
        }
        default: return raw;
        }
    }

    function defaultUiValue(field) {
        const preset = field.preset || '';
        switch (field.type) {
        case 'switch': return preset === '1' ? '1' : '0';
        case 'single_select': return field.options[0] || '';
        case 'select': return [];
        case 'range': {
            // The module edit page reads a range preset as "base-step".
            const [base, step] = preset.split('-');
            return { base: numberOrUndefined(Number.parseFloat(base)), step: numberOrUndefined(Number.parseFloat(step)) };
        }
        default: return uiValueOf(field, preset);
        }
    }

    function serializeValue(field, value) {
        const required = field.mandatory;
        const fail = (message) => ({ error: message });
        switch (field.type) {
        case 'switch':
            return value === '1' || value === '0' ? { value } : fail('请选择开关状态');
        case 'number': {
            if (value === undefined || value === null || value === '') return required ? fail('必填字段，请填写数值') : { value: '' };
            const number = Number(value);
            if (!Number.isFinite(number)) return fail('请输入有效数值');
            if (field.min !== undefined && number < field.min) return fail(`不能小于 ${field.min}`);
            if (field.max !== undefined && number > field.max) return fail(`不能大于 ${field.max}`);
            return { value: String(number) };
        }
        case 'select':
        case 'string_array':
        case 'number_array': {
            const items = (Array.isArray(value) ? value : []).map((item) => String(item).trim()).filter((item) => item !== '');
            if (required && !items.length) return fail('必填字段，请至少填写一项');
            if (items.some((item) => item.includes(','))) return fail('单项不能包含英文逗号');
            if (field.type === 'number_array') {
                const numbers = items.map(Number);
                if (numbers.some((number) => !Number.isFinite(number))) return fail('只能填写数字');
                if (field.min !== undefined && numbers.some((number) => number < field.min)) return fail(`每项不能小于 ${field.min}`);
                if (field.max !== undefined && numbers.some((number) => number > field.max)) return fail(`每项不能大于 ${field.max}`);
                return { value: numbers.map(String).join(',') };
            }
            if (field.type === 'select') {
                if (field.max !== undefined && items.length > field.max) return fail(`最多选择 ${field.max} 项`);
                if (field.min !== undefined && items.length < field.min) return fail(`至少选择 ${field.min} 项`);
            }
            return { value: items.join(',') };
        }
        case 'range': {
            const base = numberOrUndefined(value && value.base);
            const step = numberOrUndefined(value && value.step);
            if (required && (base === undefined || step === undefined)) return fail('必填字段，请填写基础值和步长');
            return { value: `${base === undefined ? '' : base},${step === undefined ? '' : step}` };
        }
        default: {
            const string = value == null ? '' : String(value);
            if (required && string === '') return fail('必填字段，请填写内容');
            if (field.min !== undefined && field.min > 0 && string.length < field.min) return fail(`至少 ${field.min} 个字符`);
            if (field.max !== undefined && string.length > field.max) return fail(`最多 ${field.max} 个字符`);
            return { value: string };
        }
        }
    }

    function displayValue(field, serialized) {
        const raw = serialized == null ? '' : String(serialized);
        if (raw === '') return '（空）';
        if (field && field.type === 'switch') return raw === '1' ? '开启' : raw === '0' ? '关闭' : raw;
        if (field && field.type === 'range') {
            const [base, step] = raw.split(',');
            return `基础值 ${base === '' ? '空' : base}，步长 ${step === undefined || step === '' ? '空' : step}`;
        }
        return raw;
    }

    // module_config/detail: an object_array keeps its rows in `children_object_array` (each row is a node list).
    function locateField(nodes, path) {
        const found = [];
        let missing = false;
        let emptyArray = false;
        (function walk(list, depth, ancestors, rows) {
            const node = (Array.isArray(list) ? list : []).find((item) => item && segmentOf(item) === path[depth]);
            if (!node) { missing = true; return; }
            if (depth === path.length - 1) { found.push({ node, ancestors, rows }); return; }
            if (node.type === 'object') { walk(node.children, depth + 1, [...ancestors, node], rows); return; }
            if (node.type === 'object_array') {
                const list2 = Array.isArray(node.children_object_array) ? node.children_object_array : [];
                if (!list2.length) { emptyArray = true; return; }
                list2.forEach((row, index) => walk(row, depth + 1, [...ancestors, node], [...rows, index + 1]));
                return;
            }
            missing = true;
        })(nodes, 0, [], []);
        return { found, missing, emptyArray };
    }

    // Applies the target values to a copy of a module field tree.
    // A switched-off optional field (or ancestor) would leave the value without effect, so it is switched on.
    function applyFieldChanges(fieldList, fields) {
        const tree = clone(Array.isArray(fieldList) ? fieldList : []);
        const report = (Array.isArray(fields) ? fields : []).map((field) => {
            const { found, missing, emptyArray } = locateField(tree, field.path);
            if (!found.length) return { field, status: emptyArray && !missing ? 'empty' : 'missing', changes: [] };
            const wrong = found.find(({ node }) => String(node.type) !== field.type);
            if (wrong) return { field, status: 'type', actual: String(wrong.node.type), changes: [] };
            const changes = [];
            for (const { node, ancestors, rows } of found) {
                const before = node.field_value == null ? '' : String(node.field_value);
                const toggles = [...ancestors, node].filter((item) => item.optional && Number(item.optional_value) === 1);
                if (before === field.value && !toggles.length) continue;
                node.field_value = field.value;
                toggles.forEach((item) => { item.optional_value = 0; });
                changes.push({ rows, before, after: field.value, enabled: toggles.map((item) => text(item.name) || text(item.export)) });
            }
            return { field, status: changes.length ? 'change' : 'same', changes };
        });
        return {
            fieldList: tree, report,
            count: report.reduce((sum, item) => sum + item.changes.length, 0),
            blocked: report.filter((item) => item.status === 'missing' || item.status === 'type')
        };
    }

    function describeReport(item) {
        if (item.status === 'missing') return `字段「${item.field.names.join(' / ')}」在该模组中不存在`;
        if (item.status === 'type') return `字段「${item.field.names.join(' / ')}」类型为 ${item.actual}，与功能组不一致`;
        if (item.status === 'empty') return '列表没有任何行，无需修改';
        if (item.status === 'same') return '已是目标值';
        return '';
    }

    // The same shape the module edit page sends to module_config/update: objects keep `children`,
    // object_arrays keep only their rows, and neither keeps its row template.
    function toSaveShape(nodes) {
        return (Array.isArray(nodes) ? nodes : []).map((node) => {
            const copy = { ...node };
            if (copy.type === 'object_array') {
                copy.children_object_array = (Array.isArray(copy.children_object_array) ? copy.children_object_array : [])
                    .map((row) => toSaveShape(row));
                delete copy.template_object_array;
                delete copy.children;
            } else if (copy.type === 'object') {
                if (Array.isArray(copy.children)) copy.children = toSaveShape(copy.children);
                delete copy.template_object_array;
                delete copy.children_object_array;
            }
            return copy;
        });
    }

    // ── 功能组 storage ───────────────────────────────────────────────────

    function newGroupId() {
        return `fg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    }

    function normalizeGroup(raw) {
        if (!raw || typeof raw !== 'object' || !text(raw.id) || !text(raw.name)) return null;
        const module = raw.module && text(raw.module.templateId) && Array.isArray(raw.module.fields) ? {
            templateId: id(raw.module.templateId), templateName: text(raw.module.templateName),
            fields: raw.module.fields.filter((field) => field && Array.isArray(field.path) && field.path.length && field.type)
                .map((field) => ({
                    key: field.path.join('/'), path: field.path.map(String),
                    names: Array.isArray(field.names) ? field.names.map(String) : field.path.map(String),
                    type: String(field.type), inArray: Boolean(field.inArray), optional: Boolean(field.optional),
                    value: field.value == null ? '' : String(field.value)
                }))
        } : null;
        const resources = (Array.isArray(raw.resources) ? raw.resources : [])
            .filter((rule) => rule && CHANNELS.some(({ key }) => key === rule.channel) && rule.source && rule.target
                && id(rule.source.id) && id(rule.target.id))
            .map((rule) => ({ channel: rule.channel, source: { ...rule.source }, target: { ...rule.target } }));
        const interfaces = (Array.isArray(raw.interfaces) ? raw.interfaces : []).filter((item) => item && id(item.id))
            .map((item) => ({ id: item.id, api: text(item.api), route: text(item.route), name: text(item.name),
                domain_group: text(item.domain_group), timeout: item.timeout ?? '' }));
        return {
            id: text(raw.id), name: text(raw.name), remark: text(raw.remark),
            module: module && module.fields.length ? module : null, resources, interfaces,
            createdAt: Number(raw.createdAt) || 0, updatedAt: Number(raw.updatedAt) || 0
        };
    }

    function loadGroups(storage) {
        try {
            const data = JSON.parse(storage.getItem(STORAGE_KEY));
            const list = data && Array.isArray(data.groups) ? data.groups : [];
            return list.map(normalizeGroup).filter(Boolean);
        } catch {
            return [];
        }
    }

    function saveGroups(storage, groups) {
        storage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, groups }));
    }

    function channelLabel(key) {
        const channel = CHANNELS.find((item) => item.key === key);
        return channel ? channel.label : key;
    }

    function summarizeGroup(group) {
        const items = [];
        if (group.module) {
            items.push({ key: 'module', type: '', text: `模组字段 ${group.module.fields.length} 项` + (group.module.templateName ? `（${group.module.templateName}）` : '') });
        }
        group.resources.forEach((rule) => items.push({
            key: rule.channel, type: 'success',
            text: `${channelLabel(rule.channel)}：${rule.source.resource} ${versionText(rule.source.resource_ver)} → ${versionText(rule.target.resource_ver)}`
        }));
        if (group.interfaces.length) items.push({ key: 'interfaces', type: 'warning', text: `接口 ${group.interfaces.length} 个` });
        return items;
    }

    // ── Planning (read-only) and execution ────────────────────────────────
    // ctx: { request(service, path, options), sdk(path, options), core, templateName(id), authFailed() }

    function normalizeConfig(raw, app) {
        const moduleId = id(raw && raw.module_config_id);
        return {
            key: id(raw.id), id: id(raw.id), name: text(raw.name), type: Number(raw.type), status: text(raw.status),
            moduleId: moduleId && moduleId !== '0' ? moduleId : '', moduleName: text(raw.module_config_name),
            appId: id(app && app.id), appName: text(app && app.name)
        };
    }

    async function readModuleDetail(ctx, config) {
        const body = await ctx.request('cms', '/system/module_config/detail', { params: { id: config.moduleId } });
        const detail = body && body.result;
        if (!detail || !Array.isArray(detail.field_list)) throw new Error('模组详情返回格式异常');
        return detail;
    }

    async function planModule(ctx, module, config) {
        const base = { kind: 'module', label: '模组字段' };
        if (!config.moduleId) return { ...base, status: 'skip', message: '未绑定模组' };
        const detail = await readModuleDetail(ctx, config);
        if (id(detail.module_config_template_id) !== id(module.templateId)) {
            return { ...base, status: 'skip', message: `模板不同：${ctx.templateName(detail.module_config_template_id)}` };
        }
        const result = applyFieldChanges(detail.field_list, module.fields);
        if (result.blocked.length) {
            return { ...base, status: 'error', message: result.blocked.map(describeReport).join('；'), report: result.report };
        }
        return { ...base, status: result.count ? 'change' : 'same',
            message: result.count ? `${result.count} 处将修改` : '字段已是目标值', report: result.report };
    }

    function writtenFailure(message, cause) {
        const error = new Error(message);
        error.written = true;
        if (cause && cause.auth) error.auth = true;
        return error;
    }

    // Reads the module again right before writing, so only the selected fields change, then reads it back.
    async function executeModule(ctx, module, config) {
        const detail = await readModuleDetail(ctx, config);
        if (id(detail.module_config_template_id) !== id(module.templateId)) throw new Error('模组模板已变化，未修改');
        const result = applyFieldChanges(detail.field_list, module.fields);
        if (result.blocked.length) throw new Error(result.blocked.map(describeReport).join('；'));
        if (!result.count) return { status: 'same', message: '字段已是目标值' };
        await ctx.request('cms', '/system/module_config/update', { data: {
            id: config.moduleId, name: detail.name == null ? config.moduleName : detail.name,
            field_list: toSaveShape(result.fieldList), link_id: config.id
        } });
        let after;
        try {
            after = await readModuleDetail(ctx, config);
        } catch (error) {
            throw writtenFailure(`已提交修改，但回读核对失败（${error.message}），请到配置中核对`, error);
        }
        const check = applyFieldChanges(after.field_list, module.fields);
        if (check.count || check.blocked.length) {
            throw writtenFailure(`已提交修改，但回读后仍有 ${check.count || check.blocked.length} 处与目标值不一致，请到配置中核对`);
        }
        return { status: 'success', message: `已修改 ${result.count} 处` };
    }

    function inspectBindings(rule, bindings) {
        const source = bindings.find((row) => id(row.resource_id) === id(rule.source.id));
        const target = bindings.find((row) => id(row.resource_id) === id(rule.target.id));
        if (source && target) return { status: 'error', message: '源辅料和目标辅料同时存在，请手动处理' };
        if (!source) {
            return target ? { status: 'same', message: `已是${versionText(rule.target.resource_ver)}` }
                : { status: 'skip', message: '未引用源辅料' };
        }
        if (source.status !== 'active') return { status: 'skip', message: '源辅料绑定已暂停' };
        return { status: 'change', binding: source,
            message: `${versionText(source.resource_resource_ver)} → ${versionText(rule.target.resource_ver)}` };
    }

    function readBindings(ctx, channel, config) {
        return ctx.core.allRows(ctx.sdk, `/sdk/config/${channel}/index`, { config_id: config.id });
    }

    async function planResource(ctx, rule, config) {
        const state = inspectBindings(rule, await readBindings(ctx, rule.channel, config));
        return { kind: rule.channel, label: channelLabel(rule.channel), status: state.status, message: state.message };
    }

    // The replacement itself is the verified SDK 辅料替换 flow (delete → duplicate check → add → restore weight).
    async function executeResource(ctx, rule, config, catalog) {
        const state = inspectBindings(rule, await readBindings(ctx, rule.channel, config));
        if (state.status === 'error') throw new Error(state.message);
        if (state.status !== 'change') return { status: state.status === 'same' ? 'same' : 'skip', message: state.message };
        const added = await ctx.core.replace(ctx.sdk, rule.channel, config.id, state.binding, rule.target,
            () => !ctx.authFailed(), () => {}, undefined, catalog);
        return { status: 'success', message: `已替换为${versionText(added && added.resource_resource_ver)}` };
    }

    const interfaceKey = (api, route) => `${text(api)}\u0000${text(route)}`;

    async function readInterfaces(ctx, config) {
        const params = { config_id: config.id, keyword: '' };
        const bound = await readAll(ctx.request, 'sdk', '/sdk/config/router/index', params);
        const candidates = await readAll(ctx.request, 'sdk', '/sdk/config/router/add/index', params);
        return { bound, candidates };
    }

    function inspectInterfaces(interfaces, { bound, candidates }) {
        const boundIds = new Set(bound.map((row) => id(row.api_id)).filter((value) => value && value !== '0'));
        const boundKeys = new Set(bound.map((row) => interfaceKey(row.api_api, row.api_route)));
        const candidateIds = new Set(candidates.map((row) => id(row.id)));
        const add = [];
        const unavailable = [];
        interfaces.forEach((item) => {
            if (boundIds.has(id(item.id)) || boundKeys.has(interfaceKey(item.api, item.route))) return;
            (candidateIds.has(id(item.id)) ? add : unavailable).push(item);
        });
        const names = (list) => list.map((item) => item.api || id(item.id)).join('、');
        const missing = unavailable.length ? `；不在可添加列表中：${names(unavailable)}` : '';
        if (add.length) return { status: 'change', add, unavailable, message: `新增 ${names(add)}${missing}` };
        if (unavailable.length) return { status: 'error', add, unavailable, message: `不在可添加列表中：${names(unavailable)}` };
        return { status: 'same', add, unavailable, message: '接口已全部存在' };
    }

    async function planInterfaces(ctx, interfaces, config) {
        const state = inspectInterfaces(interfaces, await readInterfaces(ctx, config));
        return { kind: 'interfaces', label: '接口', status: state.status, message: state.message };
    }

    async function executeInterfaces(ctx, interfaces, config) {
        const state = inspectInterfaces(interfaces, await readInterfaces(ctx, config));
        if (!state.add.length) {
            if (state.status === 'error') throw new Error(state.message);
            return { status: 'same', message: state.message };
        }
        await ctx.request('sdk', '/sdk/config/router/add', { data: { config_id: config.id, api_id: state.add.map((item) => item.id) } });
        let after;
        try {
            after = inspectInterfaces(state.add, await readInterfaces(ctx, config));
        } catch (error) {
            throw writtenFailure(`已提交新增，但回读核对失败（${error.message}），请到配置的接口页核对`, error);
        }
        if (after.add.length || after.unavailable.length) {
            throw writtenFailure(`已提交新增，但回读未找到：${[...after.add, ...after.unavailable].map((item) => item.api || id(item.id)).join('、')}`);
        }
        const skipped = state.unavailable.length ? `；${state.unavailable.length} 个不可添加` : '';
        return { status: state.unavailable.length ? 'partial' : 'success', message: `已新增 ${state.add.length} 个接口${skipped}` };
    }

    async function planConfig(ctx, group, config) {
        const ops = [];
        async function plan(kind, label, task) {
            try {
                ops.push(await task());
            } catch (error) {
                if (error.auth) throw error;
                ops.push({ kind, label, status: 'error', message: error.message });
            }
        }
        if (group.module) await plan('module', '模组字段', () => planModule(ctx, group.module, config));
        for (const rule of group.resources) {
            await plan(rule.channel, channelLabel(rule.channel), () => planResource(ctx, rule, config));
        }
        if (group.interfaces.length) await plan('interfaces', '接口', () => planInterfaces(ctx, group.interfaces, config));
        return ops;
    }

    const actionable = (ops) => (Array.isArray(ops) ? ops : []).some((op) => op.status === 'change');

    // Runs only what the pre-check marked as a change. Each operation reads the config again first;
    // a failure is recorded and the next operation still runs, except when the login has expired.
    async function executeConfig(ctx, group, config, planned, catalog) {
        const details = [];
        for (const op of planned) {
            if (op.status !== 'change') continue;
            if (ctx.authFailed()) break;
            try {
                let outcome;
                if (op.kind === 'module') outcome = await executeModule(ctx, group.module, config);
                else if (op.kind === 'interfaces') outcome = await executeInterfaces(ctx, group.interfaces, config);
                else outcome = await executeResource(ctx, group.resources.find((rule) => rule.channel === op.kind), config, catalog);
                details.push({ kind: op.kind, label: op.label, ...outcome });
            } catch (error) {
                details.push({ kind: op.kind, label: op.label, status: 'failed', message: error.message,
                    written: Boolean(error.written || error.writeStarted) });
                if (error.auth || ctx.authFailed()) break;
            }
        }
        const failed = details.filter((item) => item.status === 'failed').length;
        const done = details.filter((item) => item.status === 'success' || item.status === 'partial').length;
        const partial = details.some((item) => item.status === 'partial');
        const status = failed ? (done ? 'partial' : 'failed') : partial ? 'partial' : done ? 'success' : 'same';
        return { status, message: details.map((item) => `${item.label}：${item.message}`).join('；'), details };
    }

    // ── CMS integration: D2Admin menu, router and page tabs ───────────────

    function findRoot(win) {
        const app = win.document && win.document.getElementById('app');
        const vm = app && app.__vue__;
        return vm && vm.$root ? vm.$root : null;
    }

    function menuLeaves(nodes, out = []) {
        (Array.isArray(nodes) ? nodes : []).forEach((node) => {
            if (!node || node[MENU_MARK]) return;
            if (Array.isArray(node.children) && node.children.length) menuLeaves(node.children, out);
            else if (typeof node.path === 'string') out.push(node.path);
        });
        return out;
    }

    // The SDK section is the menu group whose pages are (almost) all /sdk/ pages; a group titled SDK wins,
    // then the group covering the most SDK pages.
    function findSdkMenu(aside) {
        let best = null;
        const better = (a, b) => {
            const index = a.findIndex((value, position) => value !== b[position]);
            return index >= 0 && a[index] > b[index];
        };
        (function walk(nodes, depth) {
            (Array.isArray(nodes) ? nodes : []).forEach((node) => {
                if (!node || node[MENU_MARK] || !Array.isArray(node.children) || !node.children.length) return;
                const leaves = menuLeaves(node.children);
                const sdk = leaves.filter((path) => path.startsWith('/sdk/')).length;
                if (sdk && sdk / leaves.length >= 0.8) {
                    const score = [/^sdk$/i.test(text(node.title)) ? 1 : 0, sdk, -depth];
                    if (!best || better(score, best.score)) best = { node, score };
                }
                walk(node.children, depth + 1);
            });
        })(aside, 0);
        return best ? best.node : null;
    }

    function asideOf(store) {
        const menu = store && store.state && store.state.d2admin && store.state.d2admin.menu;
        return menu && Array.isArray(menu.aside) ? menu.aside : null;
    }

    function removeMenu(store, keep) {
        (function walk(nodes) {
            if (!Array.isArray(nodes)) return;
            for (let index = nodes.length - 1; index >= 0; index--) {
                const node = nodes[index];
                if (node && node[MENU_MARK]) {
                    if (nodes !== keep) nodes.splice(index, 1);
                } else if (node) {
                    walk(node.children);
                }
            }
        })(asideOf(store));
    }

    function ensureMenu(store) {
        const aside = asideOf(store);
        const section = aside && findSdkMenu(aside);
        if (!section) return false;
        removeMenu(store, section.children);
        PAGES.forEach((page) => {
            if (section.children.some((item) => item && item.path === page.path)) return;
            section.children.push({ path: page.path, title: page.title, icon: page.icon, isEle: true, enable: true,
                service: 'cms', [MENU_MARK]: true });
        });
        return true;
    }

    // Registering the pages in the tab pool lets D2Admin show them as tabs like native pages.
    function ensurePool(store) {
        const page = store && store.state && store.state.d2admin && store.state.d2admin.page;
        if (!page || !Array.isArray(page.pool)) return;
        PAGES.forEach((item) => {
            if (page.pool.some((entry) => entry && entry.name === item.name)) return;
            page.pool.push({ name: item.name, path: item.path, meta: { title: item.title, auth: true, cache: false } });
        });
    }

    function hasRoute(router, name) {
        try { return router.resolve({ name }).route.matched.length > 0; } catch { return false; }
    }

    function layoutComponent(router) {
        const routes = router && router.options && router.options.routes;
        const frame = Array.isArray(routes) ? routes.find((route) => route && route.path === '/' && route.component) : null;
        return frame ? frame.component : null;
    }

    // The CMS rebuilds its matcher when menus reload, so the routes are added again whenever they are missing.
    // matcher.addRoutes registers them without router.addRoutes's immediate re-resolve of the current URL.
    function ensureRoutes(router, components) {
        if (PAGES.every((page) => hasRoute(router, page.name))) return true;
        const layout = layoutComponent(router);
        const matcher = router && router.matcher;
        if (!layout || !matcher || typeof matcher.addRoutes !== 'function') return false;
        matcher.addRoutes([{
            path: PARENT_PATH, component: layout, redirect: PAGES[0].path, meta: { auth: true },
            children: PAGES.map((page) => ({ path: page.path, name: page.name, component: components[page.key],
                meta: { title: page.title, auth: true, cache: false } }))
        }]);
        return PAGES.every((page) => hasRoute(router, page.name));
    }

    // After rebuilding its matcher the CMS calls router.addRoutes for its menu routes, which re-resolves the
    // current URL before its catch-all exists; on a tool page that resolves to nothing and the CMS sends the
    // user to login. Adding the tool routes first makes the rebuilt matcher resolve the tool page directly.
    function patchAddRoutes(router, isActive, components) {
        const original = router.addRoutes;
        if (typeof original !== 'function' || original[MENU_MARK]) return;
        const patched = function () {
            if (isActive()) {
                try { ensureRoutes(this, components); } catch { /* The CMS's own routes must still be added. */ }
            }
            return original.apply(this, arguments);
        };
        patched[MENU_MARK] = true;
        router.addRoutes = patched;
    }

    const pageForPath = (path) => PAGES.find((page) => page.path === path);

    // A matcher built before the tool routes were added resolves a tool path to the catch-all "/*" (or to nothing),
    // so a path visit is redirected by name. The guard runs before the CMS guard, which sends unmatched paths to login.
    function installGuard(router, isActive, components) {
        const guard = (to, from, next) => {
            const page = pageForPath(to && to.path);
            if (!page || to.name === page.name || !isActive() || !ensureRoutes(router, components)) {
                next();
                return;
            }
            next({ name: page.name, query: to.query, hash: to.hash, replace: true });
        };
        if (Array.isArray(router.beforeHooks)) router.beforeHooks.unshift(guard);
        else router.beforeEach(guard);
    }

    // A page reload on one of the tool pages resolves to the 404 page before the routes exist.
    function fixCurrentRoute(router, components, attempts) {
        const current = router.currentRoute;
        const page = current && pageForPath(current.path);
        if (!page || current.name === page.name) return;
        const tries = attempts.get(current.fullPath) || 0;
        if (tries >= 3 || !ensureRoutes(router, components)) return;
        attempts.set(current.fullPath, tries + 1);
        router.replace({ name: page.name, query: current.query, hash: current.hash });
    }

    function ensureStyle(doc) {
        if (!doc || doc.getElementById(STYLE_ID)) return;
        const style = doc.createElement('style');
        style.id = STYLE_ID;
        style.textContent = PAGE_CSS;
        (doc.head || doc.documentElement).appendChild(style);
    }

    // ── Pages ─────────────────────────────────────────────────────────────
    // The pages are Vue components rendered by the CMS router inside its own layout, using the CMS's
    // Element UI, so they look and behave like the native SDK pages.

    const PAGE_CSS = `
        .apicmob-gt-panel { padding: 16px 20px; border-radius: 4px; background: #fff; box-shadow: 0 0 8px #e3e5eb; }
        .apicmob-gt-panel + .apicmob-gt-panel, .apicmob-gt-alert + .apicmob-gt-panel { margin-top: 16px; }
        .apicmob-gt-panel--form { padding-bottom: 6px; }
        .apicmob-gt-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .apicmob-gt-head__title { color: #303133; font-size: 16px; font-weight: 600; line-height: 24px; }
        .apicmob-gt-head__desc { margin-top: 2px; color: #909399; font-size: 12px; line-height: 18px; }
        .apicmob-gt-name { color: #303133; font-weight: 500; line-height: 20px; word-break: break-all; }
        .apicmob-gt-sub { color: #909399; font-size: 12px; line-height: 18px; }
        .apicmob-gt-tags { display: flex; flex-wrap: wrap; gap: 6px; }
        .apicmob-gt-tags .el-tag { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
        .apicmob-gt-danger.el-button--text, .apicmob-gt-danger.el-button--text:hover { margin-left: 10px; color: #f56c6c; }
        .apicmob-gt-error { margin-top: 4px; color: #f56c6c; font-size: 12px; line-height: 18px; }
        .apicmob-gt-note { margin-top: 8px; color: #909399; font-size: 12px; line-height: 18px; }
        .apicmob-gt-alert { margin-bottom: 10px; }
        .apicmob-gt-placeholder { padding: 32px 16px; color: #909399; font-size: 13px; text-align: center; }
        .apicmob-gt-drawer { max-width: 96vw; }
        .apicmob-gt-drawer .el-drawer__header { margin-bottom: 0; padding: 16px 20px; border-bottom: 1px solid #ebeef5; color: #303133; font-weight: 600; }
        .apicmob-gt-drawer .el-drawer__body { display: flex; flex-direction: column; overflow: hidden; }
        .apicmob-gt-drawer__body { flex: 1; overflow: auto; padding: 16px 20px 12px; }
        /* The right padding keeps the buttons clear of the extension's settings launcher in the corner. */
        .apicmob-gt-drawer__foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 76px 12px 20px; border-top: 1px solid #ebeef5; background: #fafbfc; }
        .apicmob-gt-drawer__foot .apicmob-gt-error { flex: 1; margin: 0; }
        .apicmob-gt-section { margin-top: 12px; border: 1px solid #ebeef5; border-radius: 6px; overflow: hidden; }
        .apicmob-gt-section__head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: #fafafa; }
        .apicmob-gt-section.is-open .apicmob-gt-section__head { border-bottom: 1px solid #ebeef5; }
        .apicmob-gt-section__title { color: #303133; font-weight: 600; white-space: nowrap; }
        .apicmob-gt-section__hint { flex: 1; min-width: 0; color: #909399; font-size: 12px; }
        .apicmob-gt-section__body { padding: 12px 14px 14px; }
        .apicmob-gt-template { width: 380px; max-width: 100%; }
        .apicmob-gt-fields { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: 12px; margin-top: 12px; }
        .apicmob-gt-fields__tree, .apicmob-gt-fields__values { display: flex; flex-direction: column; min-height: 300px; max-height: 480px; border: 1px solid #ebeef5; border-radius: 4px; }
        .apicmob-gt-fields__filter { padding: 8px; border-bottom: 1px solid #f0f2f5; }
        .apicmob-gt-fields__scroll { flex: 1; overflow: auto; padding: 4px 4px 8px; }
        .apicmob-gt-fields__values { overflow: auto; }
        .apicmob-gt-fields__caption { position: sticky; top: 0; z-index: 2; padding: 8px 12px; border-bottom: 1px solid #f0f2f5; background: #fff; color: #606266; font-size: 12px; }
        .apicmob-gt-node { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 13px; }
        .apicmob-gt-node__export { color: #909399; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
        .apicmob-gt-node__type { color: #c0c4cc; font-size: 12px; }
        .apicmob-gt-value { padding: 10px 12px; border-bottom: 1px solid #f0f2f5; }
        .apicmob-gt-value:last-child { border-bottom: none; }
        .apicmob-gt-value.is-invalid { background: #fef0f0; }
        .apicmob-gt-value__head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
        .apicmob-gt-value__name { flex: 1; min-width: 0; overflow: hidden; color: #303133; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
        .apicmob-gt-value__remove.el-button { padding: 0; color: #909399; }
        .apicmob-gt-value__input .el-select, .apicmob-gt-value__input .el-input-number { width: 100%; }
        .apicmob-gt-range { display: flex; align-items: center; gap: 8px; color: #909399; font-size: 12px; white-space: nowrap; }
        .apicmob-gt-range .el-input-number { flex: 1; }
        .apicmob-gt-rule { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 8px 0; }
        .apicmob-gt-rule + .apicmob-gt-rule { border-top: 1px dashed #ebeef5; }
        .apicmob-gt-rule__label { width: 72px; color: #606266; }
        .apicmob-gt-rule__arrow { color: #909399; }
        .apicmob-gt-option { display: flex; justify-content: space-between; gap: 16px; }
        .apicmob-gt-option__sub { overflow: hidden; color: #909399; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
        .apicmob-gt-dialog { max-width: 96vw; }
        .apicmob-gt-dialog .el-dialog__body { padding: 10px 20px 12px; }
        .apicmob-gt-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 10px; }
        .apicmob-gt-apply__summary { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
        .apicmob-gt-steps { margin-bottom: 14px; }
        .apicmob-gt-scope .el-form-item { margin-bottom: 10px; }
        .apicmob-gt-progress { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; color: #606266; font-size: 13px; }
        .apicmob-gt-progress .el-progress { flex: 1; }
        .apicmob-gt-op { display: flex; align-items: center; gap: 6px; min-width: 0; }
        .apicmob-gt-op + .apicmob-gt-op { margin-top: 4px; }
        .apicmob-gt-op__text { min-width: 0; overflow: hidden; color: #606266; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
        .apicmob-gt-detail { padding: 4px 12px 4px 40px; }
        .apicmob-gt-detail__op + .apicmob-gt-detail__op { margin-top: 12px; }
        .apicmob-gt-detail__title { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; color: #303133; font-weight: 500; }
        .apicmob-gt-diff { width: 100%; border-collapse: collapse; font-size: 12px; }
        .apicmob-gt-diff th, .apicmob-gt-diff td { padding: 6px 8px; border: 1px solid #ebeef5; text-align: left; vertical-align: top; word-break: break-all; }
        .apicmob-gt-diff th { background: #fafafa; color: #909399; font-weight: 500; }
        .apicmob-gt-diff .is-after { color: #e6a23c; }
        .apicmob-gt-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
        .apicmob-gt-footer__info { flex: 1; color: #606266; font-size: 13px; text-align: left; }
        .el-table .apicmob-gt-row--running td { background: #ecf5ff !important; }
        .apicmob-gt-block__head { display: flex; align-items: center; gap: 8px; margin: 4px 0 10px; }
        .apicmob-gt-block__title { color: #303133; font-weight: 600; }
        .apicmob-gt-block__head .el-button { margin-left: auto; }
        .apicmob-gt-size { display: flex; align-items: center; gap: 4px; }
        .apicmob-gt-size .el-input-number { width: 96px; }
    `;

    const GROUPS_TEMPLATE = `
<d2-container type="card" class="apicmob-gt">
  <template slot="header">
    <div class="apicmob-gt-head">
      <div>
        <div class="apicmob-gt-head__title">功能组</div>
        <div class="apicmob-gt-head__desc">把要统一的模组字段、辅料替换和接口保存为功能组；应用时再选择媒体、应用和活跃配置，先预检、再执行。</div>
      </div>
      <el-button type="primary" size="small" icon="el-icon-plus" @click="openEditor()">新建功能组</el-button>
    </div>
  </template>

  <div class="apicmob-gt-panel">
  <el-table v-if="shared.groups.length" :data="shared.groups" row-key="id" size="small">
    <el-table-column label="功能组" min-width="220">
      <template slot-scope="{ row }">
        <div class="apicmob-gt-name">{{ row.name }}</div>
        <div v-if="row.remark" class="apicmob-gt-sub">{{ row.remark }}</div>
      </template>
    </el-table-column>
    <el-table-column label="内容" min-width="380">
      <template slot-scope="{ row }">
        <div class="apicmob-gt-tags">
          <el-tag v-for="item in summaryOf(row)" :key="item.key" size="small" :type="item.type" effect="plain" disable-transitions :title="item.text">{{ item.text }}</el-tag>
        </div>
      </template>
    </el-table-column>
    <el-table-column label="更新时间" width="160">
      <template slot-scope="{ row }">{{ formatTime(row.updatedAt) }}</template>
    </el-table-column>
    <el-table-column label="操作" width="260" fixed="right">
      <template slot-scope="{ row }">
        <el-button type="primary" size="mini" icon="el-icon-video-play" @click="openApply(row)">应用</el-button>
        <el-button size="mini" @click="openEditor(row)">编辑</el-button>
        <el-button size="mini" @click="duplicateGroup(row)">复制</el-button>
        <el-popconfirm title="确定删除这个功能组吗？" confirm-button-text="删除" cancel-button-text="取消" icon="el-icon-warning" icon-color="#f56c6c" @confirm="removeGroup(row)">
          <el-button slot="reference" type="text" size="mini" class="apicmob-gt-danger">删除</el-button>
        </el-popconfirm>
      </template>
    </el-table-column>
  </el-table>
  <el-empty v-else description="还没有功能组。新建时只需定义要统一的内容，应用时再选择媒体和配置。">
    <el-button type="primary" size="small" icon="el-icon-plus" @click="openEditor()">新建功能组</el-button>
  </el-empty>
  </div>

  <el-drawer :visible.sync="editor.visible" :title="editor.id ? '编辑功能组' : '新建功能组'" size="980px" :wrapper-closable="false" :before-close="beforeCloseEditor" append-to-body destroy-on-close custom-class="apicmob-gt-drawer">
    <div class="apicmob-gt-drawer__body">
      <el-form label-width="64px" size="small" @submit.native.prevent>
        <el-form-item label="名称" required>
          <el-input v-model="editor.form.name" maxlength="40" show-word-limit placeholder="例如：开屏广告统一开关" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="editor.form.remark" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" maxlength="200" placeholder="可选" />
        </el-form-item>
      </el-form>

      <section class="apicmob-gt-section" :class="{ 'is-open': editor.form.moduleEnabled }">
        <header class="apicmob-gt-section__head">
          <el-switch v-model="editor.form.moduleEnabled" @change="onModuleToggle" />
          <span class="apicmob-gt-section__title">模组字段</span>
          <span class="apicmob-gt-section__hint">选择模板，勾选字段并填写目标值；应用时只修改绑定了该模板模组的配置。勾选分组会选中其下全部字段。</span>
        </header>
        <div v-if="editor.form.moduleEnabled" class="apicmob-gt-section__body">
          <el-select v-model="editor.form.templateId" filterable placeholder="选择模组模板" size="small" :loading="editor.templatesLoading" class="apicmob-gt-template" @change="onTemplateChange">
            <el-option v-for="item in editor.templates" :key="item.id" :label="item.name" :value="String(item.id)" />
          </el-select>
          <div v-if="editor.templatesError" class="apicmob-gt-error">{{ editor.templatesError }}</div>
          <div v-if="editor.form.templateId" class="apicmob-gt-fields">
            <div class="apicmob-gt-fields__tree" v-loading="editor.treeLoading">
              <div class="apicmob-gt-fields__filter">
                <el-input v-model="editor.treeFilter" size="small" clearable prefix-icon="el-icon-search" placeholder="搜索字段名称或导出字段" />
              </div>
              <div class="apicmob-gt-fields__scroll">
                <el-tree ref="fieldTree" :data="editor.tree" node-key="key" show-checkbox :props="treeProps" :filter-node-method="filterTreeNode" :default-expanded-keys="editor.expandedKeys" :empty-text="editor.treeError || '模板没有可设置的字段'" @check="onTreeCheck">
                  <span class="apicmob-gt-node" slot-scope="{ data }">
                    <span>{{ data.name }}</span>
                    <span class="apicmob-gt-node__export">{{ data.export }}</span>
                    <span class="apicmob-gt-node__type">{{ data.typeLabel }}</span>
                  </span>
                </el-tree>
              </div>
            </div>
            <div class="apicmob-gt-fields__values">
              <div class="apicmob-gt-fields__caption">已选 {{ editor.form.fields.length }} 个字段</div>
              <div v-if="!editor.form.fields.length" class="apicmob-gt-placeholder">在左侧勾选要统一设置的字段</div>
              <div v-for="field in editor.form.fields" :key="field.key" class="apicmob-gt-value" :class="{ 'is-invalid': showErrors && !!fieldError(field) }">
                <div class="apicmob-gt-value__head">
                  <span class="apicmob-gt-value__name" :title="field.names.join(' / ')">{{ field.names.join(' / ') }}</span>
                  <el-tag v-if="field.inArray" size="mini" type="warning" effect="plain">列表内每一行</el-tag>
                  <el-tag v-if="field.optional" size="mini" effect="plain">可选项</el-tag>
                  <el-tag v-if="field.mandatory" size="mini" type="danger" effect="plain">必填</el-tag>
                  <el-button type="text" icon="el-icon-close" class="apicmob-gt-value__remove" title="移除" @click="removeField(field)" />
                </div>
                <div class="apicmob-gt-value__input">
                  <el-switch v-if="field.type === 'switch'" v-model="field.ui" active-value="1" inactive-value="0" active-text="开启" inactive-text="关闭" />
                  <el-input-number v-else-if="field.type === 'number'" v-model="field.ui" size="small" controls-position="right" placeholder="数值" :min="field.min === undefined ? -Infinity : field.min" :max="field.max === undefined ? Infinity : field.max" />
                  <el-input v-else-if="field.type === 'text'" v-model="field.ui" type="textarea" size="small" :autosize="{ minRows: 2, maxRows: 6 }" />
                  <el-select v-else-if="field.type === 'single_select'" v-model="field.ui" size="small" filterable clearable default-first-option :allow-create="!field.options.length" placeholder="选择一个值">
                    <el-option v-for="option in field.options" :key="option" :label="option" :value="option" />
                  </el-select>
                  <el-select v-else-if="field.type === 'select' || field.type === 'string_array' || field.type === 'number_array'" v-model="field.ui" size="small" multiple filterable default-first-option :allow-create="field.type !== 'select' || !field.options.length" :placeholder="field.type === 'number_array' ? '输入数字后回车' : '选择或输入后回车'">
                    <el-option v-for="option in field.options" :key="option" :label="option" :value="option" />
                  </el-select>
                  <div v-else-if="field.type === 'range'" class="apicmob-gt-range">
                    <span>基础值</span>
                    <el-input-number v-model="field.ui.base" size="small" controls-position="right" />
                    <span>步长</span>
                    <el-input-number v-model="field.ui.step" size="small" controls-position="right" />
                  </div>
                  <el-input v-else v-model="field.ui" size="small" clearable />
                </div>
                <div v-if="showErrors && fieldError(field)" class="apicmob-gt-error">{{ fieldError(field) }}</div>
                <div v-else-if="field.description" class="apicmob-gt-sub">{{ field.description }}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="apicmob-gt-section" :class="{ 'is-open': anyResource }">
        <header class="apicmob-gt-section__head">
          <span class="apicmob-gt-section__title">辅料替换</span>
          <span class="apicmob-gt-section__hint">可选。把配置中引用的某个辅料换成同一标识的其他版本，保留原权重；没有引用源辅料的配置会跳过。</span>
        </header>
        <div class="apicmob-gt-section__body">
          <div v-for="rule in editor.form.resources" :key="rule.channel" class="apicmob-gt-rule">
            <el-switch v-model="rule.enabled" @change="onResourceToggle(rule)" />
            <span class="apicmob-gt-rule__label">{{ rule.label }}</span>
            <template v-if="rule.enabled">
              <el-select v-model="rule.sourceId" size="small" filterable remote :remote-method="query => searchDirectory(rule, query)" :loading="editor.directoryLoading" placeholder="源辅料：搜索标识、版本或备注" style="width: 340px" @focus="searchDirectory(rule, '')" @change="onSourcePick(rule)">
                <el-option v-for="item in rule.sourceOptions" :key="item.id" :label="resourceLabel(item)" :value="String(item.id)">
                  <div class="apicmob-gt-option"><span>{{ item.resource }}</span><span class="apicmob-gt-option__sub">{{ versionLabel(item.resource_ver) }} · {{ item.description || '无备注' }}</span></div>
                </el-option>
              </el-select>
              <i class="el-icon-right apicmob-gt-rule__arrow"></i>
              <el-select v-model="rule.targetId" size="small" placeholder="目标版本" :disabled="!rule.source" no-data-text="没有同标识的其他可用版本" style="width: 300px" @change="onTargetPick(rule)">
                <el-option v-for="item in targetsOf(rule)" :key="item.id" :label="resourceLabel(item)" :value="String(item.id)">
                  <div class="apicmob-gt-option"><span>{{ versionLabel(item.resource_ver) }}</span><span class="apicmob-gt-option__sub">{{ item.description || '无备注' }}</span></div>
                </el-option>
              </el-select>
            </template>
          </div>
          <div v-if="editor.directoryError" class="apicmob-gt-error">{{ editor.directoryError }}</div>
        </div>
      </section>

      <section class="apicmob-gt-section" :class="{ 'is-open': editor.form.interfacesEnabled }">
        <header class="apicmob-gt-section__head">
          <el-switch v-model="editor.form.interfacesEnabled" />
          <span class="apicmob-gt-section__title">接口</span>
          <span class="apicmob-gt-section__hint">应用时为缺少这些接口的配置添加，已有的不重复添加。</span>
          <el-button v-if="editor.form.interfacesEnabled" size="mini" icon="el-icon-plus" @click="openPicker">选择接口</el-button>
        </header>
        <div v-if="editor.form.interfacesEnabled" class="apicmob-gt-section__body">
          <el-table v-if="editor.form.interfaces.length" :data="editor.form.interfaces" size="mini" border>
            <el-table-column label="分组" prop="domain_group" width="64" align="center" />
            <el-table-column label="接口标识" prop="api" min-width="150" show-overflow-tooltip />
            <el-table-column label="访问路径" prop="route" min-width="220" show-overflow-tooltip />
            <el-table-column label="备注" prop="name" min-width="160" show-overflow-tooltip />
            <el-table-column width="64" align="center">
              <template slot-scope="{ row }"><el-button type="text" size="mini" @click="removeInterface(row)">移除</el-button></template>
            </el-table-column>
          </el-table>
          <div v-else class="apicmob-gt-sub">尚未选择接口，点击右上角“选择接口”。</div>
        </div>
      </section>
    </div>
    <div class="apicmob-gt-drawer__foot">
      <span v-if="showErrors && editorError" class="apicmob-gt-error">{{ editorError }}</span>
      <el-button size="small" @click="closeEditor">取消</el-button>
      <el-button type="primary" size="small" :loading="editor.saving" @click="saveEditor">保存</el-button>
    </div>
  </el-drawer>

  <el-dialog :visible.sync="picker.visible" title="选择接口" width="900px" append-to-body :close-on-click-modal="false" custom-class="apicmob-gt-dialog">
    <div class="apicmob-gt-toolbar">
      <el-input v-model="picker.keyword" size="small" clearable prefix-icon="el-icon-search" placeholder="搜索接口标识、访问路径或备注" style="width: 320px" />
      <span class="apicmob-gt-sub">共 {{ picker.rows.length }} 个接口，已选 {{ pickerCount }} 个</span>
    </div>
    <el-table :data="pickerRows" height="420" size="small" border row-key="id" v-loading="picker.loading">
      <el-table-column width="48" align="center">
        <template slot="header" slot-scope="scope"><el-checkbox :value="pickerAll" :indeterminate="pickerSome" @change="togglePickerAll" /></template>
        <template slot-scope="{ row }"><el-checkbox :value="!!picker.selected[row.id]" @change="checked => togglePicker(row, checked)" /></template>
      </el-table-column>
      <el-table-column label="分组" prop="domain_group" width="64" align="center" />
      <el-table-column label="接口标识" prop="api" min-width="150" show-overflow-tooltip />
      <el-table-column label="访问路径" prop="route" min-width="220" show-overflow-tooltip />
      <el-table-column label="超时(毫秒)" prop="timeout" width="96" />
      <el-table-column label="备注" prop="name" min-width="160" show-overflow-tooltip />
    </el-table>
    <div v-if="picker.error" class="apicmob-gt-error">{{ picker.error }}</div>
    <span slot="footer">
      <el-button size="small" @click="picker.visible = false">取消</el-button>
      <el-button type="primary" size="small" @click="confirmPicker">确定（{{ pickerCount }}）</el-button>
    </span>
  </el-dialog>

  <el-dialog :visible="!!session && session.visible" :title="session ? '应用功能组：' + session.group.name : ''" width="1180px" top="4vh" append-to-body :close-on-click-modal="false" :close-on-press-escape="!running" :show-close="!running" :before-close="closeApply" custom-class="apicmob-gt-dialog apicmob-gt-apply">
    <template v-if="session">
      <div class="apicmob-gt-apply__summary">
        <el-tag v-for="item in summaryOf(session.group)" :key="item.key" size="small" :type="item.type" effect="plain" disable-transitions>{{ item.text }}</el-tag>
      </div>
      <el-steps :active="session.step" finish-status="success" simple class="apicmob-gt-steps">
        <el-step title="选择配置" icon="el-icon-s-grid" />
        <el-step title="预检（只读）" icon="el-icon-document-checked" />
        <el-step title="执行" icon="el-icon-video-play" />
      </el-steps>

      <div v-show="session.step === 0">
        <el-form inline size="small" class="apicmob-gt-scope" @submit.native.prevent>
          <el-form-item label="媒体">
            <el-select v-model="session.supplyId" filterable placeholder="选择媒体" :loading="session.suppliesLoading" style="width: 240px" @change="onSupplyChange">
              <el-option v-for="item in session.supplies" :key="item.id" :label="item.name || ('媒体 ' + item.id)" :value="String(item.id)" />
            </el-select>
          </el-form-item>
          <el-form-item label="应用">
            <el-select v-model="session.appIds" multiple collapse-tags filterable placeholder="选择应用，可多选" :disabled="!session.supplyId" :loading="session.appsLoading" style="width: 360px" @change="onAppsChange">
              <el-option v-for="item in session.apps" :key="item.id" :label="appLabel(item)" :value="String(item.id)" />
            </el-select>
            <el-button type="text" :disabled="!session.apps.length" @click="selectAllApps">全选应用</el-button>
          </el-form-item>
          <el-form-item>
            <el-input v-model="session.keyword" size="small" clearable prefix-icon="el-icon-search" placeholder="筛选配置名称、ID 或应用" style="width: 220px" />
          </el-form-item>
        </el-form>
        <el-alert v-if="session.configsError" type="error" :title="session.configsError" show-icon :closable="false" class="apicmob-gt-alert" />
        <el-table :data="visibleConfigs" height="400" size="small" border row-key="key" v-loading="session.configsLoading" element-loading-text="正在读取活跃配置…" :empty-text="session.appIds.length ? '没有活跃配置' : '选择媒体和应用后，这里列出活跃配置'">
          <el-table-column width="48" align="center">
            <template slot="header" slot-scope="scope"><el-checkbox :value="configsAll" :indeterminate="configsSome" :disabled="!visibleConfigs.length" @change="toggleAllConfigs" /></template>
            <template slot-scope="{ row }"><el-checkbox :value="!!session.selected[row.key]" @change="checked => toggleConfig(row, checked)" /></template>
          </el-table-column>
          <el-table-column label="应用" prop="appName" min-width="170" show-overflow-tooltip />
          <el-table-column label="配置" min-width="230">
            <template slot-scope="{ row }">
              <div class="apicmob-gt-name">{{ row.name || '未命名配置' }}</div>
              <div class="apicmob-gt-sub">ID {{ row.id }}</div>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="80" align="center">
            <template slot-scope="{ row }"><el-tag size="mini" :type="row.status === 'active' ? 'success' : 'info'">{{ row.status === 'active' ? '启用' : '暂停' }}</el-tag></template>
          </el-table-column>
          <el-table-column label="模组" min-width="200" show-overflow-tooltip>
            <template slot-scope="{ row }">{{ row.moduleName || (row.moduleId ? '模组 ' + row.moduleId : '未绑定') }}</template>
          </el-table-column>
        </el-table>
        <div class="apicmob-gt-note">只列出类型为“活跃”的配置，不含调试、离线和默认配置{{ excludedText }}。默认勾选启用中的配置。</div>
      </div>

      <div v-show="session.step >= 1">
        <div v-if="session.preview.loading" class="apicmob-gt-progress">
          <el-progress :percentage="percent(session.preview.done, session.preview.total)" :stroke-width="10" />
          <span>正在预检 {{ session.preview.done }} / {{ session.preview.total }}，只读取，不修改</span>
        </div>
        <el-alert v-if="session.preview.error" type="error" :title="session.preview.error" show-icon :closable="false" class="apicmob-gt-alert" />
        <el-alert v-if="session.step === 1 && !session.preview.loading && !session.preview.error" :type="previewStats.change ? 'warning' : 'info'" :title="previewTitle" show-icon :closable="false" class="apicmob-gt-alert" />
        <div v-if="session.step === 2" class="apicmob-gt-progress">
          <el-progress :percentage="percent(session.run.done, session.run.total)" :status="runProgressStatus" :stroke-width="10" />
          <span>{{ runText }}</span>
        </div>
        <el-alert v-if="session.run.error" type="error" :title="session.run.error" show-icon :closable="false" class="apicmob-gt-alert" />
        <el-table :data="previewRows" height="420" size="small" border row-key="key" :row-class-name="previewRowClass">
          <el-table-column type="expand" width="36">
            <template slot-scope="{ row }">
              <div class="apicmob-gt-detail">
                <div v-for="op in row.ops" :key="op.kind" class="apicmob-gt-detail__op">
                  <div class="apicmob-gt-detail__title">{{ op.label }}<el-tag size="mini" :type="opTag(op.status)">{{ opLabel(op.status) }}</el-tag><span class="apicmob-gt-sub">{{ op.message }}</span></div>
                  <table v-if="op.report && op.report.length" class="apicmob-gt-diff">
                    <thead><tr><th>字段</th><th>位置</th><th>当前值</th><th>目标值</th></tr></thead>
                    <tbody>
                      <template v-for="item in op.report">
                        <tr v-for="(change, index) in item.changes" :key="item.field.key + '#' + index">
                          <td>{{ item.field.names.join(' / ') }}</td>
                          <td>{{ change.rows.length ? '第 ' + change.rows.join('-') + ' 行' : '—' }}</td>
                          <td>{{ show(item.field, change.before) }}</td>
                          <td class="is-after">{{ show(item.field, change.after) }}<span v-if="change.enabled.length">（同时启用可选项：{{ change.enabled.join('、') }}）</span></td>
                        </tr>
                        <tr v-if="!item.changes.length" :key="item.field.key">
                          <td>{{ item.field.names.join(' / ') }}</td>
                          <td colspan="3" class="apicmob-gt-sub">{{ reportText(item) }}</td>
                        </tr>
                      </template>
                    </tbody>
                  </table>
                </div>
                <div v-if="row.result && row.result.details && row.result.details.length" class="apicmob-gt-detail__op">
                  <div class="apicmob-gt-detail__title">执行结果</div>
                  <div v-for="item in row.result.details" :key="'run-' + item.kind" class="apicmob-gt-op">
                    <el-tag size="mini" :type="runTag(item.status)">{{ runLabel(item.status) }}</el-tag>
                    <span>{{ item.label }}：{{ item.message }}</span>
                  </div>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="配置" min-width="220">
            <template slot-scope="{ row }">
              <div class="apicmob-gt-name">{{ row.config.name || '未命名配置' }}</div>
              <div class="apicmob-gt-sub">{{ row.config.appName }} · ID {{ row.config.id }}</div>
            </template>
          </el-table-column>
          <el-table-column v-for="column in opColumns" :key="column.kind" :label="column.label" min-width="170">
            <template slot-scope="{ row }">
              <div v-for="op in row.ops" v-if="op.kind === column.kind || (op.kind === 'read' && column.kind === opColumns[0].kind)" :key="op.kind" class="apicmob-gt-op">
                <el-tag size="mini" :type="opTag(op.status)">{{ opLabel(op.status) }}</el-tag>
                <span class="apicmob-gt-op__text" :title="op.message">{{ op.message }}</span>
              </div>
              <span v-if="!row.ops.length" class="apicmob-gt-sub">{{ session.preview.loading ? '读取中…' : '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column v-if="session.step === 2" label="执行结果" min-width="220">
            <template slot-scope="{ row }">
              <div v-if="row.result" class="apicmob-gt-op">
                <el-tag size="mini" :type="runTag(row.result.status)">{{ runLabel(row.result.status) }}</el-tag>
                <span class="apicmob-gt-op__text" :title="row.result.message">{{ row.result.message }}</span>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </template>
    <span slot="footer" class="apicmob-gt-footer">
      <template v-if="session">
        <span class="apicmob-gt-footer__info">{{ footerInfo }}</span>
        <template v-if="session.step === 0">
          <el-button size="small" @click="closeApply()">取消</el-button>
          <el-button type="primary" size="small" :disabled="!selectedCount || session.configsLoading" @click="startPreview">下一步：预检（{{ selectedCount }}）</el-button>
        </template>
        <template v-else-if="session.step === 1">
          <el-checkbox v-model="session.onlyChanges" :disabled="session.preview.loading">只看需修改</el-checkbox>
          <el-button size="small" :disabled="session.preview.loading" @click="session.step = 0">上一步</el-button>
          <el-button type="primary" size="small" :disabled="session.preview.loading || !previewStats.change" @click="startRun">开始执行（{{ previewStats.change }}）</el-button>
        </template>
        <template v-else>
          <el-button v-if="session.run.running" size="small" type="danger" plain :disabled="session.run.stopRequested" @click="session.run.stopRequested = true">{{ session.run.stopRequested ? '当前配置完成后停止…' : '停止' }}</el-button>
          <template v-else>
            <el-button size="small" @click="startPreview">重新预检</el-button>
            <el-button type="primary" size="small" @click="closeApply()">完成</el-button>
          </template>
        </template>
      </template>
    </span>
  </el-dialog>
</d2-container>`;

    function emptyEditor() {
        return {
            visible: false, saving: false, id: '', createdAt: 0, snapshot: '', attempted: false,
            form: {
                name: '', remark: '', moduleEnabled: false, templateId: '', templateName: '', fields: [],
                resources: CHANNELS.map((channel) => ({ channel: channel.key, label: channel.label, enabled: false,
                    sourceId: '', targetId: '', source: null, target: null, sourceOptions: [] })),
                interfacesEnabled: false, interfaces: []
            },
            templates: [], templatesLoading: false, templatesError: '', activeTemplateId: '',
            tree: [], expandedKeys: [], treeLoading: false, treeError: '', treeFilter: '', catalog: {},
            directory: [], directoryLoading: false, directoryError: ''
        };
    }

    const pickResource = (row) => row && ({ id: row.id, resource: row.resource, resource_ver: row.resource_ver,
        remark: row.remark ?? '', description: row.description ?? '', status: row.status });
    const pickInterface = (row) => ({ id: row.id, api: text(row.api), route: text(row.route), name: text(row.name),
        domain_group: text(row.domain_group), timeout: row.timeout ?? '' });

    function createSession(group) {
        return {
            visible: true, group, step: 0,
            supplies: [], suppliesLoading: false, supplyId: '',
            apps: [], appsLoading: false, appIds: [],
            configs: [], configsLoading: false, configsError: '', excluded: {}, selected: {}, keyword: '', generation: 0,
            preview: { loading: false, done: 0, total: 0, rows: [], error: '' }, onlyChanges: false,
            run: { running: false, stopRequested: false, done: 0, total: 0, finished: false, error: '' }
        };
    }

    function createGroupsPage(ctx) {
        return {
            name: PAGES[0].name,
            template: GROUPS_TEMPLATE,
            data() {
                return {
                    shared: ctx.state, editor: emptyEditor(),
                    picker: { visible: false, loading: false, error: '', keyword: '', rows: [], selected: {} },
                    treeProps: { label: 'name', children: 'children' }
                };
            },
            computed: {
                session() { return this.shared.session; },
                running() { return Boolean(this.session && this.session.run.running); },
                showErrors() { return this.editor.attempted; },
                anyResource() { return this.editor.form.resources.some((rule) => rule.enabled); },
                editorError() {
                    const form = this.editor.form;
                    if (!text(form.name)) return '请填写功能组名称';
                    if (!form.moduleEnabled && !this.anyResource && !form.interfacesEnabled) return '请至少开启一项：模组字段、辅料替换或接口';
                    if (form.moduleEnabled) {
                        if (!form.templateId) return '请选择模组模板';
                        if (!form.fields.length) return '请勾选要设置的模组字段';
                        if (form.fields.some((field) => this.fieldError(field))) return '有字段值不符合要求，请按提示修改';
                    }
                    const rule = form.resources.find((item) => item.enabled && (!item.source || !item.target));
                    if (rule) return `${rule.label}替换：请选择源辅料和目标版本`;
                    if (form.interfacesEnabled && !form.interfaces.length) return '请选择要添加的接口';
                    return '';
                },
                pickerRows() {
                    const keyword = text(this.picker.keyword).toLowerCase();
                    if (!keyword) return this.picker.rows;
                    return this.picker.rows.filter((row) => [row.api, row.route, row.name, row.domain_group]
                        .some((value) => String(value ?? '').toLowerCase().includes(keyword)));
                },
                pickerCount() { return Object.keys(this.picker.selected).length; },
                pickerAll() { return this.pickerRows.length > 0 && this.pickerRows.every((row) => this.picker.selected[row.id]); },
                pickerSome() { return !this.pickerAll && this.pickerRows.some((row) => this.picker.selected[row.id]); },
                visibleConfigs() {
                    const session = this.session;
                    if (!session) return [];
                    const keyword = text(session.keyword).toLowerCase();
                    if (!keyword) return session.configs;
                    return session.configs.filter((row) => [row.name, row.id, row.appName, row.moduleName]
                        .some((value) => String(value ?? '').toLowerCase().includes(keyword)));
                },
                selectedCount() { return this.session ? this.session.configs.filter((row) => this.session.selected[row.key]).length : 0; },
                configsAll() { return this.visibleConfigs.length > 0 && this.visibleConfigs.every((row) => this.session.selected[row.key]); },
                configsSome() { return !this.configsAll && this.visibleConfigs.some((row) => this.session.selected[row.key]); },
                excludedText() {
                    const excluded = this.session ? this.session.excluded : {};
                    const parts = Object.keys(excluded).map((label) => `${label} ${excluded[label]} 个`);
                    return parts.length ? `（本次已排除：${parts.join('、')}）` : '';
                },
                opColumns() {
                    const group = this.session ? this.session.group : null;
                    if (!group) return [];
                    const columns = [];
                    if (group.module) columns.push({ kind: 'module', label: '模组字段' });
                    group.resources.forEach((rule) => columns.push({ kind: rule.channel, label: channelLabel(rule.channel) }));
                    if (group.interfaces.length) columns.push({ kind: 'interfaces', label: '接口' });
                    return columns;
                },
                previewRows() {
                    const session = this.session;
                    if (!session) return [];
                    const rows = session.preview.rows;
                    if (session.step === 2) return rows.filter((row) => row.result);
                    return session.onlyChanges ? rows.filter((row) => actionable(row.ops)) : rows;
                },
                previewStats() {
                    const rows = this.session ? this.session.preview.rows : [];
                    const stats = { change: 0, same: 0, error: 0 };
                    rows.forEach((row) => {
                        if (actionable(row.ops)) stats.change++;
                        else if (row.ops.some((op) => op.status === 'error')) stats.error++;
                        else stats.same++;
                    });
                    return stats;
                },
                previewTitle() {
                    const stats = this.previewStats;
                    const parts = [`${stats.change} 个配置需要修改`, `${stats.same} 个无需修改或跳过`];
                    if (stats.error) parts.push(`${stats.error} 个无法处理`);
                    return parts.join('，') + '。展开行可查看每个字段的当前值和目标值。';
                },
                runCounts() {
                    const counts = { success: 0, failed: 0, partial: 0, same: 0, unrun: 0 };
                    (this.session ? this.session.preview.rows : []).forEach((row) => {
                        if (row.result && counts[row.result.status] !== undefined) counts[row.result.status]++;
                    });
                    return counts;
                },
                runText() {
                    const run = this.session.run;
                    const counts = this.runCounts;
                    const tail = [`成功 ${counts.success}`, counts.partial ? `部分完成 ${counts.partial}` : '', counts.failed ? `失败 ${counts.failed}` : '',
                        counts.same ? `无需修改 ${counts.same}` : '', counts.unrun ? `未执行 ${counts.unrun}` : ''].filter(Boolean).join('，');
                    return `${run.running ? '正在执行' : '执行结束'}：已处理 ${run.done} / ${run.total}；${tail}`;
                },
                runProgressStatus() {
                    const run = this.session.run;
                    if (run.running) return undefined;
                    const counts = this.runCounts;
                    return counts.failed || counts.unrun ? 'exception' : counts.partial ? 'warning' : 'success';
                },
                footerInfo() {
                    const session = this.session;
                    if (!session) return '';
                    if (session.step === 0) return `已选 ${this.selectedCount} / ${session.configs.length} 个活跃配置`;
                    if (session.step === 1) return session.preview.loading ? '' : `共预检 ${session.preview.rows.length} 个配置`;
                    return session.run.running ? '执行中请勿关闭页面；停止会在当前配置完成后生效' : '';
                }
            },
            watch: {
                'editor.treeFilter'(value) {
                    if (this.$refs.fieldTree) this.$refs.fieldTree.filter(value);
                }
            },
            methods: {
                summaryOf: summarizeGroup,
                versionLabel: versionText,
                formatTime(value) {
                    if (!value) return '—';
                    const date = new Date(value);
                    const pad = (number) => String(number).padStart(2, '0');
                    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
                },
                percent(done, total) { return total ? Math.min(100, Math.round((done / total) * 100)) : 0; },
                opTag(status) { return (OP_STATUS[status] || OP_STATUS.error).tag; },
                opLabel(status) { return (OP_STATUS[status] || OP_STATUS.error).label; },
                runTag(status) { return (RUN_STATUS[status] || RUN_STATUS.failed).tag; },
                runLabel(status) { return (RUN_STATUS[status] || RUN_STATUS.failed).label; },
                show: displayValue,
                reportText: describeReport,
                appLabel(app) { return [text(app.name) || `应用 ${app.id}`, text(app.bundle_id)].filter(Boolean).join(' · '); },
                resourceLabel(item) { return `${item.resource} · ${versionText(item.resource_ver)}${item.description ? ' · ' + item.description : ''}`; },
                previewRowClass({ row }) { return row.result && row.result.status === 'running' ? 'apicmob-gt-row--running' : ''; },

                persist(groups) {
                    try {
                        saveGroups(ctx.win.localStorage, groups);
                        this.shared.groups = groups;
                        return true;
                    } catch (error) {
                        this.$message.error('保存失败，请检查浏览器存储空间后重试');
                        return false;
                    }
                },
                duplicateGroup(group) {
                    const now = Date.now();
                    const copy = { ...clone(group), id: newGroupId(), name: `${group.name} 副本`.slice(0, 40), createdAt: now, updatedAt: now };
                    const groups = [...this.shared.groups];
                    groups.splice(groups.findIndex((item) => item.id === group.id) + 1, 0, copy);
                    if (this.persist(groups)) this.$message.success('已复制');
                },
                removeGroup(group) {
                    if (this.persist(this.shared.groups.filter((item) => item.id !== group.id))) this.$message.success('已删除');
                },

                // Editor
                async openEditor(group) {
                    const editor = emptyEditor();
                    editor.visible = true;
                    if (group) {
                        editor.id = group.id;
                        editor.createdAt = group.createdAt;
                        editor.form.name = group.name;
                        editor.form.remark = group.remark;
                        if (group.module) {
                            editor.form.moduleEnabled = true;
                            editor.form.templateId = id(group.module.templateId);
                            editor.form.templateName = group.module.templateName;
                            editor.form.fields = group.module.fields.map((field) => ({ ...field, options: [], mandatory: false,
                                min: undefined, max: undefined, description: '', preset: '', missing: false, ui: uiValueOf(field, field.value) }));
                        }
                        editor.form.resources.forEach((rule) => {
                            const saved = group.resources.find((item) => item.channel === rule.channel);
                            if (!saved) return;
                            Object.assign(rule, { enabled: true, source: pickResource(saved.source), target: pickResource(saved.target),
                                sourceId: id(saved.source.id), targetId: id(saved.target.id), sourceOptions: [pickResource(saved.source)] });
                        });
                        editor.form.interfacesEnabled = group.interfaces.length > 0;
                        editor.form.interfaces = group.interfaces.map(pickInterface);
                    }
                    editor.snapshot = JSON.stringify(this.formSnapshot(editor.form));
                    this.editor = editor;
                    if (editor.form.moduleEnabled) {
                        await this.loadTemplates();
                        await this.loadTree(editor.form.templateId, true);
                    }
                    if (this.anyResource) this.ensureDirectory();
                },
                formSnapshot(form) {
                    return [form.name, form.remark, form.moduleEnabled, form.templateId,
                        form.fields.map((field) => [field.key, serializeValue(field, field.ui).value]),
                        form.resources.map((rule) => [rule.enabled, rule.sourceId, rule.targetId]),
                        form.interfacesEnabled, form.interfaces.map((item) => id(item.id))];
                },
                async loadTemplates() {
                    const editor = this.editor;
                    editor.templatesLoading = true;
                    editor.templatesError = '';
                    try {
                        editor.templates = await ctx.loadTemplates();
                    } catch (error) {
                        editor.templatesError = '读取模板失败：' + error.message;
                    } finally {
                        editor.templatesLoading = false;
                    }
                },
                onModuleToggle(enabled) {
                    if (enabled && !this.editor.templates.length) this.loadTemplates();
                },
                async onTemplateChange(templateId) {
                    const form = this.editor.form;
                    if (form.fields.length) {
                        try {
                            await this.$confirm('切换模板会清空已勾选的字段，确定切换吗？', '切换模板', { type: 'warning' });
                        } catch {
                            form.templateId = id(this.editor.activeTemplateId);
                            return;
                        }
                    }
                    form.fields = [];
                    form.templateName = '';
                    await this.loadTree(templateId, false);
                },
                async loadTree(templateId, restore) {
                    const editor = this.editor;
                    const form = editor.form;
                    editor.activeTemplateId = templateId;
                    const template = editor.templates.find((item) => id(item.id) === id(templateId));
                    if (template) form.templateName = text(template.name);
                    editor.treeLoading = true;
                    editor.treeError = '';
                    editor.tree = [];
                    try {
                        const nodes = await ctx.loadTemplateFields(templateId);
                        if (editor !== this.editor || id(editor.activeTemplateId) !== id(templateId)) return;
                        const { tree, fields } = buildFieldTree(nodes);
                        editor.catalog = Object.fromEntries(fields);
                        editor.tree = tree;
                        editor.expandedKeys = tree.filter((node) => node.container).slice(0, 8).map((node) => node.key);
                        if (restore) {
                            form.fields = form.fields.map((field) => {
                                const meta = editor.catalog[field.key];
                                if (!meta || meta.type !== field.type) return { ...field, missing: true };
                                return { ...meta, missing: false, ui: field.ui };
                            });
                        }
                        this.$nextTick(() => {
                            if (this.$refs.fieldTree) this.$refs.fieldTree.setCheckedKeys(form.fields.filter((field) => !field.missing).map((field) => field.key), true);
                        });
                    } catch (error) {
                        if (editor === this.editor) editor.treeError = '读取模板字段失败：' + error.message;
                    } finally {
                        if (editor === this.editor) editor.treeLoading = false;
                    }
                },
                filterTreeNode(value, data) {
                    const keyword = text(value).toLowerCase();
                    return !keyword || `${data.name} ${data.export}`.toLowerCase().includes(keyword);
                },
                onTreeCheck() {
                    const tree = this.$refs.fieldTree;
                    if (!tree) return;
                    const checked = new Set(tree.getCheckedKeys(true));
                    const form = this.editor.form;
                    const kept = form.fields.filter((field) => field.missing || checked.has(field.key));
                    const known = new Set(kept.map((field) => field.key));
                    const added = [...checked].filter((key) => !known.has(key) && this.editor.catalog[key])
                        .map((key) => { const meta = this.editor.catalog[key]; return { ...meta, missing: false, ui: defaultUiValue(meta) }; });
                    form.fields = [...kept, ...added];
                },
                removeField(field) {
                    const form = this.editor.form;
                    form.fields = form.fields.filter((item) => item.key !== field.key);
                    if (this.$refs.fieldTree && !field.missing) this.$refs.fieldTree.setChecked(field.key, false, false);
                },
                fieldError(field) {
                    if (field.missing) return '模板中已没有这个字段，请移除';
                    return serializeValue(field, field.ui).error || '';
                },
                async ensureDirectory() {
                    const editor = this.editor;
                    if (editor.directory.length || editor.directoryLoading) return;
                    editor.directoryLoading = true;
                    editor.directoryError = '';
                    try {
                        editor.directory = await ctx.loadDirectory();
                    } catch (error) {
                        editor.directoryError = '读取辅料目录失败：' + error.message;
                    } finally {
                        editor.directoryLoading = false;
                    }
                },
                onResourceToggle(rule) {
                    if (rule.enabled) this.ensureDirectory().then(() => this.searchDirectory(rule, ''));
                },
                searchDirectory(rule, query) {
                    const keyword = text(query).toLowerCase();
                    const rows = this.editor.directory.filter((row) => row.status === 'active');
                    const matched = keyword ? rows.filter((row) => [row.resource, row.resource_ver, row.description, row.remark]
                        .some((value) => String(value ?? '').toLowerCase().includes(keyword))) : rows;
                    const options = [...(rule.source ? [rule.source] : []), ...matched.slice(0, 80)];
                    rule.sourceOptions = options.filter((row, index) => options.findIndex((item) => id(item.id) === id(row.id)) === index);
                },
                onSourcePick(rule) {
                    rule.source = pickResource(rule.sourceOptions.find((row) => id(row.id) === rule.sourceId));
                    rule.target = null;
                    rule.targetId = '';
                },
                targetsOf(rule) {
                    if (!rule.source) return [];
                    const list = ctx.core.matchingResources(this.editor.directory, rule.source).filter((row) => row.status === 'active');
                    if (rule.target && !list.some((row) => id(row.id) === id(rule.target.id))) list.unshift(rule.target);
                    return list;
                },
                onTargetPick(rule) {
                    rule.target = pickResource(this.targetsOf(rule).find((row) => id(row.id) === rule.targetId));
                },
                async openPicker() {
                    const picker = this.picker;
                    picker.visible = true;
                    picker.keyword = '';
                    picker.error = '';
                    picker.selected = Object.fromEntries(this.editor.form.interfaces.map((item) => [item.id, item]));
                    if (picker.rows.length) return;
                    picker.loading = true;
                    try {
                        picker.rows = await ctx.loadInterfaces();
                    } catch (error) {
                        picker.error = '读取接口列表失败：' + error.message;
                    } finally {
                        picker.loading = false;
                    }
                },
                togglePicker(row, checked) {
                    if (checked) this.$set(this.picker.selected, row.id, row);
                    else this.$delete(this.picker.selected, row.id);
                },
                togglePickerAll(checked) {
                    this.pickerRows.forEach((row) => this.togglePicker(row, checked));
                },
                confirmPicker() {
                    const selected = this.picker.selected;
                    const ordered = this.picker.rows.filter((row) => selected[row.id]);
                    const extra = Object.keys(selected).filter((key) => !ordered.some((row) => id(row.id) === key)).map((key) => selected[key]);
                    this.editor.form.interfaces = [...ordered, ...extra].map(pickInterface);
                    this.picker.visible = false;
                },
                removeInterface(row) {
                    this.editor.form.interfaces = this.editor.form.interfaces.filter((item) => id(item.id) !== id(row.id));
                },
                buildGroup() {
                    const editor = this.editor;
                    const form = editor.form;
                    const now = Date.now();
                    return normalizeGroup({
                        id: editor.id || newGroupId(), name: text(form.name), remark: text(form.remark),
                        module: form.moduleEnabled ? {
                            templateId: form.templateId, templateName: form.templateName,
                            fields: form.fields.map((field) => ({ path: field.path, names: field.names, type: field.type, inArray: field.inArray,
                                optional: field.optional, value: serializeValue(field, field.ui).value }))
                        } : null,
                        resources: form.resources.filter((rule) => rule.enabled)
                            .map((rule) => ({ channel: rule.channel, source: rule.source, target: rule.target })),
                        interfaces: form.interfacesEnabled ? form.interfaces : [],
                        createdAt: editor.createdAt || now, updatedAt: now
                    });
                },
                saveEditor() {
                    this.editor.attempted = true;
                    if (this.editorError) return;
                    const group = this.buildGroup();
                    const groups = [...this.shared.groups];
                    const index = groups.findIndex((item) => item.id === group.id);
                    if (index >= 0) groups.splice(index, 1, group);
                    else groups.unshift(group);
                    this.editor.saving = true;
                    const saved = this.persist(groups);
                    this.editor.saving = false;
                    if (!saved) return;
                    this.editor.visible = false;
                    this.$message.success(index >= 0 ? '功能组已保存' : '功能组已创建');
                },
                async beforeCloseEditor(done) {
                    if (JSON.stringify(this.formSnapshot(this.editor.form)) !== this.editor.snapshot) {
                        try {
                            await this.$confirm('修改还没有保存，确定放弃吗？', '放弃修改', { type: 'warning', confirmButtonText: '放弃', cancelButtonText: '继续编辑' });
                        } catch {
                            return;
                        }
                    }
                    done();
                },
                closeEditor() {
                    this.beforeCloseEditor(() => { this.editor.visible = false; });
                },

                // Apply
                async openApply(group) {
                    if (this.running) {
                        this.session.visible = true;
                        return;
                    }
                    this.shared.session = createSession(clone(group));
                    const session = this.shared.session;
                    session.suppliesLoading = true;
                    try {
                        session.supplies = await ctx.loadSupplies();
                    } catch (error) {
                        session.configsError = '读取媒体失败：' + error.message;
                    } finally {
                        session.suppliesLoading = false;
                    }
                },
                async onSupplyChange() {
                    const session = this.session;
                    session.apps = [];
                    session.appIds = [];
                    session.configs = [];
                    session.selected = {};
                    session.excluded = {};
                    session.configsError = '';
                    session.generation++;
                    if (!session.supplyId) return;
                    const supplyId = session.supplyId;
                    session.appsLoading = true;
                    try {
                        const apps = listOf(await ctx.request('sdk', '/sdk/supply/app/all', { params: { supply_id: supplyId } }));
                        if (session.supplyId === supplyId) session.apps = apps;
                    } catch (error) {
                        if (session.supplyId === supplyId) session.configsError = '读取应用失败：' + error.message;
                    } finally {
                        if (session.supplyId === supplyId) session.appsLoading = false;
                    }
                },
                onAppsChange() {
                    ctx.win.clearTimeout(this.appsTimer);
                    this.appsTimer = ctx.win.setTimeout(() => this.loadConfigs(), 350);
                },
                selectAllApps() {
                    this.session.appIds = this.session.apps.map((app) => String(app.id));
                    this.onAppsChange();
                },
                async loadConfigs() {
                    const session = this.session;
                    if (!session) return;
                    const generation = ++session.generation;
                    session.configsError = '';
                    const apps = session.apps.filter((app) => session.appIds.includes(String(app.id)));
                    if (!apps.length) {
                        session.configs = [];
                        session.selected = {};
                        session.excluded = {};
                        session.configsLoading = false;
                        return;
                    }
                    session.configsLoading = true;
                    try {
                        const lists = await mapLimit(apps, CONCURRENCY, async (app) => (await readAll(ctx.request, 'sdk', '/sdk/config/all',
                            { supply_app_id: id(app.id), keyword: '' })).map((raw) => normalizeConfig(raw, app)));
                        if (generation !== session.generation) return;
                        const excluded = {};
                        const configs = lists.flat().filter((config) => {
                            if (config.type === ACTIVE_CONFIG_TYPE) return true;
                            const label = CONFIG_TYPE_LABELS[config.type] || '其他';
                            excluded[label] = (excluded[label] || 0) + 1;
                            return false;
                        });
                        // A config keeps the choice made before the app list changed; new ones start checked when enabled.
                        const previous = session.selected;
                        session.configs = configs;
                        session.excluded = excluded;
                        session.selected = Object.fromEntries(configs.map((config) => [config.key,
                            config.key in previous ? Boolean(previous[config.key]) : config.status === 'active']));
                    } catch (error) {
                        if (generation === session.generation) session.configsError = '读取配置失败：' + error.message;
                    } finally {
                        if (generation === session.generation) session.configsLoading = false;
                    }
                },
                toggleConfig(row, checked) {
                    this.$set(this.session.selected, row.key, Boolean(checked));
                },
                toggleAllConfigs(checked) {
                    this.visibleConfigs.forEach((row) => this.toggleConfig(row, checked));
                },
                async startPreview() {
                    const session = this.session;
                    const configs = session.configs.filter((config) => session.selected[config.key]);
                    if (!configs.length) return;
                    session.step = 1;
                    session.onlyChanges = false;
                    session.run = { running: false, stopRequested: false, done: 0, total: 0, finished: false, error: '' };
                    session.preview = { loading: true, done: 0, total: configs.length, error: '',
                        rows: configs.map((config) => ({ key: config.key, config, ops: [], result: null })) };
                    const preview = session.preview;
                    ctx.resetAuth();
                    try {
                        if (session.group.module) await ctx.loadTemplates().catch(() => []);
                        await mapLimit(preview.rows, CONCURRENCY, async (row) => {
                            try {
                                row.ops = await planConfig(ctx, session.group, row.config);
                            } catch (error) {
                                if (error.auth) throw error;
                                row.ops = [{ kind: 'read', label: '读取', status: 'error', message: error.message }];
                            }
                            preview.done++;
                        }, () => ctx.authFailed());
                    } catch (error) {
                        preview.error = error.message;
                    } finally {
                        preview.loading = false;
                    }
                },
                async startRun() {
                    const session = this.session;
                    const rows = session.preview.rows.filter((row) => actionable(row.ops));
                    if (!rows.length || session.run.running) return;
                    const count = (kind) => rows.filter((row) => row.ops.some((op) => op.kind === kind && op.status === 'change')).length;
                    const parts = [];
                    if (session.group.module) parts.push(`模组字段 ${count('module')} 个`);
                    session.group.resources.forEach((rule) => parts.push(`${channelLabel(rule.channel)}替换 ${count(rule.channel)} 个`));
                    if (session.group.interfaces.length) parts.push(`新增接口 ${count('interfaces')} 个`);
                    try {
                        await this.$confirm(`将修改 ${rows.length} 个配置（${parts.join('，')}）。按顺序逐个执行，每项写入前重新读取、写入后回读核对；单个配置失败不影响后续配置，也不会自动重试。执行期间请勿关闭页面。`,
                            '确认执行', { type: 'warning', confirmButtonText: '开始执行', cancelButtonText: '取消' });
                    } catch {
                        return;
                    }
                    session.step = 2;
                    const run = session.run;
                    Object.assign(run, { running: true, stopRequested: false, done: 0, total: rows.length, finished: false, error: '' });
                    session.preview.rows.forEach((row) => { row.result = rows.includes(row) ? { status: 'waiting', message: '', details: [] } : null; });
                    ctx.resetAuth();
                    let catalog;
                    try {
                        if (session.group.resources.length) catalog = await ctx.core.allRows(ctx.sdk, '/sdk/resource/index');
                        for (const row of rows) {
                            if (run.stopRequested || ctx.authFailed()) {
                                row.result = { status: 'unrun', message: ctx.authFailed() ? '登录失效，未执行' : '已停止，未执行', details: [] };
                                continue;
                            }
                            row.result = { status: 'running', message: '', details: [] };
                            this.$nextTick(() => {
                                const current = ctx.win.document.querySelector('.apicmob-gt-apply .apicmob-gt-row--running');
                                if (current && current.scrollIntoView) current.scrollIntoView({ block: 'nearest' });
                            });
                            try {
                                row.result = await executeConfig(ctx, session.group, row.config, row.ops, catalog);
                            } catch (error) {
                                row.result = { status: 'failed', message: error.message, details: [] };
                            }
                            run.done++;
                        }
                    } catch (error) {
                        run.error = '执行前读取辅料目录失败：' + error.message;
                        rows.forEach((row) => { if (row.result && row.result.status === 'waiting') row.result = { status: 'unrun', message: '未执行', details: [] }; });
                    } finally {
                        run.running = false;
                        run.finished = true;
                    }
                    const counts = this.runCounts;
                    const type = counts.failed || counts.unrun ? 'warning' : 'success';
                    this.$notify({ type, title: '功能组执行结束', message: this.runText, duration: 8000 });
                },
                closeApply(done) {
                    if (this.running) return;
                    this.shared.session = null;
                    if (typeof done === 'function') done();
                }
            },
            beforeDestroy() {
                ctx.win.clearTimeout(this.appsTimer);
            }
        };
    }

    const NETWORK_TEMPLATE = `
<d2-container type="card" class="apicmob-gt">
  <template slot="header">
    <div class="apicmob-gt-head">
      <div>
        <div class="apicmob-gt-head__title">联盟应用与位置</div>
        <div class="apicmob-gt-head__desc">在 SDK 联盟下新建联盟应用和联盟位置；提交后自动回读列表核对结果。</div>
      </div>
    </div>
  </template>
  <div class="apicmob-gt-panel apicmob-gt-panel--form">
  <el-form inline size="small" class="apicmob-gt-scope" @submit.native.prevent>
    <el-form-item label="联盟">
      <el-select v-model="networkId" filterable placeholder="选择联盟" :loading="networksLoading" style="width: 240px" @change="onNetworkChange">
        <el-option v-for="item in networks" :key="item.id" :label="networkLabel(item)" :value="item.id" />
      </el-select>
    </el-form-item>
    <el-form-item label="联盟应用">
      <el-select v-model="appId" filterable clearable placeholder="选择联盟应用" :disabled="!networkId" :loading="appsLoading" style="width: 360px" @change="loadPlacements">
        <el-option v-for="item in apps" :key="item.id" :label="appLabel(item)" :value="item.id">
          <div class="apicmob-gt-option"><span>{{ item.name }}</span><span class="apicmob-gt-option__sub">{{ osText(item.os) }} · {{ item.bundle_id || '无包名' }}</span></div>
        </el-option>
      </el-select>
    </el-form-item>
    <el-form-item>
      <el-button icon="el-icon-plus" :disabled="!networkId" @click="openAppDialog">新建联盟应用</el-button>
    </el-form-item>
  </el-form>
  </div>
  <el-alert v-if="error" type="error" :title="error" show-icon class="apicmob-gt-alert" @close="error = ''" />
  <div v-if="appId" class="apicmob-gt-panel">
    <div class="apicmob-gt-block__head">
      <span class="apicmob-gt-block__title">联盟位置</span>
      <span class="apicmob-gt-sub">{{ currentApp ? appLabel(currentApp) : '' }} · 共 {{ placements.length }} 个</span>
      <el-button type="primary" size="small" icon="el-icon-plus" @click="openPlacementDialog">新建联盟位置</el-button>
    </div>
    <el-table :data="placements" size="small" border height="480" v-loading="placementsLoading" empty-text="该应用还没有联盟位置">
      <el-table-column label="状态" width="76" align="center">
        <template slot-scope="{ row }"><el-tag size="mini" :type="row.status === 'active' ? 'success' : 'info'">{{ row.status === 'active' ? '开启' : '暂停' }}</el-tag></template>
      </el-table-column>
      <el-table-column label="广告位ID" prop="placement_id" min-width="200" show-overflow-tooltip />
      <el-table-column label="名称" prop="name" min-width="180" show-overflow-tooltip />
      <el-table-column label="类型" min-width="120">
        <template slot-scope="{ row }">{{ row.placement_type_name || typeName(row.placement_type_id) }}</template>
      </el-table-column>
      <el-table-column label="尺寸" width="110">
        <template slot-scope="{ row }">{{ row.width || 0 }} × {{ row.height || 0 }}</template>
      </el-table-column>
      <el-table-column label="创建时间" width="170">
        <template slot-scope="{ row }">{{ formatTime(row.create_time) }}</template>
      </el-table-column>
    </el-table>
  </div>
  <div v-else-if="networkId" class="apicmob-gt-panel">
    <el-empty :image-size="88" description="选择联盟应用查看它的联盟位置，或新建联盟应用" />
  </div>

  <el-dialog title="新建联盟应用" :visible.sync="appDialog.visible" width="580px" append-to-body :close-on-click-modal="false" custom-class="apicmob-gt-dialog">
    <el-form label-width="120px" size="small" @submit.native.prevent>
      <el-form-item label="联盟">{{ network ? networkLabel(network) : '' }}</el-form-item>
      <el-form-item label="系统" required>
        <el-radio-group v-model="appDialog.form.os" @change="appDialog.form.supply_app_id = ''">
          <el-radio-button label="android">安卓</el-radio-button>
          <el-radio-button label="ios">苹果</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="关联流量应用" :required="linkRequired">
        <el-select v-model="appDialog.form.supply_app_id" filterable clearable :loading="supplyAppsLoading" placeholder="选择 SDK 流量应用，自动带入名称和包名" style="width: 100%" @change="onSupplyAppPick">
          <el-option v-for="item in supplyAppOptions" :key="item.id" :label="supplyAppLabel(item)" :value="item.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="名称" required><el-input v-model="appDialog.form.name" placeholder="联盟应用名称" /></el-form-item>
      <el-form-item label="包名" required><el-input v-model="appDialog.form.bundle_id" placeholder="例如 com.example.app" /></el-form-item>
      <el-form-item label="应用ID"><el-input v-model="appDialog.form.app_id" placeholder="联盟侧应用 ID，可选" /></el-form-item>
      <el-form-item label="应用密钥"><el-input v-model="appDialog.form.app_key" placeholder="可选" /></el-form-item>
    </el-form>
    <div v-if="appDialog.error" class="apicmob-gt-error">{{ appDialog.error }}</div>
    <span slot="footer">
      <el-button size="small" :disabled="appDialog.saving" @click="appDialog.visible = false">取消</el-button>
      <el-button type="primary" size="small" :loading="appDialog.saving" @click="createApp">创建</el-button>
    </span>
  </el-dialog>

  <el-dialog title="新建联盟位置" :visible="placementDialog.visible" width="1060px" append-to-body :close-on-click-modal="false" :show-close="!placementDialog.running" :before-close="closePlacementDialog" custom-class="apicmob-gt-dialog">
    <div class="apicmob-gt-toolbar">
      <span class="apicmob-gt-sub">联盟应用：{{ currentApp ? appLabel(currentApp) : '' }}。每行创建一个联盟位置，按顺序提交，全部提交后回读列表核对。</span>
    </div>
    <el-table :data="placementDialog.rows" size="small" border max-height="460" row-key="key">
      <el-table-column label="广告位ID" min-width="190">
        <template slot-scope="{ row }"><el-input v-model="row.placement_id" size="mini" placeholder="联盟侧广告位 ID" :disabled="row.locked || placementDialog.running" /></template>
      </el-table-column>
      <el-table-column label="名称" min-width="170">
        <template slot-scope="{ row }"><el-input v-model="row.name" size="mini" placeholder="名称" :disabled="row.locked || placementDialog.running" /></template>
      </el-table-column>
      <el-table-column label="类型" width="160">
        <template slot-scope="{ row }">
          <el-select v-model="row.placement_type_id" size="mini" filterable placeholder="类型" :loading="typesLoading" :disabled="row.locked || placementDialog.running">
            <el-option v-for="item in types" :key="item.id" :label="item.name" :value="item.id" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="尺寸（宽 × 高）" width="236">
        <template slot-scope="{ row }">
          <div class="apicmob-gt-size">
            <el-input-number v-model="row.width" size="mini" :min="0" :precision="0" controls-position="right" :disabled="row.locked || placementDialog.running" />
            <span>×</span>
            <el-input-number v-model="row.height" size="mini" :min="0" :precision="0" controls-position="right" :disabled="row.locked || placementDialog.running" />
          </div>
        </template>
      </el-table-column>
      <el-table-column label="结果" min-width="180">
        <template slot-scope="{ row }">
          <div v-if="row.status" class="apicmob-gt-op">
            <el-tag size="mini" :type="statusTag(row.status)">{{ statusLabel(row.status) }}</el-tag>
            <span class="apicmob-gt-op__text" :title="row.message">{{ row.message }}</span>
          </div>
          <span v-else-if="placementDialog.attempted && rowError(row)" class="apicmob-gt-error">{{ rowError(row) }}</span>
        </template>
      </el-table-column>
      <el-table-column width="52" align="center">
        <template slot-scope="{ row }"><el-button type="text" icon="el-icon-delete" title="删除这一行" :disabled="row.locked || placementDialog.running || placementDialog.rows.length === 1" @click="removePlacementRow(row)" /></template>
      </el-table-column>
    </el-table>
    <el-button type="text" icon="el-icon-plus" :disabled="placementDialog.running" @click="addPlacementRow">添加一行</el-button>
    <div v-if="placementDialog.error" class="apicmob-gt-error">{{ placementDialog.error }}</div>
    <span slot="footer">
      <el-button size="small" :disabled="placementDialog.running" @click="closePlacementDialog()">关闭</el-button>
      <el-button type="primary" size="small" :loading="placementDialog.running" :disabled="!pendingRows.length" @click="createPlacements">创建 {{ pendingRows.length }} 个</el-button>
    </span>
  </el-dialog>
</d2-container>`;

    const PLACEMENT_STATUS = Object.freeze({
        running: Object.freeze({ label: '提交中', tag: '' }),
        submitted: Object.freeze({ label: '已提交', tag: '' }),
        success: Object.freeze({ label: '已创建', tag: 'success' }),
        failed: Object.freeze({ label: '失败', tag: 'danger' }),
        unrun: Object.freeze({ label: '未提交', tag: 'info' })
    });

    function emptyNetworkApp() {
        return { os: 'android', supply_app_id: '', name: '', bundle_id: '', app_id: '', app_key: '' };
    }

    let placementRowSeed = 0;
    function newPlacementRow(previous) {
        placementRowSeed += 1;
        return { key: `row-${placementRowSeed}`, placement_id: '', name: '',
            placement_type_id: previous ? previous.placement_type_id : '', width: previous ? previous.width : 0,
            height: previous ? previous.height : 0, status: '', message: '', locked: false };
    }

    function createNetworkPage(ctx) {
        return {
            name: PAGES[1].name,
            template: NETWORK_TEMPLATE,
            data() {
                return {
                    networks: [], networksLoading: false, networkId: '',
                    apps: [], appsLoading: false, appId: '',
                    placements: [], placementsLoading: false,
                    types: [], typesLoading: false,
                    supplyApps: [], supplyAppsLoading: false,
                    error: '',
                    appDialog: { visible: false, saving: false, error: '', form: emptyNetworkApp() },
                    placementDialog: { visible: false, running: false, attempted: false, error: '', rows: [] }
                };
            },
            computed: {
                network() { return this.networks.find((item) => id(item.id) === id(this.networkId)) || null; },
                currentApp() { return this.apps.find((item) => id(item.id) === id(this.appId)) || null; },
                // The CMS marks the linked traffic app as required for its own DSP and ADX networks.
                linkRequired() { return ['appicdsp', 'appicadx'].includes(text(this.network && this.network.network).toLowerCase()); },
                supplyAppOptions() {
                    const os = this.appDialog.form.os;
                    return this.supplyApps.filter((item) => !os || !item.os || item.os === os);
                },
                pendingRows() { return this.placementDialog.rows.filter((row) => row.status !== 'success'); }
            },
            created() {
                this.loadNetworks();
            },
            methods: {
                osText(os) { return os === 'ios' ? '苹果' : os === 'android' ? '安卓' : text(os) || '未知系统'; },
                networkLabel(item) {
                    const name = text(item.name);
                    const code = text(item.network);
                    if (name && code && name !== code) return `${name}（${code}）`;
                    return name || code || `联盟 ${item.id}`;
                },
                appLabel(item) { return `${text(item.name) || '应用 ' + item.id} · ${this.osText(item.os)}`; },
                supplyAppLabel(item) { return [text(item.name) || `应用 ${item.id}`, this.osText(item.os), text(item.bundle_id)].filter(Boolean).join(' · '); },
                typeName(typeId) {
                    const type = this.types.find((item) => id(item.id) === id(typeId));
                    return type ? type.name : '—';
                },
                formatTime(value) {
                    if (!value) return '—';
                    const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
                    if (Number.isNaN(date.getTime())) return String(value);
                    const pad = (number) => String(number).padStart(2, '0');
                    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
                },
                statusTag(status) { return (PLACEMENT_STATUS[status] || PLACEMENT_STATUS.failed).tag; },
                statusLabel(status) { return (PLACEMENT_STATUS[status] || PLACEMENT_STATUS.failed).label; },
                async loadNetworks() {
                    this.networksLoading = true;
                    this.error = '';
                    try {
                        this.networks = listOf(await ctx.request('sdk', '/sdk/network/all'));
                        const preferred = this.networks.find((item) => text(item.network).toLowerCase() === 'appicdsp');
                        if (!this.networkId && preferred) {
                            this.networkId = preferred.id;
                            await this.onNetworkChange();
                        }
                    } catch (error) {
                        this.error = '读取联盟失败：' + error.message;
                    } finally {
                        this.networksLoading = false;
                    }
                },
                async onNetworkChange() {
                    this.appId = '';
                    this.apps = [];
                    this.placements = [];
                    this.types = [];
                    if (!id(this.networkId)) return;
                    await Promise.all([this.loadApps(), this.loadTypes()]);
                },
                async loadApps() {
                    const networkId = this.networkId;
                    this.appsLoading = true;
                    try {
                        const apps = listOf(await ctx.request('sdk', '/sdk/network/app/all', { params: { network_id: networkId } }));
                        if (id(networkId) === id(this.networkId)) this.apps = apps;
                    } catch (error) {
                        this.error = '读取联盟应用失败：' + error.message;
                    } finally {
                        this.appsLoading = false;
                    }
                },
                async loadTypes() {
                    const networkId = this.networkId;
                    this.typesLoading = true;
                    try {
                        const types = listOf(await ctx.request('sdk', '/sdk/network/placement/type/all', { params: { network_id: networkId } }));
                        if (id(networkId) === id(this.networkId)) this.types = types;
                    } catch (error) {
                        this.error = '读取广告位类型失败：' + error.message;
                    } finally {
                        this.typesLoading = false;
                    }
                },
                async loadPlacements() {
                    const appId = this.appId;
                    this.placements = [];
                    if (!id(appId)) return;
                    this.placementsLoading = true;
                    try {
                        const rows = await readAll(ctx.request, 'sdk', '/sdk/network/placement/index',
                            { network_id: this.networkId, network_app_id: appId, keyword: '' });
                        if (id(appId) === id(this.appId)) this.placements = rows;
                    } catch (error) {
                        if (id(appId) === id(this.appId)) this.error = '读取联盟位置失败：' + error.message;
                    } finally {
                        if (id(appId) === id(this.appId)) this.placementsLoading = false;
                    }
                },
                async openAppDialog() {
                    this.appDialog = { visible: true, saving: false, error: '', form: emptyNetworkApp() };
                    if (this.supplyApps.length || this.supplyAppsLoading) return;
                    this.supplyAppsLoading = true;
                    try {
                        this.supplyApps = listOf(await ctx.request('sdk', '/sdk/supply/app/all'));
                    } catch (error) {
                        this.appDialog.error = '读取流量应用失败：' + error.message;
                    } finally {
                        this.supplyAppsLoading = false;
                    }
                },
                onSupplyAppPick(value) {
                    const app = this.supplyApps.find((item) => id(item.id) === id(value));
                    if (!app) return;
                    const form = this.appDialog.form;
                    if (!text(form.name)) form.name = text(app.name);
                    if (!text(form.bundle_id)) form.bundle_id = text(app.bundle_id);
                },
                appFormError() {
                    const form = this.appDialog.form;
                    if (!form.os) return '请选择系统';
                    if (this.linkRequired && !id(form.supply_app_id)) return '这个联盟需要选择关联流量应用';
                    if (!text(form.name)) return '请填写名称';
                    if (!text(form.bundle_id)) return '请填写包名';
                    const linked = this.supplyApps.find((item) => id(item.id) === id(form.supply_app_id));
                    if (linked && text(linked.bundle_id) && text(linked.bundle_id) !== text(form.bundle_id)) return '包名与关联流量应用的包名不一致';
                    const duplicate = this.apps.find((item) => item.os === form.os && text(item.bundle_id) === text(form.bundle_id));
                    if (duplicate) return `该联盟下已有相同系统和包名的应用：${duplicate.name}`;
                    return '';
                },
                async createApp() {
                    const dialog = this.appDialog;
                    const form = dialog.form;
                    dialog.error = this.appFormError();
                    if (dialog.error) return;
                    dialog.saving = true;
                    try {
                        const before = new Set(this.apps.map((item) => id(item.id)));
                        await ctx.request('sdk', '/sdk/network/app/add', { data: {
                            network_id: this.networkId, publisher_app_id: '', name: text(form.name), os: form.os,
                            bundle_id: text(form.bundle_id), app_id: text(form.app_id), app_key: text(form.app_key),
                            supply_app_id: form.supply_app_id === '' ? '' : form.supply_app_id
                        } });
                        await this.loadApps();
                        const created = this.apps.find((item) => !before.has(id(item.id)) && item.os === form.os
                            && text(item.bundle_id) === text(form.bundle_id));
                        dialog.visible = false;
                        if (created) {
                            this.appId = created.id;
                            await this.loadPlacements();
                            this.$message.success('联盟应用已创建');
                        } else {
                            this.$message.warning('已提交创建，但未在联盟应用列表中找到，请刷新核对');
                        }
                    } catch (error) {
                        dialog.error = error.message;
                    } finally {
                        dialog.saving = false;
                    }
                },
                openPlacementDialog() {
                    this.placementDialog = { visible: true, running: false, attempted: false, error: '', rows: [newPlacementRow()] };
                    if (!this.types.length) this.loadTypes();
                },
                addPlacementRow() {
                    const rows = this.placementDialog.rows;
                    rows.push(newPlacementRow(rows[rows.length - 1]));
                },
                removePlacementRow(row) {
                    this.placementDialog.rows = this.placementDialog.rows.filter((item) => item !== row);
                },
                rowError(row) {
                    if (row.status === 'success') return '';
                    const placementId = text(row.placement_id);
                    if (!placementId) return '请填写广告位ID';
                    if (!text(row.name)) return '请填写名称';
                    if (!id(row.placement_type_id)) return '请选择类型';
                    if (this.placementDialog.rows.some((item) => item !== row && text(item.placement_id) === placementId)) return '广告位ID重复';
                    if (this.placements.some((item) => text(item.placement_id) === placementId)) return '该应用下已有这个广告位ID';
                    return '';
                },
                async createPlacements() {
                    const dialog = this.placementDialog;
                    dialog.attempted = true;
                    dialog.error = '';
                    const rows = dialog.rows.filter((row) => row.status !== 'success');
                    if (!rows.length) return;
                    if (rows.some((row) => this.rowError(row))) {
                        dialog.error = '请先按提示修正标红的行';
                        return;
                    }
                    dialog.running = true;
                    rows.forEach((row) => { row.status = ''; row.message = ''; });
                    ctx.resetAuth();
                    for (const row of rows) {
                        if (ctx.authFailed()) {
                            row.status = 'unrun';
                            row.message = '登录失效，未提交';
                            continue;
                        }
                        row.status = 'running';
                        try {
                            await ctx.request('sdk', '/sdk/network/placement/add', { data: {
                                placement_id: text(row.placement_id), network_id: this.networkId, network_app_id: this.appId,
                                name: text(row.name), type: '', placement_type_id: row.placement_type_id,
                                width: Number(row.width) || 0, height: Number(row.height) || 0
                            } });
                            row.status = 'submitted';
                            row.message = '已提交，等待核对';
                        } catch (error) {
                            row.status = 'failed';
                            row.message = error.message;
                        }
                    }
                    try {
                        await this.loadPlacements();
                        rows.filter((row) => row.status === 'submitted').forEach((row) => {
                            const found = this.placements.find((item) => text(item.placement_id) === text(row.placement_id));
                            row.status = found ? 'success' : 'failed';
                            row.message = found ? `已创建，ID ${found.id}` : '已提交，但回读未找到，请刷新核对';
                            row.locked = Boolean(found);
                        });
                    } catch (error) {
                        dialog.error = '回读联盟位置失败：' + error.message;
                    } finally {
                        dialog.running = false;
                    }
                    const created = rows.filter((row) => row.status === 'success').length;
                    if (created) this.$message.success(`已创建 ${created} 个联盟位置`);
                },
                closePlacementDialog(done) {
                    if (this.placementDialog.running) return;
                    this.placementDialog.visible = false;
                    if (typeof done === 'function') done();
                }
            }
        };
    }

    // ── App context and boot ──────────────────────────────────────────────

    function createApp(win, runtime, core, Vue) {
        let authFailed = false;
        const request = createRequest(win, runtime.getCmsVersion, () => { authFailed = true; });
        const state = Vue.observable({ groups: loadGroups(win.localStorage), session: null });
        const cache = new Map();
        function cached(key, loader, ttl = 5 * 60 * 1000) {
            const entry = cache.get(key);
            if (entry && (!entry.time || Date.now() - entry.time < ttl)) return entry.promise;
            const promise = loader().then((value) => {
                cache.set(key, { promise, time: Date.now(), value });
                return value;
            }, (error) => {
                cache.delete(key);
                throw error;
            });
            cache.set(key, { promise, time: 0 });
            return promise;
        }
        const ctx = {
            win, core, state, request,
            sdk: (path, options) => request('sdk', path, options),
            authFailed: () => authFailed,
            resetAuth: () => { authFailed = false; },
            templateName(templateId) {
                const entry = cache.get('templates');
                const template = entry && Array.isArray(entry.value) ? entry.value.find((item) => id(item.id) === id(templateId)) : null;
                return template && text(template.name) ? text(template.name) : `模板 ${id(templateId) || '未知'}`;
            },
            loadTemplates: () => cached('templates', async () => listOf(await request('cms', '/system/config_template/all'))),
            loadTemplateFields: (templateId) => cached(`fields:${templateId}`,
                async () => listOf(await request('cms', '/system/config_template/module/index', { params: { id: templateId } }))),
            loadDirectory: () => cached('directory', () => core.allRows(ctx.sdk, '/sdk/resource/index'), 60 * 1000),
            loadInterfaces: () => cached('interfaces', () => readAll(request, 'sdk', '/sdk/router/index', { keyword: '' }), 60 * 1000),
            loadSupplies: () => cached('supplies', async () => listOf(await request('sdk', '/sdk/supply/all')))
        };
        ctx.components = { groups: createGroupsPage(ctx), network: createNetworkPage(ctx) };
        win.addEventListener('storage', (event) => {
            if (event.key === STORAGE_KEY || event.key === null) state.groups = loadGroups(win.localStorage);
        });
        win.addEventListener('beforeunload', (event) => {
            if (!state.session || !state.session.run.running) return;
            event.preventDefault();
            event.returnValue = '';
        });
        return ctx;
    }

    function boot(win, runtime, core) {
        let app = null;
        const guarded = new WeakSet();
        const subscribed = new WeakSet();
        const attempts = new Map();
        const active = () => runtime.isEnabled();

        function tick() {
            const root = findRoot(win);
            const router = root && root.$router;
            const store = root && root.$store;
            if (!router || !store) return;
            if (!active()) {
                removeMenu(store);
                return;
            }
            if (!app) {
                const Vue = win.Vue || root.constructor;
                if (!Vue || typeof Vue.observable !== 'function') return;
                app = createApp(win, runtime, core, Vue);
            }
            ensureStyle(win.document);
            if (!guarded.has(router)) {
                guarded.add(router);
                installGuard(router, active, app.components);
                patchAddRoutes(router, active, app.components);
            }
            if (!subscribed.has(store) && typeof store.subscribe === 'function') {
                subscribed.add(store);
                // Re-add the entries as soon as the CMS rebuilds its menu or tab pool, without waiting for a tick.
                store.subscribe((mutation) => {
                    if (!active() || !mutation) return;
                    if (String(mutation.type).startsWith('d2admin/menu/')) ensureMenu(store);
                    else if (mutation.type === 'd2admin/page/init') ensurePool(store);
                });
            }
            ensureRoutes(router, app.components);
            ensureMenu(store);
            ensurePool(store);
            fixCurrentRoute(router, app.components, attempts);
        }

        runtime.watch(tick);
        tick();
    }

    return {
        STORAGE_KEY, ACTIVE_CONFIG_TYPE, PAGES, CHANNELS, MENU_MARK,
        createRequest, listOf, readAll, mapLimit,
        segmentOf, buildFieldTree, uiValueOf, defaultUiValue, serializeValue, displayValue,
        locateField, applyFieldChanges, toSaveShape,
        normalizeGroup, loadGroups, saveGroups, summarizeGroup,
        normalizeConfig, inspectBindings, inspectInterfaces, planConfig, executeConfig, actionable,
        findSdkMenu, ensureMenu, removeMenu, ensurePool, ensureRoutes, patchAddRoutes, installGuard, fixCurrentRoute,
        createApp, createGroupsPage, createNetworkPage, boot
    };
});
