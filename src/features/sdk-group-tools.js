(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) module.exports = factory();
})(function createSdkGroupTools() {
    'use strict';

    // Saved 功能组 live in this browser only, like the feature switches.
    const STORAGE_KEY = 'apicmob-sdk-feature-groups';
    const STORAGE_VERSION = 1;
    // An exported file carries its own format version so a newer file is refused instead of half-imported.
    const EXPORT_KIND = 'apicmob-feature-groups';
    const EXPORT_SCHEMA = 1;
    const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
    const MAX_IMPORT_GROUPS = 200;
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
        Object.freeze({ key: 'groups', name: 'apicmob-sdk-feature-groups', path: '/sdk/apicmob-feature-groups', title: '功能组', icon: 'el-icon-s-operation' })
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
        // emptyOk: an empty 200 is returned as { code: 200, empty: true } for the caller to verify by reading back.
        return async (service, path, { params, data, timeout = 20000, emptyOk = false } = {}) => {
            const base = service === 'cms' ? 'https://cmsapi.apicmob.com'
                : service === 'ssp' ? 'https://cms-ssp-api.apicmob.com'
                    : 'https://cms-sdk-api.apicmob.com';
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
            if (emptyOk) {
                let raw = '';
                try { raw = await response.text(); } catch { raw = ''; }
                if (!String(raw).trim()) return { code: 200, empty: true };
                try { body = JSON.parse(raw); } catch { throw new Error(`返回的不是有效 JSON：${path}`); }
            } else {
                try { body = await response.json(); } catch { throw new Error(`返回的不是有效 JSON：${path}`); }
            }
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
        function walk(list, path, names, inArray, underOptional) {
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
                    return { ...item, container: true,
                        children: walk(node.children, nextPath, nextNames, nested, underOptional || Boolean(node.optional)) };
                }
                if (!fields.has(key)) {
                    fields.set(key, {
                        key, path: nextPath, names: nextNames, type, inArray, underOptional,
                        optional: Boolean(node.optional), mandatory: Number(node.mandatory) === 1,
                        preset: node.preset == null ? '' : String(node.preset), options: presetOptions(node),
                        min: fieldLimit(node.min), max: fieldLimit(node.max), description: text(node.description)
                    });
                }
                return item;
            });
        }
        return { tree: walk(nodes, [], [], false, false), fields };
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

    // The module edit page fills every empty value from its template preset when it loads; a module created from a
    // template therefore saves its presets. The server rejects the raw empty tree (参数错误), so a rebuilt module
    // must be filled the same way before it is saved.
    function presetValue(field) {
        const preset = text(field && field.preset);
        if (!preset) return '';
        const parse = (value) => { const number = Number.parseFloat(value); return Number.isNaN(number) ? '' : String(number); };
        switch (field.type) {
        case 'single_select':
        case 'select': return preset.split(',')[0];
        case 'string':
        case 'text':
        case 'string_array': return preset;
        case 'number':
        case 'switch': return parse(preset);
        case 'range': {
            const parts = preset.split('-').map(parse);
            return parts.length === 2 && parts.every(Boolean) ? parts.join(',') : '';
        }
        case 'number_array': {
            const parts = preset.split(',').map(parse);
            return parts.every(Boolean) ? parts.join(',') : '';
        }
        default: return '';
        }
    }

    // Fills every empty leaf, as the page does when it loads a module (switched-off optional fields included).
    // Fields the 功能组 sets (`skip`, keyed by export path) keep the 功能组 value even when it is empty.
    function fillPresets(nodes, skip = new Set(), path = []) {
        let filled = 0;
        (Array.isArray(nodes) ? nodes : []).forEach((node) => {
            if (!node || !node.type) return;
            const nextPath = [...path, segmentOf(node)];
            if (node.type === 'object') {
                filled += fillPresets(node.children, skip, nextPath);
                return;
            }
            if (node.type === 'object_array') {
                (Array.isArray(node.children_object_array) ? node.children_object_array : [])
                    .forEach((row) => { filled += fillPresets(row, skip, nextPath); });
                return;
            }
            if (skip.has(nextPath.join('/'))) return;
            if (node.field_value != null && String(node.field_value) !== '') return;
            const value = presetValue(node);
            if (value === '') return;
            node.field_value = value;
            filled++;
        });
        return filled;
    }

    const groupFieldKeys = (module) => new Set((module && Array.isArray(module.fields) ? module.fields : [])
        .map((field) => field.path.join('/')));

    const emptyMandatory = (nodes, blocked = false, out = []) => {
        (Array.isArray(nodes) ? nodes : []).forEach((node) => {
            if (!node || !node.type) return;
            const disabled = blocked || (typeof node.status === 'string' && node.status !== '' && node.status !== 'active')
                || Number(node.optional_value) === 1;
            if (node.type === 'object') { emptyMandatory(node.children, disabled, out); return; }
            if (node.type === 'object_array') {
                (Array.isArray(node.children_object_array) ? node.children_object_array : [])
                    .forEach((row) => emptyMandatory(row, disabled, out));
                return;
            }
            if (disabled || Number(node.mandatory) !== 1) return;
            if (node.field_value == null || String(node.field_value) === '') out.push(text(node.name) || text(node.export));
        });
        return out;
    };

    // Values migrated from the old template must still satisfy the new template's options and limits; checking this
    // before the old module is unbound keeps an incompatible rebuild from destroying the working module.
    function migrationProblems(oldList, templateFields, group, blocked = false, path = [], out = []) {
        (Array.isArray(oldList) ? oldList : []).forEach((node) => {
            if (!node || !node.type) return;
            const nextPath = [...path, segmentOf(node)];
            const disabled = blocked || (typeof node.status === 'string' && node.status !== '' && node.status !== 'active')
                || Number(node.optional_value) === 1;
            if (node.type === 'object') { migrationProblems(node.children, templateFields, group, disabled, nextPath, out); return; }
            if (node.type === 'object_array') {
                (Array.isArray(node.children_object_array) ? node.children_object_array : [])
                    .forEach((row) => migrationProblems(row, templateFields, group, disabled, nextPath, out));
                return;
            }
            if (disabled) return;
            const key = nextPath.join('/');
            const meta = templateFields.get(key);
            if (!meta || meta.type !== node.type) return;
            if ((group.fields || []).some((field) => field.path.join('/') === key)) return;
            const value = node.field_value == null ? '' : String(node.field_value);
            if (value === '') return;
            const name = text(node.name) || text(node.export) || key;
            const options = meta.preset ? String(meta.preset).split(',') : [];
            if ((node.type === 'select' || node.type === 'single_select') && options.length) {
                const bad = value.split(',').filter((item) => item !== '' && !options.includes(item));
                if (bad.length) out.push(`${name} 的「${bad.join('、')}」不在新模板选项中`);
                return;
            }
            if (['number', 'switch', 'number_array', 'range'].includes(node.type)) {
                if (node.type === 'switch' && !['0', '1'].includes(value)) { out.push(`${name} 不是有效的开关值`); return; }
                const parts = (node.type === 'range' || node.type === 'number_array') ? value.split(',') : [value];
                if (parts.some((part) => part !== '' && !Number.isFinite(Number(part)))) { out.push(`${name} 不是有效数字`); return; }
                if (meta.min !== undefined && parts.some((part) => part !== '' && Number(part) < meta.min)) {
                    out.push(`${name} 小于新模板下限 ${meta.min}`);
                }
                if (meta.max !== undefined && parts.some((part) => part !== '' && Number(part) > meta.max)) {
                    out.push(`${name} 大于新模板上限 ${meta.max}`);
                }
            }
        });
        return out;
    }

    // A rebuilt module starts empty. A mandatory field that gets no 功能组 value, no migrated value and no preset
    // would be saved empty and rejected — after the old module is already gone — so it is caught before unbinding.
    // Values migrate by export path or, failing that, by name path, as migrateValues matches them.
    function rebuildGaps(oldList, templateFields, group) {
        const byExport = new Map();
        const byName = new Map();
        (function walk(nodes, exportPath, namePath) {
            (Array.isArray(nodes) ? nodes : []).forEach((node) => {
                if (!node || !node.type) return;
                const nextExport = [...exportPath, segmentOf(node)];
                const nextName = [...namePath, text(node.name)];
                if (node.type === 'object') { walk(node.children, nextExport, nextName); return; }
                if (node.type === 'object_array') return;
                if (node.field_value == null || String(node.field_value) === '') return;
                byExport.set(nextExport.join('/'), String(node.type));
                byName.set(nextName.join('/'), String(node.type));
            });
        })(oldList, [], []);
        const groupKeys = groupFieldKeys(group);
        const gaps = [];
        templateFields.forEach((meta, key) => {
            if (!meta.mandatory || meta.optional || meta.underOptional || meta.inArray || groupKeys.has(key)) return;
            if (byExport.get(key) === meta.type || byName.get(meta.names.join('/')) === meta.type) return;
            if (presetValue(meta) !== '') return;
            gaps.push(meta.names.join(' / '));
        });
        return gaps;
    }

    // The same shape the module edit page sends to module_config/update: objects keep `children`,
    // object_arrays keep only their rows, and neither keeps its row template. Leaf values are raw server strings,
    // which already use the editor's wire representation, so they are sent byte for byte.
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

    // A 辅料 rule stores the resource key (标识 + 附加信息) and the version to add when the config lacks it.
    // Older groups stored a source → target replacement; their resource key is read from the source.
    function normalizeResourceRule(raw) {
        if (!raw || !CHANNELS.some(({ key }) => key === raw.channel)) return null;
        const source = raw.source && typeof raw.source === 'object' ? raw.source : null;
        const target = raw.target && typeof raw.target === 'object' ? raw.target : null;
        const resource = text(raw.resource || (source && source.resource));
        const remark = raw.remark != null ? String(raw.remark) : source && source.remark != null ? String(source.remark) : '';
        const targetId = id(raw.targetId || (target && target.id));
        if (!resource || !targetId) return null;
        return { channel: raw.channel, resource, remark, targetId, target: target ? { ...target } : null };
    }

    function normalizeNetworkConfig(raw) {
        if (!raw || typeof raw !== 'object' || !id(raw.networkId)) return null;
        const placements = (Array.isArray(raw.placements) ? raw.placements : [])
            .filter((item) => item && text(item.nameTemplate) && text(item.placementIdTemplate))
            .map((item) => ({
                key: text(item.key) || newGroupId(),
                nameTemplate: text(item.nameTemplate),
                namePrefix: item.namePrefix !== false,
                placementIdTemplate: text(item.placementIdTemplate),
                placementIdPrefix: Boolean(item.placementIdPrefix),
                separator: text(item.separator) || '-',
                typeId: id(item.typeId),
                typeName: text(item.typeName),
                typeCode: text(item.typeCode),
                width: Number(item.width) || 0,
                height: Number(item.height) || 0
            }));
        return { networkId: id(raw.networkId), networkName: text(raw.networkName), placements };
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
        const resources = (Array.isArray(raw.resources) ? raw.resources : []).map(normalizeResourceRule).filter(Boolean);
        const interfaces = (Array.isArray(raw.interfaces) ? raw.interfaces : []).filter((item) => item && id(item.id))
            .map((item) => ({ id: item.id, api: text(item.api), route: text(item.route), name: text(item.name),
                domain_group: text(item.domain_group), timeout: item.timeout ?? '' }));
        return {
            id: text(raw.id), name: text(raw.name), remark: text(raw.remark),
            module: module && module.fields.length ? module : null, resources, interfaces,
            networkConfig: normalizeNetworkConfig(raw.networkConfig),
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
            text: `${channelLabel(rule.channel)}：${rule.resource}${rule.remark ? `（${rule.remark}）` : ''} · ${versionText(rule.target && rule.target.resource_ver)}`
        }));
        if (group.interfaces.length) items.push({ key: 'interfaces', type: 'warning', text: `接口 ${group.interfaces.length} 个` });
        if (group.networkConfig) {
            items.push({ key: 'network', type: '',
                text: `集成位置 ${group.networkConfig.placements.length} 个模板（${group.networkConfig.networkName || group.networkConfig.networkId}）` });
        }
        return items;
    }

    // What 关闭功能 does with a 功能组: only its 辅料 and 集成位置 have an "off" state.
    function summarizeClose(group, closeAllPlacements = false) {
        const items = group.resources.map((rule) => ({
            key: rule.channel, type: 'danger',
            text: `移除${channelLabel(rule.channel)}：${rule.resource}${rule.remark ? `（${rule.remark}）` : ''} · 所有版本`
        }));
        if (group.networkConfig) {
            const network = group.networkConfig.networkName || group.networkConfig.networkId;
            items.push({ key: 'network', type: 'danger', text: closeAllPlacements
                ? `关闭所选应用中「${network}」的所有联盟位置，保留其他联盟仍在使用的集成`
                : `关闭集成位置 ${group.networkConfig.placements.length} 个及其联盟位置（${network}）` });
        }
        return items;
    }

    // ── 功能组 export / import ────────────────────────────────────────────
    // A group only makes sense against the definitions of one CMS account: template ids, 辅料 version
    // ids, router api ids, network ids and placement type ids are all account-scoped. An exported file
    // therefore carries the business keys that do travel (template name, 辅料 标识 + 附加信息 + version,
    // api + route, network name, type code) and import resolves them against the current account.
    // Foreign ids are never trusted: id 12 means one template in the exporting account and may mean a
    // different one here.

    const safeFileName = (value) => String(value || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
    const stampText = (value) => String(value || '').replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');

    function groupFileName(label, stamp) {
        const time = stampText(stamp);
        return `功能组-${safeFileName(label) || '未命名'}${time ? '-' + time : ''}.json`;
    }

    function buildExportDoc(groups, meta = {}) {
        const now = Number(meta.now);
        return {
            kind: EXPORT_KIND,
            schema: EXPORT_SCHEMA,
            exportedAt: new Date(Number.isFinite(now) && now > 0 ? now : Date.now()).toISOString(),
            source: { host: text(meta.host), cmsVersion: text(meta.cmsVersion) },
            groups: (Array.isArray(groups) ? groups : []).map(normalizeGroup).filter(Boolean)
        };
    }

    // Accepts the export envelope, the raw storage document, a bare list or a single group, so a file
    // written by an older script keeps working. Only the outer shape is checked here: entries are
    // validated field by field during resolution, because normalizeGroup would silently drop the very
    // dependencies the user needs to see and map.
    function parseImportDoc(input) {
        const fail = (error) => ({ error, groups: [], meta: null, skipped: [] });
        let doc = input;
        if (typeof input === 'string') {
            try {
                doc = JSON.parse(input);
            } catch {
                return fail('文件不是有效的 JSON');
            }
        }
        if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
            const kind = doc.kind == null ? '' : String(doc.kind);
            if (kind && kind !== EXPORT_KIND) return fail(`这不是功能组导出文件（${kind}）`);
            const schema = doc.schema == null ? 0 : Number(doc.schema);
            if (Number.isFinite(schema) && schema > EXPORT_SCHEMA) {
                return fail(`文件由更新版本的脚本导出（格式 ${schema}），请升级脚本后再导入`);
            }
        }
        let list = null;
        let meta = null;
        if (Array.isArray(doc)) list = doc;
        else if (doc && typeof doc === 'object' && Array.isArray(doc.groups)) {
            list = doc.groups;
            meta = { kind: doc.kind == null ? '' : String(doc.kind), schema: Number(doc.schema) || 0,
                exportedAt: text(doc.exportedAt),
                source: doc.source && typeof doc.source === 'object'
                    ? { host: text(doc.source.host), cmsVersion: text(doc.source.cmsVersion) } : null };
        } else if (doc && typeof doc === 'object' && text(doc.name)) list = [doc];
        else if (doc && typeof doc === 'object' && doc.savedAt != null && doc.configId != null) {
            return fail('这是模组备份文件，不是功能组导出文件');
        } else return fail('文件不是功能组导出格式');
        if (list.length > MAX_IMPORT_GROUPS) return fail(`一次最多导入 ${MAX_IMPORT_GROUPS} 个功能组`);
        const groups = [];
        const skipped = [];
        list.forEach((item, index) => {
            if (!item || typeof item !== 'object' || Array.isArray(item) || !text(item.name)) {
                skipped.push({ index, reason: '缺少功能组名称' });
                return;
            }
            groups.push(item);
        });
        if (!groups.length) return { ...fail('文件里没有可导入的功能组'), skipped };
        return { error: '', groups, meta, skipped };
    }

    const depOptions = (rows, labelOf) => (Array.isArray(rows) ? rows : [])
        .filter((row) => row && id(row.id))
        .map((row) => ({ value: id(row.id), label: labelOf(row), row }));

    const resourceOptionLabel = (row) =>
        `${text(row.resource)} · ${String(row.remark == null ? '' : row.remark) || '无附加信息'} · ${versionText(row.resource_ver)}`;

    // The editor stores the placement type as the first of these values; import matches it the same way.
    function typeCodeOf(row) {
        if (!row) return '';
        for (const key of ['type', 'value', 'placement_type_type', 'name']) {
            const value = text(row[key]);
            if (value) return value;
        }
        return '';
    }

    // Shared by the first inspection and by a network change in the import dialog: a placement type only
    // exists inside one network, so its candidates are rebuilt whenever the network choice changes.
    function buildPlacementTypeDeps(networkConfig, typeRows, blockedNote = '') {
        const placements = networkConfig && Array.isArray(networkConfig.placements) ? networkConfig.placements : [];
        const rows = Array.isArray(typeRows) ? typeRows : [];
        const options = depOptions(rows, (row) => text(row.name) || typeCodeOf(row) || `类型 ${id(row.id)}`);
        return placements.map((item, index) => {
            const tpl = item && typeof item === 'object' ? item : {};
            const wanted = { id: id(tpl.typeId), name: text(tpl.typeName), code: text(tpl.typeCode) };
            let matched = null;
            let note = blockedNote;
            if (!blockedNote) {
                const code = wanted.code.toLowerCase();
                const label = wanted.name.toLowerCase();
                if (code) matched = rows.find((row) => typeValues(row).includes(code)) || null;
                if (!matched && label) matched = rows.find((row) => typeValues(row).includes(label)) || null;
                if (!matched) note = code || label ? `联盟里没有「${wanted.name || wanted.code}」类型` : '文件里没有类型信息，请手动选择';
            }
            return { kind: 'placementType', slot: String(index),
                label: `广告位类型 ${wanted.name || wanted.code || ''}`.trim(),
                wanted, options, choice: matched ? id(matched.id) : '', note, editing: false };
        });
    }

    // Resolves every reference a group declares against the current account's directories. Each
    // dependency keeps the full local candidate list so the dialog can offer a manual replacement
    // instead of only reporting the miss.
    function inspectImportGroups(groups, dirs) {
        const sources = dirs && typeof dirs === 'object' ? dirs : {};
        const templates = Array.isArray(sources.templates) ? sources.templates : [];
        const resources = (Array.isArray(sources.resources) ? sources.resources : [])
            .filter((row) => row && row.status === 'active');
        const interfaces = Array.isArray(sources.interfaces) ? sources.interfaces : [];
        const networks = Array.isArray(sources.networks) ? sources.networks : [];
        const types = sources.types && typeof sources.types === 'object' ? sources.types : {};

        const templateOptions = depOptions(templates, (row) => text(row.name) || `模板 ${id(row.id)}`);
        const resourceOptions = depOptions(resources, resourceOptionLabel);
        const interfaceOptions = depOptions(interfaces,
            (row) => [text(row.api), text(row.route), text(row.name)].filter(Boolean).join(' · '));
        const networkOptions = depOptions(networks, networkLabelOf);

        return (Array.isArray(groups) ? groups : []).map((raw) => {
            const source = raw && typeof raw === 'object' ? raw : {};
            const name = text(source.name);
            const module = importModuleFields(source);
            const deps = [];
            const issues = [];

            if (source.module && Array.isArray(source.module.fields) && source.module.fields.length) {
                const wanted = { id: id(source.module.templateId), name: text(source.module.templateName) };
                let matched = null;
                if (wanted.name) {
                    const same = templates.filter((row) => text(row.name) === wanted.name);
                    if (same.length === 1) matched = same[0];
                    else if (same.length > 1) matched = same.find((row) => id(row.id) === wanted.id) || null;
                }
                deps.push({ kind: 'template', slot: '', label: '模组模板', wanted, options: templateOptions,
                    choice: matched ? id(matched.id) : '', editing: false,
                    note: matched ? '' : (wanted.name ? `本账号没有同名模板「${wanted.name}」` : '文件里没有模板名称，请手动选择') });
            }

            const rules = Array.isArray(source.resources) ? source.resources : [];
            rules.forEach((item, index) => {
                const rule = item && typeof item === 'object' ? item : {};
                const channel = text(rule.channel);
                const validChannel = CHANNELS.some((entry) => entry.key === channel);
                const wanted = { channel, resource: text(rule.resource),
                    remark: rule.remark == null ? '' : String(rule.remark),
                    version: text(rule.target && rule.target.resource_ver) };
                let matched = null;
                let note = '';
                if (!validChannel) note = '无法识别的辅料渠道';
                else if (!wanted.resource) note = '文件里没有资源标识';
                else {
                    const key = `${wanted.resource}\u0000${wanted.remark}`;
                    const same = resources.filter((row) => resourceKeyOf(row) === key);
                    matched = same.find((row) => text(row.resource_ver) === wanted.version) || null;
                    if (!matched) {
                        note = same.length
                            ? `本账号没有版本「${versionText(wanted.version)}」，请选择目标版本`
                            : `本账号没有「${wanted.resource} · ${wanted.remark || '无附加信息'}」的启用辅料`;
                    }
                }
                deps.push({ kind: 'resource', slot: String(index),
                    label: validChannel ? channelLabel(channel) : '辅料', wanted,
                    options: validChannel ? resourceOptions : [], choice: matched ? id(matched.id) : '', note, editing: false });
            });

            const items = Array.isArray(source.interfaces) ? source.interfaces : [];
            items.forEach((item, index) => {
                const wanted = { api: text(item && item.api), route: text(item && item.route), name: text(item && item.name) };
                let matched = null;
                let note = '';
                if (!wanted.api && !wanted.route) note = '文件里没有接口标识';
                else {
                    const same = interfaces.filter((row) => text(row.api) === wanted.api && text(row.route) === wanted.route);
                    if (same.length === 1) matched = same[0];
                    else if (same.length > 1) {
                        const exact = same.filter((row) => text(row.domain_group) === text(item && item.domain_group));
                        matched = exact.length === 1 ? exact[0] : null;
                        if (!matched) note = `本账号有 ${same.length} 个相同接口，请选择`;
                    } else note = `本账号没有「${wanted.api}${wanted.route ? ' · ' + wanted.route : ''}」接口`;
                }
                deps.push({ kind: 'interface', slot: String(index), label: `接口 ${wanted.api}`.trim(), wanted,
                    options: interfaceOptions, choice: matched ? id(matched.id) : '', note, editing: false });
            });

            const networkConfig = source.networkConfig && typeof source.networkConfig === 'object' ? source.networkConfig : null;
            let networkChoice = '';
            if (networkConfig) {
                const wanted = { id: id(networkConfig.networkId), name: text(networkConfig.networkName) };
                let matched = null;
                let note = '';
                if (wanted.name) {
                    matched = networks.find((row) => networkLabelOf(row) === wanted.name)
                        || networks.find((row) => text(row.name) === wanted.name)
                        || networks.find((row) => text(row.network) === wanted.name)
                        || null;
                    if (!matched) note = `本账号没有联盟「${wanted.name}」`;
                } else if (networks.length === 1) matched = networks[0];
                else note = '文件里没有联盟名称，请手动选择';
                networkChoice = matched ? id(matched.id) : '';
                deps.push({ kind: 'network', slot: '', label: '联盟', wanted, options: networkOptions,
                    choice: networkChoice, note, editing: false });
                const typeRows = networkChoice && Array.isArray(types[networkChoice]) ? types[networkChoice] : [];
                deps.push(...buildPlacementTypeDeps(networkConfig, typeRows, networkChoice ? '' : '请先选择联盟'));
            }

            const hasContent = Boolean(module) || rules.length > 0 || items.length > 0
                || Boolean(networkConfig && Array.isArray(networkConfig.placements) && networkConfig.placements.length);
            return { source, name, remark: text(source.remark), module, deps, issues, hasContent };
        });
    }

    // The field list a group declares, normalized the same way normalizeGroup does it, but without
    // requiring a template id: a file whose template could not be resolved must still keep its fields
    // so the dialog can rebuild the module once the user picks a template.
    function importModuleFields(raw) {
        const module = raw && raw.module;
        if (!module || !Array.isArray(module.fields)) return null;
        const fields = module.fields
            .filter((field) => field && Array.isArray(field.path) && field.path.length && field.type)
            .map((field) => ({
                key: field.path.join('/'), path: field.path.map(String),
                names: Array.isArray(field.names) ? field.names.map(String) : field.path.map(String),
                type: String(field.type), inArray: Boolean(field.inArray), optional: Boolean(field.optional),
                value: field.value == null ? '' : String(field.value)
            }));
        if (!fields.length) return null;
        return { templateId: id(module.templateId), templateName: text(module.templateName),
            fields, fieldIssues: [], unverified: true };
    }

    // The exporting account may have edited the template since. A field the local template no longer
    // has (or whose type changed) would block every apply, so it is removed up front and reported.
    // Re-derives from the source when a previous pass dropped the module (unresolved template, or every
    // field drifted), so picking a different template in the dialog restores the fields.
    function checkImportModuleFields(inspections, fieldTrees) {
        const trees = fieldTrees && typeof fieldTrees === 'object' ? fieldTrees : {};
        return (Array.isArray(inspections) ? inspections : []).map((row) => {
            // Module issues from an earlier pass are dropped so a re-check after picking a template
            // does not keep the stale warning; other issues stay.
            const next = { ...row, deps: row.deps.map((dep) => ({ ...dep })),
                issues: (row.issues || []).filter((issue) => !String(issue).startsWith('模组：')) };
            const module = importModuleFields(next.source) || next.module;
            if (!module) return next;
            const templateDep = next.deps.find((dep) => dep.kind === 'template');
            const templateId = templateDep ? text(templateDep.choice) : '';
            if (!templateId) {
                next.module = null;
                next.issues.push('模组：未选择模组模板，导入后不含模组字段');
                return next;
            }
            const nodes = trees[templateId];
            if (!Array.isArray(nodes)) {
                next.module = { ...module, unverified: true };
                next.issues.push('模组：未能读取模板字段，导入后请在编辑器里核对模组字段');
                return next;
            }
            const known = buildFieldTree(nodes).fields;
            const kept = [];
            const fieldIssues = [];
            module.fields.forEach((field) => {
                const meta = known.get(field.path.join('/'));
                const label = field.names.join(' / ');
                if (!meta) fieldIssues.push(`字段「${label}」在新模板中不存在，导入后移除`);
                else if (String(meta.type) !== String(field.type)) {
                    fieldIssues.push(`字段「${label}」类型已变为 ${meta.type}，导入后移除`);
                } else kept.push(field);
            });
            const option = templateDep.options.find((item) => item.value === templateId);
            next.module = {
                templateId, fields: kept, fieldIssues, unverified: false,
                templateName: option ? text(option.row.name) : module.templateName
            };
            if (next.module.fields.length) return next;
            next.module = null;
            next.issues.push('模组：全部字段在新模板中不可用，导入后不含模组字段');
            return next;
        });
    }

    // Import always creates new groups; an exported id is never reused, so importing the same file
    // twice (or two people sharing one file) never overwrites anything.
    function uniqueImportName(name, taken) {
        const base = (text(name) || '导入的功能组').slice(0, 32);
        if (!taken.has(base)) return base;
        for (let count = 1; count < 1000; count++) {
            const suffix = count === 1 ? '（导入）' : `（导入 ${count}）`;
            const candidate = (base.slice(0, Math.max(1, 40 - suffix.length)) + suffix).slice(0, 40);
            if (!taken.has(candidate)) return candidate;
        }
        return base;
    }

    function buildImportedGroups(inspections, existing, now = Date.now()) {
        const stamp = Number(now) || Date.now();
        const taken = new Set((Array.isArray(existing) ? existing : []).map((group) => text(group && group.name)));
        const groups = [];
        const dropped = [];
        const skipped = [];
        (Array.isArray(inspections) ? inspections : []).forEach((row) => {
            const name = text(row && row.name) || '导入的功能组';
            const source = row && row.source && typeof row.source === 'object' ? row.source : {};
            const deps = Array.isArray(row.deps) ? row.deps : [];
            const drop = (what) => dropped.push({ name, what });
            const optionOf = (kind, slot) => {
                const dep = deps.find((item) => item.kind === kind && item.slot === slot);
                return dep && dep.choice ? dep.options.find((item) => item.value === dep.choice) || null : null;
            };

            let module = null;
            if (source.module && Array.isArray(source.module.fields) && source.module.fields.length) {
                const option = optionOf('template', '');
                if (row.module && row.module.fields.length && option) {
                    module = { templateId: id(option.row.id), templateName: text(option.row.name),
                        fields: row.module.fields.map((field) => clone(field)) };
                } else {
                    drop('模组字段');
                }
            }

            const resources = [];
            (Array.isArray(source.resources) ? source.resources : []).forEach((item, index) => {
                const rule = item && typeof item === 'object' ? item : {};
                const option = optionOf('resource', String(index));
                if (!option) {
                    drop(`${channelLabel(text(rule.channel))}：${text(rule.resource) || '未识别'}`);
                    return;
                }
                resources.push({ channel: text(rule.channel), resource: text(option.row.resource),
                    remark: option.row.remark == null ? '' : String(option.row.remark),
                    targetId: id(option.row.id), target: pickResource(option.row) });
            });

            const interfaces = [];
            (Array.isArray(source.interfaces) ? source.interfaces : []).forEach((item, index) => {
                const option = optionOf('interface', String(index));
                if (!option) {
                    drop(`接口：${text(item && item.api) || '未识别'}`);
                    return;
                }
                interfaces.push(pickInterface(option.row));
            });

            const sourceNetwork = source.networkConfig && typeof source.networkConfig === 'object' ? source.networkConfig : null;
            let networkConfig = null;
            if (sourceNetwork) {
                const option = optionOf('network', '');
                if (!option) drop('集成位置：联盟');
                else {
                    const placements = (Array.isArray(sourceNetwork.placements) ? sourceNetwork.placements : [])
                        .map((item, index) => {
                            const tpl = item && typeof item === 'object' ? item : {};
                            const typeOption = optionOf('placementType', String(index));
                            if (!typeOption) {
                                drop(`位置模板「${text(tpl.nameTemplate) || '未命名'}」：广告位类型`);
                                return null;
                            }
                            return {
                                key: newGroupId(),
                                nameTemplate: text(tpl.nameTemplate),
                                namePrefix: tpl.namePrefix !== false,
                                placementIdTemplate: text(tpl.placementIdTemplate),
                                placementIdPrefix: Boolean(tpl.placementIdPrefix),
                                separator: text(tpl.separator) || '-',
                                typeId: id(typeOption.row.id),
                                typeName: text(typeOption.row.name),
                                typeCode: typeCodeOf(typeOption.row),
                                width: Number(tpl.width) || 0,
                                height: Number(tpl.height) || 0
                            };
                        })
                        .filter((item) => item && item.nameTemplate && item.placementIdTemplate);
                    if (!placements.length) drop('集成位置：没有可用的位置模板');
                    else networkConfig = { networkId: id(option.row.id), networkName: networkLabelOf(option.row), placements };
                }
            }

            const candidate = normalizeGroup({
                id: newGroupId(), name: uniqueImportName(name, taken), remark: text(row && row.remark),
                module, resources, interfaces, networkConfig, createdAt: stamp, updatedAt: stamp
            });
            if (!candidate || (!candidate.module && !candidate.resources.length && !candidate.interfaces.length && !candidate.networkConfig)) {
                skipped.push({ name, reason: '没有可导入的内容' });
                return;
            }
            taken.add(candidate.name);
            groups.push(candidate);
        });
        return { groups, dropped, skipped };
    }

    function readFileText(win, file) {
        return new Promise((resolve, reject) => {
            const reader = new win.FileReader();
            reader.onload = () => resolve(String(reader.result == null ? '' : reader.result));
            reader.onerror = () => reject(reader.error || new Error('读取失败'));
            reader.readAsText(file);
        });
    }

    // ── Planning (read-only) and execution ────────────────────────────────
    // ctx: { request(service, path, options), sdk(path, options), core, templateName(id), authFailed() }

    const osLabel = (os) => os === 'android' ? 'Android' : os === 'ios' ? 'iOS' : os || '系统未知';

    // The unfiltered selector returns apps across supplies. The config API takes only
    // an app ID, so an ambiguous owner cannot be resolved later in the batch.
    async function readScopeApps(ctx, supplies, supplyIds) {
        const names = new Map(supplies.map((row) => [id(row.id), text(row.name) || `媒体 ${row.id}`]));
        const selected = new Set(supplyIds);
        const single = supplyIds.length === 1 ? supplyIds[0] : '';
        const body = await ctx.request('sdk', '/sdk/supply/app/all', { params: single ? { supply_id: single } : {} });
        const rows = Array.isArray(body.result) ? body.result : body.result?.list;
        if (!Array.isArray(rows)) throw new Error('应用列表格式异常');
        const apps = new Map();
        for (const row of rows) {
            const supplyId = id(row.supply_id) || single;
            if (!supplyId) throw new Error('应用缺少媒体 ID，无法确定归属');
            if (!selected.has(supplyId)) continue;
            const appId = id(row.id);
            if (!appId || apps.has(appId)) throw new Error('应用 ID 缺失或重复，无法确定归属');
            apps.set(appId, { ...row, id: appId, os: text(row.os).toLowerCase(), supplyId, supplyName: names.get(supplyId) });
        }
        return [...apps.values()];
    }

    function normalizeConfig(raw, app) {
        const moduleId = id(raw && raw.module_config_id);
        if (raw.supply_app_id != null && id(raw.supply_app_id) !== id(app.id)) throw new Error(`配置 ${raw.id} 的应用归属不符`);
        if (app.os && text(raw.supply_app_os) && text(raw.supply_app_os).toLowerCase() !== app.os) {
            throw new Error(`配置 ${raw.id} 的应用系统不符`);
        }
        return {
            key: id(raw.id), id: id(raw.id), name: text(raw.name), type: Number(raw.type), status: text(raw.status),
            moduleId: moduleId && moduleId !== '0' ? moduleId : '', moduleName: text(raw.module_config_name),
            appId: id(app.id), appName: text(app.name), os: app.os, supplyId: app.supplyId, supplyName: app.supplyName
        };
    }

    async function readModuleDetail(ctx, config) {
        const body = await ctx.request('cms', '/system/module_config/detail', { params: { id: config.moduleId } });
        const detail = body && body.result;
        if (!detail || !Array.isArray(detail.field_list)) throw new Error('模组详情返回格式异常');
        return detail;
    }

    // A config whose module already has the fields reuses that module; otherwise the module is rebuilt from the
    // group's template. The pre-check reports a rebuild so it is never a surprise in execution.
    async function migrationIssues(ctx, module, fieldList) {
        if (typeof ctx.loadTemplateFields !== 'function') return [];
        const nodes = await ctx.loadTemplateFields(module.templateId);
        const fields = buildFieldTree(nodes).fields;
        return [
            ...migrationProblems(fieldList, fields, module),
            ...rebuildGaps(fieldList, fields, module).map((name) => `必填字段「${name}」没有原值、功能组值或预设值`)
        ];
    }

    // The module edit page fills empty values from the template presets when it loads, so a page save never
    // leaves them empty. A module created from a template and never saved still has them empty, and the server
    // rejects saving it as is (参数错误); the same fill is applied before every save, except to 功能组 fields.
    function prepareSave(module, fieldList) {
        const presets = fillPresets(fieldList, groupFieldKeys(module));
        const empty = emptyMandatory(fieldList);
        return { presets, empty };
    }

    const presetNote = (count) => (count ? `，空字段按模板预设值填写 ${count} 个` : '');

    async function planModule(ctx, module, config) {
        const base = { kind: 'module', label: '模组字段' };
        if (!config.moduleId) return { ...base, status: 'skip', message: '未绑定模组', needsRebuild: false };
        const detail = await readModuleDetail(ctx, config);
        const templateId = id(detail.module_config_template_id);
        const result = applyFieldChanges(detail.field_list, module.fields);
        const templateMismatch = templateId !== id(module.templateId);
        if (templateMismatch || result.blocked.length) {
            const reason = templateMismatch
                ? `当前模板：${ctx.templateName(templateId)}`
                : `${result.blocked.length} 个字段缺失或类型不一致`;
            const problems = await migrationIssues(ctx, module, detail.field_list);
            if (problems.length) {
                return { ...base, status: 'error', needsRebuild: true, report: result.report,
                    message: `无法重建模组：${problems.slice(0, 8).join('；')}` };
            }
            return { ...base, status: 'change', needsRebuild: true, report: result.report,
                message: `将重建模组为「${ctx.templateName(module.templateId)}」（${reason}）` };
        }
        if (!result.count) return { ...base, status: 'same', needsRebuild: false, report: result.report, message: '字段已是目标值' };
        const { presets, empty } = prepareSave(module, result.fieldList);
        if (empty.length) {
            return { ...base, status: 'error', needsRebuild: false, report: result.report,
                message: `模板必填字段没有值（也没有预设值），服务端会拒绝保存：${empty.join('、')}` };
        }
        return { ...base, status: 'change', needsRebuild: false, report: result.report,
            message: `${result.count} 处将修改${presetNote(presets)}` };
    }

    function backupFileName(backup) {
        const safe = (value) => String(value || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
        const stamp = String(backup.savedAt || '').replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
        return `模组备份-${safe(backup.appName)}-${safe(backup.configName || backup.configId)}-${stamp}.json`;
    }

    function writtenFailure(message, cause) {
        const error = new Error(message);
        error.written = true;
        if (cause && cause.auth) error.auth = true;
        return error;
    }

    // Reads the module again right before writing, so only the selected fields change, then reads it back.
    // When the module has to be rebuilt, the old values are migrated into the new template first.
    async function executeModule(ctx, module, config) {
        const detail = await readModuleDetail(ctx, config);
        const templateId = id(detail.module_config_template_id);
        const fieldList = detail.field_list;
        const moduleName = text(detail.name) || config.moduleName || '';
        const result = applyFieldChanges(fieldList, module.fields);
        const templateMismatch = templateId !== id(module.templateId);
        if (!templateMismatch && !result.blocked.length) {
            if (!result.count) return { status: 'same', message: '字段已是目标值' };
            const { presets, empty } = prepareSave(module, result.fieldList);
            if (empty.length) {
                throw new Error('模板必填字段没有值（也没有预设值），服务端会拒绝保存：' + empty.join('、') + '，未保存');
            }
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
            return { status: 'success', message: `已修改 ${result.count} 处${presetNote(presets)}` };
        }

        let unbound = false;
        let newModuleId = '';
        let backup = null;
        try {
            const configBody = await ctx.readConfigDetail(config.id);
            const configDetail = configBody && configBody.result;
            if (!configDetail || id(configDetail.module_config_id) !== id(config.moduleId)) {
                throw new Error('模组关联已变化，请刷新后重试');
            }
            // Refuse a rebuild that cannot be saved before anything is unbound.
            const problems = await migrationIssues(ctx, module, fieldList);
            if (problems.length) {
                throw new Error('无法重建模组，未解绑旧模组：' + problems.slice(0, 8).join('；'));
            }

            // CMS has no "change template": the old module is unbound and recreated from the group template.
            // An unbound module can no longer be read, so its values are kept for download first.
            backup = {
                savedAt: new Date().toISOString(), appId: config.appId, appName: config.appName,
                configId: config.id, configName: config.name, moduleId: config.moduleId, moduleName,
                templateId, templateName: ctx.templateName(templateId), field_list: clone(fieldList)
            };
            await ctx.sdk('/sdk/config/module_config/delete', { data: { id: config.id } });
            unbound = true;
            await ctx.sdk('/sdk/config/module_config/add', { data: {
                id: config.id, module_config_template_id: module.templateId, name: moduleName, copy_id: ''
            } });

            const newConfigBody = await ctx.readConfigDetail(config.id);
            const newConfigDetail = newConfigBody && newConfigBody.result;
            newModuleId = id(newConfigDetail && newConfigDetail.module_config_id);
            if (!newModuleId || newModuleId === id(config.moduleId)) {
                throw new Error('新模组已创建，但未找到新模组 ID，请刷新核对');
            }

            const newDetailBody = await ctx.request('cms', '/system/module_config/detail', { params: { id: newModuleId } });
            const newDetail = newDetailBody && newDetailBody.result;
            if (!newDetail || !Array.isArray(newDetail.field_list)) throw new Error('新模组详情返回格式异常');
            const migration = ctx.migrateValues(fieldList, newDetail.field_list) || {};
            const dropped = Array.isArray(migration.removed) ? migration.removed.length : 0;
            const typeChanged = Array.isArray(migration.typeChanged) ? migration.typeChanged.length : 0;

            const applied = applyFieldChanges(newDetail.field_list, module.fields);
            if (applied.blocked.length) {
                throw new Error('新模板中缺少功能组字段：' + applied.blocked.map(describeReport).join('；') + '，未保存');
            }
            // A template-created module has empty values; the server rejects saving them, so the empty ones are
            // filled from the template presets exactly as the module edit page does on load.
            const { presets: presetCount, empty: mandatoryEmpty } = prepareSave(module, applied.fieldList);
            if (mandatoryEmpty.length) {
                throw new Error('模板必填字段没有值（也没有预设值），服务端会拒绝保存：' + mandatoryEmpty.join('、') + '，未保存');
            }
            await ctx.request('cms', '/system/module_config/update', { data: {
                id: newModuleId, name: moduleName, field_list: toSaveShape(applied.fieldList), link_id: config.id
            } });

            const verifyBody = await ctx.request('cms', '/system/module_config/detail', { params: { id: newModuleId } });
            const verifyList = verifyBody && verifyBody.result && Array.isArray(verifyBody.result.field_list)
                ? verifyBody.result.field_list : [];
            const verifyResult = applyFieldChanges(verifyList, module.fields);
            if (verifyResult.count || verifyResult.blocked.length) {
                throw writtenFailure(`模组已重建并保存，但回读后仍有 ${verifyResult.count || verifyResult.blocked.length} 处与目标值不一致，请到配置中核对`);
            }
            const lost = dropped || typeChanged ? `，丢弃 ${dropped} 个字段、${typeChanged} 个类型不一致字段` : '';
            return { status: 'success', message: `已按新模板重建模组并迁移原值${lost}${presetNote(presetCount)}`, backup };
        } catch (error) {
            const state = unbound
                ? (newModuleId ? '旧模组已解绑，新模组已创建' : '旧模组已解绑，新模组尚未确认创建')
                : '模组未改动';
            const kept = unbound ? '；原模组的值可在执行结果中下载备份' : '';
            const failure = new Error(`${error.message}（${state}），请到配置中核对，未自动重试或回滚${kept}`);
            failure.written = Boolean(error.written || unbound);
            failure.writeStarted = failure.written;
            if (unbound) failure.backup = backup;
            if (error.auth) failure.auth = true;
            throw failure;
        }
    }

    // 辅料 is configured, not replaced: a config that already binds this 标识 + 附加信息 keeps its binding.
    function inspectBindings(rule, bindings) {
        const matches = (Array.isArray(bindings) ? bindings : []).filter((row) => row
            && row.resource_resource === rule.resource
            && String(row.resource_remark ?? '') === String(rule.remark ?? ''));
        if (matches.some((row) => row.status === 'active')) return { status: 'same', message: '已有该辅料，保留原配置' };
        if (!id(rule.targetId)) return { status: 'error', message: '功能组没有配置目标辅料版本' };
        const label = text(rule.target && rule.target.resource_ver) || rule.targetId;
        return { status: 'change', message: `将添加辅料（${label}）` };
    }

    function readBindings(ctx, channel, config) {
        return ctx.core.allRows(ctx.sdk, `/sdk/config/${channel}/index`, { config_id: config.id });
    }

    async function planResource(ctx, rule, config) {
        const state = inspectBindings(rule, await readBindings(ctx, rule.channel, config));
        return { kind: rule.channel, label: channelLabel(rule.channel), status: state.status, message: state.message };
    }

    // Adds the configured version only when the binding is absent; a duplicate (灰度) result stops the add.
    async function executeResource(ctx, rule, config) {
        const base = '/sdk/config/' + rule.channel;
        const getBindings = () => readBindings(ctx, rule.channel, config);
        const state = inspectBindings(rule, await getBindings());
        if (state.status === 'same') return { status: 'same', message: state.message };
        if (state.status !== 'change') throw new Error(state.message);

        const duplication = await ctx.sdk(base + '/add/duplication', { data: { config_id: config.id, resource_id: [rule.targetId] } });
        const result = duplication && duplication.result;
        const duplicates = Array.isArray(result) ? result : result && Array.isArray(result.list) ? result.list : null;
        if (!duplicates) throw new Error('重复校验返回格式异常，已停止新增');
        if (duplicates.length) throw new Error('该辅料已有重复绑定（灰度），未自动添加，请到配置中核对');

        await ctx.sdk(base + '/add', { data: { config_id: config.id, resource_id: [rule.targetId] } });
        let after;
        try {
            after = await getBindings();
        } catch (error) {
            throw writtenFailure(`已提交新增，但回读核对失败（${error.message}），请到配置中核对`, error);
        }
        const added = after.find((row) => id(row.resource_id) === id(rule.targetId) && row.status === 'active');
        if (!added) throw writtenFailure('已提交新增，但回读没有找到该辅料，请到配置中核对');
        const label = text(rule.target && rule.target.resource_ver) || rule.targetId;
        return { status: 'success', message: `已添加辅料（${label}）` };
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

    // ── 集成位置: network app → network placement → integration default channel ──

    function networkLabelOf(item) {
        const name = text(item && item.name);
        const code = text(item && item.network);
        if (name && code && name !== code) return `${name}（${code}）`;
        return name || code || `联盟 ${id(item && item.id)}`;
    }

    // The app-name prefix is resolved per applied app; 名称 and 广告位ID each have their own switch.
    function networkNames(networkConfig, appName) {
        return networkConfig.placements.map((tpl) => ({
            tpl,
            name: (tpl.namePrefix ? appName + tpl.separator : '') + tpl.nameTemplate,
            placementId: (tpl.placementIdPrefix ? appName + tpl.separator : '') + tpl.placementIdTemplate
        }));
    }

    const typeValues = (row) => [row && row.name, row && row.type, row && row.value, row && row.placement_type_type]
        .map((value) => text(value).toLowerCase()).filter(Boolean);

    function readSspPlacements(ctx, publisherId, appId) {
        return readAll(ctx.request, 'ssp', '/ssp/publisher/placement/index',
            { publisher_id: publisherId, publisher_app_id: appId });
    }

    // The list is paginated; an app can have more integrations than one page.
    function readIntegrations(ctx, supplyId, appId, supplyPlacementId) {
        return readAll(ctx.request, 'sdk', '/sdk/integration/index', {
            supply_id: id(supplyId), supply_app_id: id(appId), supply_placement_id: id(supplyPlacementId)
        });
    }

    function readNetworkPlacements(ctx, networkConfig, networkApp) {
        return readAll(ctx.request, 'sdk', '/sdk/network/placement/index',
            { network_id: networkConfig.networkId, network_app_id: id(networkApp.id), keyword: '' });
    }

    function readPlacementPrices(ctx, placement) {
        return readAll(ctx.request, 'sdk', '/sdk/network/placement/price/index',
            { network_placement_id: id(placement.id), keyword: '' });
    }

    // A just-created placement's integration may take a moment to appear, so it is read up to `attempts` times.
    async function findIntegration(ctx, config, supplyPlacement, attempts) {
        const wait = typeof ctx.wait === 'function' ? ctx.wait : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        for (let attempt = 0; attempt < attempts; attempt++) {
            if (attempt) await wait(800);
            const rows = await readIntegrations(ctx, config.supplyId, config.appId, supplyPlacement.id);
            const found = rows.find((row) => id(row.supply_placement_id) === id(supplyPlacement.id));
            if (found) return found;
        }
        return null;
    }

    // 集成位置 hangs on an internal private supply placement (价格 0); its internal id is what the
    // integration endpoints use, while the public placement id is what the network placement shares.
    // Closing only reads what exists, so it does not need the system and bundle id a new network app needs.
    async function readNetworkState(ctx, networkConfig, config, { close = false } = {}) {
        if (!id(networkConfig.networkId)) throw new Error('功能组没有选择联盟');
        const supplies = listOf(await ctx.request('sdk', '/sdk/supply/all'));
        const supply = supplies.find((item) => id(item.id) === config.supplyId) || null;
        if (!supply) throw new Error('未找到当前媒体，无法读取内部广告位和集成');
        const publisherId = text(supply.publisher_id);
        if (!publisherId) throw new Error('当前媒体缺少 publisher_id，无法读取内部广告位');
        const apps = listOf(await ctx.request('sdk', '/sdk/supply/app/all', { params: { supply_id: config.supplyId } }));
        const supplyApp = apps.find((item) => id(item.id) === id(config.appId)) || null;
        if (!supplyApp) throw new Error('未找到配置所属的 SDK 应用');
        if (supplyApp.supply_id != null && id(supplyApp.supply_id) !== config.supplyId) throw new Error('应用的媒体归属已变化');
        if (!close && (!text(supplyApp.os) || !text(supplyApp.bundle_id))) {
            return { supplyApp, skip: '应用缺少系统或包名，无法配置联盟应用' };
        }
        const appName = text(supplyApp.name) || config.appName || `应用 ${config.appId}`;
        const networkApps = listOf(await ctx.request('sdk', '/sdk/network/app/all', { params: { network_id: networkConfig.networkId } }));
        const networkApp = networkApps.find((item) => id(item.supply_app_id) === id(config.appId)) || null;
        const networkPlacements = networkApp
            ? await readAll(ctx.request, 'sdk', '/sdk/network/placement/index',
                { network_id: networkConfig.networkId, network_app_id: networkApp.id, keyword: '' })
            : [];
        const supplyPlacements = await ctx.loadSspPlacements(publisherId, id(config.appId));
        const placements = [];
        for (const { tpl, name, placementId } of networkNames(networkConfig, appName)) {
            const supplyPlacement = supplyPlacements.find((row) => text(row.placement_id) === placementId) || null;
            const integrations = supplyPlacement
                ? await ctx.loadIntegrations(id(config.appId), id(supplyPlacement.id), config.supplyId) : [];
            placements.push({
                tpl, name, placementId, supplyPlacement,
                integration: integrations.find((row) => id(row.supply_placement_id) === id(supplyPlacement.id)) || null,
                networkPlacement: networkPlacements.find((row) => text(row.placement_id) === placementId) || null
            });
        }
        return { supplyApp, supply, publisherId, appName, networkApp, placements };
    }

    async function readIntegrationChannels(ctx, integration) {
        const body = await ctx.request('sdk', '/sdk/integration/detail/list', { params: { id: id(integration.id) } });
        if (!Array.isArray(body && body.result)) throw new Error('集成渠道列表格式异常');
        return body.result;
    }

    async function readDefaultChannel(ctx, integration) {
        return (await readIntegrationChannels(ctx, integration)).find((item) => !item.cohort_id) || null;
    }

    const boundNetworkIds = (channel) => new Set(channel && Array.isArray(channel.cohort_placement_list)
        ? channel.cohort_placement_list.map((item) => id(item.network_placement_id)) : []);

    const STATUS_VERBS = Object.freeze({ active: '启用', suspend: '关闭' });

    function postPlacementStatus(ctx, placementId, status) {
        return ctx.request('sdk', '/sdk/network/placement/status/update',
            { data: { id: id(placementId), status }, emptyOk: true });
    }

    // Both status endpoints take the page's {id, status} (active / suspend). CMS may answer an empty 200 and change
    // nothing, so the status is read back; the result says whether CMS took it. A failed read-back is a written failure.
    async function setPlacementStatus(ctx, networkConfig, networkApp, placement, status) {
        await postPlacementStatus(ctx, placement.id, status);
        let after;
        try {
            after = (await readNetworkPlacements(ctx, networkConfig, networkApp))
                .find((row) => id(row.id) === id(placement.id)) || null;
        } catch (error) {
            throw writtenFailure(`已提交${STATUS_VERBS[status]}联盟位置，但回读失败（${error.message}），请刷新核对`, error);
        }
        return Boolean(after && after.status === status);
    }

    async function setIntegrationStatus(ctx, config, supplyPlacement, integration, status) {
        await ctx.request('sdk', '/sdk/integration/status/update',
            { data: { id: id(integration.id), status }, emptyOk: true });
        let after;
        try {
            after = (await readIntegrations(ctx, config.supplyId, config.appId, supplyPlacement.id))
                .find((row) => id(row.id) === id(integration.id)) || null;
        } catch (error) {
            throw writtenFailure(`已提交${STATUS_VERBS[status]}集成，但回读失败（${error.message}），请刷新核对`, error);
        }
        return Boolean(after && after.status === status);
    }

    async function resolveSspType(ctx, networkConfig, tpl, publisherId) {
        const networkTypes = listOf(await ctx.request('sdk', '/sdk/network/placement/type/all',
            { params: { network_id: networkConfig.networkId } }));
        const networkType = networkTypes.find((item) => id(item.id) === id(tpl.typeId)) || null;
        const wanted = [tpl.typeCode, networkType && networkType.type, networkType && networkType.value,
            networkType && networkType.placement_type_type, tpl.typeName, networkType && networkType.name]
            .map((value) => text(value).toLowerCase()).filter(Boolean);
        const sspTypes = listOf(await ctx.request('ssp', '/ssp/publisher/placement/type/all',
            { params: { publisher_id: publisherId } }));
        const matches = sspTypes.filter((row) => typeValues(row).some((value) => wanted.includes(value)));
        if (matches.length !== 1) {
            const label = tpl.typeName || id(tpl.typeId) || '未知类型';
            throw new Error(matches.length
                ? `SSP 中有多个与「${label}」匹配的广告位类型，无法唯一确定`
                : `SSP 中找不到与「${label}」匹配的广告位类型`);
        }
        return matches[0];
    }

    async function planNetworkConfig(ctx, networkConfig, config) {
        const base = { kind: 'network', label: '集成位置' };
        if (!networkConfig || !networkConfig.placements.length) return { ...base, status: 'skip', message: '没有位置模板' };
        const state = await readNetworkState(ctx, networkConfig, config);
        if (state.skip) return { ...base, status: 'skip', message: state.skip };
        const counts = { supply: 0, integration: 0, placement: 0, price: 0, activate: 0, bind: 0, resume: 0 };
        for (const item of state.placements) {
            if (!item.supplyPlacement) counts.supply++;
            else if (!item.integration) counts.integration++;
            // A 关闭功能 run pauses the integration; applying the 功能组 again turns it back on.
            else if (item.integration.status === 'suspend') counts.resume++;
            if (!item.networkPlacement) {
                counts.placement++;
                counts.activate++;
            } else {
                if (!(await readPlacementPrices(ctx, item.networkPlacement)).length) counts.price++;
                if (item.networkPlacement.status !== 'active') counts.activate++;
            }
            let bound = false;
            if (item.integration && item.networkPlacement) {
                const channel = await readDefaultChannel(ctx, item.integration);
                if (!channel) return { ...base, status: 'error', message: `集成没有默认渠道：${item.placementId}` };
                bound = boundNetworkIds(channel).has(id(item.networkPlacement.id));
            }
            if (!bound) counts.bind++;
        }
        const parts = [
            state.networkApp ? '' : '创建联盟应用 1 个',
            counts.supply ? `创建内部私有广告位 ${counts.supply} 个（价格 0，CMS 随之生成集成）` : '',
            counts.integration ? `补建集成 ${counts.integration} 个` : '',
            counts.placement ? `创建联盟位置 ${counts.placement} 个（价格 0）` : '',
            counts.price ? `为 ${counts.price} 个联盟位置设置价格 0` : '',
            counts.bind ? `加入集成默认渠道 ${counts.bind} 个` : '',
            counts.resume ? `启用已暂停的集成 ${counts.resume} 个` : '',
            counts.activate ? `再启用联盟位置 ${counts.activate} 个` : ''
        ].filter(Boolean);
        if (!parts.length) return { ...base, status: 'same', message: '内部广告位、集成和联盟位置都已就绪' };
        return { ...base, status: 'change', message: '将' + parts.join('、') };
    }

    async function executeNetworkConfig(ctx, networkConfig, config) {
        const state = await readNetworkState(ctx, networkConfig, config);
        if (state.skip) return { status: 'skip', message: state.skip };
        let networkApp = state.networkApp;
        let appCreated = false;
        if (!networkApp) {
            await ctx.request('sdk', '/sdk/network/app/add', { data: {
                network_id: networkConfig.networkId, publisher_app_id: '', name: state.appName,
                os: text(state.supplyApp.os), bundle_id: text(state.supplyApp.bundle_id),
                app_id: '', app_key: '', supply_app_id: id(config.appId)
            } });
            appCreated = true;
            const afterApps = listOf(await ctx.request('sdk', '/sdk/network/app/all', { params: { network_id: networkConfig.networkId } }));
            networkApp = afterApps.find((item) => id(item.supply_app_id) === id(config.appId)) || null;
            if (!networkApp) throw writtenFailure('已提交创建联盟应用，但回读未找到，请刷新核对');
        }

        const results = [];
        for (const item of state.placements) {
            const label = item.placementId;
            const notes = [];
            try {
                // An internal private placement (价格 0) carries the integration.
                let supplyPlacement = item.supplyPlacement;
                if (!supplyPlacement) {
                    // Re-read right before writing: an earlier run may already have created it.
                    const freshSupply = await readSspPlacements(ctx, state.publisherId, id(config.appId));
                    supplyPlacement = freshSupply.find((row) => text(row.placement_id) === item.placementId) || null;
                }
                if (!supplyPlacement) {
                    const sspType = await resolveSspType(ctx, networkConfig, item.tpl, state.publisherId);
                    await ctx.request('ssp', '/ssp/publisher/placement/add', { data: {
                        publisher_id: state.publisherId, placement_id: item.placementId, publisher_app_id: id(config.appId),
                        placement_type_id: id(sspType.id), placement_type_type: '', name: item.name, unit: null,
                        actions: '1,3,5', private: 1, settlement: [],
                        width: Number(item.tpl.width) || 0, height: Number(item.tpl.height) || 0, is_add: true
                    } });
                    const afterSupply = await readSspPlacements(ctx, state.publisherId, id(config.appId));
                    supplyPlacement = afterSupply.find((row) => text(row.placement_id) === item.placementId) || null;
                    if (!supplyPlacement) throw writtenFailure(`已提交创建内部广告位 ${label}，但回读未找到，请刷新核对`);
                    notes.push('已创建内部私有广告位');
                    await ctx.request('ssp', '/ssp/publisher/placement/setSettlementMode',
                        { data: { id: id(supplyPlacement.id), unit: 2 } });
                    await ctx.request('ssp', '/ssp/publisher/placement/settlement/add', { data: {
                        publisher_placement_id: id(supplyPlacement.id), unit: 2, settle: 0,
                        settle_min: 0, settle_max: 0, country: 'ALL', valid_from: '', valid_to: ''
                    } });
                    await ctx.request('ssp', '/ssp/publisher/placement/status/update',
                        { data: { id: id(supplyPlacement.id), status: 'active' } });
                    notes[notes.length - 1] = '已创建内部私有广告位（价格 0）并启用';
                }

                // CMS derives the SDK supply placement and its integration when it creates the SSP placement, so the
                // integration is read, not added; only an older placement that lost its integration gets one added.
                let integration = item.integration
                    || await findIntegration(ctx, config, supplyPlacement, notes.length ? 3 : 1);
                if (!integration) {
                    let duplicate = false;
                    try {
                        await ctx.request('sdk', '/sdk/integration/add', { data: {
                            supply_id: config.supplyId, supply_app_id: id(config.appId),
                            supply_placement_id: [id(supplyPlacement.id)]
                        } });
                    } catch (error) {
                        // 重复添加: the integration exists but was not visible yet; read it again below.
                        if (error.auth || !/重复/.test(error.message)) throw error;
                        duplicate = true;
                    }
                    integration = await findIntegration(ctx, config, supplyPlacement, 3);
                    if (!integration) {
                        throw writtenFailure(duplicate
                            ? `CMS 提示 ${label} 的集成已存在，但读取不到，请刷新核对`
                            : `已提交创建集成 ${label}，但回读未找到，请刷新核对`);
                    }
                    if (!duplicate) notes.push('已补建集成');
                }

                let placement = item.networkPlacement;
                if (!placement) {
                    placement = (await readNetworkPlacements(ctx, networkConfig, networkApp))
                        .find((row) => text(row.placement_id) === item.placementId) || null;
                    if (!placement) {
                        await ctx.request('sdk', '/sdk/network/placement/add', { data: {
                            placement_id: item.placementId, network_id: networkConfig.networkId,
                            network_app_id: id(networkApp.id), name: item.name, type: '',
                            placement_type_id: item.tpl.typeId,
                            width: Number(item.tpl.width) || 0, height: Number(item.tpl.height) || 0
                        } });
                        placement = (await readNetworkPlacements(ctx, networkConfig, networkApp))
                            .find((row) => text(row.placement_id) === item.placementId) || null;
                        if (!placement) throw writtenFailure(`已提交创建联盟位置 ${label}，但回读未找到，请刷新核对`);
                        notes.push('已创建联盟位置');
                    }
                }

                // A network placement without a price row cannot be enabled (CMS answers an empty 200 and ignores it).
                // Every enabled appicdsp placement has one ALL row; a missing one is added at 0, as the price drawer does.
                if (!(await readPlacementPrices(ctx, placement)).length) {
                    await ctx.request('sdk', '/sdk/network/placement/price/add', { data: {
                        network_placement_id: id(placement.id), price: 0, country: 'ALL'
                    } });
                    if (!(await readPlacementPrices(ctx, placement)).some((row) => text(row.country) === 'ALL')) {
                        throw writtenFailure(`已提交联盟位置 ${label} 的价格，但回读未找到，请到价格设置中核对`);
                    }
                    notes.push('已设置联盟位置价格 0（全部国家）');
                }

                // Bound first: every enabled appicdsp placement is in an integration, and enabling one that is not
                // in any integration was ignored by CMS.
                const channel = await readDefaultChannel(ctx, integration);
                if (!channel) throw new Error('集成没有默认渠道，无法绑定联盟位置');
                if (!boundNetworkIds(channel).has(id(placement.id))) {
                    const candidates = await readAll(ctx.request, 'sdk', '/sdk/integration/placement/add/index', {
                        integration_id: id(integration.id), integration_channel_id: id(channel.id),
                        supply_app_id: id(config.appId)
                    });
                    const candidate = candidates.find((row) => id(row.id) === id(placement.id));
                    if (!candidate) throw new Error(`联盟位置 ${label} 不在集成候选列表中`);
                    const adapters = Array.isArray(candidate.integration)
                        ? candidate.integration.filter((value) => typeof value === 'string' && value) : [];
                    const adapter = adapters.includes('c2s') ? 'c2s' : adapters.length === 1 ? adapters[0] : '';
                    if (!adapter) throw new Error(`联盟位置 ${label} 没有可唯一选择的集成方式`);
                    await ctx.request('sdk', '/sdk/integration/placement/add', { data: {
                        integration_id: id(integration.id), integration_channel_id: id(channel.id),
                        network_placement_list: [{ network_placement_id: id(placement.id), integration: adapter }]
                    } });
                    const verify = await ctx.request('sdk', '/sdk/integration/detail/list', { params: { id: id(integration.id) } });
                    const verifyChannel = Array.isArray(verify && verify.result)
                        ? verify.result.find((row) => id(row.id) === id(channel.id)) : null;
                    if (!boundNetworkIds(verifyChannel).has(id(placement.id))) {
                        throw writtenFailure(`已提交绑定 ${label}，但回读未确认，请刷新核对`);
                    }
                    notes.push('已加入集成默认渠道');
                }

                const warnings = [];
                // A 关闭功能 run pauses the integration; it is turned on before the placement, the reverse of closing.
                if (integration.status === 'suspend') {
                    const resumed = await setIntegrationStatus(ctx, config, supplyPlacement, integration, 'active');
                    if (resumed) notes.push('已启用集成');
                    else warnings.push('集成启用未生效，请到集成页手动启用并核对');
                }

                if (placement.status !== 'active') {
                    // The page posts {id, status}; CMS may answer an empty 200, so the status is read back.
                    if (await setPlacementStatus(ctx, networkConfig, networkApp, placement, 'active')) notes.push('已启用联盟位置');
                    else warnings.push('联盟位置启用未生效（CMS 未受理），请到联盟位置页手动启用并核对');
                }

                const warning = warnings.join('；');
                if (warning) results.push({ label, status: 'partial', message: [...notes, warning].join('；') });
                else if (notes.length) results.push({ label, status: 'success', message: notes.join('；') });
                else results.push({ label, status: 'same', message: '已启用并在集成默认渠道中' });
            } catch (error) {
                if (error.auth) throw error;
                results.push({ label, status: notes.length || error.written ? 'partial' : 'failed',
                    message: [...notes, error.message].join('；') });
            }
        }

        const failed = results.filter((item) => item.status === 'failed').length;
        const partial = results.some((item) => item.status === 'partial');
        const changed = appCreated || results.some((item) => item.status === 'success');
        const status = failed ? (failed < results.length ? 'partial' : 'failed')
            : partial ? 'partial' : changed ? 'success' : 'same';
        const message = results.map((item) => `${item.label}：${item.message}`).join('；');
        return { status, message: (appCreated ? '已创建联盟应用；' : '') + message };
    }

    // ── 关闭功能: the reverse of applying a 功能组 ─────────────────────────
    // Closing removes the 辅料 a 功能组 configures and pauses its 集成位置 (联盟位置 first, then the integration).
    // Applying again only restores template positions. Module fields and interfaces are left as they are.

    const closable = (group) => Boolean(group && ((Array.isArray(group.resources) && group.resources.length) || group.networkConfig));

    // Applying treats a 辅料 as present when any version with the same 标识 + 附加信息 is bound, so closing removes
    // every such binding, whatever its version or status.
    function inspectRemoval(rule, bindings) {
        const matches = (Array.isArray(bindings) ? bindings : []).filter((row) => row
            && row.resource_resource === rule.resource
            && String(row.resource_remark ?? '') === String(rule.remark ?? ''));
        if (!matches.length) return { status: 'same', matches, message: '配置中没有该辅料' };
        if (matches.some((row) => !id(row.id))) return { status: 'error', matches, message: '辅料绑定缺少 ID，无法移除' };
        const versions = matches.map((row) => versionText(row.resource_resource_ver)).join('、');
        return { status: 'change', matches, versions, message: `将移除 ${matches.length} 个绑定（${versions}）` };
    }

    async function planResourceRemoval(ctx, rule, config) {
        const state = inspectRemoval(rule, await readBindings(ctx, rule.channel, config));
        return { kind: rule.channel, label: channelLabel(rule.channel), status: state.status, message: state.message };
    }

    // Each binding is removed with the delete the 辅料 tab uses, then the list is read back.
    async function executeResourceRemoval(ctx, rule, config) {
        const state = inspectRemoval(rule, await readBindings(ctx, rule.channel, config));
        if (state.status === 'same') return { status: 'same', message: state.message };
        if (state.status !== 'change') throw new Error(state.message);
        let removed = 0;
        try {
            for (const row of state.matches) {
                await ctx.sdk(`/sdk/config/${rule.channel}/delete`, { data: { id: id(row.id) } });
                removed++;
            }
        } catch (error) {
            if (!removed) throw error;
            throw writtenFailure(`已移除 ${removed} 个绑定后失败（${error.message}），请到配置中核对`, error);
        }
        let after;
        try {
            after = await readBindings(ctx, rule.channel, config);
        } catch (error) {
            throw writtenFailure(`已提交移除，但回读核对失败（${error.message}），请到配置中核对`, error);
        }
        const left = inspectRemoval(rule, after).matches.length;
        if (left) throw writtenFailure(`已提交移除，但回读仍有 ${left} 个该辅料的绑定，请到配置中核对`);
        return { status: 'success', message: `已移除 ${removed} 个绑定（${state.versions}）` };
    }

    // A network placement can belong to a shared integration. In all-placements mode only the
    // network and its linked apps determine scope, without SSP lookups or template expansion.
    async function readPlacementStatuses(ctx, networkConfig, config) {
        const networkId = id(networkConfig.networkId);
        const appId = id(config.appId);
        if (!networkId || !appId) throw new Error('缺少联盟或应用 ID，无法关闭联盟位置');
        const apps = await ctx.core.allRows(ctx.sdk, '/sdk/network/app/index', { network_id: networkId });
        const statuses = new Map();
        for (const networkApp of apps) {
            if (id(networkApp.supply_app_id) !== appId || id(networkApp.network_id) !== networkId) continue;
            const networkAppId = id(networkApp.id);
            const rows = await ctx.core.allRows(ctx.sdk, '/sdk/network/placement/index',
                { network_id: networkId, network_app_id: networkAppId, keyword: '' });
            for (const row of rows) {
                if (id(row.network_id) !== networkId || id(row.network_app_id) !== networkAppId) {
                    throw new Error(`联盟位置 ${id(row.id)} 的联盟或应用归属不符，请重新预检`);
                }
                if (row.status !== 'active' && row.status !== 'suspend') {
                    throw new Error(`联盟位置 ${row.id} 状态未知（${text(row.status) || '空'}）`);
                }
                statuses.set(id(row.id), row.status);
            }
        }
        return statuses;
    }

    const activePlacementIds = (statuses) => [...statuses.keys()].filter((key) => statuses.get(key) === 'active');

    // A binding has its own status and ID. Only network_placement_id joins it to the
    // scoped inventory. Check every channel, including non-default cohorts.
    async function checkIntegrationUse(ctx, integration, statuses) {
        const channels = await readIntegrationChannels(ctx, integration);
        let related = false;
        let shared = false;
        let pending = false;
        for (const channel of channels) {
            if (!Array.isArray(channel?.cohort_placement_list)) throw new Error('渠道绑定列表格式异常');
            if (channel.integration_id != null && id(channel.integration_id) !== id(integration.id)) throw new Error('渠道归属不符');
            for (const binding of channel.cohort_placement_list) {
                const key = id(binding?.network_placement_id);
                if (!key) throw new Error('渠道绑定缺少联盟位置 ID');
                if ((binding.integration_id != null && id(binding.integration_id) !== id(integration.id))
                    || (binding.integration_channel_id != null && id(binding.integration_channel_id) !== id(channel.id))) {
                    throw new Error('渠道绑定归属不符');
                }
                if (statuses.has(key)) {
                    related = true;
                    if (statuses.get(key) !== 'suspend') pending = true;
                } else if (channel.status !== 'suspend' && binding.status !== 'suspend') {
                    if (binding.status !== 'active' || (channel.status != null && channel.status !== 'active')) {
                        throw new Error('其他联盟的渠道或绑定状态未知');
                    }
                    shared = true;
                }
            }
        }
        return { related, shared, pending };
    }

    // Preview collects eligible IDs. Execution revisits only those IDs after placement readback
    // and checks the bindings immediately before suspending each integration.
    async function visitUnsharedIntegrations(ctx, config, statuses, plannedIds, visit) {
        const shared = [];
        const issues = [];
        if (plannedIds && !plannedIds.size) return { shared, issues };
        if (!statuses.size) {
            if (plannedIds) issues.push('回读未找到目标联盟位置，已保留集成，请重新预检');
            return { shared, issues };
        }
        const supplyId = config.supplyId;
        const appId = id(config.appId);
        let integrations;
        try {
            if (!supplyId) throw new Error('缺少媒体 ID');
            integrations = await ctx.core.allRows(ctx.sdk, '/sdk/integration/index', { supply_id: supplyId, supply_app_id: appId });
        } catch (error) {
            if (error.auth) throw error;
            return { shared, issues: [`无法核对集成列表，保留集成（${error.message}）`] };
        }
        if (plannedIds) {
            const found = new Set(integrations.map((row) => id(row.id)));
            for (const key of plannedIds) {
                if (!found.has(key)) issues.push(`未找到预检时的集成 ${key}，请重新预检`);
            }
        }
        for (const integration of integrations) {
            const key = id(integration.id);
            if (integration.status === 'suspend' || (plannedIds && !plannedIds.has(key))) continue;
            try {
                if (id(integration.supply_id) !== supplyId || id(integration.supply_app_id) !== appId
                    || !id(integration.supply_placement_id)) throw new Error('集成归属不符');
                if (integration.status !== 'active') throw new Error('集成状态未知');
                const use = await checkIntegrationUse(ctx, integration, statuses);
                if (!use.related) {
                    if (plannedIds) throw new Error('目标联盟绑定已变化');
                } else if (use.shared) shared.push(key);
                else if (plannedIds && use.pending) throw new Error('目标联盟位置尚未全部暂停');
                else await visit(integration);
            } catch (error) {
                if (error.auth) throw error;
                issues.push(`集成 ${key} 未关闭（${error.message}）`);
            }
        }
        return { shared, issues };
    }

    async function planAllPlacementClose(ctx, networkConfig, config) {
        const base = { kind: 'network', label: '联盟位置及集成' };
        const statuses = await readPlacementStatuses(ctx, networkConfig, config);
        const allPlacementIds = activePlacementIds(statuses);
        const integrationIds = [];
        const { shared, issues } = await visitUnsharedIntegrations(ctx, config, statuses, null,
            (integration) => integrationIds.push(id(integration.id)));
        const changes = allPlacementIds.length || integrationIds.length;
        const message = [
            changes ? `将关闭联盟位置 ${allPlacementIds.length} 个、关闭集成 ${integrationIds.length} 个`
                : statuses.size ? '该联盟的所有位置均已关闭' : '应用下没有该联盟的位置',
            shared.length ? `保留有其他联盟启用的集成 ${shared.length} 个` : '',
            ...issues
        ].filter(Boolean).join('；');
        return { ...base, status: changes ? 'change' : issues.length ? 'error' : 'same',
            allPlacementIds, integrationIds, issues, message };
    }

    async function executeAllPlacementClose(ctx, networkConfig, config, op) {
        const planned = new Set(op.allPlacementIds);
        const before = await readPlacementStatuses(ctx, networkConfig, config);
        const active = activePlacementIds(before);
        if (active.some((key) => !planned.has(key)) || op.allPlacementIds.some((key) => !before.has(key))) {
            throw new Error('待关闭的联盟位置已变化，请重新预检');
        }

        // Submit each ID once, then verify them together to avoid reloading every page per position.
        const errors = new Map();
        for (const key of active) {
            try {
                await postPlacementStatus(ctx, key, 'suspend');
            } catch (error) {
                if (error.auth) {
                    if (key === active[0]) throw error;
                    throw writtenFailure(`${error.message}请核对此应用已提交的联盟位置。`, error);
                }
                errors.set(key, error.message);
            }
        }
        let after;
        try {
            after = active.length ? await readPlacementStatuses(ctx, networkConfig, config) : before;
        } catch (error) {
            throw writtenFailure(`已尝试关闭 ${active.length} 个联盟位置，但回读失败（${error.message}），请刷新核对`, error);
        }
        const failed = active.filter((key) => after.get(key) !== 'suspend');
        const closed = active.length - failed.length;
        const warnings = [...op.issues];
        for (const key of failed) warnings.push(`ID ${key}：${errors.get(key) || (after.has(key) ? '关闭未生效' : '回读未找到')}`);
        const attempted = new Set(active);
        if (activePlacementIds(after).some((key) => !attempted.has(key))) warnings.push('发现新启用的位置，未关闭，请重新预检');

        let integrationsClosed = 0;
        const { shared, issues } = await visitUnsharedIntegrations(ctx, config, after, new Set(op.integrationIds), async (integration) => {
            const supplyPlacement = { id: integration.supply_placement_id };
            if (!await setIntegrationStatus(ctx, config, supplyPlacement, integration, 'suspend')) throw new Error('关闭未生效，请核对');
            integrationsClosed++;
        });
        warnings.push(...issues);
        const notes = [`已关闭联盟位置 ${closed} 个、集成 ${integrationsClosed} 个`];
        if (shared.length) notes.push(`集成 ${shared.join('、')} 有其他联盟启用，已保留`);
        const changed = closed || integrationsClosed;
        const status = warnings.length ? (changed ? 'partial' : 'failed') : changed ? 'success' : 'same';
        return { status, message: [...notes, ...warnings].join('；') };
    }

    // Only the states CMS uses are acted on; anything else is reported rather than guessed.
    function closeTargets(state) {
        const targets = [];
        const unknown = [];
        state.placements.forEach((item) => {
            const placement = item.networkPlacement;
            const integration = item.integration;
            if (placement && placement.status !== 'suspend' && placement.status !== 'active') {
                unknown.push(`联盟位置 ${item.placementId} 状态未知（${text(placement.status) || '空'}）`);
            }
            if (integration && integration.status !== 'suspend' && integration.status !== 'active') {
                unknown.push(`集成 ${item.placementId} 状态未知（${text(integration.status) || '空'}）`);
            }
            targets.push({ item, placement: Boolean(placement && placement.status === 'active'),
                integration: Boolean(integration && integration.status === 'active') });
        });
        return { targets, unknown };
    }

    async function planNetworkClose(ctx, networkConfig, config) {
        const base = { kind: 'network', label: '集成位置' };
        if (!networkConfig || !networkConfig.placements.length) return { ...base, status: 'skip', message: '没有位置模板' };
        const state = await readNetworkState(ctx, networkConfig, config, { close: true });
        const { targets, unknown } = closeTargets(state);
        if (unknown.length) return { ...base, status: 'error', message: unknown.join('；') };
        const placements = targets.filter((target) => target.placement).length;
        const integrations = targets.filter((target) => target.integration).length;
        const parts = [
            placements ? `关闭联盟位置 ${placements} 个` : '',
            integrations ? `关闭集成 ${integrations} 个` : ''
        ].filter(Boolean);
        if (parts.length) return { ...base, status: 'change', message: `将${parts.join('、')}（作用于整个应用）` };
        const found = state.placements.some((item) => item.networkPlacement || item.integration);
        return { ...base, status: 'same', message: found ? '联盟位置和集成都已关闭' : '应用下没有该集成位置' };
    }

    async function executeNetworkClose(ctx, networkConfig, config) {
        const state = await readNetworkState(ctx, networkConfig, config, { close: true });
        const { targets, unknown } = closeTargets(state);
        if (unknown.length) throw new Error(unknown.join('；'));
        const results = [];
        for (const target of targets) {
            const { item } = target;
            const label = item.placementId;
            const notes = [];
            const warnings = [];
            try {
                // The placement first, so traffic stops at the 联盟位置 even if the integration cannot be closed.
                if (target.placement) {
                    if (await setPlacementStatus(ctx, networkConfig, state.networkApp, item.networkPlacement, 'suspend')) {
                        notes.push('已关闭联盟位置');
                    } else {
                        warnings.push('联盟位置关闭未生效（CMS 未受理），请到联盟位置页手动关闭并核对');
                    }
                }
                if (target.integration) {
                    if (await setIntegrationStatus(ctx, config, item.supplyPlacement, item.integration, 'suspend')) {
                        notes.push('已关闭集成');
                    } else {
                        warnings.push('集成关闭未生效（CMS 未受理），请到集成页手动关闭并核对');
                    }
                }
                if (warnings.length) {
                    results.push({ label, status: notes.length ? 'partial' : 'failed', message: [...notes, ...warnings].join('；') });
                } else if (notes.length) {
                    results.push({ label, status: 'success', message: notes.join('；') });
                } else {
                    results.push({ label, status: 'same', message: item.networkPlacement || item.integration ? '已关闭' : '不存在' });
                }
            } catch (error) {
                if (error.auth) throw error;
                results.push({ label, status: notes.length || error.written ? 'partial' : 'failed',
                    message: [...notes, error.message].join('；') });
            }
        }
        const failed = results.filter((item) => item.status === 'failed').length;
        const partial = results.some((item) => item.status === 'partial');
        const changed = results.some((item) => item.status === 'success');
        // A failure next to placements that needed nothing is still a failure: nothing was closed.
        const status = failed ? (changed || partial ? 'partial' : 'failed')
            : partial ? 'partial' : changed ? 'success' : 'same';
        return { status, message: results.map((item) => `${item.label}：${item.message}`).join('；') };
    }

    // mode 'apply' sets up what the 功能组 defines; 'close' removes its 辅料 and closes its 集成位置.
    async function planConfig(ctx, group, config, mode = 'apply', { closeAllPlacements = false } = {}) {
        const ops = [];
        async function plan(kind, label, task) {
            try {
                ops.push(await task());
            } catch (error) {
                if (error.auth) throw error;
                ops.push({ kind, label, status: 'error', message: error.message });
            }
        }
        if (mode === 'close') {
            for (const rule of group.resources) {
                await plan(rule.channel, channelLabel(rule.channel), () => planResourceRemoval(ctx, rule, config));
            }
            if (group.networkConfig && closeAllPlacements) {
                await plan('network', '联盟位置及集成', () => planAllPlacementClose(ctx, group.networkConfig, config));
            } else if (group.networkConfig) await plan('network', '集成位置', () => planNetworkClose(ctx, group.networkConfig, config));
            return ops;
        }
        if (group.module) await plan('module', '模组字段', () => planModule(ctx, group.module, config));
        for (const rule of group.resources) {
            await plan(rule.channel, channelLabel(rule.channel), () => planResource(ctx, rule, config));
        }
        if (group.interfaces.length) await plan('interfaces', '接口', () => planInterfaces(ctx, group.interfaces, config));
        if (group.networkConfig) await plan('network', '集成位置', () => planNetworkConfig(ctx, group.networkConfig, config));
        return ops;
    }

    const actionable = (ops) => (Array.isArray(ops) ? ops : []).some((op) => op.status === 'change');

    // Runs only what the pre-check marked as a change. Each operation reads the config again first;
    // a failure is recorded and the next operation still runs, except when the login has expired.
    async function executeConfig(ctx, group, config, planned, mode = 'apply') {
        const close = mode === 'close';
        const details = [];
        for (const op of planned) {
            if (op.status !== 'change') continue;
            if (ctx.authFailed()) break;
            try {
                let outcome;
                const rule = group.resources.find((item) => item.channel === op.kind);
                if (close && op.kind === 'network') {
                    outcome = op.allPlacementIds
                        ? await executeAllPlacementClose(ctx, group.networkConfig, config, op)
                        : await executeNetworkClose(ctx, group.networkConfig, config);
                } else if (close && rule) outcome = await executeResourceRemoval(ctx, rule, config);
                else if (close) throw new Error('关闭功能不处理这一项');
                else if (op.kind === 'module') outcome = await executeModule(ctx, group.module, config);
                else if (op.kind === 'interfaces') outcome = await executeInterfaces(ctx, group.interfaces, config);
                else if (op.kind === 'network') outcome = await executeNetworkConfig(ctx, group.networkConfig, config);
                else outcome = await executeResource(ctx, rule, config);
                details.push({ kind: op.kind, label: op.label, ...outcome });
            } catch (error) {
                details.push({ kind: op.kind, label: op.label, status: 'failed', message: error.message,
                    written: Boolean(error.written || error.writeStarted), ...(error.backup ? { backup: error.backup } : {}) });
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
        .apicmob-gt-select-all { position: sticky; top: 0; z-index: 1; background: #fff; border-bottom: 1px solid #ebeef5; }
        .apicmob-gt-select-all:hover { background: #f5f7fa; }
        .apicmob-gt-select-all .el-checkbox { display: flex; align-items: center; padding: 0 20px; line-height: 36px; }
        .apicmob-gt-select-all .el-checkbox__label { display: flex; flex: 1; align-items: center; justify-content: space-between; gap: 14px; }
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
        .el-table .apicmob-gt-row--app td { background: #fafafa !important; }
        .apicmob-gt-block__head { display: flex; align-items: center; gap: 8px; margin: 4px 0 10px; }
        .apicmob-gt-block__title { color: #303133; font-weight: 600; }
        .apicmob-gt-block__head .el-button { margin-left: auto; }
        .apicmob-gt-size { display: flex; align-items: center; gap: 4px; }
        .apicmob-gt-size .el-input-number { width: 96px; }
        .apicmob-gt-placements { margin-bottom: 4px; }
        .apicmob-gt-placement-cell { display: flex; align-items: center; gap: 8px; }
        .apicmob-gt-placement-cell .el-switch { flex: none; }
        .apicmob-gt-placement-cell .el-input { flex: 1; min-width: 0; }
        .apicmob-gt-head__actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
        .apicmob-gt-head__actions .el-button + .el-button { margin-left: 0; }
        .apicmob-gt-import { padding: 4px 0; }
        .apicmob-gt-import__hint { color: #606266; font-size: 13px; line-height: 1.6; margin-bottom: 16px; }
        .apicmob-gt-import__drop { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
        .apicmob-gt-import__deps { padding: 12px 16px; background: #f8f9fa; border-radius: 4px; display: flex; flex-direction: column; gap: 10px; }
        .apicmob-gt-import__dep { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
        .apicmob-gt-import__dep-label { font-weight: 600; font-size: 13px; min-width: 72px; color: #303133; }
        .apicmob-gt-import__dep-wanted { color: #606266; font-size: 13px; }
        .apicmob-gt-import__select { width: 320px; }
    `;

    const FIELD_INPUTS = `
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
    `;

    const GROUPS_TEMPLATE = `
<d2-container type="card" class="apicmob-gt">
  <template slot="header">
    <div class="apicmob-gt-head">
      <div>
        <div class="apicmob-gt-head__title">功能组</div>
        <div class="apicmob-gt-head__desc">把要统一的模组字段、辅料、接口和集成位置保存为功能组；应用时再选择媒体、应用和活跃配置，先预检、再执行。“关闭”按同一功能组反向操作：移除辅料，关闭集成位置及其联盟位置。</div>
      </div>
      <div class="apicmob-gt-head__actions">
        <el-button size="small" icon="el-icon-upload2" @click="openImport">导入</el-button>
        <el-button size="small" icon="el-icon-download" :disabled="!shared.groups.length" @click="exportAll">导出全部</el-button>
        <el-button type="primary" size="small" icon="el-icon-plus" @click="openEditor()">新建功能组</el-button>
      </div>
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
    <el-table-column label="操作" width="400" fixed="right">
      <template slot-scope="{ row }">
        <el-button type="primary" size="mini" icon="el-icon-video-play" @click="openApply(row)">应用</el-button>
        <el-button type="danger" size="mini" plain icon="el-icon-switch-button" :disabled="!closable(row)" :title="closable(row) ? '移除辅料，关闭集成位置及其联盟位置' : '功能组没有辅料或集成位置，没有可关闭的内容'" @click="openApply(row, 'close')">关闭</el-button>
        <el-button size="mini" @click="openEditor(row)">编辑</el-button>
        <el-button size="mini" @click="duplicateGroup(row)">复制</el-button>
        <el-button size="mini" icon="el-icon-download" title="导出为 JSON，可发给其他人导入" @click="exportGroup(row)">导出</el-button>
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
          <span class="apicmob-gt-section__hint">选择模板，勾选字段并填写目标值；应用时字段已存在则写入值，缺字段或模板不同会解绑旧模组、按本模板重建并迁移原值。勾选分组会选中其下全部字段。</span>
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
                  ${FIELD_INPUTS}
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
          <span class="apicmob-gt-section__title">辅料</span>
          <span class="apicmob-gt-section__hint">可选。配置中已有相同资源标识和附加信息的辅料时保留原配置；没有时才添加所选版本。</span>
        </header>
        <div class="apicmob-gt-section__body">
          <div v-for="rule in editor.form.resources" :key="rule.channel" class="apicmob-gt-rule">
            <el-switch v-model="rule.enabled" @change="onResourceToggle(rule)" />
            <span class="apicmob-gt-rule__label">{{ rule.label }}</span>
            <template v-if="rule.enabled">
              <el-select :value="resourceKeyOf(rule)" size="small" filterable placeholder="选择辅料（资源标识 · 附加信息）" :loading="editor.directoryLoading" style="width: 340px" @focus="() => ensureDirectory().catch(() => {})" @change="value => onResourcePick(rule, value)">
                <el-option v-for="item in keyOptionsFor(rule)" :key="item.key" :label="item.label" :value="item.key">
                  <div class="apicmob-gt-option"><span>{{ item.resource }}</span><span class="apicmob-gt-option__sub">{{ item.remark || '无附加信息' }}{{ item.count ? ' · ' + item.count + ' 个版本' : '' }}</span></div>
                </el-option>
              </el-select>
              <el-select v-model="rule.targetId" size="small" filterable placeholder="目标版本" :loading="editor.directoryLoading" style="width: 280px" @focus="loadResourceOptions(rule)" @change="onTargetPick(rule)">
                <el-option v-for="item in rule.options" :key="item.id" :label="resourceLabel(item)" :value="String(item.id)">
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

      <section class="apicmob-gt-section" :class="{ 'is-open': editor.form.networkConfigEnabled }">
        <header class="apicmob-gt-section__head">
          <el-switch v-model="editor.form.networkConfigEnabled" @change="onNetworkConfigToggle" />
          <span class="apicmob-gt-section__title">集成位置</span>
          <span class="apicmob-gt-section__hint">应用时为每个配置所属应用确保联盟应用和联盟位置存在，再把联盟位置加入集成默认渠道。名称和广告位ID可分别加应用名前缀。</span>
        </header>
        <div v-if="editor.form.networkConfigEnabled" class="apicmob-gt-section__body">
          <el-select v-model="editor.form.networkConfig.networkId" filterable placeholder="选择联盟" size="small" :loading="editor.networksForEditorLoading" class="apicmob-gt-template" @change="onNetworkConfigChange">
            <el-option v-for="item in editor.networksForEditor" :key="item.id" :label="networkLabel(item)" :value="String(item.id)" />
          </el-select>
          <div v-if="editor.networkConfigError" class="apicmob-gt-error">{{ editor.networkConfigError }}</div>
          <el-table v-if="editor.form.networkConfig.placements.length" :data="editor.form.networkConfig.placements" size="mini" border class="apicmob-gt-placements">
            <el-table-column label="名称" min-width="230">
              <template slot-scope="{ row }">
                <div class="apicmob-gt-placement-cell">
                  <el-switch v-model="row.namePrefix" active-text="应用名前缀" />
                  <el-input v-model="row.nameTemplate" size="mini" placeholder="位置名称" />
                </div>
              </template>
            </el-table-column>
            <el-table-column label="广告位ID" min-width="230">
              <template slot-scope="{ row }">
                <div class="apicmob-gt-placement-cell">
                  <el-switch v-model="row.placementIdPrefix" active-text="应用名前缀" />
                  <el-input v-model="row.placementIdTemplate" size="mini" placeholder="广告位ID" />
                </div>
              </template>
            </el-table-column>
            <el-table-column label="分隔符" width="92">
              <template slot-scope="{ row }"><el-input v-model="row.separator" size="mini" maxlength="4" /></template>
            </el-table-column>
            <el-table-column label="类型" width="150">
              <template slot-scope="{ row }">
                <el-select v-model="row.typeId" size="mini" filterable placeholder="类型" @change="value => onPlacementTypePick(row, value)">
                  <el-option v-for="item in editor.typesForEditor" :key="item.id" :label="item.name" :value="String(item.id)" />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="尺寸（宽 × 高）" width="236">
              <template slot-scope="{ row }">
                <div class="apicmob-gt-size">
                  <el-input-number v-model="row.width" size="mini" :min="0" :precision="0" controls-position="right" />
                  <span>×</span>
                  <el-input-number v-model="row.height" size="mini" :min="0" :precision="0" controls-position="right" />
                </div>
              </template>
            </el-table-column>
            <el-table-column width="52" align="center">
              <template slot-scope="{ row }"><el-button type="text" icon="el-icon-delete" title="删除这一行" @click="removePlacementTemplate(row)" /></template>
            </el-table-column>
          </el-table>
          <div v-else class="apicmob-gt-sub">还没有位置模板，点击下方“添加位置模板”。</div>
          <el-button type="text" icon="el-icon-plus" @click="addPlacementTemplate">添加位置模板</el-button>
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

  <el-dialog :visible.sync="importer.visible" title="导入功能组" width="920px" top="6vh" append-to-body :close-on-click-modal="false" custom-class="apicmob-gt-dialog" @close="closeImport">
    <div v-if="importer.step === 0" class="apicmob-gt-import">
      <div class="apicmob-gt-import__hint">
        选择其他人导出的功能组 JSON 文件。导入时按名称和标识在本账号里重新匹配模组模板、辅料、接口和联盟，匹配不到的可以手动改选；
        导入始终新建功能组，不会覆盖已有配置，名称重复时自动加“（导入）”。
      </div>
      <div class="apicmob-gt-import__drop">
        <el-button type="primary" size="small" icon="el-icon-folder-opened" :loading="importer.loading" @click="$refs.importFile.click()">选择文件</el-button>
        <span class="apicmob-gt-sub">仅支持 .json，最大 2 MB</span>
      </div>
      <input ref="importFile" type="file" accept=".json,application/json" hidden @change="onImportFile">
    </div>

    <div v-else class="apicmob-gt-import">
      <div class="apicmob-gt-toolbar">
        <span class="apicmob-gt-sub">来自 {{ importSourceText }}，共 {{ importer.rows.length }} 个功能组</span>
        <el-button type="text" size="mini" @click="importer.step = 0">重新选择文件</el-button>
      </div>
      <el-table :data="importer.rows" size="small" border max-height="480" v-loading="importer.loading">
        <el-table-column type="expand">
          <template slot-scope="{ row }">
            <div class="apicmob-gt-import__deps">
              <div v-if="row.module" class="apicmob-gt-import__dep">
                <span class="apicmob-gt-import__dep-label">模组字段</span>
                <span class="apicmob-gt-import__dep-wanted">{{ row.module.fields.length }} 个字段<template v-if="row.module.templateName"> · {{ row.module.templateName }}</template></span>
              </div>
              <div v-for="dep in row.deps" :key="dep.kind + ':' + dep.slot" class="apicmob-gt-import__dep">
                <span class="apicmob-gt-import__dep-label">{{ dep.label }}</span>
                <span class="apicmob-gt-import__dep-wanted">{{ importWanted(dep) }}</span>
                <template v-if="dep.choice && !dep.editing">
                  <el-tag size="mini" type="success" effect="plain" disable-transitions>已匹配</el-tag>
                  <span class="apicmob-gt-sub">{{ importChosen(dep) }}</span>
                  <el-button type="text" size="mini" @click="dep.editing = true">改选</el-button>
                </template>
                <template v-else>
                  <el-select :value="dep.choice" filterable clearable size="mini" class="apicmob-gt-import__select" placeholder="选择本地对应项" @change="(value) => importPick(row, dep, value)">
                    <el-option v-for="option in dep.options" :key="option.value" :label="option.label" :value="option.value" />
                  </el-select>
                  <el-button v-if="dep.choice" type="text" size="mini" @click="dep.editing = false">取消</el-button>
                  <span v-if="dep.note" class="apicmob-gt-error">{{ dep.note }}</span>
                </template>
              </div>
              <span v-for="issue in importIssues(row)" :key="issue" class="apicmob-gt-error">{{ issue }}</span>
              <span v-if="!row.deps.length && !row.module" class="apicmob-gt-sub">这个功能组没有需要匹配的依赖。</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column width="48" align="center">
          <template slot="header">
            <el-checkbox :value="importAllSelected" :indeterminate="importSomeSelected" @change="toggleImportAll" />
          </template>
          <template slot-scope="{ row, $index }">
            <el-checkbox :value="!!importer.selected[String($index)]" @change="checked => toggleImportRow($index, checked)" />
          </template>
        </el-table-column>
        <el-table-column label="功能组" min-width="220">
          <template slot-scope="{ row }">
            <div class="apicmob-gt-name">{{ row.name }}</div>
            <div v-if="row.remark" class="apicmob-gt-sub">{{ row.remark }}</div>
          </template>
        </el-table-column>
        <el-table-column label="依赖" width="90" align="center">
          <template slot-scope="{ row }">{{ row.deps.length }} 项</template>
        </el-table-column>
        <el-table-column label="状态" width="150">
          <template slot-scope="{ row }">
            <el-tag v-if="!importMissing(row).length" size="mini" type="success" effect="plain" disable-transitions>可直接导入</el-tag>
            <el-tag v-else size="mini" type="warning" effect="plain" disable-transitions>{{ importMissing(row).length }} 项待选择</el-tag>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="!importer.rows.length" class="apicmob-gt-sub">还没有可导入的功能组。</div>
    </div>

    <div v-if="importer.error" class="apicmob-gt-error">{{ importer.error }}</div>
    <span slot="footer">
      <el-button size="small" @click="closeImport">取消</el-button>
      <el-button v-if="importer.step === 1" type="primary" size="small" :loading="importer.loading" :disabled="!importSelectedCount" @click="confirmImport">导入（{{ importSelectedCount }}）</el-button>
    </span>
  </el-dialog>

  <el-dialog :visible="!!session && session.visible" :title="session ? (session.mode === 'close' ? '关闭功能：' : '应用功能组：') + session.group.name : ''" width="1180px" top="4vh" append-to-body :close-on-click-modal="false" :close-on-press-escape="!running" :show-close="!running" :before-close="closeApply" custom-class="apicmob-gt-dialog apicmob-gt-apply">
    <template v-if="session">
      <div class="apicmob-gt-apply__summary">
        <el-tag v-for="item in sessionSummary" :key="item.key" size="small" :type="item.type" effect="plain" disable-transitions>{{ item.text }}</el-tag>
      </div>
      <el-steps :active="session.step" finish-status="success" simple class="apicmob-gt-steps">
        <el-step title="选择配置" icon="el-icon-s-grid" />
        <el-step title="预检（只读）" icon="el-icon-document-checked" />
        <el-step title="执行" icon="el-icon-video-play" />
      </el-steps>

      <div v-show="session.step === 0">
        <template v-if="session.mode === 'close'">
          <div v-if="session.group.networkConfig" class="apicmob-gt-toolbar">
            <el-checkbox v-model="session.closeAllPlacements">关闭该联盟的所有位置</el-checkbox>
            <span class="apicmob-gt-sub">仅限所选配置所属的应用，勾选后无需匹配位置名称或广告位 ID。</span>
          </div>
          <el-alert type="warning" show-icon :closable="false" class="apicmob-gt-alert" :title="closeHint" />
        </template>
        <el-form inline size="small" class="apicmob-gt-scope" @submit.native.prevent>
          <el-form-item label="系统">
            <el-select v-model="session.os" style="width: 110px" placeholder="全部" @change="onOsChange">
              <el-option label="全部" value="" />
              <el-option label="Android" value="android" />
              <el-option label="iOS" value="ios" />
            </el-select>
          </el-form-item>
          <el-form-item label="媒体">
            <el-select v-model="session.supplyIds" multiple collapse-tags filterable clearable reserve-keyword placeholder="选择媒体，可多选"
              :loading="session.suppliesLoading" style="width: 240px" @change="onSupplyChange"
              :filter-method="query => session.supplyQuery = query" @visible-change="session.supplyQuery = ''">
              <li v-if="supplyMenu.options.length" class="apicmob-gt-select-all" @mousedown.prevent @click.stop>
                <el-checkbox :value="supplyMenu.all" :indeterminate="supplyMenu.some" @change="selectAllSupplies">
                  {{ session.supplyQuery ? '全选搜索结果' : '全选媒体' }}
                  <span class="apicmob-gt-sub">{{ supplyMenu.count }} / {{ supplyMenu.options.length }}</span>
                </el-checkbox>
              </li>
              <el-option v-for="item in supplyMenu.options" :key="item.value" :label="item.label" :value="item.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="应用">
            <el-select v-model="session.appIds" multiple collapse-tags filterable clearable reserve-keyword placeholder="选择应用，可多选"
              :disabled="!session.supplyIds.length" :loading="session.appsLoading" style="width: 330px" @change="onAppsChange"
              :filter-method="query => session.appQuery = query" @visible-change="session.appQuery = ''">
              <li v-if="appMenu.options.length" class="apicmob-gt-select-all" @mousedown.prevent @click.stop>
                <el-checkbox :value="appMenu.all" :indeterminate="appMenu.some" @change="selectAllApps">
                  {{ session.appQuery ? '全选搜索结果' : '全选应用' }}
                  <span class="apicmob-gt-sub">{{ appMenu.count }} / {{ appMenu.options.length }}</span>
                </el-checkbox>
              </li>
              <el-option v-for="item in appMenu.options" :key="item.value" :label="item.label" :value="item.value" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-input v-model="session.keyword" size="small" clearable prefix-icon="el-icon-search" placeholder="配置、ID、媒体或应用" style="width: 200px" />
          </el-form-item>
        </el-form>
        <el-alert v-if="session.configsError" type="error" :title="session.configsError" show-icon :closable="false" class="apicmob-gt-alert" />
        <el-table :data="configTree" height="400" size="small" border row-key="key" :row-class-name="configRowClass" v-loading="session.configsLoading" element-loading-text="正在读取活跃配置…" :empty-text="session.appIds.length ? '没有活跃配置' : '选择媒体和应用后，这里列出活跃配置'">
          <el-table-column width="48" align="center">
            <template slot="header" slot-scope="scope"><el-checkbox :value="configsAll" :indeterminate="configsSome" :disabled="!visibleConfigs.length" @change="toggleAllConfigs" /></template>
            <template slot-scope="{ row }">
              <el-checkbox v-if="row.isApp" :value="appAll(row)" :indeterminate="appSome(row)" @change="checked => toggleApp(row, checked)" />
              <el-checkbox v-else :value="!!session.selected[row.key]" @change="checked => toggleConfig(row, checked)" />
            </template>
          </el-table-column>
          <el-table-column label="应用 / 配置" min-width="320">
            <template slot-scope="{ row }">
              <template v-if="row.isApp">
                <div class="apicmob-gt-name">{{ row.appName || ('应用 ' + row.appId) }}</div>
                <div class="apicmob-gt-sub">{{ row.supplyName }} · {{ osLabel(row.os) }} · 共 {{ row.children.length }} 个活跃配置</div>
              </template>
              <template v-else>
                <div class="apicmob-gt-name">{{ row.name || '未命名配置' }}</div>
                <div class="apicmob-gt-sub">ID {{ row.id }}<template v-if="row.moduleName"> · {{ row.moduleName }}</template></div>
              </template>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="80" align="center">
            <template slot-scope="{ row }">
              <el-tag v-if="!row.isApp" size="mini" :type="row.status === 'active' ? 'success' : 'info'">{{ row.status === 'active' ? '启用' : '暂停' }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="活跃度" width="150">
            <template slot-scope="{ row }">
              <span v-if="!row.isApp" class="apicmob-gt-sub" :title="activityTitle(row)">{{ activityText(row) }}</span>
            </template>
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
                    <el-button v-if="item.backup" type="text" size="mini" @click="downloadBackup(item.backup)">下载原模组备份</el-button>
                  </div>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="配置" min-width="220">
            <template slot-scope="{ row }">
              <div class="apicmob-gt-name">{{ row.config.name || '未命名配置' }}</div>
              <div class="apicmob-gt-sub">{{ row.config.appName }} · ID {{ row.config.id }}</div>
              <div class="apicmob-gt-sub">{{ row.config.supplyName }} · {{ osLabel(row.config.os) }}</div>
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
              <el-button v-if="backupOf(row)" type="text" size="mini" @click.stop="downloadBackup(backupOf(row))">下载原模组备份</el-button>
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
          <el-button :type="session.mode === 'close' ? 'danger' : 'primary'" size="small" :disabled="session.preview.loading || !previewStats.change" @click="startRun">{{ session.mode === 'close' ? '开始关闭' : '开始执行' }}（{{ previewStats.change }}）</el-button>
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
                    resource: '', remark: '', targetId: '', target: null, options: [] })),
                interfacesEnabled: false, interfaces: [],
                networkConfigEnabled: false,
                networkConfig: { networkId: '', networkName: '', placements: [] }
            },
            templates: [], templatesLoading: false, templatesError: '', activeTemplateId: '',
            tree: [], expandedKeys: [], treeLoading: false, treeError: '', treeFilter: '', catalog: {},
            directory: [], directoryLoading: false, directoryError: '',
            networksForEditor: [], networksForEditorLoading: false, typesForEditor: [], networkConfigError: ''
        };
    }

    const pickResource = (row) => row && ({ id: row.id, resource: row.resource, resource_ver: row.resource_ver,
        remark: row.remark ?? '', description: row.description ?? '', status: row.status });
    // A 辅料 is chosen by its resource key: 资源标识 + 附加信息.
    const resourceKeyOf = (rule) => `${text(rule && rule.resource)}\u0000${String((rule && rule.remark) ?? '')}`;
    const pickInterface = (row) => ({ id: row.id, api: text(row.api), route: text(row.route), name: text(row.name),
        domain_group: text(row.domain_group), timeout: row.timeout ?? '' });

    function emptyImporter() {
        return { visible: false, step: 0, loading: false, error: '', meta: null, rows: [], dirs: null, selected: {} };
    }

    function createSession(group, mode = 'apply') {
        return {
            visible: true, group, mode: mode === 'close' ? 'close' : 'apply', closeAllPlacements: false, step: 0,
            supplies: [], suppliesLoading: false, supplyIds: [], supplyQuery: '', os: '',
            apps: [], appsLoading: false, appIds: [], appQuery: '',
            configs: [], configsLoading: false, configsError: '', excluded: {}, selected: {}, keyword: '', generation: 0,
            preview: { loading: false, done: 0, total: 0, rows: [], error: '' }, onlyChanges: false,
            run: { running: false, stopRequested: false, done: 0, total: 0, finished: false, error: '' }
        };
    }

    // Use the same matched rows for rendering and selection. The checkbox is not an option ID.
    function scopeMenu(rows, labelOf, query, selectedIds) {
        const term = text(query).toLowerCase();
        const selected = new Set(selectedIds);
        const options = [];
        let count = 0;
        for (const row of rows) {
            const label = labelOf(row);
            if (term && !label.toLowerCase().includes(term)) continue;
            const value = id(row.id);
            options.push({ label, value });
            if (selected.has(value)) count++;
        }
        return { options, count, all: count > 0 && count === options.length, some: count > 0 && count < options.length };
    }

    function toggleMenuSelection(selectedIds, options, checked) {
        const selected = new Set(selectedIds);
        for (const { value } of options) {
            if (checked) selected.add(value);
            else selected.delete(value);
        }
        return [...selected];
    }

    function createGroupsPage(ctx) {
        return {
            name: PAGES[0].name,
            template: GROUPS_TEMPLATE,
            data() {
                return {
                    shared: ctx.state, editor: emptyEditor(), importer: emptyImporter(),
                    picker: { visible: false, loading: false, error: '', keyword: '', rows: [], selected: {} },
                    treeProps: { label: 'name', children: 'children' }
                };
            },
            computed: {
                session() { return this.shared.session; },
                running() { return Boolean(this.session && this.session.run.running); },
                showErrors() { return this.editor.attempted; },
                anyResource() { return this.editor.form.resources.some((rule) => rule.enabled); },
                // Distinct 资源标识 + 附加信息 pairs from the active resource directory, for the picker.
                resourceKeyOptions() {
                    const map = new Map();
                    this.editor.directory.forEach((row) => {
                        if (!row || row.status !== 'active' || !text(row.resource)) return;
                        const remark = String(row.remark ?? '');
                        const key = `${text(row.resource)}\u0000${remark}`;
                        if (!map.has(key)) map.set(key, { key, resource: text(row.resource), remark, count: 0 });
                        map.get(key).count++;
                    });
                    return [...map.values()]
                        .map((item) => ({ ...item, label: `${item.resource} · ${item.remark || '无附加信息'}` }))
                        .sort((a, b) => a.label.localeCompare(b.label));
                },
                editorError() {
                    const form = this.editor.form;
                    if (!text(form.name)) return '请填写功能组名称';
                    if (!form.moduleEnabled && !this.anyResource && !form.interfacesEnabled && !form.networkConfigEnabled) {
                        return '请至少开启一项：模组字段、辅料、接口或集成位置';
                    }
                    if (form.moduleEnabled) {
                        if (!form.templateId) return '请选择模组模板';
                        if (!form.fields.length) return '请勾选要设置的模组字段';
                        if (form.fields.some((field) => this.fieldError(field))) return '有字段值不符合要求，请按提示修改';
                    }
                    const rule = form.resources.find((item) => item.enabled && (!text(item.resource) || !id(item.targetId)));
                    if (rule) return `${rule.label}：请选择辅料和目标版本`;
                    if (form.interfacesEnabled && !form.interfaces.length) return '请选择要添加的接口';
                    if (form.networkConfigEnabled) {
                        if (!id(form.networkConfig.networkId)) return '集成位置：请选择联盟';
                        if (!form.networkConfig.placements.length) return '集成位置：请至少添加一个位置模板';
                        for (const item of form.networkConfig.placements) {
                            if (!text(item.nameTemplate)) return '集成位置：请填写位置名称';
                            if (!text(item.placementIdTemplate)) return '集成位置：请填写广告位ID';
                            if (!id(item.typeId)) return '集成位置：请选择广告位类型';
                        }
                        const names = form.networkConfig.placements.map((item) => text(item.nameTemplate));
                        if (new Set(names).size !== names.length) return '集成位置：位置名称不能重复';
                        const placementIds = form.networkConfig.placements.map((item) => text(item.placementIdTemplate));
                        if (new Set(placementIds).size !== placementIds.length) return '集成位置：广告位ID不能重复';
                    }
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
                filteredApps() {
                    const session = this.session;
                    if (!session) return [];
                    return session.os ? session.apps.filter((app) => app.os === session.os) : session.apps;
                },
                supplyMenu() {
                    const { supplies, supplyQuery, supplyIds } = this.session;
                    return scopeMenu(supplies, (row) => text(row.name) || `媒体 ${row.id}`, supplyQuery, supplyIds);
                },
                appMenu() {
                    const { appQuery, appIds } = this.session;
                    return scopeMenu(this.filteredApps, this.appLabel, appQuery, appIds);
                },
                visibleConfigs() {
                    const session = this.session;
                    if (!session) return [];
                    const keyword = text(session.keyword).toLowerCase();
                    if (!keyword) return session.configs;
                    return session.configs.filter((row) => [row.name, row.id, row.appName, row.moduleName, row.supplyName]
                        .some((value) => String(value ?? '').toLowerCase().includes(keyword)));
                },
                // One row per app: the app row aggregates its configs instead of repeating the app per config.
                configTree() {
                    const map = new Map();
                    this.visibleConfigs.forEach((config) => {
                        const key = 'app:' + config.appId;
                        if (!map.has(key)) {
                            map.set(key, { key, isApp: true, appId: config.appId, appName: config.appName,
                                supplyName: config.supplyName, os: config.os, children: [] });
                        }
                        map.get(key).children.push(config);
                    });
                    return [...map.values()];
                },
                selectedCount() { return this.session ? this.session.configs.filter((row) => this.session.selected[row.key]).length : 0; },
                configsAll() { return this.visibleConfigs.length > 0 && this.visibleConfigs.every((row) => this.session.selected[row.key]); },
                configsSome() { return !this.configsAll && this.visibleConfigs.some((row) => this.session.selected[row.key]); },
                excludedText() {
                    const excluded = this.session ? this.session.excluded : {};
                    const parts = Object.keys(excluded).map((label) => `${label} ${excluded[label]} 个`);
                    return parts.length ? `（本次已排除：${parts.join('、')}）` : '';
                },
                sessionSummary() {
                    const session = this.session;
                    if (!session) return [];
                    return session.mode === 'close' ? summarizeClose(session.group, session.closeAllPlacements) : summarizeGroup(session.group);
                },
                closeHint() {
                    const { group, closeAllPlacements } = this.session;
                    const parts = [];
                    if (group.resources.length) parts.push('从所选配置中移除功能组的辅料（相同资源标识和附加信息的所有版本）。');
                    if (group.networkConfig) parts.push(closeAllPlacements
                        ? '暂停该联盟的所有位置。若集成下还有其他联盟启用，保留该集成，否则一并暂停。重新应用功能组只会恢复模板内的位置及集成。'
                        : '按模板暂停联盟位置及对应集成，影响配置所属的整个应用。重新应用功能组可再启用。');
                    return parts.join('') + '模组字段和接口不变。';
                },
                opColumns() {
                    const group = this.session ? this.session.group : null;
                    if (!group) return [];
                    const apply = this.session.mode !== 'close';
                    const columns = [];
                    if (apply && group.module) columns.push({ kind: 'module', label: '模组字段' });
                    group.resources.forEach((rule) => columns.push({ kind: rule.channel, label: channelLabel(rule.channel) }));
                    if (apply && group.interfaces.length) columns.push({ kind: 'interfaces', label: '接口' });
                    if (group.networkConfig) columns.push({ kind: 'network', label: this.session.closeAllPlacements ? '联盟位置及集成' : '集成位置' });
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
                    const close = this.session && this.session.mode === 'close';
                    const parts = [`${stats.change} 个配置需要${close ? '关闭' : '修改'}`, `${stats.same} 个无需修改或跳过`];
                    if (stats.error) parts.push(`${stats.error} 个无法处理`);
                    return parts.join('，') + (close
                        ? '。展开行可查看各配置的关闭明细。'
                        : '。展开行可查看每个字段的当前值和目标值。');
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
                    if (session.step === 0) return `已选 ${session.supplyIds.length} 个媒体，${session.appIds.length} / ${this.filteredApps.length} 个应用，${this.selectedCount} / ${session.configs.length} 个活跃配置`;
                    if (session.step === 1) return session.preview.loading ? '' : `共预检 ${session.preview.rows.length} 个配置`;
                    return session.run.running ? '执行中请勿关闭页面；停止会在当前配置完成后生效' : '';
                },
                // ── Import computed ───────────────────────────────────────────
                importSourceText() {
                    const meta = this.importer.meta;
                    if (!meta) return '文件';
                    const source = meta.source;
                    const host = source && text(source.host);
                    const v = source && text(source.cmsVersion);
                    return [host, v ? `v${v}` : ''].filter(Boolean).join(' ') || '文件';
                },
                importAllSelected() {
                    const rows = this.importer.rows;
                    return rows.length > 0 && rows.every((_, i) => this.importer.selected[String(i)]);
                },
                importSomeSelected() {
                    return !this.importAllSelected && this.importer.rows.some((_, i) => this.importer.selected[String(i)]);
                },
                importSelectedCount() {
                    return Object.keys(this.importer.selected).filter((key) => this.importer.selected[key]).length;
                }
            },
            watch: {
                'editor.treeFilter'(value) {
                    if (this.$refs.fieldTree) this.$refs.fieldTree.filter(value);
                }
            },
            methods: {
                summaryOf: summarizeGroup,
                closable,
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
                osLabel,
                appLabel(app) {
                    return [text(app.name) || `应用 ${app.id}`, osLabel(app.os), app.supplyName, text(app.bundle_id)].filter(Boolean).join(' · ');
                },
                resourceLabel(item) { return `${item.resource} · ${versionText(item.resource_ver)}${item.description ? ' · ' + item.description : ''}`; },
                previewRowClass({ row }) { return row.result && row.result.status === 'running' ? 'apicmob-gt-row--running' : ''; },
                backupOf(row) {
                    const item = row.result && Array.isArray(row.result.details)
                        ? row.result.details.find((detail) => detail.backup) : null;
                    return item ? item.backup : null;
                },
                downloadBackup(backup) {
                    const doc = ctx.win.document;
                    const blob = new ctx.win.Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
                    const url = ctx.win.URL.createObjectURL(blob);
                    const link = doc.createElement('a');
                    link.href = url;
                    link.download = backupFileName(backup);
                    doc.body.appendChild(link);
                    link.click();
                    link.remove();
                    ctx.win.setTimeout(() => ctx.win.URL.revokeObjectURL(url), 5000);
                },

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

                // ── Export ────────────────────────────────────────────────────
                downloadJson(filename, data) {
                    const doc = ctx.win.document;
                    const blob = new ctx.win.Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                    const url = ctx.win.URL.createObjectURL(blob);
                    const link = doc.createElement('a');
                    link.href = url;
                    link.download = filename;
                    doc.body.appendChild(link);
                    link.click();
                    link.remove();
                    ctx.win.setTimeout(() => ctx.win.URL.revokeObjectURL(url), 5000);
                },
                exportGroup(group) {
                    const stamp = new Date().toISOString();
                    const meta = { host: text(ctx.win.location && ctx.win.location.hostname), cmsVersion: text(ctx.cmsVersion && ctx.cmsVersion()), now: Date.now() };
                    this.downloadJson(groupFileName(group.name, stamp), buildExportDoc([group], meta));
                    this.$message.success('已导出');
                },
                exportAll() {
                    const groups = this.shared.groups;
                    if (!groups.length) return;
                    const stamp = new Date().toISOString();
                    const meta = { host: text(ctx.win.location && ctx.win.location.hostname), cmsVersion: text(ctx.cmsVersion && ctx.cmsVersion()), now: Date.now() };
                    const label = `全部-${groups.length}个`;
                    this.downloadJson(groupFileName(label, stamp), buildExportDoc(groups, meta));
                    this.$message.success(`已导出 ${groups.length} 个功能组`);
                },

                // ── Import ────────────────────────────────────────────────────
                openImport() {
                    this.importer = emptyImporter();
                    this.importer.visible = true;
                },
                closeImport() {
                    this.importer.visible = false;
                    if (this.$refs.importFile) this.$refs.importFile.value = '';
                },
                async onImportFile(event) {
                    const input = event.target;
                    const file = input && input.files && input.files[0];
                    // Cleared right away so picking the same file again still fires a change event.
                    if (input) input.value = '';
                    if (!file) return;
                    if (file.size > MAX_IMPORT_BYTES) {
                        this.importer.error = `文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），最大支持 2 MB`;
                        return;
                    }
                    this.importer.loading = true;
                    this.importer.error = '';
                    try {
                        const text = await readFileText(ctx.win, file);
                        await this.importText(text);
                    } catch (error) {
                        this.importer.error = '读取文件失败：' + error.message;
                    } finally {
                        this.importer.loading = false;
                    }
                },
                async importText(input) {
                    const parsed = parseImportDoc(input);
                    if (parsed.error) { this.importer.error = parsed.error; return; }
                    this.importer.meta = parsed.meta;
                    this.importer.error = '';
                    this.importer.loading = true;
                    try {
                        const [templates, resources, interfaces, networks] = await Promise.all([
                            ctx.loadTemplates().catch(() => []),
                            ctx.loadDirectory().catch(() => []),
                            ctx.loadInterfaces().catch(() => []),
                            ctx.loadNetworks().catch(() => [])
                        ]);
                        // Placement types only exist inside one network; read them for every network so a
                        // group whose network is resolved by name has its type candidates ready, and a
                        // later manual network change does not need another round trip.
                        const typesMap = {};
                        await Promise.all((Array.isArray(networks) ? networks : []).filter((row) => id(row.id))
                            .map(async (row) => {
                                try { typesMap[id(row.id)] = await ctx.loadNetworkTypes(id(row.id)); }
                                catch { typesMap[id(row.id)] = []; }
                            }));
                        this.importer.dirs = { templates, resources, interfaces, networks, types: typesMap };
                        const inspected = inspectImportGroups(parsed.groups, this.importer.dirs);
                        // Load template fields for matched templates to validate fields.
                        const matchedTemplateIds = new Set();
                        inspected.forEach((row) => {
                            const dep = row.deps.find((d) => d.kind === 'template');
                            if (dep && dep.choice) matchedTemplateIds.add(dep.choice);
                        });
                        const fieldTrees = {};
                        await Promise.all([...matchedTemplateIds].map(async (tid) => {
                            try { fieldTrees[tid] = await ctx.loadTemplateFields(tid); } catch { fieldTrees[tid] = null; }
                        }));
                        const checked = checkImportModuleFields(inspected, fieldTrees);
                        this.importer.rows = checked;
                        this.importer.selected = Object.fromEntries(checked.map((_, i) => [String(i), true]));
                        this.importer.step = 1;
                    } catch (error) {
                        this.importer.error = '加载目录失败：' + error.message;
                    } finally {
                        this.importer.loading = false;
                    }
                },
                importWanted(dep) {
                    if (dep.kind === 'resource') return `${dep.wanted.resource || '未知'} · ${dep.wanted.remark || '无附加信息'} · ${versionText(dep.wanted.version)}`;
                    if (dep.kind === 'interface') return [dep.wanted.api, dep.wanted.route].filter(Boolean).join(' · ');
                    if (dep.kind === 'network') return dep.wanted.name || dep.wanted.id || '未知';
                    if (dep.kind === 'placementType') return dep.wanted.name || dep.wanted.code || '未知';
                    if (dep.kind === 'template') return dep.wanted.name || dep.wanted.id || '未知';
                    return '';
                },
                importChosen(dep) {
                    const option = dep.options.find((item) => item.value === dep.choice);
                    return option ? option.label : dep.choice;
                },
                importMissing(row) {
                    return (row.deps || []).filter((dep) => !dep.choice);
                },
                importIssues(row) {
                    return Array.isArray(row.issues) ? row.issues : [];
                },
                toggleImportRow(index, checked) {
                    this.$set(this.importer.selected, String(index), checked);
                },
                toggleImportAll(checked) {
                    const sel = {};
                    this.importer.rows.forEach((_, i) => { sel[String(i)] = checked; });
                    this.importer.selected = sel;
                },
                async importPick(row, dep, value) {
                    dep.choice = value || '';
                    dep.editing = false;
                    const index = this.importer.rows.indexOf(row);
                    // A template change re-checks the module fields against the newly chosen template.
                    if (dep.kind === 'template') {
                        const trees = {};
                        if (dep.choice) {
                            try { trees[dep.choice] = await ctx.loadTemplateFields(dep.choice); }
                            catch { trees[dep.choice] = null; }
                        }
                        const [checked] = checkImportModuleFields([row], trees);
                        if (index >= 0) this.$set(this.importer.rows, index, checked);
                        return;
                    }
                    // A network change rebuilds placement type candidates and clears the type choices.
                    if (dep.kind === 'network') {
                        const typeDeps = row.deps.filter((d) => d.kind === 'placementType');
                        if (!value) {
                            typeDeps.forEach((d) => { d.options = []; d.choice = ''; d.note = '请先选择联盟'; });
                            return;
                        }
                        let typeRows = this.importer.dirs && this.importer.dirs.types && this.importer.dirs.types[value];
                        if (!typeRows) {
                            try { typeRows = await ctx.loadNetworkTypes(value); if (this.importer.dirs) this.importer.dirs.types[value] = typeRows; }
                            catch { typeRows = []; }
                        }
                        const sourceNetwork = row.source && row.source.networkConfig;
                        const rebuilt = buildPlacementTypeDeps(sourceNetwork, typeRows);
                        typeDeps.forEach((d, i) => {
                            const fresh = rebuilt[i] || { options: [], choice: '', note: '' };
                            d.options = fresh.options;
                            d.choice = fresh.choice;
                            d.note = fresh.note;
                        });
                    }
                },
                async confirmImport() {
                    const rows = this.importer.rows;
                    const selected = rows.filter((_, i) => this.importer.selected[String(i)]);
                    if (!selected.length) return;
                    const { groups, dropped, skipped } = buildImportedGroups(selected, this.shared.groups);
                    if (!groups.length) {
                        this.importer.error = '没有可导入的功能组（依赖均未解析）';
                        return;
                    }
                    if (dropped.length || skipped.length) {
                        const parts = [`将导入 ${groups.length} 个功能组`];
                        if (dropped.length) parts.push(`${dropped.length} 项依赖无法解析会被丢弃`);
                        if (skipped.length) parts.push(`${skipped.length} 个功能组没有可导入的内容`);
                        try {
                            await this.$confirm(parts.join('，') + '。展开每行可查看具体缺了什么。', '确认导入',
                                { type: 'warning', confirmButtonText: '导入', cancelButtonText: '取消' });
                        } catch { return; }
                    }
                    const all = [...this.shared.groups, ...groups];
                    if (this.persist(all)) {
                        this.$message.success(`已导入 ${groups.length} 个功能组`);
                        this.closeImport();
                    }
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
                            Object.assign(rule, { enabled: true, resource: saved.resource, remark: saved.remark,
                                targetId: id(saved.targetId), target: saved.target ? pickResource(saved.target) : null });
                        });
                        editor.form.interfacesEnabled = group.interfaces.length > 0;
                        editor.form.interfaces = group.interfaces.map(pickInterface);
                        if (group.networkConfig) {
                            editor.form.networkConfigEnabled = true;
                            editor.form.networkConfig = {
                                networkId: id(group.networkConfig.networkId),
                                networkName: group.networkConfig.networkName,
                                placements: group.networkConfig.placements.map((item) => ({ ...item }))
                            };
                        }
                    }
                    editor.snapshot = JSON.stringify(this.formSnapshot(editor.form));
                    this.editor = editor;
                    if (editor.form.moduleEnabled) {
                        await this.loadTemplates();
                        await this.loadTree(editor.form.templateId, true);
                    }
                    if (this.anyResource) {
                        await this.ensureDirectory().catch(() => {});
                        for (const rule of editor.form.resources) {
                            if (rule.enabled) await this.loadResourceOptions(rule);
                        }
                    }
                    if (editor.form.networkConfigEnabled) await this.loadNetworksForEditor();
                },
                formSnapshot(form) {
                    const network = form.networkConfig;
                    return [form.name, form.remark, form.moduleEnabled, form.templateId,
                        form.fields.map((field) => [field.key, serializeValue(field, field.ui).value]),
                        form.resources.map((rule) => [rule.enabled, rule.resource, rule.remark, rule.targetId]),
                        form.interfacesEnabled, form.interfaces.map((item) => id(item.id)),
                        form.networkConfigEnabled, network.networkId,
                        network.placements.map((item) => [item.nameTemplate, item.namePrefix, item.placementIdTemplate,
                            item.placementIdPrefix, item.separator, item.typeId, item.width, item.height])];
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
                resourceKeyOf,
                // The saved rule stays selectable even if its 辅料 is no longer in the active directory.
                keyOptionsFor(rule) {
                    const options = this.resourceKeyOptions;
                    const key = resourceKeyOf(rule);
                    if (text(rule.resource) && !options.some((item) => item.key === key)) {
                        return [{ key, resource: rule.resource, remark: rule.remark || '', count: 0,
                            label: `${rule.resource} · ${rule.remark || '无附加信息'}` }, ...options];
                    }
                    return options;
                },
                async ensureDirectory() {
                    const editor = this.editor;
                    if (editor.directory.length) return editor.directory;
                    editor.directoryLoading = true;
                    editor.directoryError = '';
                    try {
                        const rows = await ctx.loadDirectory();
                        if (editor === this.editor) editor.directory = Array.isArray(rows) ? rows : [];
                        return editor.directory;
                    } catch (error) {
                        if (editor === this.editor) editor.directoryError = '读取辅料目录失败：' + error.message;
                        throw error;
                    } finally {
                        if (editor === this.editor) editor.directoryLoading = false;
                    }
                },
                onResourcePick(rule, key) {
                    const item = this.keyOptionsFor(rule).find((option) => option.key === key);
                    rule.resource = item ? item.resource : '';
                    rule.remark = item ? item.remark : '';
                    rule.targetId = '';
                    rule.target = null;
                    rule.options = [];
                    if (text(rule.resource)) this.loadResourceOptions(rule);
                },
                async loadResourceOptions(rule) {
                    const editor = this.editor;
                    editor.directoryError = '';
                    if (!text(rule.resource)) {
                        rule.options = rule.target ? [rule.target] : [];
                        return;
                    }
                    editor.directoryLoading = true;
                    try {
                        const rows = editor.directory.length ? editor.directory : await this.ensureDirectory();
                        const options = rows.filter((row) => text(row.resource) === text(rule.resource)
                            && String(row.remark ?? '') === String(rule.remark ?? '') && row.status === 'active');
                        if (rule.target && !options.some((row) => id(row.id) === id(rule.target.id))) options.unshift(rule.target);
                        rule.options = options;
                        if (!options.length) editor.directoryError = `没有符合条件且启用中的辅料版本：${rule.resource}`;
                    } catch {
                        // ensureDirectory has already shown the read failure.
                    } finally {
                        editor.directoryLoading = false;
                    }
                },
                onResourceToggle(rule) {
                    if (!rule.enabled) return;
                    this.ensureDirectory().catch(() => {});
                    if (text(rule.resource)) this.loadResourceOptions(rule);
                },
                onTargetPick(rule) {
                    rule.target = rule.options.find((row) => id(row.id) === id(rule.targetId)) || rule.target;
                },
                async loadNetworksForEditor() {
                    const editor = this.editor;
                    if (editor.networksForEditorLoading) return;
                    editor.networksForEditorLoading = true;
                    editor.networkConfigError = '';
                    try {
                        editor.networksForEditor = await ctx.loadNetworks();
                        const form = editor.form.networkConfig;
                        const preferred = editor.networksForEditor.find((item) => text(item.network).toLowerCase() === 'appicdsp');
                        if (!id(form.networkId) && preferred) form.networkId = String(preferred.id);
                        if (id(form.networkId)) await this.loadNetworkTypes();
                    } catch (error) {
                        editor.networkConfigError = '读取联盟失败：' + error.message;
                    } finally {
                        editor.networksForEditorLoading = false;
                    }
                },
                async loadNetworkTypes() {
                    const editor = this.editor;
                    const form = editor.form.networkConfig;
                    editor.typesForEditor = [];
                    if (!id(form.networkId)) return;
                    try {
                        editor.typesForEditor = await ctx.loadNetworkTypes(form.networkId);
                    } catch (error) {
                        editor.networkConfigError = '读取广告位类型失败：' + error.message;
                    }
                },
                onNetworkConfigToggle(enabled) {
                    if (enabled && !this.editor.networksForEditor.length) this.loadNetworksForEditor();
                },
                onNetworkConfigChange(networkId) {
                    const editor = this.editor;
                    const form = editor.form.networkConfig;
                    form.networkId = id(networkId);
                    const network = editor.networksForEditor.find((item) => id(item.id) === id(networkId));
                    if (network) form.networkName = networkLabelOf(network);
                    this.loadNetworkTypes();
                },
                addPlacementTemplate() {
                    this.editor.form.networkConfig.placements.push({
                        key: newGroupId(), nameTemplate: '', placementIdTemplate: '',
                        namePrefix: true, placementIdPrefix: false, separator: '-',
                        typeId: '', typeName: '', typeCode: '', width: 0, height: 0
                    });
                },
                onPlacementTypePick(row, typeId) {
                    const type = this.editor.typesForEditor.find((item) => id(item.id) === id(typeId)) || null;
                    row.typeId = id(typeId);
                    row.typeName = type ? text(type.name) : '';
                    row.typeCode = typeCodeOf(type);
                },
                removePlacementTemplate(row) {
                    const placements = this.editor.form.networkConfig.placements;
                    placements.splice(placements.indexOf(row), 1);
                },
                networkLabel: networkLabelOf,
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
                            .map((rule) => ({ channel: rule.channel, resource: rule.resource, remark: rule.remark,
                                targetId: rule.targetId, target: rule.target })),
                        interfaces: form.interfacesEnabled ? form.interfaces : [],
                        networkConfig: form.networkConfigEnabled ? {
                            networkId: form.networkConfig.networkId, networkName: form.networkConfig.networkName,
                            placements: form.networkConfig.placements.map((item) => ({ ...item }))
                        } : null,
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
                async openApply(group, mode = 'apply') {
                    if (this.running) {
                        this.session.visible = true;
                        return;
                    }
                    if (mode === 'close' && !closable(group)) return;
                    this.shared.session = createSession(clone(group), mode);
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
                selectAllSupplies(checked = true) {
                    this.session.supplyIds = toggleMenuSelection(this.session.supplyIds, this.supplyMenu.options, checked);
                    return this.onSupplyChange();
                },
                async onSupplyChange() {
                    const session = this.session;
                    ctx.win.clearTimeout(this.appsTimer);
                    const generation = ++session.generation;
                    session.apps = [];
                    session.appIds = [];
                    session.appQuery = '';
                    session.configs = [];
                    session.selected = {};
                    session.excluded = {};
                    session.configsError = '';
                    session.configsLoading = false;
                    session.appsLoading = Boolean(session.supplyIds.length);
                    if (!session.appsLoading) return;
                    try {
                        const apps = await readScopeApps(ctx, session.supplies, session.supplyIds);
                        if (generation === session.generation) session.apps = apps;
                    } catch (error) {
                        if (generation === session.generation) session.configsError = '读取应用失败：' + error.message;
                    } finally {
                        if (generation === session.generation) session.appsLoading = false;
                    }
                },
                onOsChange() {
                    const session = this.session;
                    const allowed = new Set(this.filteredApps.map((app) => app.id));
                    const retained = session.appIds.filter((appId) => allowed.has(appId));
                    if (retained.length === session.appIds.length) return;
                    session.appIds = retained;
                    this.onAppsChange();
                },
                onAppsChange() {
                    // Discard deselected apps immediately, including during the debounced reload.
                    const session = this.session;
                    session.generation++;
                    const selected = new Set(session.appIds);
                    session.configs = session.configs.filter((config) => selected.has(config.appId));
                    session.configsLoading = true;
                    ctx.win.clearTimeout(this.appsTimer);
                    this.appsTimer = ctx.win.setTimeout(() => this.loadConfigs(), 350);
                },
                selectAllApps(checked = true) {
                    this.session.appIds = toggleMenuSelection(this.session.appIds, this.appMenu.options, checked);
                    this.onAppsChange();
                },
                async loadConfigs() {
                    const session = this.session;
                    if (!session) return;
                    const generation = ++session.generation;
                    session.configsError = '';
                    const selected = new Set(session.appIds);
                    const apps = this.filteredApps.filter((app) => selected.has(app.id));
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
                            { supply_app_id: id(app.id), keyword: '' })).map((raw) => normalizeConfig(raw, app)),
                            () => generation !== session.generation);
                        if (generation !== session.generation) return;
                        const excluded = {};
                        const seen = new Set();
                        const configs = lists.flat().filter((config) => {
                            if (!config.id || seen.has(config.id)) throw new Error('配置 ID 缺失或重复，请重新选择应用');
                            seen.add(config.id);
                            if (config.type === ACTIVE_CONFIG_TYPE) return true;
                            const label = CONFIG_TYPE_LABELS[config.type] || '其他';
                            excluded[label] = (excluded[label] || 0) + 1;
                            return false;
                        });
                        // A config keeps the choice made before the app list changed; new ones start checked when enabled.
                        const previous = session.selected;
                        configs.forEach((config) => {
                            config.activity = [2, 3].includes(config.type) ? { state: 'loading' } : { state: 'na' };
                        });
                        session.configs = configs;
                        session.excluded = excluded;
                        session.selected = Object.fromEntries(configs.map((config) => [config.key,
                            config.key in previous ? Boolean(previous[config.key]) : config.status === 'active']));
                        this.loadActivities(configs, session);
                    } catch (error) {
                        if (generation === session.generation) {
                            session.configs = [];
                            session.excluded = {};
                            session.configsError = '读取配置失败：' + error.message;
                        }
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
                appAll(row) {
                    return row.children.length > 0 && row.children.every((config) => this.session.selected[config.key]);
                },
                appSome(row) {
                    return !this.appAll(row) && row.children.some((config) => this.session.selected[config.key]);
                },
                toggleApp(row, checked) {
                    row.children.forEach((config) => this.toggleConfig(config, checked));
                },
                configRowClass({ row }) { return row.isApp ? 'apicmob-gt-row--app' : ''; },
                activityText(config) {
                    const activity = config.activity;
                    if (!activity || activity.state === 'loading') return [2, 3].includes(config.type) ? '读取中…' : '不适用';
                    if (activity.state === 'na') return '不适用';
                    if (activity.state === 'error') return '读取失败';
                    if (!activity.count) return '无活跃版本';
                    return `${activity.total}（${activity.count} 个版本）`;
                },
                activityTitle(config) {
                    const activity = config.activity || {};
                    if (activity.state === 'error') return activity.message;
                    if (activity.state === 'ok') return `已分配版本中活跃度大于 0 的合计 ${activity.total}`;
                    return '';
                },
                // 活跃度 is the sum of the config's allocated versions' activity, as in the resource reference list.
                async loadActivities(configs, session) {
                    const generation = session.generation;
                    try {
                        await mapLimit(configs, CONCURRENCY, async (config) => {
                            if (![2, 3].includes(config.type)) {
                                config.activity = { state: 'na' };
                                return;
                            }
                            try {
                                const versions = listOf(await ctx.request('sdk', '/sdk/config/version/select',
                                    { params: { config_id: config.id } }));
                                if (versions.some((row) => !Number.isFinite(Number(row.activity)) || row.activity === null
                                    || row.activity === '')) throw new Error('版本活跃度格式异常');
                                const active = versions.filter((row) => Number(row.activity) > 0);
                                config.activity = { state: 'ok', count: active.length,
                                    total: Math.round(active.reduce((sum, row) => sum + Number(row.activity), 0) * 100) / 100 };
                            } catch (error) {
                                if (error.auth) throw error;
                                config.activity = { state: 'error', message: error.message };
                            }
                        }, () => generation !== session.generation || ctx.authFailed());
                    } catch {
                        // An expired login is surfaced by the next action.
                    }
                },
                async startPreview() {
                    const session = this.session;
                    if (session.appsLoading || session.configsLoading) return;
                    const configs = session.configs.filter((config) => session.selected[config.key]);
                    if (!configs.length) return;
                    session.step = 1;
                    session.onlyChanges = false;
                    session.run = { running: false, stopRequested: false, done: 0, total: 0, finished: false, error: '' };
                    session.preview = { loading: true, done: 0, total: configs.length, error: '',
                        rows: configs.map((config) => ({ key: config.key, config, ops: [], result: null })) };
                    const preview = session.preview;
                    const closeAllPlacements = session.mode === 'close' && session.closeAllPlacements;
                    const plannedApps = new Set();
                    ctx.resetAuth();
                    try {
                        if (session.mode !== 'close' && session.group.module) await ctx.loadTemplates().catch(() => []);
                        await mapLimit(preview.rows, CONCURRENCY, async (row) => {
                            try {
                                // Plan app-wide changes once, but keep removals per config.
                                const shared = closeAllPlacements && plannedApps.has(row.config.appId);
                                if (closeAllPlacements) plannedApps.add(row.config.appId);
                                const group = shared ? { ...session.group, networkConfig: null } : session.group;
                                row.ops = await planConfig(ctx, group, row.config, session.mode, { closeAllPlacements });
                                if (shared) row.ops.push({ kind: 'network', label: '联盟位置及集成', status: 'skip',
                                    message: '同一应用的联盟位置及集成已计入首个所选配置' });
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
                    const close = session.mode === 'close';
                    const parts = [];
                    if (!close && session.group.module) parts.push(`模组字段 ${count('module')} 个`);
                    session.group.resources.forEach((rule) => parts.push(`${close ? '移除' : ''}${channelLabel(rule.channel)} ${count(rule.channel)} 个`));
                    if (!close && session.group.interfaces.length) parts.push(`新增接口 ${count('interfaces')} 个`);
                    const network = session.group.networkConfig;
                    let scope = '';
                    if (network && close && session.closeAllPlacements) {
                        const plans = rows.flatMap((row) => row.ops.filter((op) => op.kind === 'network' && op.status === 'change'));
                        if (plans.length) {
                            const positions = plans.reduce((sum, op) => sum + op.allPlacementIds.length, 0);
                            const integrations = plans.reduce((sum, op) => sum + op.integrationIds.length, 0);
                            parts.push(`关闭 ${plans.length} 个应用中「${network.networkName || network.networkId}」的全部启用位置，共 ${positions} 个，另关闭集成 ${integrations} 个`);
                            scope = '其他联盟仍在使用的集成会保留。重新应用功能组只会恢复模板内的位置及集成。';
                        }
                    } else if (network) {
                        parts.push(`${close ? '关闭' : ''}集成位置 ${count('network')} 个`);
                        if (close) scope = '集成位置作用于配置所属的整个应用。';
                    }
                    const mediaCount = new Set(rows.map(({ config }) => config.supplyId)).size;
                    const appCount = new Set(rows.map(({ config }) => config.appId)).size;
                    const systems = [...new Set(rows.map(({ config }) => osLabel(config.os)))].join('、');
                    try {
                        await this.$confirm(`本次涉及 ${mediaCount} 个媒体、${appCount} 个应用（${systems}），将修改 ${rows.length} 个配置（${parts.join('，')}）。按顺序逐个执行，每项写入前重新读取、写入后回读核对。${scope}单个配置失败不影响后续配置，也不会自动重试。执行期间请勿关闭页面。`,
                            close ? '确认关闭功能' : '确认执行',
                            { type: 'warning', confirmButtonText: close ? '开始关闭' : '开始执行', cancelButtonText: '取消' });
                    } catch {
                        return;
                    }
                    session.step = 2;
                    const run = session.run;
                    Object.assign(run, { running: true, stopRequested: false, done: 0, total: rows.length, finished: false, error: '' });
                    session.preview.rows.forEach((row) => { row.result = rows.includes(row) ? { status: 'waiting', message: '', details: [] } : null; });
                    ctx.resetAuth();
                    try {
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
                                row.result = await executeConfig(ctx, session.group, row.config, row.ops, session.mode);
                            } catch (error) {
                                row.result = { status: 'failed', message: error.message, details: [] };
                            }
                            run.done++;
                        }
                    } catch (error) {
                        run.error = error.message;
                        rows.forEach((row) => { if (row.result && row.result.status === 'waiting') row.result = { status: 'unrun', message: '未执行', details: [] }; });
                    } finally {
                        run.running = false;
                        run.finished = true;
                    }
                    const counts = this.runCounts;
                    const type = counts.failed || counts.partial || counts.unrun ? 'warning' : 'success';
                    this.$notify({ type, title: session.mode === 'close' ? '关闭功能执行结束' : '功能组执行结束', message: this.runText, duration: 8000 });
                },
                closeApply(done) {
                    if (this.running) return;
                    ctx.win.clearTimeout(this.appsTimer);
                    if (this.session) this.session.generation++;
                    this.shared.session = null;
                    if (typeof done === 'function') done();
                }
            },
            beforeDestroy() {
                ctx.win.clearTimeout(this.appsTimer);
            }
        };
    }

    // ── App context and boot ──────────────────────────────────────────────

    function createApp(win, runtime, core, applyTemplate, Vue) {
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
            loadNetworks: () => cached('networks', async () => listOf(await request('sdk', '/sdk/network/all'))),
            loadNetworkTypes: (networkId) => cached(`types:${networkId}`,
                async () => listOf(await request('sdk', '/sdk/network/placement/type/all', { params: { network_id: networkId } }))),
            cmsVersion: () => runtime.getCmsVersion(),
            loadSupplies: () => cached('supplies', async () => listOf(await request('sdk', '/sdk/supply/all'))),
            // One read per edit/apply session; a missing placement stays missing while the session runs.
            // Read fresh each time: an integration or placement created moments ago must be seen by the next step.
            loadSspPlacements: (publisherId, appId) => readSspPlacements(ctx, publisherId, appId),
            loadIntegrations: (appId, supplyPlacementId, supplyId) => readIntegrations(ctx, supplyId, appId, supplyPlacementId),
            readConfigDetail: (configId) => request('sdk', '/sdk/config/detail', { params: { id: configId } }),
            migrateValues: (oldFieldList, newFieldList) => {
                if (applyTemplate && typeof applyTemplate.migrateValues === 'function') {
                    return applyTemplate.migrateValues(oldFieldList, newFieldList);
                }
                return { migrated: [], removed: [], added: [], typeChanged: [], stats: { values: 0, rows: 0 } };
            }
        };
        ctx.components = { groups: createGroupsPage(ctx) };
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

    function boot(win, runtime, core, applyTemplate) {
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
                app = createApp(win, runtime, core, applyTemplate, Vue);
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
        createRequest, listOf, readAll, mapLimit, readScopeApps, scopeMenu, toggleMenuSelection, FIELD_INPUTS,
        segmentOf, buildFieldTree, uiValueOf, defaultUiValue, serializeValue, displayValue,
        locateField, applyFieldChanges, toSaveShape,
        presetValue, fillPresets, emptyMandatory, migrationProblems, rebuildGaps,
        normalizeGroup, loadGroups, saveGroups, summarizeGroup, summarizeClose, closable,
        safeFileName, groupFileName, buildExportDoc, parseImportDoc, inspectImportGroups,
        checkImportModuleFields, buildImportedGroups, buildPlacementTypeDeps, readFileText,
        EXPORT_KIND, EXPORT_SCHEMA, MAX_IMPORT_BYTES, MAX_IMPORT_GROUPS,
        normalizeConfig, inspectBindings, inspectRemoval, inspectInterfaces, planConfig, executeConfig, actionable,
        findSdkMenu, ensureMenu, removeMenu, ensurePool, ensureRoutes, patchAddRoutes, installGuard, fixCurrentRoute,
        createApp, createGroupsPage, boot
    };
});
