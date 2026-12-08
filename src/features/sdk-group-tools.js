(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) module.exports = factory();
})(function createSdkGroupTools() {
    'use strict';

    const TOOLS_PARAM = 'apicmob-sdk-group-tools';
    const SDK_ROUTE = /^#\/sdk\//;
    const GROUPS_KEY = 'apicmob-group-tools::groups';
    const PAGE_SIZE = 100;
    const MAX_PAGES = 100;
    const CHANNELS = [
        { key: 'resource', label: '辅料' },
        { key: 'resource2', label: '辅料2' }
    ];
    const STATE_LABELS = {
        unrun: '未执行', running: '执行中', success: '成功', skipped: '跳过', failed: '失败'
    };
    const id = (value) => String(value ?? '');
    const isBlank = (value) => id(value).trim() === '';

    function createRequest(win, getCmsVersion) {
        return async (service, path, { params, data } = {}) => {
            const base = service === 'cms' ? 'https://cmsapi.apicmob.com' : 'https://cms-sdk-api.apicmob.com';
            const url = new URL(base + '/api/cms2' + path);
            Object.entries(params || {}).forEach(([key, value]) => url.searchParams.set(key, value));
            let token = '';
            try { token = getCmsVersion ? getCmsVersion() : ''; } catch { token = ''; }
            if (!token) {
                const cookie = String(win.document.cookie || '').match(/(?:^|;\s*)appic_cms_main_version=([^;]+)/);
                token = cookie ? decodeURIComponent(cookie[1]) : '';
            }
            if (!token) throw new Error('未找到 CMS 版本，请刷新页面。');
            const headers = { accept: 'application/json, text/plain, */*', 'x-token': token };
            if (data) headers['content-type'] = 'application/json;charset=UTF-8';
            const response = await win.fetch(url.toString(), {
                method: data ? 'POST' : 'GET', credentials: 'include', headers,
                body: data ? JSON.stringify(data) : undefined,
                signal: win.AbortSignal.timeout(15000)
            });
            if (!response.ok) throw new Error(`CMS 请求失败（HTTP ${response.status}）`);
            const body = await response.json();
            if (body?.code === 401) {
                const error = new Error('登录态或 CMS 版本号失效（code 401），已停止。');
                error.auth = true;
                throw error;
            }
            if (body?.code !== 200 && body?.code !== 0) throw new Error(body?.msg || 'CMS 返回异常。');
            return body;
        };
    }

    function listOf(body) {
        const result = body && body.result;
        if (Array.isArray(result)) return result;
        if (result && Array.isArray(result.list)) return result.list;
        return [];
    }

    async function listAll(request, service, path, params) {
        const rows = [];
        for (let page = 1; page <= MAX_PAGES; page++) {
            const body = await request(service, path, { params: { ...params, page, size: PAGE_SIZE } });
            const list = listOf(body);
            rows.push(...list);
            if (list.length < PAGE_SIZE) break;
        }
        return rows;
    }

    // ── 辅料替换（Tab 1 可选子项） ──────────────────────────────────────
    // Simplified version of sdk-resource-replace.js replace() without the
    // full pre-flight guard (the caller already selected source/target explicitly).

    async function resourceReplace(request, channelKey, configId, sourceBindingId, targetResourceId, originalWeight) {
        const base = '/sdk/config/' + channelKey;
        const params = { config_id: id(configId) };

        async function currentBindings() {
            const rows = await listAll(request, 'sdk', base + '/index', params);
            return rows;
        }

        // Step 1: delete old binding
        await request('sdk', base + '/delete', { data: { id: id(sourceBindingId) } });

        // Step 2: duplicate check
        const dup = await request('sdk', base + '/add/duplication', { data: { ...params, resource_id: [id(targetResourceId)] } });
        if (!Array.isArray(dup.result?.list) || dup.result.list.length) {
            throw new Error(`${channelKey} 重复校验未通过，已停止新增。`);
        }

        // Step 3: add new binding
        await request('sdk', base + '/add', { data: { ...params, resource_id: [id(targetResourceId)] } });

        // Step 4: restore original weight if needed
        const after = await currentBindings();
        const added = after.find((row) => id(row.resource_id) === id(targetResourceId));
        if (!added) throw new Error(`${channelKey} 新增绑定后未读到目标记录。`);
        if (added.weight !== originalWeight) {
            await request('sdk', base + '/update', { data: { id: id(added.id), weight: originalWeight } });
        }
        return added;
    }

    // ── 模组字段工具 ──────────────────────────────────────────────────────

    function findFieldByExport(nodes, exportPath) {
        for (const node of (nodes || [])) {
            if (node.export === exportPath) return node;
            const inChildren = findFieldByExport(node.children || [], exportPath);
            if (inChildren) return inChildren;
            const inRows = findFieldByExport(node.template_object_array || [], exportPath);
            if (inRows) return inRows;
        }
        return null;
    }

    function collectLeafFields(nodes, prefix) {
        const results = [];
        for (const node of (nodes || [])) {
            const path = (prefix ? prefix + '.' : '') + (node.export || node.name || '');
            const isContainer = node.type === 'object' || node.type === 'object_array';
            if (!isContainer) {
                results.push({ path, name: node.name || '', export: node.export || '', type: node.type, field_value: node.field_value });
            }
            results.push(...collectLeafFields(node.children || [], path));
            results.push(...collectLeafFields(node.template_object_array || [], path));
        }
        return results;
    }

    // ── 本地功能组持久化 ─────────────────────────────────────────────────

    function readGroups(win) {
        try { return JSON.parse(win.localStorage.getItem(GROUPS_KEY)) || []; } catch { return []; }
    }

    function saveGroups(win, groups) {
        try { win.localStorage.setItem(GROUPS_KEY, JSON.stringify(groups)); } catch { /* non-fatal */ }
    }

    // ── CSS ───────────────────────────────────────────────────────────────

    const PAGE_CSS = `
        :host { display: block; min-height: 100vh; background: #f7f8fa; color: #25292e; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; letter-spacing: 0; color-scheme: light; }
        *, *::before, *::after { box-sizing: border-box; }
        a { color: inherit; text-decoration: none; }
        svg { display: block; flex: none; }
        button { font: inherit; cursor: pointer; }
        .topbar { height: 68px; padding: 0 32px; border-bottom: 1px solid #e5e7eb; background: #fff; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .brand { display: flex; align-items: center; gap: 12px; }
        .brand-name { font-size: 16px; font-weight: 600; }
        .back { display: flex; align-items: center; gap: 7px; color: #626b76; font-size: 13px; }
        .back:hover { color: #2563b8; }
        main { max-width: 1100px; margin: 0 auto; padding: 40px 32px; }
        .tabs { display: flex; gap: 0; border-bottom: 2px solid #e5e7eb; margin-bottom: 28px; }
        .tab-btn { padding: 10px 20px; border: none; background: none; color: #68717c; font-size: 14px; font-weight: 500; border-bottom: 2px solid transparent; margin-bottom: -2px; }
        .tab-btn.active { color: #2563b8; border-bottom-color: #2563b8; }
        .tab-btn:hover:not(.active) { color: #374151; }
        .tab-pane { display: none; }
        .tab-pane.active { display: block; }
        .section { margin-bottom: 24px; }
        .section-title { font-size: 15px; font-weight: 600; margin: 0 0 12px; }
        .row-flex { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
        .select-wrap { position: relative; }
        select { height: 32px; padding: 0 28px 0 10px; border: 1px solid #d1d5db; border-radius: 6px; background: #fff; font: inherit; font-size: 13px; color: #25292e; appearance: none; }
        select:focus { outline: 2px solid #93c5fd; outline-offset: 1px; }
        .select-arrow { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); pointer-events: none; color: #9ca3af; }
        .btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; border: 1px solid #d1d5db; border-radius: 6px; background: #fff; font: inherit; font-size: 13px; color: #374151; }
        .btn:hover { background: #f9fafb; border-color: #9ca3af; }
        .btn:disabled { opacity: .45; cursor: not-allowed; }
        .btn-primary { background: #2563b8; border-color: #2563b8; color: #fff; }
        .btn-primary:hover { background: #1d4ed8; border-color: #1d4ed8; }
        .btn-primary:disabled { background: #93c5fd; border-color: #93c5fd; }
        .btn-sm { height: 26px; padding: 0 10px; font-size: 12px; }
        input[type=text], input[type=search] { height: 32px; padding: 0 10px; border: 1px solid #d1d5db; border-radius: 6px; font: inherit; font-size: 13px; color: #25292e; background: #fff; }
        input[type=text]:focus, input[type=search]:focus { outline: 2px solid #93c5fd; outline-offset: 1px; }
        .checklist { border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
        .checklist-head { display: grid; align-items: center; padding: 8px 12px; background: #f9fafb; border-bottom: 1px solid #e5e7eb; color: #68717c; font-size: 12px; }
        .checklist-head.cols3 { grid-template-columns: 20px 1fr 1fr; gap: 0 12px; }
        .checklist-head.cols2 { grid-template-columns: 20px 1fr; gap: 0 12px; }
        .checklist-body { max-height: 280px; overflow-y: auto; }
        .check-row { display: grid; align-items: center; gap: 0 12px; padding: 8px 12px; border-bottom: 1px solid #f3f4f6; cursor: pointer; }
        .check-row:last-child { border-bottom: none; }
        .check-row:hover { background: #f9fafb; }
        .check-row.cols3 { grid-template-columns: 20px 1fr 1fr; }
        .check-row.cols2 { grid-template-columns: 20px 1fr; }
        .check-row input[type=checkbox] { margin: 0; accent-color: #2563b8; }
        .check-row .sub { color: #9ca3af; font-size: 12px; }
        .tag { display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 11px; line-height: 18px; white-space: nowrap; }
        .tag-blue { background: #dbeafe; color: #1d4ed8; }
        .tag-green { background: #dcfce7; color: #15803d; }
        .tag-gray { background: #f3f4f6; color: #6b7280; }
        .tag-red { background: #fee2e2; color: #b91c1c; }
        .tag-yellow { background: #fef9c3; color: #a16207; }
        .empty { padding: 24px; text-align: center; color: #9ca3af; font-size: 13px; }
        .progress-bar-wrap { height: 6px; border-radius: 3px; background: #e5e7eb; margin-bottom: 8px; }
        .progress-bar { height: 6px; border-radius: 3px; background: #2563b8; transition: width .2s; }
        .result-list { border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; margin-top: 16px; }
        .result-row { display: grid; grid-template-columns: minmax(0,2fr) minmax(0,1fr) minmax(0,2fr); gap: 0 12px; align-items: center; padding: 8px 12px; border-bottom: 1px solid #f3f4f6; font-size: 13px; }
        .result-row:last-child { border-bottom: none; }
        .result-row.head { background: #f9fafb; color: #68717c; font-size: 12px; }
        .result-row .reason { grid-column: 1 / -1; color: #b91c1c; font-size: 12px; padding-top: 2px; }
        .alert { padding: 10px 14px; border-radius: 6px; font-size: 13px; margin-bottom: 12px; }
        .alert-info { background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; }
        .alert-warn { background: #fefce8; color: #a16207; border: 1px solid #fde68a; }
        .alert-error { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
        .field-tree { max-height: 240px; overflow-y: auto; border: 1px solid #e5e7eb; border-radius: 6px; }
        .field-row { display: flex; align-items: center; gap: 8px; padding: 7px 12px; border-bottom: 1px solid #f3f4f6; cursor: pointer; }
        .field-row:last-child { border-bottom: none; }
        .field-row:hover { background: #f9fafb; }
        .field-row input[type=radio] { margin: 0; accent-color: #2563b8; }
        .field-row .field-path { font-size: 11px; color: #9ca3af; font-family: ui-monospace, monospace; }
        .group-bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 6px; margin-bottom: 12px; font-size: 13px; }
        .group-bar strong { margin-right: 4px; }
        .divider { border: none; border-top: 1px solid #e5e7eb; margin: 24px 0; }
        .spin { display: inline-block; width: 14px; height: 14px; border: 2px solid #bfdbfe; border-top-color: #2563b8; border-radius: 50%; animation: spin .7s linear infinite; vertical-align: -3px; margin-right: 6px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) { .spin { animation: none; } .progress-bar { transition: none; } }
    `;

    const ICON_BACK = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7"/><path d="M5 12h14"/></svg>';
    const ICON_TOOL = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/></svg>';

    // ── DOM helper ────────────────────────────────────────────────────────

    function makeEl(doc, tag, props, ...children) {
        const element = doc.createElement(tag);
        const { class: cls, ...rest } = props || {};
        if (cls) element.className = cls;
        Object.entries(rest || {}).forEach(([k, v]) => {
            if (k.startsWith('on') && typeof v === 'function') element.addEventListener(k.slice(2).toLowerCase(), v);
            else if (k === 'disabled') { if (v) element.disabled = true; }
            else if (k === 'checked') { if (v) element.checked = true; }
            else if (k === 'value') element.value = v;
            else element.setAttribute(k, v);
        });
        children.flat(Infinity).forEach((child) => {
            if (child == null || child === false) return;
            if (typeof child === 'string' || typeof child === 'number') element.append(String(child));
            else element.append(child);
        });
        return element;
    }

    // ── Tab 1: 功能组批量设置 ──────────────────────────────────────────────

    function mountGroupBatch(win, root, request) {
        const doc = win.document;
        const mk = (tag, cls, ...ch) => makeEl(doc, tag, { class: cls }, ...ch);
        const pane = mk('div', 'tab-pane active');
        pane.id = 'tab-group-batch';

        // ── State ──
        const state = {
            supplies: [], selectedSupply: '',
            apps: [], selectedApps: new Set(),
            configs: {}, selectedConfigs: new Set(),   // key: configId, value: config row
            templates: [], selectedTemplate: '',
            templateFields: [], selectedFieldExport: '',
            newFieldValue: '',
            resource1: { enabled: false, sourceId: '', targetId: '', candidates: [], sourceWeight: 0 },
            resource2: { enabled: false, sourceId: '', targetId: '', candidates: [], sourceWeight: 0 },
            running: false, finished: false,
            rows: []   // { configId, configName, state, reason }
        };

        // ── Supply selector ──
        const supplySelect = mk('select');
        supplySelect.innerHTML = '<option value="">-- 选择供给 --</option>';
        const supplyWrap = mk('div', 'select-wrap', supplySelect, mk('span', 'select-arrow', '▾'));

        // ── App checklist ──
        const appListBody = mk('div', 'checklist-body');
        const appSelectAll = makeEl(doc, 'input', { type: 'checkbox', 'aria-label': '全选应用' });
        const appChecklist = mk('div', 'checklist',
            mk('div', 'checklist-head cols2',
                appSelectAll,
                mk('span', '', '应用')),
            appListBody);

        // ── Config checklist ──
        const configListBody = mk('div', 'checklist-body');
        const configSelectAll = makeEl(doc, 'input', { type: 'checkbox', 'aria-label': '全选配置' });
        const configChecklist = mk('div', 'checklist',
            mk('div', 'checklist-head cols3',
                configSelectAll,
                mk('span', '', '配置名'),
                mk('span', '', '类型 / 状态')),
            configListBody);

        // ── Template + field selector ──
        const tmplSelect = mk('select');
        tmplSelect.innerHTML = '<option value="">-- 选择模组模板 --</option>';
        const fieldTree = mk('div', 'field-tree');
        const newValueInput = makeEl(doc, 'input', { type: 'text', placeholder: '填写新字段值', style: 'width:280px' });

        // ── 辅料选项 ──
        const resourceSection = mk('div', 'section');
        CHANNELS.forEach(({ key, label }) => {
            const checkbox = makeEl(doc, 'input', { type: 'checkbox', id: 'res-enable-' + key });
            const srcSelect = mk('select');
            srcSelect.innerHTML = '<option value="">-- 源绑定 --</option>';
            const tgtSelect = mk('select');
            tgtSelect.innerHTML = '<option value="">-- 目标资源 --</option>';
            srcSelect.disabled = true;
            tgtSelect.disabled = true;
            const row = mk('div', 'row-flex',
                makeEl(doc, 'label', { for: 'res-enable-' + key, style: 'display:flex;align-items:center;gap:6px;' },
                    checkbox, label + ' 替换'),
                mk('div', 'select-wrap', srcSelect, mk('span', 'select-arrow', '▾')),
                mk('div', 'select-wrap', tgtSelect, mk('span', 'select-arrow', '▾')));
            resourceSection.append(row);

            checkbox.addEventListener('change', () => {
                state[key === 'resource' ? 'resource1' : 'resource2'].enabled = checkbox.checked;
                srcSelect.disabled = !checkbox.checked;
                tgtSelect.disabled = !checkbox.checked;
            });
            srcSelect.addEventListener('change', async () => {
                const rKey = key === 'resource' ? 'resource1' : 'resource2';
                state[rKey].sourceId = srcSelect.value;
                const src = state[rKey].candidates.find((r) => id(r.id) === srcSelect.value);
                state[rKey].sourceWeight = src ? src.weight : 0;
                tgtSelect.innerHTML = '<option value="">-- 加载候选中 --</option>';
                tgtSelect.disabled = true;
                if (!srcSelect.value || !state.selectedConfigs.size) return;
                const firstConfig = [...state.selectedConfigs][0];
                try {
                    const body = await listAll(request, 'sdk', '/sdk/config/' + key + '/add/index', { config_id: firstConfig });
                    tgtSelect.innerHTML = '<option value="">-- 目标资源 --</option>';
                    body.forEach((r) => {
                        const opt = doc.createElement('option');
                        opt.value = id(r.id);
                        opt.textContent = (r.resource_resource || r.name || id(r.id)) + (r.resource_resource_ver ? ' v' + r.resource_resource_ver : '');
                        tgtSelect.append(opt);
                    });
                    tgtSelect.disabled = false;
                } catch (err) {
                    tgtSelect.innerHTML = `<option value="">读取失败：${err.message}</option>`;
                }
            });
            tgtSelect.addEventListener('change', () => {
                const rKey = key === 'resource' ? 'resource1' : 'resource2';
                state[rKey].targetId = tgtSelect.value;
            });
        });

        // ── Progress / result area ──
        const progressWrap = mk('div', '');
        const runBtn = makeEl(doc, 'button', { class: 'btn btn-primary', disabled: true }, '执行批量设置');
        const previewBtn = makeEl(doc, 'button', { class: 'btn', disabled: true }, '预览');
        const resultArea = mk('div', '');

        // ── Layout ──
        pane.append(
            mk('div', 'section',
                mk('h2', 'section-title', '① 选择供给与应用'),
                mk('div', 'row-flex', supplyWrap),
                appChecklist),
            mk('div', 'section',
                mk('h2', 'section-title', '② 选择配置'),
                configChecklist),
            mk('div', 'section',
                mk('h2', 'section-title', '③ 选择模板字段与新值'),
                mk('div', 'row-flex',
                    mk('div', 'select-wrap', tmplSelect, mk('span', 'select-arrow', '▾'))),
                fieldTree,
                mk('div', 'row-flex', newValueInput)),
            mk('div', 'section',
                mk('h2', 'section-title', '④ 辅料替换（可选）'),
                resourceSection),
            mk('div', 'row-flex', previewBtn, runBtn),
            progressWrap,
            resultArea
        );

        // ── Event: load supplies ──
        async function loadSupplies() {
            try {
                const body = await request('sdk', '/sdk/supply/all', {});
                state.supplies = listOf(body);
                state.supplies.forEach((s) => {
                    const opt = doc.createElement('option');
                    opt.value = id(s.id);
                    opt.textContent = s.name || id(s.id);
                    supplySelect.append(opt);
                });
            } catch (err) {
                supplySelect.innerHTML = `<option value="">加载失败：${err.message}</option>`;
            }
        }

        supplySelect.addEventListener('change', async () => {
            state.selectedSupply = supplySelect.value;
            state.apps = [];
            state.selectedApps.clear();
            appListBody.innerHTML = '<div class="empty">加载中…</div>';
            configListBody.innerHTML = '';
            if (!state.selectedSupply) { appListBody.innerHTML = '<div class="empty">请先选择供给</div>'; return; }
            try {
                state.apps = await listAll(request, 'sdk', '/sdk/supply/app/index', { supply_id: state.selectedSupply });
                renderAppList();
            } catch (err) {
                appListBody.innerHTML = `<div class="empty">加载失败：${err.message}</div>`;
            }
        });

        function renderAppList() {
            appListBody.innerHTML = '';
            if (!state.apps.length) { appListBody.innerHTML = '<div class="empty">暂无应用</div>'; return; }
            state.apps.forEach((app) => {
                const cb = makeEl(doc, 'input', { type: 'checkbox', 'aria-label': app.name || id(app.id) });
                cb.checked = state.selectedApps.has(id(app.id));
                const row = makeEl(doc, 'label', { class: 'check-row cols2' },
                    cb, mk('span', '', app.name || id(app.id)));
                cb.addEventListener('change', async () => {
                    const appId = id(app.id);
                    if (cb.checked) state.selectedApps.add(appId);
                    else state.selectedApps.delete(appId);
                    updateAppSelectAll();
                    await loadConfigsForSelectedApps();
                });
                appListBody.append(row);
            });
        }

        function updateAppSelectAll() {
            appSelectAll.checked = state.apps.length > 0 && state.selectedApps.size === state.apps.length;
            appSelectAll.indeterminate = state.selectedApps.size > 0 && state.selectedApps.size < state.apps.length;
        }

        appSelectAll.addEventListener('change', async () => {
            if (appSelectAll.checked) state.apps.forEach((a) => state.selectedApps.add(id(a.id)));
            else state.selectedApps.clear();
            renderAppList();
            await loadConfigsForSelectedApps();
        });

        async function loadConfigsForSelectedApps() {
            state.selectedConfigs.clear();
            configListBody.innerHTML = '<div class="empty">加载中…</div>';
            if (!state.selectedApps.size) { configListBody.innerHTML = '<div class="empty">请先选择应用</div>'; return; }
            try {
                const all = [];
                for (const appId of state.selectedApps) {
                    const rows = await listAll(request, 'sdk', '/sdk/config/all', { supply_app_id: appId });
                    rows.forEach((r) => { r._appId = appId; });
                    all.push(...rows);
                }
                state.configs = {};
                all.forEach((r) => { state.configs[id(r.id)] = r; });
                renderConfigList(all);
            } catch (err) {
                configListBody.innerHTML = `<div class="empty">加载失败：${err.message}</div>`;
            }
        }

        const TYPE_LABEL = { 1: '调试', 2: '离线', 3: '活跃', 4: '默认' };

        function renderConfigList(list) {
            configListBody.innerHTML = '';
            if (!list.length) { configListBody.innerHTML = '<div class="empty">暂无配置</div>'; return; }
            list.forEach((cfg) => {
                const cb = makeEl(doc, 'input', { type: 'checkbox', 'aria-label': cfg.name || id(cfg.id) });
                const row = makeEl(doc, 'label', { class: 'check-row cols3' }, cb,
                    mk('span', '', cfg.name || id(cfg.id)),
                    mk('span', '', [
                        mk('span', 'tag tag-gray', TYPE_LABEL[cfg.type] || cfg.type || '-'),
                        ' ',
                        mk('span', cfg.status === 'active' ? 'tag tag-green' : 'tag tag-gray', cfg.status || '-')
                    ]));
                cb.addEventListener('change', () => {
                    if (cb.checked) state.selectedConfigs.add(id(cfg.id));
                    else state.selectedConfigs.delete(id(cfg.id));
                    updateConfigSelectAll();
                    updateRunBtn();
                    loadResourceCandidates();
                });
                configListBody.append(row);
            });
        }

        function updateConfigSelectAll() {
            const all = Object.keys(state.configs);
            configSelectAll.checked = all.length > 0 && state.selectedConfigs.size === all.length;
            configSelectAll.indeterminate = state.selectedConfigs.size > 0 && state.selectedConfigs.size < all.length;
        }

        configSelectAll.addEventListener('change', () => {
            const all = Object.keys(state.configs);
            if (configSelectAll.checked) all.forEach((id_) => state.selectedConfigs.add(id_));
            else state.selectedConfigs.clear();
            renderConfigList(Object.values(state.configs));
            updateConfigSelectAll();
            updateRunBtn();
            loadResourceCandidates();
        });

        async function loadResourceCandidates() {
            if (!state.selectedConfigs.size) return;
            const firstConfig = [...state.selectedConfigs][0];
            for (const { key } of CHANNELS) {
                const rKey = key === 'resource' ? 'resource1' : 'resource2';
                const srcSelect = pane.querySelector('#res-enable-' + key)?.closest('.row-flex')?.querySelector('select');
                if (!srcSelect) continue;
                try {
                    const rows = await listAll(request, 'sdk', '/sdk/config/' + key + '/index', { config_id: firstConfig });
                    state[rKey].candidates = rows;
                    srcSelect.innerHTML = '<option value="">-- 源绑定 --</option>';
                    rows.filter((r) => r.status === 'active').forEach((r) => {
                        const opt = doc.createElement('option');
                        opt.value = id(r.id);
                        opt.textContent = (r.resource_resource || id(r.resource_id)) + (r.resource_resource_ver ? ' v' + r.resource_resource_ver : '') + (r.weight != null ? ` 权重${r.weight}` : '');
                        srcSelect.append(opt);
                    });
                } catch { /* non-fatal, user can see empty select */ }
            }
        }

        // ── Template + field selector logic ──
        async function loadTemplates() {
            try {
                const body = await request('cms', '/system/config_template/all', {});
                state.templates = listOf(body);
                state.templates.forEach((t) => {
                    const opt = doc.createElement('option');
                    opt.value = id(t.id);
                    opt.textContent = t.name || id(t.id);
                    tmplSelect.append(opt);
                });
            } catch (err) {
                tmplSelect.innerHTML = `<option value="">模板加载失败：${err.message}</option>`;
            }
        }

        tmplSelect.addEventListener('change', async () => {
            state.selectedTemplate = tmplSelect.value;
            state.templateFields = [];
            state.selectedFieldExport = '';
            fieldTree.innerHTML = '<div class="empty">加载字段中…</div>';
            if (!state.selectedTemplate) { fieldTree.innerHTML = ''; return; }
            try {
                const body = await request('cms', '/system/config_template/module/index', { params: { id: state.selectedTemplate } });
                const list = listOf(body);
                state.templateFields = collectLeafFields(list, '');
                renderFieldTree();
            } catch (err) {
                fieldTree.innerHTML = `<div class="empty">字段加载失败：${err.message}</div>`;
            }
        });

        function renderFieldTree() {
            fieldTree.innerHTML = '';
            if (!state.templateFields.length) { fieldTree.innerHTML = '<div class="empty">暂无可设置字段</div>'; return; }
            state.templateFields.forEach((f) => {
                const radio = makeEl(doc, 'input', { type: 'radio', name: 'field-select', value: f.export });
                const row = makeEl(doc, 'label', { class: 'field-row' },
                    radio,
                    mk('span', '', f.name),
                    mk('span', 'field-path', f.path),
                    mk('span', 'tag tag-gray', f.type || ''));
                radio.addEventListener('change', () => {
                    state.selectedFieldExport = f.export;
                    newValueInput.placeholder = `填写 ${f.name} 的新值（${f.type || ''}）`;
                    updateRunBtn();
                });
                fieldTree.append(row);
            });
        }

        newValueInput.addEventListener('input', updateRunBtn);

        function updateRunBtn() {
            const ready = state.selectedConfigs.size > 0 && state.selectedTemplate && state.selectedFieldExport && !isBlank(newValueInput.value) && !state.running;
            runBtn.disabled = !ready;
            previewBtn.disabled = !ready;
        }

        // ── Preview ──
        previewBtn.addEventListener('click', () => {
            if (!state.selectedConfigs.size) return;
            resultArea.innerHTML = '';
            const grid = mk('div', 'result-list');
            const head = mk('div', 'result-row head');
            head.style.gridTemplateColumns = 'minmax(0,2fr) minmax(0,1fr)';
            head.append(mk('span', '', '配置'), mk('span', '', '操作预览'));
            grid.append(head);
            [...state.selectedConfigs].forEach((cid) => {
                const cfg = state.configs[cid];
                const row = mk('div', 'result-row');
                row.style.gridTemplateColumns = 'minmax(0,2fr) minmax(0,1fr)';
                row.append(
                    mk('span', '', cfg ? (cfg.name || cid) : cid),
                    mk('span', '', `字段 "${state.selectedFieldExport}" → "${newValueInput.value}"`)
                );
                grid.append(row);
            });
            resultArea.append(grid);
        });

        // ── Run ──
        runBtn.addEventListener('click', async () => {
            if (state.running || !state.selectedConfigs.size) return;
            state.running = true;
            state.finished = false;
            runBtn.disabled = true;
            previewBtn.disabled = true;
            const configIds = [...state.selectedConfigs];
            state.rows = configIds.map((cid) => ({ configId: cid, configName: state.configs[cid]?.name || cid, state: 'unrun', reason: '' }));
            renderProgress();

            for (const row of state.rows) {
                if (state._stopped) break;
                row.state = 'running';
                renderProgress();
                try {
                    await runOneConfig(row);
                    row.state = 'success';
                } catch (err) {
                    if (err.auth) {
                        row.state = 'failed';
                        row.reason = err.message;
                        state._stopped = true;
                    } else {
                        row.state = 'failed';
                        row.reason = err.message;
                    }
                }
                renderProgress();
            }

            state.running = false;
            state.finished = true;
            state._stopped = false;
            updateRunBtn();
            renderProgress();
        });

        async function runOneConfig(row) {
            const cfg = state.configs[row.configId];
            if (!cfg) throw new Error('未找到配置信息');
            const moduleConfigId = cfg.module_config_id;

            // ── Field value write ──
            if (moduleConfigId && state.selectedFieldExport) {
                const detailBody = await request('cms', '/system/module_config/detail', { params: { id: moduleConfigId } });
                const fieldList = detailBody?.result?.field_list;
                if (!fieldList) throw new Error('模组字段加载失败');
                const targetField = findFieldByExport(fieldList, state.selectedFieldExport);
                if (!targetField) throw new Error(`未找到字段 "${state.selectedFieldExport}"`);
                targetField.field_value = newValueInput.value;

                // Try update endpoint first; fall back to create+rebind if it doesn't exist
                let updated = false;
                try {
                    await request('cms', '/system/module_config/update', { data: { id: moduleConfigId, field_list: fieldList } });
                    updated = true;
                } catch (err) {
                    if (!err.message.includes('404') && !err.message.includes('异常') && !err.message.includes('失败')) throw err;
                }

                if (!updated) {
                    // Fallback: create new module config and rebind
                    const sdkDetail = await request('sdk', '/sdk/config/detail', { params: { id: row.configId } });
                    const linkId = sdkDetail?.result?.id || row.configId;
                    const configName = cfg.name || row.configId;
                    const addBody = await request('cms', '/system/module_config/add', {
                        data: { name: configName, module_config_template_id: state.selectedTemplate, field_list: fieldList }
                    });
                    const newModuleId = addBody?.result?.id;
                    if (!newModuleId) throw new Error('新建模组未返回 id');
                    await request('sdk', '/sdk/config/module_config/delete', { data: { id: moduleConfigId } });
                    await request('sdk', '/sdk/config/module_config/add', { data: { id: linkId, name: configName, module_config_template_id: state.selectedTemplate, copy_id: '' } });
                }
            }

            // ── 辅料1 ──
            if (state.resource1.enabled && state.resource1.sourceId && state.resource1.targetId) {
                await resourceReplace(request, 'resource', row.configId, state.resource1.sourceId, state.resource1.targetId, state.resource1.sourceWeight);
            }

            // ── 辅料2 ──
            if (state.resource2.enabled && state.resource2.sourceId && state.resource2.targetId) {
                await resourceReplace(request, 'resource2', row.configId, state.resource2.sourceId, state.resource2.targetId, state.resource2.sourceWeight);
            }
        }

        function renderProgress() {
            progressWrap.innerHTML = '';
            if (!state.rows.length) return;
            const done = state.rows.filter((r) => r.state !== 'unrun' && r.state !== 'running').length;
            const total = state.rows.length;
            const pct = total ? Math.round(done / total * 100) : 0;
            progressWrap.append(
                mk('div', 'progress-bar-wrap', makeEl(doc, 'div', { class: 'progress-bar', style: `width:${pct}%` })),
                mk('div', 'row-flex', mk('span', '', `${done} / ${total}`), state.finished ? mk('span', 'tag tag-green', '完成') : state.running ? mk('span', '', [mk('span', 'spin'), '执行中']) : '')
            );
            const grid = mk('div', 'result-list');
            const head = mk('div', 'result-row head');
            head.append(mk('span', '', '配置'), mk('span', '', '状态'), mk('span', '', '说明'));
            grid.append(head);
            state.rows.forEach((row) => {
                const stateTag = {
                    unrun: mk('span', 'tag tag-gray', STATE_LABELS.unrun),
                    running: mk('span', 'tag tag-blue', STATE_LABELS.running),
                    success: mk('span', 'tag tag-green', STATE_LABELS.success),
                    skipped: mk('span', 'tag tag-yellow', STATE_LABELS.skipped),
                    failed: mk('span', 'tag tag-red', STATE_LABELS.failed)
                }[row.state] || mk('span', 'tag tag-gray', row.state);
                const tr = mk('div', 'result-row');
                tr.append(mk('span', '', row.configName), stateTag, mk('span', '', row.reason || ''));
                grid.append(tr);
            });
            progressWrap.append(grid);
        }

        // ── Init ──
        loadSupplies();
        loadTemplates();

        return pane;
    }

    // ── Tab 2: 配置接口管理 ───────────────────────────────────────────────

    function mountInterfaceManager(win, root, request) {
        const doc = win.document;
        const mk = (tag, cls, ...ch) => makeEl(doc, tag, { class: cls }, ...ch);
        const pane = mk('div', 'tab-pane');
        pane.id = 'tab-interface';

        const state = {
            templates: [], selectedTemplate: '',
            supplies: [], selectedSupply: '',
            apps: [], selectedApps: new Set(),
            scanRows: [],   // { configId, configName, appName, boundTemplateId, status }
            selectedUnbound: new Set(),
            running: false, finished: false, batchRows: []
        };

        // ── Template selector ──
        const tmplSelect = mk('select');
        tmplSelect.innerHTML = '<option value="">-- 选择目标接口模板 --</option>';
        const tmplWrap = mk('div', 'select-wrap', tmplSelect, mk('span', 'select-arrow', '▾'));

        // ── Supply + app selectors ──
        const supplySelect = mk('select');
        supplySelect.innerHTML = '<option value="">-- 选择供给 --</option>';
        const appListBody = mk('div', 'checklist-body');
        const appSelectAll = makeEl(doc, 'input', { type: 'checkbox', 'aria-label': '全选应用' });
        const appChecklist = mk('div', 'checklist',
            mk('div', 'checklist-head cols2', appSelectAll, mk('span', '', '应用')),
            appListBody);

        // ── Scan button + result ──
        const scanBtn = makeEl(doc, 'button', { class: 'btn', disabled: true }, '扫描配置');
        const scanStatus = mk('span', '');
        const resultTable = mk('div', 'result-list');
        const batchAddBtn = makeEl(doc, 'button', { class: 'btn btn-primary', disabled: true }, '批量添加接口');
        const progressArea = mk('div', '');

        pane.append(
            mk('div', 'section',
                mk('h2', 'section-title', '① 选择目标接口模板'),
                mk('div', 'row-flex', tmplWrap)),
            mk('div', 'section',
                mk('h2', 'section-title', '② 选择扫描范围'),
                mk('div', 'row-flex',
                    mk('div', 'select-wrap', supplySelect, mk('span', 'select-arrow', '▾'))),
                appChecklist),
            mk('div', 'row-flex', scanBtn, scanStatus),
            resultTable,
            mk('div', 'row-flex', batchAddBtn),
            progressArea
        );

        // ── Load templates ──
        async function loadTemplates() {
            try {
                const body = await request('cms', '/system/config_template/all', {});
                state.templates = listOf(body);
                state.templates.forEach((t) => {
                    const opt = doc.createElement('option');
                    opt.value = id(t.id);
                    opt.textContent = t.name || id(t.id);
                    tmplSelect.append(opt);
                });
            } catch (err) {
                tmplSelect.innerHTML = `<option value="">模板加载失败：${err.message}</option>`;
            }
        }
        tmplSelect.addEventListener('change', () => { state.selectedTemplate = tmplSelect.value; updateScanBtn(); });

        // ── Load supplies / apps ──
        async function loadSupplies() {
            try {
                const body = await request('sdk', '/sdk/supply/all', {});
                state.supplies = listOf(body);
                state.supplies.forEach((s) => {
                    const opt = doc.createElement('option');
                    opt.value = id(s.id);
                    opt.textContent = s.name || id(s.id);
                    supplySelect.append(opt);
                });
            } catch (err) { supplySelect.innerHTML = `<option value="">加载失败：${err.message}</option>`; }
        }

        supplySelect.addEventListener('change', async () => {
            state.selectedSupply = supplySelect.value;
            state.apps = [];
            state.selectedApps.clear();
            appListBody.innerHTML = '<div class="empty">加载中…</div>';
            if (!state.selectedSupply) { appListBody.innerHTML = ''; return; }
            try {
                state.apps = await listAll(request, 'sdk', '/sdk/supply/app/index', { supply_id: state.selectedSupply });
                renderAppList();
            } catch (err) { appListBody.innerHTML = `<div class="empty">加载失败：${err.message}</div>`; }
        });

        function renderAppList() {
            appListBody.innerHTML = '';
            state.apps.forEach((app) => {
                const cb = makeEl(doc, 'input', { type: 'checkbox' });
                cb.checked = state.selectedApps.has(id(app.id));
                const row = makeEl(doc, 'label', { class: 'check-row cols2' }, cb, mk('span', '', app.name || id(app.id)));
                cb.addEventListener('change', () => {
                    if (cb.checked) state.selectedApps.add(id(app.id));
                    else state.selectedApps.delete(id(app.id));
                    updateAppSelectAll();
                    updateScanBtn();
                });
                appListBody.append(row);
            });
        }

        function updateAppSelectAll() {
            appSelectAll.checked = state.apps.length > 0 && state.selectedApps.size === state.apps.length;
            appSelectAll.indeterminate = state.selectedApps.size > 0 && state.selectedApps.size < state.apps.length;
        }
        appSelectAll.addEventListener('change', () => {
            if (appSelectAll.checked) state.apps.forEach((a) => state.selectedApps.add(id(a.id)));
            else state.selectedApps.clear();
            renderAppList();
            updateScanBtn();
        });

        function updateScanBtn() {
            scanBtn.disabled = !state.selectedTemplate || !state.selectedApps.size || state.running;
        }

        // ── Scan ──
        scanBtn.addEventListener('click', async () => {
            if (state.running) return;
            state.running = true;
            scanBtn.disabled = true;
            scanStatus.textContent = '扫描中…';
            resultTable.innerHTML = '';
            state.scanRows = [];
            state.selectedUnbound.clear();
            batchAddBtn.disabled = true;

            try {
                const appList = state.apps.filter((a) => state.selectedApps.has(id(a.id)));
                let scanned = 0;
                for (const app of appList) {
                    const configs = await listAll(request, 'sdk', '/sdk/config/all', { supply_app_id: id(app.id) });
                    for (const cfg of configs) {
                        scanned++;
                        scanStatus.textContent = `扫描中…${scanned} 条`;
                        let boundTemplateId = '';
                        if (cfg.module_config_id) {
                            try {
                                const detail = await request('cms', '/system/module_config/detail', { params: { id: cfg.module_config_id } });
                                boundTemplateId = id(detail?.result?.template_id || detail?.result?.module_config_template_id || '');
                            } catch { boundTemplateId = '读取失败'; }
                        }
                        state.scanRows.push({
                            configId: id(cfg.id),
                            configName: cfg.name || id(cfg.id),
                            appName: app.name || id(app.id),
                            moduleConfigId: id(cfg.module_config_id || ''),
                            boundTemplateId,
                            status: !cfg.module_config_id ? 'unbound'
                                : boundTemplateId === state.selectedTemplate ? 'matched'
                                : 'other'
                        });
                    }
                }
            } catch (err) {
                scanStatus.textContent = `扫描失败：${err.message}`;
            }

            state.running = false;
            scanBtn.disabled = false;
            scanStatus.textContent = `扫描完成，共 ${state.scanRows.length} 条`;
            renderScanResults();
        });

        function renderScanResults() {
            resultTable.innerHTML = '';
            if (!state.scanRows.length) return;
            const grid = mk('div', 'result-list');
            const head = mk('div', 'result-row head');
            head.append(mk('span', '', '配置'), mk('span', '', '应用'), mk('span', '', '状态'));
            grid.append(head);
            state.scanRows.forEach((row) => {
                const cb = row.status === 'unbound' ? makeEl(doc, 'input', { type: 'checkbox', 'aria-label': row.configName }) : null;
                if (cb) {
                    cb.addEventListener('change', () => {
                        if (cb.checked) state.selectedUnbound.add(row.configId);
                        else state.selectedUnbound.delete(row.configId);
                        batchAddBtn.disabled = state.selectedUnbound.size === 0;
                        batchAddBtn.textContent = `批量添加接口（${state.selectedUnbound.size} 条）`;
                    });
                }
                const statusTag = row.status === 'matched' ? mk('span', 'tag tag-green', '已绑定')
                    : row.status === 'unbound' ? mk('span', 'tag tag-red', '未绑定')
                    : mk('span', 'tag tag-yellow', '其他模板');
                const tr = mk('div', 'result-row');
                tr.append(
                    mk('span', '', [cb, row.configName].filter(Boolean)),
                    mk('span', '', row.appName),
                    statusTag
                );
                grid.append(tr);
            });
            resultTable.append(grid);
        }

        // ── Batch add ──
        batchAddBtn.addEventListener('click', async () => {
            if (state.running || !state.selectedUnbound.size) return;
            state.running = true;
            batchAddBtn.disabled = true;
            const tmpl = state.templates.find((t) => id(t.id) === state.selectedTemplate);
            const tmplName = tmpl ? (tmpl.name || state.selectedTemplate) : state.selectedTemplate;
            state.batchRows = state.scanRows
                .filter((r) => state.selectedUnbound.has(r.configId))
                .map((r) => ({ ...r, batchState: 'unrun', reason: '' }));

            renderBatchProgress();
            for (const row of state.batchRows) {
                if (state._stopped) break;
                row.batchState = 'running';
                renderBatchProgress();
                try {
                    await request('sdk', '/sdk/config/module_config/add', {
                        data: { id: row.configId, name: row.configName + '_' + tmplName, module_config_template_id: state.selectedTemplate, copy_id: '' }
                    });
                    row.batchState = 'success';
                } catch (err) {
                    if (err.auth) { row.batchState = 'failed'; row.reason = err.message; state._stopped = true; }
                    else { row.batchState = 'failed'; row.reason = err.message; }
                }
                renderBatchProgress();
            }
            state.running = false;
            state._stopped = false;
        });

        function renderBatchProgress() {
            progressArea.innerHTML = '';
            if (!state.batchRows.length) return;
            const done = state.batchRows.filter((r) => r.batchState !== 'unrun' && r.batchState !== 'running').length;
            const total = state.batchRows.length;
            const pct = total ? Math.round(done / total * 100) : 0;
            progressArea.append(
                mk('div', 'progress-bar-wrap', makeEl(doc, 'div', { class: 'progress-bar', style: `width:${pct}%` })),
                mk('p', '', `${done} / ${total}`)
            );
            const grid = mk('div', 'result-list');
            const head = mk('div', 'result-row head');
            head.append(mk('span', '', '配置'), mk('span', '', '状态'), mk('span', '', '说明'));
            grid.append(head);
            state.batchRows.forEach((row) => {
                const stateTag = { unrun: mk('span', 'tag tag-gray', '待处理'), running: mk('span', 'tag tag-blue', '执行中'), success: mk('span', 'tag tag-green', '成功'), failed: mk('span', 'tag tag-red', '失败') }[row.batchState] || mk('span', 'tag tag-gray', row.batchState);
                const tr = mk('div', 'result-row');
                tr.append(mk('span', '', row.configName), stateTag, mk('span', '', row.reason || ''));
                grid.append(tr);
            });
            progressArea.append(grid);
        }

        loadTemplates();
        loadSupplies();
        return pane;
    }

    // ── Tab 3: 联盟应用与位置 ─────────────────────────────────────────────

    function mountAllianceManager(win, root, request) {
        const doc = win.document;
        const mk = (tag, cls, ...ch) => makeEl(doc, tag, { class: cls }, ...ch);
        const pane = mk('div', 'tab-pane');
        pane.id = 'tab-alliance';

        const state = {
            networks: [], selectedNetworkId: '',
            supplies: [], selectedSupplyId: '',
            apps: [], selectedAppId: '',
            checkResult: null,  // { networkApp, networkPlacements }
            running: false, log: []
        };

        // ── Selectors ──
        const networkSelect = mk('select');
        networkSelect.innerHTML = '<option value="">-- 选择联盟网络 --</option>';
        const supplySelect = mk('select');
        supplySelect.innerHTML = '<option value="">-- 选择供给 --</option>';
        const appSelect = mk('select');
        appSelect.innerHTML = '<option value="">-- 选择应用 --</option>';

        // ── Create form fields ──
        const placementIdInput = makeEl(doc, 'input', { type: 'text', placeholder: 'Placement ID（公共 ID）', style: 'width:220px' });
        const placementTypeInput = makeEl(doc, 'input', { type: 'text', placeholder: '广告位类型（如 banner）', style: 'width:180px' });

        // ── Buttons ──
        const checkBtn = makeEl(doc, 'button', { class: 'btn', disabled: true }, '查询现有绑定');
        const createBtn = makeEl(doc, 'button', { class: 'btn btn-primary', disabled: true }, '创建联盟位置');
        const bindOnlyBtn = makeEl(doc, 'button', { class: 'btn', disabled: true }, '仅绑定（已手动创建）');
        const statusArea = mk('div', '');
        const logArea = mk('div', '');

        const alert = mk('div', 'alert alert-info',
            '⚠ 注意：创建联盟 app 和位置的端点需在 CMS 实际操作后抓包确认。若创建失败，请先在 CMS 手动创建，再使用「仅绑定」功能。');

        pane.append(
            alert,
            mk('div', 'section',
                mk('h2', 'section-title', '① 选择联盟与应用'),
                mk('div', 'row-flex',
                    mk('div', 'select-wrap', networkSelect, mk('span', 'select-arrow', '▾')),
                    mk('div', 'select-wrap', supplySelect, mk('span', 'select-arrow', '▾')),
                    mk('div', 'select-wrap', appSelect, mk('span', 'select-arrow', '▾')))),
            mk('div', 'section',
                mk('h2', 'section-title', '② 广告位信息'),
                mk('div', 'row-flex', placementIdInput, placementTypeInput)),
            mk('div', 'row-flex', checkBtn, createBtn, bindOnlyBtn),
            statusArea,
            logArea
        );

        function updateBtns() {
            const ready = state.selectedNetworkId && state.selectedSupplyId && state.selectedAppId;
            checkBtn.disabled = !ready || state.running;
            const canAct = ready && !isBlank(placementIdInput.value);
            createBtn.disabled = !canAct || state.running;
            bindOnlyBtn.disabled = !canAct || state.running;
        }

        // ── Load networks ──
        async function loadNetworks() {
            try {
                const body = await request('sdk', '/sdk/network/all', {});
                state.networks = listOf(body);
                state.networks.forEach((n) => {
                    const opt = doc.createElement('option');
                    opt.value = id(n.id);
                    opt.textContent = n.name || n.network || id(n.id);
                    networkSelect.append(opt);
                });
            } catch (err) { networkSelect.innerHTML = `<option value="">加载失败：${err.message}</option>`; }
        }

        async function loadSupplies() {
            try {
                const body = await request('sdk', '/sdk/supply/all', {});
                state.supplies = listOf(body);
                state.supplies.forEach((s) => {
                    const opt = doc.createElement('option');
                    opt.value = id(s.id);
                    opt.textContent = s.name || id(s.id);
                    supplySelect.append(opt);
                });
            } catch (err) { supplySelect.innerHTML = `<option value="">加载失败：${err.message}</option>`; }
        }

        networkSelect.addEventListener('change', () => { state.selectedNetworkId = networkSelect.value; updateBtns(); });
        placementIdInput.addEventListener('input', updateBtns);

        supplySelect.addEventListener('change', async () => {
            state.selectedSupplyId = supplySelect.value;
            state.selectedAppId = '';
            appSelect.innerHTML = '<option value="">-- 加载应用 --</option>';
            if (!state.selectedSupplyId) return;
            try {
                state.apps = await listAll(request, 'sdk', '/sdk/supply/app/index', { supply_id: state.selectedSupplyId });
                appSelect.innerHTML = '<option value="">-- 选择应用 --</option>';
                state.apps.forEach((a) => {
                    const opt = doc.createElement('option');
                    opt.value = id(a.id);
                    opt.textContent = a.name || id(a.id);
                    appSelect.append(opt);
                });
            } catch (err) { appSelect.innerHTML = `<option value="">加载失败：${err.message}</option>`; }
            updateBtns();
        });

        appSelect.addEventListener('change', () => { state.selectedAppId = appSelect.value; updateBtns(); });

        function addLog(text, tone) {
            const cls = { error: 'tag-red', success: 'tag-green', info: 'tag-blue' }[tone] || 'tag-gray';
            const item = mk('p', '', mk('span', 'tag ' + cls, tone || 'info'), ' ' + text);
            logArea.append(item);
        }

        function clearLog() { logArea.innerHTML = ''; }

        // ── Check existing ──
        checkBtn.addEventListener('click', async () => {
            if (state.running) return;
            state.running = true;
            clearLog();
            checkBtn.disabled = true;
            addLog('查询联盟应用…', 'info');
            try {
                const networkApps = await listAll(request, 'sdk', '/sdk/network/app/index', { network_id: state.selectedNetworkId });
                const networkApp = networkApps.find((a) => id(a.supply_app_id) === state.selectedAppId);
                if (!networkApp) {
                    addLog('未找到匹配的联盟应用（supply_app_id = ' + state.selectedAppId + '）', 'error');
                    state.running = false; checkBtn.disabled = false; updateBtns(); return;
                }
                addLog('找到联盟应用：' + (networkApp.name || id(networkApp.id)), 'success');
                const placements = await listAll(request, 'sdk', '/sdk/network/placement/index', {
                    network_id: state.selectedNetworkId, network_app_id: id(networkApp.id)
                });
                const matched = placements.filter((p) => id(p.placement_id) === placementIdInput.value.trim());
                if (!matched.length) {
                    addLog('未找到 placement_id = ' + placementIdInput.value.trim() + ' 的联盟位置', 'error');
                } else {
                    matched.forEach((p) => addLog('已存在联盟位置：id=' + id(p.id) + '，type=' + (p.type || '-'), 'success'));
                }
                state.checkResult = { networkApp, placements };
            } catch (err) {
                addLog('查询失败：' + err.message, 'error');
            }
            state.running = false;
            checkBtn.disabled = false;
            updateBtns();
        });

        // ── Create (endpoint needs discovery) ──
        createBtn.addEventListener('click', async () => {
            if (state.running) return;
            state.running = true;
            createBtn.disabled = true;
            clearLog();
            addLog('尝试创建联盟应用…（端点需抓包确认）', 'info');
            try {
                // NEEDS DISCOVERY: Confirm POST /sdk/network/app/add payload by capturing CMS network traffic.
                const appBody = await request('sdk', '/sdk/network/app/add', {
                    data: { network_id: state.selectedNetworkId, supply_app_id: state.selectedAppId }
                });
                const networkAppId = id(appBody?.result?.id || '');
                addLog('联盟应用已创建：id=' + networkAppId, 'success');

                // NEEDS DISCOVERY: Confirm POST /sdk/network/placement/add payload by capturing CMS network traffic.
                const placementBody = await request('sdk', '/sdk/network/placement/add', {
                    data: {
                        network_id: state.selectedNetworkId,
                        network_app_id: networkAppId,
                        placement_id: placementIdInput.value.trim(),
                        type: placementTypeInput.value.trim()
                    }
                });
                addLog('联盟位置已创建：id=' + id(placementBody?.result?.id || ''), 'success');
            } catch (err) {
                addLog('创建失败：' + err.message + '（如端点未确认，请先在 CMS 手动创建后使用「仅绑定」）', 'error');
            }
            state.running = false;
            createBtn.disabled = false;
            updateBtns();
        });

        // ── Bind only ──
        bindOnlyBtn.addEventListener('click', async () => {
            if (state.running) return;
            state.running = true;
            bindOnlyBtn.disabled = true;
            clearLog();
            addLog('查找联盟位置…', 'info');
            try {
                const networkApps = await listAll(request, 'sdk', '/sdk/network/app/index', { network_id: state.selectedNetworkId });
                const networkApp = networkApps.find((a) => id(a.supply_app_id) === state.selectedAppId);
                if (!networkApp) throw new Error('未找到联盟应用（supply_app_id=' + state.selectedAppId + '）');

                const placements = await listAll(request, 'sdk', '/sdk/network/placement/index', {
                    network_id: state.selectedNetworkId, network_app_id: id(networkApp.id)
                });
                const networkPlacement = placements.find((p) => id(p.placement_id) === placementIdInput.value.trim());
                if (!networkPlacement) throw new Error('未找到 placement_id=' + placementIdInput.value.trim() + ' 的联盟位置，请先在 CMS 创建');
                addLog('找到联盟位置：id=' + id(networkPlacement.id), 'success');

                addLog('查找集成配置…', 'info');
                const sdkApp = state.apps.find((a) => id(a.id) === state.selectedAppId);
                const supplyApp = { supply_id: state.selectedSupplyId, supply_app_id: state.selectedAppId };

                const placements2 = await listAll(request, 'sdk', '/sdk/supply/placement/index', supplyApp);
                if (!placements2.length) throw new Error('未找到供给广告位，请确认已创建 SDK 供给广告位');

                for (const sdkPlacement of placements2) {
                    if (!id(sdkPlacement.placement_id) || (placementIdInput.value.trim() && id(sdkPlacement.placement_id) !== placementIdInput.value.trim())) continue;
                    addLog('处理供给广告位 ' + id(sdkPlacement.id) + '…', 'info');
                    const intBody = await listAll(request, 'sdk', '/sdk/integration/index', { ...supplyApp, supply_placement_id: id(sdkPlacement.id) });
                    const integration = intBody[0];
                    if (!integration) { addLog('未找到集成，跳过', 'error'); continue; }

                    const channelBody = await request('sdk', '/sdk/integration/detail/list', { params: { id: id(integration.id) } });
                    const channels = listOf(channelBody);
                    const defaultChannel = channels.find((c) => Object.prototype.hasOwnProperty.call(c, 'cohort_id') && isBlank(c.cohort_id));
                    if (!defaultChannel) { addLog('未找到默认渠道，跳过', 'error'); continue; }

                    const candidates = await listAll(request, 'sdk', '/sdk/integration/placement/add/index', {
                        integration_id: id(integration.id), integration_channel_id: id(defaultChannel.id), supply_app_id: state.selectedAppId
                    });
                    const candidate = candidates.find((c) => id(c.id) === id(networkPlacement.id));
                    if (!candidate) { addLog('联盟位置不在候选列表中，跳过', 'error'); continue; }

                    const adapters = Array.isArray(candidate.integration)
                        ? candidate.integration.filter((v) => typeof v === 'string' && v) : [];
                    const adapter = adapters.includes('c2s') ? 'c2s' : adapters.length === 1 ? adapters[0] : '';
                    if (!adapter) { addLog('无可选集成方式，跳过', 'error'); continue; }

                    await request('sdk', '/sdk/integration/placement/add', {
                        data: {
                            integration_id: id(integration.id),
                            integration_channel_id: id(defaultChannel.id),
                            network_placement_list: [{ network_placement_id: id(networkPlacement.id), integration: adapter }]
                        }
                    });
                    addLog('绑定成功：integration=' + id(integration.id) + '，adapter=' + adapter, 'success');
                }
            } catch (err) {
                if (err.auth) addLog('鉴权失败，请重新登录', 'error');
                else addLog('绑定失败：' + err.message, 'error');
            }
            state.running = false;
            bindOnlyBtn.disabled = false;
            updateBtns();
        });

        loadNetworks();
        loadSupplies();
        return pane;
    }

    // ── Page assembly ─────────────────────────────────────────────────────

    function mountPage(win, host, getCmsVersion) {
        const request = createRequest(win, getCmsVersion);
        if (host.shadowRoot) return;
        const root = host.attachShadow({ mode: 'open' });
        const doc = win.document;
        const mk = (tag, cls, ...ch) => makeEl(doc, tag, { class: cls }, ...ch);

        const tabs = [
            { id: 'group-batch', label: '功能组批量设置', mount: mountGroupBatch },
            { id: 'interface', label: '配置接口管理', mount: mountInterfaceManager },
            { id: 'alliance', label: '联盟应用与位置', mount: mountAllianceManager }
        ];

        const tabBtns = tabs.map((t, i) => {
            const btn = makeEl(doc, 'button', { class: 'tab-btn' + (i === 0 ? ' active' : ''), type: 'button', role: 'tab', 'aria-selected': i === 0 ? 'true' : 'false' }, t.label);
            btn.addEventListener('click', () => activate(i));
            return btn;
        });

        const panes = tabs.map((t, i) => t.mount(win, root, request));
        panes[0].classList.add('active');

        function activate(index) {
            tabBtns.forEach((b, i) => {
                b.classList.toggle('active', i === index);
                b.setAttribute('aria-selected', i === index ? 'true' : 'false');
            });
            panes.forEach((p, i) => p.classList.toggle('active', i === index));
        }

        const tabbar = mk('div', 'tabs', ...tabBtns);
        const main = mk('main', '', tabbar, ...panes);
        const back = doc.createElement('a');
        back.href = 'https://cms.apicmob.com/';
        back.className = 'back';
        back.innerHTML = ICON_BACK + '<span>返回 CMS</span>';
        const brandMark = doc.createElement('span');
        brandMark.className = 'brand-mark';
        brandMark.innerHTML = ICON_TOOL;
        const topbar = mk('header', 'topbar',
            mk('div', 'brand', brandMark, mk('span', 'brand-name', 'SDK 功能组工具')),
            back
        );

        root.append(makeEl(doc, 'style', {}, PAGE_CSS), topbar, main);
        win.document.title = 'SDK 功能组工具';
    }

    // ── Entry: inject nav button on SDK pages ────────────────────────────

    function boot(win, runtime) {
        let btn = null;
        const enabled = () => runtime.isEnabled() && SDK_ROUTE.test(win.location.hash);

        function ensureButton() {
            if (!enabled()) {
                if (btn) { btn.remove(); btn = null; }
                return;
            }
            if (btn && btn.isConnected) return;
            btn = win.document.createElement('div');
            btn.id = 'apicmob-sdk-group-tools-entry';
            btn.style.cssText = 'position:fixed;right:20px;bottom:72px;z-index:99998;';
            const root = btn.attachShadow({ mode: 'open' });
            root.innerHTML = `<style>a { display:grid;place-items:center;box-sizing:border-box;width:40px;height:40px;color:#4b5e74;background:#fff;border:1px solid #dce2e9;border-radius:6px;box-shadow:0 2px 8px #0001;font:12px/1.3 -apple-system,sans-serif;text-decoration:none;text-align:center;padding:4px; } a:hover { color:#2563b8;border-color:#82afe2; } a:focus-visible { outline:3px solid #a2c7f0;outline-offset:2px; }</style><a href="https://cms.apicmob.com/?${TOOLS_PARAM}=1" title="SDK 功能组工具" aria-label="SDK 功能组工具">功能组</a>`;
            win.document.body.appendChild(btn);
        }

        runtime.watch(ensureButton);
        ensureButton();
    }

    return {
        TOOLS_PARAM, SDK_ROUTE, GROUPS_KEY, CHANNELS,
        createRequest, listOf, listAll, resourceReplace,
        findFieldByExport, collectLeafFields, readGroups, saveGroups,
        mountGroupBatch, mountInterfaceManager, mountAllianceManager, mountPage, boot
    };
});
