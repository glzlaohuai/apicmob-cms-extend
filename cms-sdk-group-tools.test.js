'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const tools = require('./src/features/sdk-group-tools');
const resourceCore = require('./src/features/sdk-resource-replace');

const {
    STORAGE_KEY, PAGES, MENU_MARK, createRequest, readAll, mapLimit, buildFieldTree, uiValueOf, defaultUiValue,
    serializeValue, displayValue, applyFieldChanges, toSaveShape, fillPresets, emptyMandatory, migrationProblems, rebuildGaps,
    normalizeGroup, loadGroups, saveGroups, summarizeGroup, summarizeClose, closable,
    safeFileName, groupFileName, buildExportDoc, parseImportDoc, inspectImportGroups,
    checkImportModuleFields, buildImportedGroups, EXPORT_KIND, EXPORT_SCHEMA,
    normalizeConfig, inspectBindings, inspectRemoval, inspectInterfaces, planConfig, executeConfig, actionable, findSdkMenu, ensureMenu,
    removeMenu, ensurePool, ensureRoutes, patchAddRoutes, installGuard, fixCurrentRoute, boot
} = tools;

const page = (list, count = list.length) => ({ code: 200, count, result: { list } });

function fakeWin(fetch) {
    return { document: { cookie: '' }, fetch, AbortSignal };
}

test('requests go to the service host with the page version and flag a rejected login', async () => {
    const calls = [];
    const win = fakeWin(async (url, options) => {
        calls.push({ url: new URL(url), options });
        return { ok: true, status: 200, json: async () => ({ code: 200, result: { list: [] } }) };
    });
    const request = createRequest(win, () => '8.3.3');
    await request('sdk', '/sdk/supply/all', { params: { supply_id: 7, skip: undefined } });
    await request('cms', '/system/module_config/update', { data: { id: '9' } });
    assert.equal(calls[0].url.origin, 'https://cms-sdk-api.apicmob.com');
    assert.equal(calls[0].url.pathname, '/api/cms2/sdk/supply/all');
    assert.equal(calls[0].url.searchParams.get('supply_id'), '7');
    assert.equal(calls[0].url.searchParams.has('skip'), false);
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[0].options.headers['x-token'], '8.3.3');
    assert.equal(calls[0].options.credentials, 'include');
    assert.equal(calls[1].url.origin, 'https://cmsapi.apicmob.com');
    assert.equal(calls[1].options.method, 'POST');
    assert.equal(calls[1].options.headers['content-type'], 'application/json;charset=UTF-8');
    assert.deepEqual(JSON.parse(calls[1].options.body), { id: '9' });

    let notified = 0;
    const rejected = createRequest(fakeWin(async () => ({ ok: true, status: 200, json: async () => ({ code: 401, msg: 'token失效' }) })),
        () => '8.3.3', () => { notified++; });
    await assert.rejects(rejected('sdk', '/sdk/supply/all'), (error) => error.auth === true);
    assert.equal(notified, 1);
    const business = createRequest(fakeWin(async () => ({ ok: true, status: 200, json: async () => ({ code: 500, msg: '参数错误' }) })), () => 'v');
    await assert.rejects(business('sdk', '/sdk/x'), (error) => !error.auth && /参数错误/.test(error.message));
    const http = createRequest(fakeWin(async () => ({ ok: false, status: 502, json: async () => ({}) })), () => 'v');
    await assert.rejects(http('sdk', '/sdk/x'), /HTTP 502/);

    const empty = () => createRequest(fakeWin(async () => ({ ok: true, status: 200,
        text: async () => '', json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } })), () => 'v');
    await assert.rejects(empty()('sdk', '/sdk/x', { data: {} }), /返回的不是有效 JSON/);
    assert.deepEqual(await empty()('sdk', '/sdk/x', { data: {}, emptyOk: true }), { code: 200, empty: true });
    const filled = createRequest(fakeWin(async () => ({ ok: true, status: 200, text: async () => '{"code":500,"msg":"不可启用"}' })), () => 'v');
    await assert.rejects(filled('sdk', '/sdk/x', { data: {}, emptyOk: true }), /不可启用/);
});

test('lists are read page by page until a short page, the reported count or a page without new rows', async () => {
    const full = Array.from({ length: 100 }, (_, index) => ({ id: index }));
    let calls = 0;
    const rows = await readAll(async () => { calls++; return calls === 1 ? page(full, 0) : page([{ id: 100 }], 0); }, 'sdk', '/sdk/config/all');
    assert.equal(rows.length, 101);
    assert.equal(calls, 2);

    calls = 0;
    const counted = await readAll(async () => { calls++; return page(full, 100); }, 'sdk', '/sdk/router/index');
    assert.equal(counted.length, 100);
    assert.equal(calls, 1);

    calls = 0;
    const repeated = await readAll(async () => { calls++; return page(full, 0); }, 'sdk', '/sdk/config/all');
    assert.equal(repeated.length, 100);
    assert.equal(calls, 2);

    await assert.rejects(readAll(async () => ({ code: 200, result: {} }), 'sdk', '/sdk/x'), /格式异常/);
});

test('parallel reads never exceed the limit and stop after a failure', async () => {
    let running = 0;
    let peak = 0;
    const done = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9], 4, async (value) => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 2));
        running--;
        return value * 2;
    });
    assert.equal(peak, 4);
    assert.deepEqual(done, [2, 4, 6, 8, 10, 12, 14, 16, 18]);

    const seen = [];
    await assert.rejects(mapLimit([1, 2, 3, 4, 5, 6], 1, async (value) => {
        seen.push(value);
        if (value === 2) throw new Error('boom');
    }), /boom/);
    assert.deepEqual(seen, [1, 2]);
});

const templateTree = [
    { name: '广告', export: 'ad', type: 'object', children: [
        { name: '开关', export: 'enable', type: 'switch', preset: '1', mandatory: 1 },
        { name: '超时', export: 'timeout', type: 'number', min: '100', max: '100000000000', optional: 1 },
        { name: '无导出', export: '', type: 'string' }
    ] },
    { name: '渠道', export: 'channels', type: 'object_array', children: [
        { name: '权重', export: 'weight', type: 'number', min: '-100000000000', max: '100' }
    ] },
    { name: '样式', export: 'styles', type: 'select', preset: 'a,b,c' }
];

test('the template tree lists every leaf with its export path, array flag and limits', () => {
    const { tree, fields } = buildFieldTree(templateTree);
    assert.deepEqual(tree.map((node) => node.key), ['ad', 'channels', 'styles']);
    assert.equal(tree[0].container, true);
    assert.deepEqual(tree[0].children.map((node) => node.key), ['ad/enable', 'ad/timeout', 'ad/#无导出']);
    assert.deepEqual([...fields.keys()], ['ad/enable', 'ad/timeout', 'ad/#无导出', 'channels/weight', 'styles']);
    assert.deepEqual(fields.get('ad/enable').names, ['广告', '开关']);
    assert.equal(fields.get('ad/enable').mandatory, true);
    assert.equal(fields.get('ad/timeout').min, 100);
    assert.equal(fields.get('ad/timeout').max, undefined);
    assert.equal(fields.get('ad/timeout').optional, true);
    assert.equal(fields.get('channels/weight').inArray, true);
    assert.equal(fields.get('channels/weight').min, undefined);
    assert.equal(fields.get('channels/weight').max, 100);
    assert.deepEqual(fields.get('styles').options, ['a', 'b', 'c']);
});

test('values are stored the way the module edit page saves them and validated against the template', () => {
    const field = (type, extra = {}) => ({ type, mandatory: false, options: [], preset: '', ...extra });
    assert.deepEqual(serializeValue(field('switch'), '1'), { value: '1' });
    assert.ok(serializeValue(field('switch'), true).error);
    assert.deepEqual(serializeValue(field('number'), 1.50), { value: '1.5' });
    assert.deepEqual(serializeValue(field('number'), undefined), { value: '' });
    assert.ok(serializeValue(field('number', { mandatory: true }), undefined).error);
    assert.match(serializeValue(field('number', { min: 100 }), 99).error, /不能小于 100/);
    assert.match(serializeValue(field('number', { max: 10 }), 11).error, /不能大于 10/);
    assert.deepEqual(serializeValue(field('select'), ['a', 'b']), { value: 'a,b' });
    assert.deepEqual(serializeValue(field('string_array'), [' x ', '', 'y']), { value: 'x,y' });
    assert.match(serializeValue(field('string_array'), ['a,b']).error, /逗号/);
    assert.deepEqual(serializeValue(field('number_array'), ['1', '2.50']), { value: '1,2.5' });
    assert.match(serializeValue(field('number_array'), ['1', 'x']).error, /数字/);
    assert.deepEqual(serializeValue(field('range'), { base: 1, step: 0.5 }), { value: '1,0.5' });
    assert.deepEqual(serializeValue(field('range'), { base: undefined, step: 2 }), { value: ',2' });
    assert.deepEqual(serializeValue(field('string'), 'abc'), { value: 'abc' });
    assert.match(serializeValue(field('string', { max: 2 }), 'abc').error, /最多 2/);
    assert.ok(serializeValue(field('text', { mandatory: true }), '').error);

    assert.equal(uiValueOf(field('number'), '3000'), 3000);
    assert.equal(uiValueOf(field('number'), ''), undefined);
    assert.deepEqual(uiValueOf(field('select'), 'a,b'), ['a', 'b']);
    assert.deepEqual(uiValueOf(field('range'), '2,5'), { base: 2, step: 5 });
    assert.equal(uiValueOf(field('switch'), 'x'), '0');
    assert.equal(defaultUiValue(field('switch', { preset: '1' })), '1');
    assert.equal(defaultUiValue(field('single_select', { options: ['x', 'y'] })), 'x');
    assert.deepEqual(defaultUiValue(field('range', { preset: '5-10' })), { base: 5, step: 10 });
    assert.equal(displayValue({ type: 'switch' }, '1'), '开启');
    assert.equal(displayValue({ type: 'number' }, ''), '（空）');
});

function moduleTree() {
    return [
        { id: 1, name: '广告', export: 'ad', type: 'object', template_object_array: [], children_object_array: [], children: [
            { id: 2, name: '开关', export: 'enable', type: 'switch', field_value: '0' },
            { id: 3, name: '超时', export: 'timeout', type: 'number', field_value: '3000', optional: 1, optional_value: 1 }
        ] },
        { id: 4, name: '渠道', export: 'channels', type: 'object_array',
            template_object_array: [{ name: '权重', export: 'weight', type: 'number', field_value: '' }],
            children_object_array: [
                [{ id: 5, name: '权重', export: 'weight', type: 'number', field_value: '10' }],
                [{ id: 6, name: '权重', export: 'weight', type: 'number', field_value: '20' }]
            ] },
        { id: 7, name: '空列表', export: 'empty', type: 'object_array', template_object_array: [{ export: 'x', type: 'string' }], children_object_array: [] }
    ];
}

const groupFields = [
    { key: 'ad/enable', path: ['ad', 'enable'], names: ['广告', '开关'], type: 'switch', value: '1' },
    { key: 'ad/timeout', path: ['ad', 'timeout'], names: ['广告', '超时'], type: 'number', value: '5000', optional: true },
    { key: 'channels/weight', path: ['channels', 'weight'], names: ['渠道', '权重'], type: 'number', value: '20', inArray: true }
];

test('field changes reach nested objects and every array row, switch on optional fields and keep the original', () => {
    const original = moduleTree();
    const result = applyFieldChanges(original, groupFields);
    assert.equal(result.count, 3);
    assert.deepEqual(result.blocked, []);
    assert.deepEqual(result.report.map((item) => item.status), ['change', 'change', 'change']);
    assert.deepEqual(result.report[1].changes, [{ rows: [], before: '3000', after: '5000', enabled: ['超时'] }]);
    assert.deepEqual(result.report[2].changes, [{ rows: [1], before: '10', after: '20', enabled: [] }]);
    const ad = result.fieldList[0].children;
    assert.equal(ad[0].field_value, '1');
    assert.equal(ad[1].field_value, '5000');
    assert.equal(ad[1].optional_value, 0);
    assert.equal(original[0].children[0].field_value, '0', 'the read result is not modified');

    const again = applyFieldChanges(result.fieldList, groupFields);
    assert.equal(again.count, 0);
    assert.deepEqual(again.report.map((item) => item.status), ['same', 'same', 'same']);

    const odd = applyFieldChanges(original, [
        { path: ['ad', 'missing'], names: ['广告', '缺失'], type: 'string', value: 'x' },
        { path: ['ad', 'enable'], names: ['广告', '开关'], type: 'number', value: '1' },
        { path: ['empty', 'x'], names: ['空列表', 'x'], type: 'string', value: 'y' }
    ]);
    assert.deepEqual(odd.report.map((item) => item.status), ['missing', 'type', 'empty']);
    assert.equal(odd.blocked.length, 2);
});

test('the saved field list has the shape the module edit page submits', () => {
    const saved = toSaveShape(moduleTree());
    assert.equal('template_object_array' in saved[0], false);
    assert.equal('children_object_array' in saved[0], false);
    assert.equal(saved[0].children.length, 2);
    assert.equal('template_object_array' in saved[1], false);
    assert.equal('children' in saved[1], false);
    assert.deepEqual(saved[1].children_object_array.map((row) => row.map((node) => node.field_value)), [['10'], ['20']]);
    assert.deepEqual(saved[2].children_object_array, []);
    assert.equal(saved[0].children[1].optional_value, 1, 'untouched values are sent unchanged');
});

test('leaf values are saved byte for byte, as the server returned them', () => {
    const saved = toSaveShape([
        { type: 'string_array', field_value: 'vivo_store,oppo' },
        { type: 'select', field_value: 'video_ad,v2_banner' },
        { type: 'number', field_value: '1.50' },
        { type: 'range', field_value: '5,10' },
        { type: 'object_array', template_object_array: [], children: [],
            children_object_array: [[{ type: 'string', field_value: 'v1_keep' }]] }
    ]);
    assert.equal(saved[0].field_value, 'vivo_store,oppo');
    assert.equal(saved[1].field_value, 'video_ad,v2_banner');
    assert.equal(saved[2].field_value, '1.50');
    assert.equal(saved[3].field_value, '5,10');
    assert.equal(saved[4].children_object_array[0][0].field_value, 'v1_keep');
    assert.equal('template_object_array' in saved[4], false);
});

test('saved 功能组 survive a reload and corrupted entries are dropped', () => {
    const store = new Map();
    const storage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, value) };
    assert.deepEqual(loadGroups(storage), []);
    const group = normalizeGroup({ id: 'g1', name: ' 开屏 ', remark: '', createdAt: 1, updatedAt: 2,
        module: { templateId: 7, templateName: '开屏模板', fields: [{ path: ['ad', 'enable'], names: ['广告', '开关'], type: 'switch', value: '1' }] },
        resources: [{ channel: 'resource', resource: 'banner', remark: '', targetId: 2, target: { id: 2, resource: 'banner', resource_ver: '02' } },
            { channel: 'other', resource: 'x', remark: '', targetId: 1, target: { id: 1 } }],
        interfaces: [{ id: 9, api: 'ad', route: '/ad' }, { api: 'no-id' }] });
    saveGroups(storage, [group, { broken: true }]);
    assert.deepEqual(JSON.parse(store.get(STORAGE_KEY)).version, 1);
    const loaded = loadGroups(storage);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].name, '开屏');
    assert.equal(loaded[0].module.templateId, '7');
    assert.equal(loaded[0].module.fields[0].key, 'ad/enable');
    assert.deepEqual(loaded[0].resources.map((rule) => rule.channel), ['resource']);
    assert.deepEqual(loaded[0].interfaces.map((item) => item.id), [9]);
    assert.deepEqual(summarizeGroup(loaded[0]).map((item) => item.key), ['module', 'resource', 'interfaces']);
    store.set(STORAGE_KEY, '{oops');
    assert.deepEqual(loadGroups(storage), []);
});

test('config rows keep the module link and treat a zero module id as unbound', () => {
    const app = { id: 3, name: 'App', supplyId: 's1', supplyName: '媒体', os: 'android' };
    assert.deepEqual(normalizeConfig({ id: 10, name: 'c', type: 3, status: 'active', module_config_id: 55, module_config_name: 'm' }, app),
        { key: '10', id: '10', name: 'c', type: 3, status: 'active', moduleId: '55', moduleName: 'm', appId: '3', appName: 'App',
            supplyId: 's1', supplyName: '媒体', os: 'android' });
    assert.equal(normalizeConfig({ id: 11, type: 3, module_config_id: 0 }, app).moduleId, '');
});

function makeCtx(handlers, core) {
    const calls = [];
    let auth = false;
    async function request(service, path, { params, data } = {}) {
        calls.push({ service, path, params, data });
        const handler = handlers[path];
        if (!handler) throw new Error(`unexpected ${path}`);
        return handler({ params, data });
    }
    const ctx = { request, sdk: (path, options) => request('sdk', path, options), core,
        templateName: (templateId) => `模板 ${templateId}`, authFailed: () => auth };
    return { ctx, calls, expireLogin: () => { auth = true; } };
}

const config = { key: '10', id: '10', name: '活跃配置', type: 3, status: 'active', moduleId: '55', moduleName: '模组', appId: '3', appName: 'App', supplyId: 's1' };

function groupsPage(ctx, supplies = []) {
    let pending;
    const win = { clearTimeout() { pending = null; }, setTimeout(fn) { pending = fn; } };
    Object.assign(ctx, { win, state: { session: null }, loadSupplies: async () => supplies, resetAuth() {} });
    const def = tools.createGroupsPage(ctx);
    const vm = { ...def.data(), ...def.methods, $nextTick() {}, $notify() {}, $confirm: async (msg) => { vm.confirmation = msg; } };
    for (const [key, get] of Object.entries(def.computed)) Object.defineProperty(vm, key, { get });
    return { vm, flush: () => pending?.() };
}

const scopeSupplies = [{ id: 1, name: '甲' }, { id: '2', name: '乙' }];
const scopeApps = [
    { id: 3, supply_id: 1, name: '同名', os: 'Android' }, { id: 4, supply_id: '2', name: '同名', os: 'android' },
    { id: 5, supply_id: '2', name: 'iPhone', os: 'iOS' }, { id: 6, supply_id: '9', name: '其他', os: 'ios' }
];
const scopeGroup = { id: 'g', name: '示例', resources: [], interfaces: [], networkConfig: { networkId: 'n', placements: [] } };
const configPage = ({ params }) => page([{ id: 'c' + params.supply_app_id, type: 3, status: 'active', supply_app_id: params.supply_app_id }]);

test('dropdown select-all tracks partial selections and toggles only matching media and apps', async () => {
    const { ctx } = makeCtx({
        '/sdk/supply/app/all': () => page(scopeApps),
        '/sdk/config/all': configPage,
        '/sdk/config/version/select': () => page([])
    });
    const { vm, flush } = groupsPage(ctx, scopeSupplies);
    await vm.openApply(scopeGroup, 'close');
    const session = vm.session;
    session.supplyIds = ['1'];
    assert.equal(vm.supplyMenu.some, true);
    session.supplyQuery = '乙';
    assert.equal(vm.supplyMenu.count, 0);
    await vm.selectAllSupplies(true);
    assert.deepEqual(session.supplyIds, ['1', '2']);
    assert.equal(vm.supplyMenu.all, true);
    await vm.selectAllSupplies(false);
    assert.deepEqual(session.supplyIds, ['1']);
    session.supplyQuery = '';
    await vm.selectAllSupplies(true);
    session.os = 'android';
    vm.selectAllApps(true);
    assert.deepEqual(session.appIds, ['3', '4']);
    session.appQuery = '乙';
    assert.equal(vm.appMenu.options.length, 1);
    assert.equal(vm.appMenu.all, true);
    vm.selectAllApps(false);
    await flush();
    assert.deepEqual(session.appIds, ['3']);
    assert.deepEqual(session.configs.map((row) => row.appId), ['3']);
    session.appQuery = 'iOS';
    assert.equal(vm.appMenu.options.length, 0);
    assert.equal(vm.appMenu.all, false);
    session.appQuery = '';
    assert.equal(vm.appMenu.some, true);
    assert.equal(vm.appMenu.count, 1);
    vm.selectAllApps(false);
    await flush();
    assert.deepEqual(session.appIds, []);
    assert.equal(vm.selectedCount, 0);
});

test('全选媒体 and 系统 scope the app picker, configuration selection and preview for 应用', async () => {
    const { ctx, calls } = makeCtx({
        '/sdk/supply/app/all': () => page(scopeApps),
        '/sdk/config/all': configPage,
        '/sdk/config/version/select': () => page([])
    });
    const { vm, flush } = groupsPage(ctx, scopeSupplies);
    await vm.openApply(scopeGroup);
    const session = vm.session;
    session.supplyIds = ['1'];
    await vm.onSupplyChange();
    assert.deepEqual(calls[0].params, { supply_id: '1' });
    assert.deepEqual(vm.filteredApps.map((row) => row.id), ['3']);
    await vm.selectAllSupplies();
    assert.deepEqual(session.supplyIds, ['1', '2']);
    assert.deepEqual(vm.filteredApps.map((row) => row.id), ['3', '4', '5']);
    assert.deepEqual(session.appIds, []);
    vm.selectAllApps();
    await flush();
    assert.equal(vm.selectedCount, 3);
    session.os = 'android';
    vm.onOsChange();
    assert.deepEqual(session.appIds, ['3', '4']);
    assert.equal(vm.selectedCount, 2);
    await flush();
    assert.deepEqual(vm.configTree.map((row) => [row.supplyName, row.os]), [['甲', 'android'], ['乙', 'android']]);
    assert.match(vm.appLabel(vm.filteredApps[0]), /同名.*Android.*甲/);
    session.os = 'ios';
    vm.onOsChange();
    vm.selectAllApps();
    await flush();
    assert.deepEqual(session.appIds, ['5']);
    await vm.startPreview();
    assert.deepEqual(session.preview.rows.map((row) => [row.config.id, row.config.supplyId, row.config.os]), [['c5', '2', 'ios']]);
    assert.equal(calls.filter(({ path }) => path === '/sdk/supply/app/all').length, 2);
});

test('全选媒体 keeps the correct supply on concurrent close previews, writes and readback for each app', async () => {
    const writes = [];
    const { ctx, calls } = makeCtx({
        '/sdk/supply/app/all': () => page(scopeApps),
        '/sdk/config/all': configPage,
        '/sdk/config/version/select': () => page([]),
        '/sdk/network/app/index': () => page([3, 4].map((app) => ({ id: 'na' + app, network_id: 'n', supply_app_id: app }))),
        '/sdk/network/placement/index': ({ params }) => page([{ id: 'p' + params.network_app_id.slice(2),
            network_id: 'n', network_app_id: params.network_app_id, status: 'suspend' }]),
        '/sdk/integration/index': ({ params }) => {
            const app = params.supply_app_id;
            const key = 'i' + app;
            return page([{ id: key, supply_id: app === '3' ? 1 : 2, supply_app_id: app, supply_placement_id: 's' + app,
                status: writes.includes(key) ? 'suspend' : 'active' }]);
        },
        '/sdk/integration/detail/list': ({ params }) => ({ result: [
            { cohort_placement_list: [{ network_placement_id: 'p' + params.id.slice(1), status: 'active' }] }
        ] }),
        '/sdk/integration/status/update': ({ data }) => { writes.push(data.id); return { code: 200 }; }
    }, resourceCore);
    const { vm, flush } = groupsPage(ctx, scopeSupplies);
    await vm.openApply(scopeGroup, 'close');
    vm.session.closeAllPlacements = true;
    vm.session.os = 'android';
    await vm.selectAllSupplies();
    vm.selectAllApps();
    await flush();
    await vm.startPreview();
    assert.equal(vm.previewStats.change, 2);
    assert.deepEqual(writes, []);
    await vm.startRun();
    assert.deepEqual(writes, ['i3', 'i4']);
    assert.match(vm.confirmation, /2 个媒体、2 个应用（Android）/);
    assert.equal(vm.runCounts.success, 2);
    const queries = calls.filter(({ path }) => path === '/sdk/integration/index').map(({ params }) => params);
    assert.equal(queries.length, 6);
    assert.ok(queries.every((q) => q.supply_id === (q.supply_app_id === '3' ? '1' : '2')));
    assert.deepEqual(calls.filter(({ path }) => path === '/sdk/config/all').map(({ params }) => params.supply_app_id), ['3', '4']);
});

test('switching systems while configs are loading excludes the previous system from preview', async () => {
    let finishAndroid;
    const { ctx } = makeCtx({
        '/sdk/supply/app/all': () => page(scopeApps),
        '/sdk/config/all': ({ params }) => params.supply_app_id === '3'
            ? new Promise((resolve) => { finishAndroid = () => resolve(configPage({ params })); })
            : configPage({ params }),
        '/sdk/config/version/select': () => page([])
    });
    const { vm, flush } = groupsPage(ctx, scopeSupplies);
    await vm.openApply(scopeGroup);
    await vm.selectAllSupplies();
    vm.selectAllApps();
    const previous = flush();
    vm.session.os = 'ios';
    vm.onOsChange();
    await vm.startPreview();
    assert.equal(vm.session.step, 0);
    await flush();
    finishAndroid();
    await previous;
    await vm.startPreview();
    assert.deepEqual(vm.session.preview.rows.map(({ config }) => config.appId), ['5']);
});

test('changing media discards stale reads and refuses ambiguous apps or foreign configs', async () => {
    let resolveApps;
    const { ctx } = makeCtx({
        '/sdk/supply/app/all': ({ params }) => params.supply_id === '1' ? new Promise((resolve) => { resolveApps = resolve; })
            : params.supply_id === '2' ? page(scopeApps) : page([...scopeApps, { ...scopeApps[0], supply_id: '2' }]),
        '/sdk/config/all': () => page([{ id: 22, type: 3, status: 'active', supply_app_id: '3' }])
    });
    const { vm, flush } = groupsPage(ctx, scopeSupplies);
    await vm.openApply(scopeGroup);
    vm.session.supplyIds = ['1'];
    const slow = vm.onSupplyChange();
    vm.session.supplyIds = ['2'];
    await vm.onSupplyChange();
    resolveApps(page(scopeApps));
    await slow;
    assert.deepEqual(vm.filteredApps.map((row) => row.id), ['4', '5']);
    vm.selectAllApps();
    await flush();
    assert.match(vm.session.configsError, /应用归属不符/);
    assert.equal(vm.selectedCount, 0);
    await vm.selectAllSupplies();
    assert.match(vm.session.configsError, /应用 ID 缺失或重复/);
    assert.deepEqual(vm.filteredApps, []);
    vm.session.supplyIds = [];
    await vm.onSupplyChange();
    assert.deepEqual(vm.session.appIds, []);
    assert.equal(vm.session.configsError, '');
});

test('module fields are written with the module edit payload, then read back', async () => {
    let stored = moduleTree();
    const updates = [];
    const { ctx, calls } = makeCtx({
        '/system/module_config/detail': ({ params }) => {
            assert.equal(params.id, '55');
            return { code: 200, result: { name: '模组', module_config_template_id: 7, field_list: JSON.parse(JSON.stringify(stored)) } };
        },
        '/system/module_config/update': ({ data }) => {
            updates.push(data);
            stored = data.field_list;
            return { code: 200 };
        }
    });
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    const planned = await planConfig(ctx, group, config);
    assert.deepEqual(planned.map((op) => [op.kind, op.status, op.message]), [['module', 'change', '3 处将修改']]);
    assert.equal(actionable(planned), true);
    assert.equal(updates.length, 0, 'the pre-check only reads');

    const result = await executeConfig(ctx, group, config, planned);
    assert.equal(result.status, 'success');
    assert.equal(updates.length, 1);
    assert.deepEqual(Object.keys(updates[0]).sort(), ['field_list', 'id', 'link_id', 'name']);
    assert.equal(updates[0].id, '55');
    assert.equal(updates[0].link_id, '10');
    assert.equal(updates[0].name, '模组');
    assert.equal('template_object_array' in updates[0].field_list[1], false);
    assert.equal(updates[0].field_list[0].children[0].field_value, '1');
    assert.deepEqual(calls.map((call) => call.path), ['/system/module_config/detail', '/system/module_config/detail',
        '/system/module_config/update', '/system/module_config/detail']);
});

test('a module write that does not read back as expected is reported as written but unverified', async () => {
    const { ctx } = makeCtx({
        '/system/module_config/detail': () => ({ code: 200, result: { name: '模组', module_config_template_id: 7, field_list: moduleTree() } }),
        '/system/module_config/update': () => ({ code: 200 })
    });
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    const result = await executeConfig(ctx, group, config, [{ kind: 'module', label: '模组字段', status: 'change' }]);
    assert.equal(result.status, 'failed');
    assert.equal(result.details[0].written, true);
    assert.match(result.message, /回读后仍有 3 处/);
});

test('configs without a module skip the module item; another template or missing fields mark a rebuild', async () => {
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    const unbound = await planConfig(makeCtx({}).ctx, group, { ...config, moduleId: '' });
    assert.deepEqual(unbound.map((op) => [op.status, op.message]), [['skip', '未绑定模组']]);

    const other = makeCtx({ '/system/module_config/detail': () => ({ code: 200, result: { module_config_template_id: 8, field_list: [] } }) });
    const differs = await planConfig(other.ctx, group, config);
    // template differs → needsRebuild, status still 'change'
    assert.equal(differs[0].status, 'change');
    assert.equal(differs[0].needsRebuild, true);
    assert.match(differs[0].message, /重建模组/);

    const missing = makeCtx({ '/system/module_config/detail': () => ({ code: 200, result: { module_config_template_id: 7, field_list: [] } }) });
    const blocked = await planConfig(missing.ctx, group, config);
    // fields missing → needsRebuild
    assert.equal(blocked[0].status, 'change');
    assert.equal(blocked[0].needsRebuild, true);
    assert.match(blocked[0].message, /重建模组/);
});

test('辅料 inspectBindings: same when active binding exists, change when missing', () => {
    const rule = { channel: 'resource', resource: 'banner', remark: '', targetId: '2', target: { id: 2, resource: 'banner', resource_ver: '02' } };
    assert.equal(inspectBindings(rule, []).status, 'change');
    assert.equal(inspectBindings(rule, [{ resource_resource: 'banner', resource_remark: '', status: 'active' }]).status, 'same');
    assert.equal(inspectBindings(rule, [{ resource_resource: 'banner', resource_remark: '', status: 'suspend' }]).status, 'change');
    assert.equal(inspectBindings({ ...rule, targetId: '' }, []).status, 'error');
    // different remark → not same
    assert.equal(inspectBindings(rule, [{ resource_resource: 'banner', resource_remark: 'extra', status: 'active' }]).status, 'change');
});

test('辅料 add flow: adds when absent, skips when already present, errors on duplication', async () => {
    const rule = { channel: 'resource2', resource: 'banner', remark: '', targetId: '2', target: { id: 2, resource: 'banner', resource_ver: '02' } };
    // Already present → plan returns same, execute returns same
    const alreadyPresent = [{ resource_resource: 'banner', resource_remark: '', status: 'active', resource_id: 2 }];
    const core1 = { allRows: async () => alreadyPresent };
    const { ctx: ctx1 } = makeCtx({}, core1);
    const planned1 = await planConfig(ctx1, { module: null, resources: [rule], interfaces: [] }, config);
    assert.equal(planned1[0].status, 'same');

    // Absent → plan returns change, execute adds
    let bindings = [];
    const added = [];
    const core2 = { allRows: async () => bindings };
    const { ctx: ctx2 } = makeCtx({
        '/sdk/config/resource2/add/duplication': () => ({ code: 200, result: { list: [] } }),
        '/sdk/config/resource2/add': ({ data }) => {
            added.push(data);
            bindings = [{ resource_id: data.resource_id[0], resource_resource: 'banner', resource_remark: '', status: 'active' }];
            return { code: 200 };
        }
    }, core2);
    const planned2 = await planConfig(ctx2, { module: null, resources: [rule], interfaces: [] }, config);
    assert.equal(planned2[0].status, 'change');
    const result = await executeConfig(ctx2, { module: null, resources: [rule], interfaces: [] }, config, planned2);
    assert.equal(result.status, 'success');
    assert.deepEqual(added, [{ config_id: '10', resource_id: ['2'] }]);

    // Duplication → error
    const core3 = { allRows: async () => [] };
    const { ctx: ctx3 } = makeCtx({
        '/sdk/config/resource2/add/duplication': () => ({ code: 200, result: { list: [{ id: 2 }] } })
    }, core3);
    const planned3 = [{ kind: 'resource2', label: '辅料2', status: 'change' }];
    const r3 = await executeConfig(ctx3, { module: null, resources: [rule], interfaces: [] }, config, planned3);
    assert.equal(r3.status, 'failed');
    assert.match(r3.message, /重复/);
});

test('normalizeGroup reads old source/target format and new resource format', () => {
    const old = normalizeGroup({ id: 'g', name: 'x', remark: '', resources: [
        { channel: 'resource', source: { id: 1, resource: 'banner', resource_ver: '01', remark: '' }, target: { id: 2, resource: 'banner', resource_ver: '02', remark: '' } }
    ], interfaces: [] });
    assert.equal(old.resources[0].resource, 'banner');
    assert.equal(old.resources[0].targetId, '2');
    assert.equal(old.resources[0].remark, '');

    const newFmt = normalizeGroup({ id: 'g2', name: 'y', remark: '', resources: [
        { channel: 'resource2', resource: 'splash', remark: 'v2', targetId: 7, target: { id: 7, resource: 'splash', resource_ver: '03' } }
    ], interfaces: [] });
    assert.equal(newFmt.resources[0].resource, 'splash');
    assert.equal(newFmt.resources[0].targetId, '7');
});

test('planModule marks needsRebuild when template differs or fields are missing', async () => {
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    // Template differs
    const other = makeCtx({ '/system/module_config/detail': () => ({ code: 200, result: { module_config_template_id: 8, field_list: [] } }) });
    const result1 = await planConfig(other.ctx, group, config);
    assert.equal(result1[0].needsRebuild, true);
    assert.equal(result1[0].status, 'change');
    assert.match(result1[0].message, /重建模组/);

    // Fields missing (template matches but field_list is empty)
    const missing = makeCtx({ '/system/module_config/detail': () => ({ code: 200, result: { module_config_template_id: 7, field_list: [] } }) });
    const result2 = await planConfig(missing.ctx, group, config);
    assert.equal(result2[0].needsRebuild, true);
    assert.equal(result2[0].status, 'change');
});

test('executeModule rebuild: deletes old, creates new, migrates values, saves', async () => {
    let currentModuleId = '55';
    let stored = moduleTree();
    const steps = [];
    const { ctx } = makeCtx({
        '/system/module_config/detail': ({ params }) => ({ code: 200, result: {
            name: '模组', module_config_template_id: params.id === '55' ? 8 : 7,
            field_list: params.id === '55' ? moduleTree() : JSON.parse(JSON.stringify(stored))
        } }),
        '/sdk/config/detail': () => ({ code: 200, result: { id: '10', module_config_id: currentModuleId } }),
        '/sdk/config/module_config/delete': ({ data }) => { steps.push('delete'); assert.equal(data.id, '10'); currentModuleId = ''; return { code: 200 }; },
        '/sdk/config/module_config/add': ({ data }) => { steps.push('add'); assert.equal(data.module_config_template_id, '7'); currentModuleId = '99'; return { code: 200 }; },
        '/system/module_config/update': ({ data }) => {
            steps.push('save');
            assert.equal(data.id, '99');
            stored = JSON.parse(JSON.stringify(data.field_list));
            return { code: 200 };
        }
    });
    // The migration copies the old values into the new template tree.
    ctx.migrateValues = (oldList, newList) => {
        newList[0].children[0].field_value = oldList[0].children[0].field_value;
        return { migrated: [], removed: [], added: [], typeChanged: [], stats: { values: 1, rows: 0 } };
    };
    ctx.readConfigDetail = (id) => ctx.request('sdk', '/sdk/config/detail', { params: { id } });
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    const planned = [{ kind: 'module', label: '模组字段', status: 'change', needsRebuild: true }];
    const result = await executeConfig(ctx, group, config, planned);
    assert.deepEqual(steps, ['delete', 'add', 'save']);
    assert.equal(result.status, 'success');
    assert.match(result.details[0].message, /重建/);
    // The saved module keeps the migrated value and has the group values applied.
    assert.equal(stored[0].children[0].field_value, '1');
    assert.equal(stored[0].children[1].field_value, '5000');
    // The unbound module can no longer be read, so its values are kept for download.
    const backup = result.details[0].backup;
    assert.equal(backup.moduleId, '55');
    assert.equal(backup.configId, '10');
    assert.deepEqual(backup.field_list, moduleTree());
});

test('a rebuild that fails after unbinding reports the state and keeps the old module for download', async () => {
    let currentModuleId = '55';
    const { ctx } = makeCtx({
        '/system/module_config/detail': ({ params }) => ({ code: 200, result: {
            name: '模组', module_config_template_id: params.id === '55' ? 8 : 7, field_list: moduleTree()
        } }),
        '/sdk/config/detail': () => ({ code: 200, result: { id: '10', module_config_id: currentModuleId } }),
        '/sdk/config/module_config/delete': () => { currentModuleId = ''; return { code: 200 }; },
        '/sdk/config/module_config/add': () => { currentModuleId = '99'; return { code: 200 }; },
        '/system/module_config/update': () => { throw new Error('参数错误！（/system/module_config/update）'); }
    });
    ctx.migrateValues = () => ({ migrated: [], removed: [], added: [], typeChanged: [] });
    ctx.readConfigDetail = (configId) => ctx.request('sdk', '/sdk/config/detail', { params: { id: configId } });
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    const result = await executeConfig(ctx, group, config, [{ kind: 'module', label: '模组字段', status: 'change', needsRebuild: true }]);
    const detail = result.details[0];
    assert.equal(detail.status, 'failed');
    assert.equal(detail.written, true);
    assert.match(detail.message, /旧模组已解绑，新模组已创建/);
    assert.match(detail.message, /下载备份/);
    assert.deepEqual(detail.backup.field_list, moduleTree());
});

test('a rebuild that would leave a mandatory field empty is refused before the old module is unbound', async () => {
    const writes = [];
    const { ctx } = makeCtx({
        '/system/module_config/detail': () => ({ code: 200, result: { name: '模组', module_config_template_id: 8, field_list: moduleTree() } }),
        '/sdk/config/detail': () => ({ code: 200, result: { id: '10', module_config_id: '55' } }),
        '/sdk/config/module_config/delete': () => { writes.push('delete'); return { code: 200 }; }
    });
    ctx.readConfigDetail = (configId) => ctx.request('sdk', '/sdk/config/detail', { params: { id: configId } });
    ctx.loadTemplateFields = async () => [
        { name: '广告', export: 'ad', type: 'object', children: [
            { name: '开关', export: 'enable', type: 'switch', mandatory: 1, preset: '0' },
            { name: '超时', export: 'timeout', type: 'number', optional: 1 }
        ] },
        { name: '渠道', export: 'channels', type: 'object_array', children: [{ name: '权重', export: 'weight', type: 'number' }] },
        { name: '密钥', export: 'secret', type: 'string', mandatory: 1, preset: '' }
    ];
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    const planned = await planConfig(ctx, group, config);
    assert.equal(planned[0].status, 'error');
    assert.match(planned[0].message, /无法重建模组：必填字段「密钥」没有原值、功能组值或预设值/);

    const result = await executeConfig(ctx, group, config, [{ kind: 'module', label: '模组字段', status: 'change', needsRebuild: true }]);
    assert.equal(result.details[0].status, 'failed');
    assert.match(result.details[0].message, /未解绑旧模组/);
    assert.match(result.details[0].message, /模组未改动/);
    assert.equal(result.details[0].written, false);
    assert.equal(result.details[0].backup, undefined);
    assert.deepEqual(writes, []);
});

test('rebuild gaps name mandatory fields that get no 功能组 value, migrated value or preset', () => {
    const template = buildFieldTree([
        { name: 'A', export: 'a', type: 'string', mandatory: 1 },
        { name: 'B', export: 'b', type: 'string', mandatory: 1 },
        { name: 'C', export: 'c', type: 'number', mandatory: 1, preset: '3' },
        { name: 'D', export: 'd', type: 'string', mandatory: 1 },
        { name: 'E', export: 'e', type: 'string', mandatory: 1, optional: 1 },
        { name: 'F', export: 'f', type: 'object', optional: 1, children: [{ name: 'G', export: 'g', type: 'string', mandatory: 1 }] },
        { name: 'H', export: 'h', type: 'object_array', children: [{ name: 'I', export: 'i', type: 'string', mandatory: 1 }] },
        { name: 'J', export: 'new_j', type: 'string', mandatory: 1 }
    ]).fields;
    const old = [
        { name: 'A', export: 'a', type: 'string', field_value: 'x' },
        { name: 'D', export: 'd', type: 'number', field_value: '1' },
        { name: 'J', export: 'old_j', type: 'string', field_value: 'v' }
    ];
    // B is set by the 功能组, C has a preset, J migrates by name; D has a value of another type.
    assert.deepEqual(rebuildGaps(old, template, { fields: [{ path: ['b'] }] }), ['D']);
});

test('a never-saved template module gets the page presets, while the 功能组 values win', async () => {
    let stored = [
        { id: 1, name: '广告', export: 'ad', type: 'object', children: [
            { id: 2, name: '开关', export: 'enable', type: 'switch', field_value: '', preset: '0', mandatory: 1 },
            { id: 3, name: '超时', export: 'timeout', type: 'number', field_value: '', preset: '3000', optional: 1, optional_value: 1 },
            { id: 8, name: '名称', export: 'title', type: 'string', field_value: '', preset: 'demo', mandatory: 1 }
        ] },
        { id: 4, name: '渠道', export: 'channels', type: 'object_array',
            template_object_array: [{ name: '权重', export: 'weight', type: 'number', field_value: '' }], children_object_array: [] }
    ];
    const updates = [];
    const { ctx } = makeCtx({
        '/system/module_config/detail': () => ({ code: 200, result: {
            name: '模组', module_config_template_id: 7, field_list: JSON.parse(JSON.stringify(stored)) } }),
        '/system/module_config/update': ({ data }) => { updates.push(data); stored = data.field_list; return { code: 200 }; }
    });
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    const planned = await planConfig(ctx, group, config);
    assert.equal(planned[0].status, 'change');
    assert.equal(planned[0].needsRebuild, false);
    assert.equal(planned[0].message, '2 处将修改，空字段按模板预设值填写 1 个');

    const result = await executeConfig(ctx, group, config, planned);
    assert.equal(result.status, 'success');
    assert.equal(result.details[0].message, '已修改 2 处，空字段按模板预设值填写 1 个');
    const ad = updates[0].field_list[0].children;
    assert.equal(ad[0].field_value, '1');
    assert.equal(ad[1].field_value, '5000');
    assert.equal(ad[1].optional_value, 0);
    assert.equal(ad[2].field_value, 'demo');
});

test('集成位置 pre-check skips apps without a system or bundle id', async () => {
    const networkConfig = { networkId: 'nw', networkName: 'DSP', placements: [
        { key: 't1', nameTemplate: 'home-name', namePrefix: true, placementIdTemplate: 'home-id', placementIdPrefix: true,
            separator: '-', typeId: 'ty', width: 320, height: 50 }
    ] };
    const group = { module: null, resources: [], interfaces: [], networkConfig };
    const { ctx } = makeCtx({
        '/sdk/supply/all': () => page([{ id: 's1', publisher_id: 'pub1' }]),
        '/sdk/supply/app/all': () => page([{ id: 3, name: 'App', os: 'android', bundle_id: '' }])
    });
    const planned = await planConfig(ctx, group, config);
    assert.deepEqual(planned.map((op) => [op.kind, op.status]), [['network', 'skip']]);
    assert.match(planned[0].message, /缺少系统或包名/);
});

test('集成位置 creates an internal private placement, prices and binds the network placement, then enables it', async () => {
    const networkConfig = { networkId: 'nw', networkName: 'DSP', placements: [
        { key: 't1', nameTemplate: 'home-name', namePrefix: true, placementIdTemplate: 'home-id', placementIdPrefix: true,
            separator: '-', typeId: 'ty', typeName: 'Native', typeCode: 'native', width: 320, height: 50 }
    ] };
    const group = { module: null, resources: [], interfaces: [], networkConfig };
    let netApps = [];
    let placements = [];
    let sspPlacements = [];
    let integrations = [];
    let prices = [];
    let channel = { id: 'c1', cohort_id: '', cohort_placement_list: [] };
    const writes = [];
    const { ctx } = makeCtx({
        '/sdk/supply/all': () => page([{ id: 's1', publisher_id: 'pub1' }]),
        '/sdk/supply/app/all': () => page([{ id: 3, name: 'App', os: 'android', bundle_id: 'com.a' }]),
        '/sdk/network/placement/type/all': () => page([{ id: 'ty', name: 'Native', type: 'native' }]),
        '/ssp/publisher/placement/type/all': () => page([{ id: 'sspty', name: 'Native', type: 'native' }]),
        '/ssp/publisher/placement/index': () => page(sspPlacements),
        '/ssp/publisher/placement/add': ({ data }) => {
            writes.push(['ssp/add', data]);
            sspPlacements = [{ id: 'sp1', placement_id: data.placement_id, publisher_app_id: '3' }];
            // CMS derives the SDK supply placement and its integration together with the SSP placement.
            integrations = [{ id: 'i1', supply_placement_id: 'sp1' }];
            return { code: 200 };
        },
        '/ssp/publisher/placement/setSettlementMode': ({ data }) => { writes.push(['ssp/mode', data]); return { code: 200 }; },
        '/ssp/publisher/placement/settlement/add': ({ data }) => { writes.push(['ssp/settlement', data]); return { code: 200 }; },
        '/ssp/publisher/placement/status/update': ({ data }) => { writes.push(['ssp/status', data]); return { code: 200 }; },
        '/ssp/publisher/placement/sync': ({ data }) => { writes.push(['ssp/sync', data]); return { code: 200 }; },
        '/sdk/network/app/all': () => page(netApps),
        '/sdk/network/app/add': ({ data }) => {
            writes.push(['app/add', data]);
            netApps = [{ id: 'na1', supply_app_id: 3, network_id: 'nw', os: 'android', bundle_id: 'com.a' }];
            return { code: 200 };
        },
        '/sdk/network/placement/index': () => page(placements),
        '/sdk/network/placement/add': ({ data }) => {
            writes.push(['placement/add', data]);
            placements = [{ id: 'p1', placement_id: data.placement_id, network_app_id: 'na1', status: 'suspend' }];
            return { code: 200 };
        },
        '/sdk/network/placement/status/update': ({ data }) => {
            writes.push(['placement/status', data]);
            placements = placements.map((row) => ({ ...row, status: 'active' }));
            return { code: 200 };
        },
        '/sdk/network/placement/price/index': () => page(prices),
        '/sdk/network/placement/price/add': ({ data }) => {
            writes.push(['price/add', data]);
            prices = [{ id: 'pr1', network_placement_id: data.network_placement_id, country: 'ALL', price: 0, status: 'active' }];
            return { code: 200 };
        },
        '/sdk/integration/index': () => page(integrations),
        '/sdk/integration/add': ({ data }) => {
            writes.push(['integration/add', data]);
            throw new Error('重复添加！（/sdk/integration/add）');
        },
        '/sdk/integration/detail/list': () => ({ code: 200, result: [channel] }),
        '/sdk/integration/placement/add/index': () => page([{ id: 'p1', integration: ['c2s'] }]),
        '/sdk/integration/placement/add': ({ data }) => {
            writes.push(['bind', data]);
            channel = { ...channel, cohort_placement_list: [{ network_placement_id: 'p1' }] };
            return { code: 200 };
        }
    });
    ctx.loadSspPlacements = async () => sspPlacements;
    ctx.loadIntegrations = async (appId, placementId) => integrations.filter((row) => String(row.supply_placement_id) === String(placementId));

    const result = await executeConfig(ctx, group, config, [{ kind: 'network', label: '集成位置', status: 'change' }]);
    assert.equal(result.status, 'success');

    const sspAdd = writes.find(([kind]) => kind === 'ssp/add')[1];
    assert.equal(sspAdd.placement_id, 'App-home-id');
    assert.equal(sspAdd.name, 'App-home-name');
    assert.equal(sspAdd.private, 1);
    assert.equal(sspAdd.publisher_id, 'pub1');
    assert.equal(sspAdd.publisher_app_id, '3');
    assert.equal(sspAdd.placement_type_id, 'sspty');

    const settlement = writes.find(([kind]) => kind === 'ssp/settlement')[1];
    assert.equal(settlement.settle, 0);
    assert.equal(settlement.unit, 2);

    // The derived integration is used; nothing is added twice and nothing is synced.
    assert.equal(writes.some(([kind]) => kind === 'integration/add'), false);
    assert.equal(writes.some(([kind]) => kind === 'ssp/sync'), false);
    assert.match(result.message, /已创建内部私有广告位（价格 0）并启用/);

    const placementAdd = writes.find(([kind]) => kind === 'placement/add')[1];
    assert.equal(placementAdd.placement_id, 'App-home-id');
    assert.equal(placementAdd.name, 'App-home-name');
    assert.equal(placementAdd.network_app_id, 'na1');

    // A new placement gets the ALL price row at 0, is bound, and only then enabled with the page's body.
    assert.deepEqual(writes.find(([kind]) => kind === 'price/add')[1], { network_placement_id: 'p1', price: 0, country: 'ALL' });
    assert.deepEqual(writes.find(([kind]) => kind === 'placement/status')[1], { id: 'p1', status: 'active' });
    const order = writes.map(([kind]) => kind).filter((kind) => ['placement/add', 'price/add', 'bind', 'placement/status'].includes(kind));
    assert.deepEqual(order, ['placement/add', 'price/add', 'bind', 'placement/status']);
    assert.match(result.message, /已设置联盟位置价格 0（全部国家）；已加入集成默认渠道；已启用联盟位置/);

    const bind = writes.find(([kind]) => kind === 'bind')[1];
    assert.equal(bind.integration_id, 'i1');
    assert.equal(bind.integration_channel_id, 'c1');
    assert.deepEqual(bind.network_placement_list, [{ network_placement_id: 'p1', integration: 'c2s' }]);
});

test('集成位置 adds an integration only for an existing placement without one, and reads it again after 重复添加', async () => {
    const networkConfig = { networkId: 'nw', networkName: 'DSP', placements: [
        { key: 't1', nameTemplate: 'home', namePrefix: false, placementIdTemplate: 'home-id', placementIdPrefix: false,
            separator: '-', typeId: 'ty', typeName: 'Native', typeCode: 'native', width: 320, height: 50 }
    ] };
    const group = { module: null, resources: [], interfaces: [], networkConfig };
    const sspPlacements = [{ id: 'sp1', placement_id: 'home-id', publisher_app_id: '3' }];
    let added = false;
    let channel = { id: 'c1', cohort_id: '', cohort_placement_list: [] };
    const writes = [];
    const { ctx } = makeCtx({
        '/sdk/supply/all': () => page([{ id: 's1', publisher_id: 'pub1' }]),
        '/sdk/supply/app/all': () => page([{ id: 3, name: 'App', os: 'android', bundle_id: 'com.a' }]),
        '/sdk/network/app/all': () => page([{ id: 'na1', supply_app_id: 3, network_id: 'nw' }]),
        '/sdk/network/placement/index': () => page([{ id: 'p1', placement_id: 'home-id', network_app_id: 'na1', status: 'active' }]),
        '/sdk/network/placement/price/index': () => page([{ id: 'pr1', network_placement_id: 'p1', country: 'ALL', price: 0 }]),
        '/sdk/integration/index': () => page(added ? [{ id: 'i1', supply_placement_id: 'sp1' }] : []),
        '/sdk/integration/add': ({ data }) => {
            writes.push(['integration/add', data]);
            added = true;
            throw new Error('重复添加！（/sdk/integration/add）');
        },
        '/sdk/integration/detail/list': () => ({ code: 200, result: [channel] }),
        '/sdk/integration/placement/add/index': () => page([{ id: 'p1', integration: ['c2s', 'c2c'] }]),
        '/sdk/integration/placement/add': ({ data }) => {
            writes.push(['bind', data]);
            channel = { ...channel, cohort_placement_list: [{ network_placement_id: 'p1' }] };
            return { code: 200 };
        }
    });
    ctx.wait = async () => {};
    ctx.loadSspPlacements = async () => sspPlacements;
    ctx.loadIntegrations = async () => [];

    const result = await executeConfig(ctx, group, config, [{ kind: 'network', label: '集成位置', status: 'change' }]);
    assert.equal(result.status, 'success');
    assert.deepEqual(writes.map(([kind]) => kind), ['integration/add', 'bind']);
    assert.deepEqual(writes[0][1].supply_placement_id, ['sp1']);
    assert.equal(writes[1][1].integration_id, 'i1');
    assert.doesNotMatch(result.message, /补建集成/);
});

test('集成位置 binds a paused placement first and reports an enable that CMS ignores', async () => {
    const networkConfig = { networkId: 'nw', networkName: 'DSP', placements: [
        { key: 't1', nameTemplate: 'home', namePrefix: false, placementIdTemplate: 'home-id', placementIdPrefix: false,
            separator: '-', typeId: 'ty', typeName: 'Native', typeCode: 'native', width: 320, height: 50 }
    ] };
    const group = { module: null, resources: [], interfaces: [], networkConfig };
    let channel = { id: 'c1', cohort_id: '', cohort_placement_list: [] };
    const writes = [];
    const { ctx } = makeCtx({
        '/sdk/supply/all': () => page([{ id: 's1', publisher_id: 'pub1' }]),
        '/sdk/supply/app/all': () => page([{ id: 3, name: 'App', os: 'android', bundle_id: 'com.a' }]),
        '/sdk/network/app/all': () => page([{ id: 'na1', supply_app_id: 3, network_id: 'nw' }]),
        // Created by an earlier sync: paused, with the ALL price row at 0.
        '/sdk/network/placement/index': () => page([{ id: 'p1', placement_id: 'home-id', network_app_id: 'na1', status: 'suspend' }]),
        '/sdk/network/placement/price/index': () => page([{ id: 'pr1', network_placement_id: 'p1', country: 'ALL', price: 0 }]),
        '/sdk/integration/detail/list': () => ({ code: 200, result: [channel] }),
        '/sdk/integration/placement/add/index': () => page([{ id: 'p1', integration: ['c2s'] }]),
        '/sdk/integration/placement/add': ({ data }) => {
            writes.push('bind');
            channel = { ...channel, cohort_placement_list: [{ network_placement_id: data.network_placement_list[0].network_placement_id }] };
            return { code: 200 };
        },
        // CMS answers an empty 200 and leaves the placement paused.
        '/sdk/network/placement/status/update': () => { writes.push('enable'); return { code: 200, empty: true }; }
    });
    ctx.loadSspPlacements = async () => [{ id: 'sp1', placement_id: 'home-id', publisher_app_id: '3' }];
    ctx.loadIntegrations = async () => [{ id: 'i1', supply_placement_id: 'sp1' }];

    const planned = await planConfig(ctx, group, config);
    assert.equal(planned[0].status, 'change');
    assert.equal(planned[0].message, '将加入集成默认渠道 1 个、再启用联盟位置 1 个');

    const result = await executeConfig(ctx, group, config, [{ kind: 'network', label: '集成位置', status: 'change' }]);
    assert.deepEqual(writes, ['bind', 'enable']);
    assert.equal(result.status, 'partial');
    assert.match(result.message, /已加入集成默认渠道；联盟位置启用未生效（CMS 未受理），请到联盟位置页手动启用并核对/);
});

test('集成位置 turns a paused integration back on before enabling the network placement', async () => {
    const networkConfig = { networkId: 'nw', networkName: 'DSP', placements: [
        { key: 't1', nameTemplate: 'home', namePrefix: false, placementIdTemplate: 'home-id', placementIdPrefix: false,
            separator: '-', typeId: 'ty', typeName: 'Native', typeCode: 'native', width: 320, height: 50 }
    ] };
    const group = { module: null, resources: [], interfaces: [], networkConfig };
    // The state a 关闭功能 run leaves: bound, priced, both paused.
    let placement = { id: 'p1', placement_id: 'home-id', network_app_id: 'na1', status: 'suspend' };
    let integration = { id: 'i1', supply_placement_id: 'sp1', status: 'suspend' };
    const writes = [];
    const { ctx } = makeCtx({
        '/sdk/supply/all': () => page([{ id: 's1', publisher_id: 'pub1' }]),
        '/sdk/supply/app/all': () => page([{ id: 3, name: 'App', os: 'android', bundle_id: 'com.a' }]),
        '/sdk/network/app/all': () => page([{ id: 'na1', supply_app_id: 3, network_id: 'nw' }]),
        '/sdk/network/placement/index': () => page([placement]),
        '/sdk/network/placement/price/index': () => page([{ id: 'pr1', network_placement_id: 'p1', country: 'ALL', price: 0 }]),
        '/sdk/integration/index': () => page([integration]),
        '/sdk/integration/detail/list': () => ({ code: 200, result: [{ id: 'c1', cohort_id: '', cohort_placement_list: [{ network_placement_id: 'p1' }] }] }),
        '/sdk/integration/status/update': ({ data }) => {
            writes.push(['integration', data]);
            integration = { ...integration, status: data.status };
            return { code: 200, empty: true };
        },
        '/sdk/network/placement/status/update': ({ data }) => {
            writes.push(['placement', data]);
            placement = { ...placement, status: data.status };
            return { code: 200, empty: true };
        }
    });
    ctx.loadSspPlacements = async () => [{ id: 'sp1', placement_id: 'home-id', publisher_app_id: '3' }];
    ctx.loadIntegrations = async () => [integration];

    const planned = await planConfig(ctx, group, config);
    assert.equal(planned[0].message, '将启用已暂停的集成 1 个、再启用联盟位置 1 个');
    const result = await executeConfig(ctx, group, config, planned);
    assert.equal(result.status, 'success');
    assert.deepEqual(writes, [['integration', { id: 'i1', status: 'active' }], ['placement', { id: 'p1', status: 'active' }]]);
    assert.match(result.message, /已启用集成；已启用联盟位置/);
});

test('关闭功能 applies to 功能组 with 辅料 or 集成位置 and leaves module fields and interfaces alone', () => {
    const rule = { channel: 'resource', resource: 'banner', remark: 'cn', targetId: '2', target: { id: 2, resource_ver: '02' } };
    const networkConfig = { networkId: 'nw', networkName: 'DSP', placements: [{ key: 't1' }, { key: 't2' }] };
    assert.equal(closable({ module: { fields: [] }, resources: [], interfaces: [{ id: 1 }], networkConfig: null }), false);
    assert.equal(closable({ module: null, resources: [rule], interfaces: [], networkConfig: null }), true);
    assert.equal(closable({ module: null, resources: [], interfaces: [], networkConfig }), true);
    assert.deepEqual(summarizeClose({ module: { fields: [] }, resources: [rule], interfaces: [{ id: 1 }], networkConfig })
        .map((item) => item.text), ['移除辅料：banner（cn） · 所有版本', '关闭集成位置 2 个及其联盟位置（DSP）']);
});

test('关闭功能 removes every binding of the 辅料 key, whatever its version or status, and reads the list back', async () => {
    const rule = { channel: 'resource2', resource: 'banner', remark: '', targetId: '2', target: { id: 2, resource_ver: '02' } };
    const other = { id: 'b9', resource_id: 9, resource_resource: 'banner', resource_remark: 'other', resource_resource_ver: '01', status: 'active' };
    let bindings = [
        { id: 'b1', resource_id: 1, resource_resource: 'banner', resource_remark: '', resource_resource_ver: '01', status: 'active' },
        { id: 'b2', resource_id: 2, resource_resource: 'banner', resource_remark: '', resource_resource_ver: '02', status: 'suspend' },
        other
    ];
    assert.equal(inspectRemoval(rule, []).status, 'same');
    assert.equal(inspectRemoval(rule, [{ resource_resource: 'banner', resource_remark: '' }]).status, 'error');

    const deleted = [];
    const { ctx } = makeCtx({
        '/sdk/config/resource2/delete': ({ data }) => {
            deleted.push(data);
            bindings = bindings.filter((row) => row.id !== data.id);
            return { code: 200 };
        }
    }, { allRows: async (sdk, path, params) => {
        assert.equal(path, '/sdk/config/resource2/index');
        assert.deepEqual(params, { config_id: '10' });
        return bindings;
    } });
    // The module and interfaces have no handlers: touching them would fail the test.
    const group = { module: { templateId: '7', fields: [] }, resources: [rule], interfaces: [{ id: 1, api: 'x' }], networkConfig: null };
    const planned = await planConfig(ctx, group, config, 'close');
    assert.deepEqual(planned.map((op) => [op.kind, op.status, op.message]), [['resource2', 'change', '将移除 2 个绑定（版本 01、版本 02）']]);
    assert.equal(deleted.length, 0, 'the pre-check only reads');

    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'success');
    assert.deepEqual(deleted, [{ id: 'b1' }, { id: 'b2' }]);
    assert.deepEqual(bindings, [other]);
    assert.equal(result.message, '辅料2：已移除 2 个绑定（版本 01、版本 02）');

    const again = await planConfig(ctx, group, config, 'close');
    assert.deepEqual(again.map((op) => op.status), ['same']);
});

test('关闭功能 reports a 辅料 removal that stops half way or does not read back as written', async () => {
    const rule = { channel: 'resource', resource: 'banner', remark: '', targetId: '2', target: null };
    const rows = () => [
        { id: 'b1', resource_resource: 'banner', resource_remark: '', resource_resource_ver: '01', status: 'active' },
        { id: 'b2', resource_resource: 'banner', resource_remark: '', resource_resource_ver: '02', status: 'active' }
    ];
    const group = { module: null, resources: [rule], interfaces: [], networkConfig: null };
    const planned = [{ kind: 'resource', label: '辅料', status: 'change' }];

    const { ctx: halfway } = makeCtx({
        '/sdk/config/resource/delete': ({ data }) => {
            if (data.id === 'b2') throw new Error('删除失败');
            return { code: 200 };
        }
    }, { allRows: async () => rows() });
    const stopped = await executeConfig(halfway, group, config, planned, 'close');
    assert.equal(stopped.status, 'failed');
    assert.equal(stopped.details[0].written, true);
    assert.match(stopped.message, /已移除 1 个绑定后失败（删除失败）/);

    const { ctx: ignored } = makeCtx({ '/sdk/config/resource/delete': () => ({ code: 200 }) }, { allRows: async () => rows() });
    const unchanged = await executeConfig(ignored, group, config, planned, 'close');
    assert.equal(unchanged.details[0].written, true);
    assert.match(unchanged.message, /回读仍有 2 个该辅料的绑定/);
});

function closeFixture({ placementStatus = 'active', integrationStatus = 'active', app = { id: 3, name: 'App', os: 'android', bundle_id: '' },
    placementTakes = true, integrationTakes = true } = {}) {
    const networkConfig = { networkId: 'nw', networkName: 'DSP', placements: [
        { key: 't1', nameTemplate: 'home', namePrefix: false, placementIdTemplate: 'home-id', placementIdPrefix: false,
            separator: '-', typeId: 'ty', width: 320, height: 50 },
        { key: 't2', nameTemplate: 'feed', namePrefix: false, placementIdTemplate: 'feed-id', placementIdPrefix: false,
            separator: '-', typeId: 'ty', width: 320, height: 50 }
    ] };
    const state = {
        placement: { id: 'p1', placement_id: 'home-id', network_app_id: 'na1', status: placementStatus },
        integration: { id: 'i1', supply_placement_id: 'sp1', status: integrationStatus }
    };
    const writes = [];
    const { ctx } = makeCtx({
        '/sdk/supply/all': () => page([{ id: 's1', publisher_id: 'pub1' }]),
        '/sdk/supply/app/all': () => page([app]),
        '/sdk/network/app/all': () => page([{ id: 'na1', supply_app_id: 3, network_id: 'nw' }]),
        // An unrelated placement of the same app is never touched.
        '/sdk/network/placement/index': () => page([state.placement, { id: 'p9', placement_id: 'other', status: 'active' }]),
        '/sdk/integration/index': ({ params }) => {
            assert.deepEqual(params.supply_placement_id, 'sp1');
            return page([state.integration]);
        },
        '/sdk/network/placement/status/update': ({ data }) => {
            writes.push(['placement', data]);
            if (placementTakes) state.placement = { ...state.placement, status: data.status };
            return { code: 200, empty: true };
        },
        '/sdk/integration/status/update': ({ data }) => {
            writes.push(['integration', data]);
            if (integrationTakes) state.integration = { ...state.integration, status: data.status };
            return { code: 200, empty: true };
        }
    });
    // feed-id was never set up for this app: nothing to close there.
    ctx.loadSspPlacements = async () => [{ id: 'sp1', placement_id: 'home-id', publisher_app_id: '3' }];
    ctx.loadIntegrations = async (appId, supplyPlacementId) => (supplyPlacementId === 'sp1' ? [state.integration] : []);
    return { ctx, writes, group: { module: null, resources: [], interfaces: [], networkConfig } };
}

test('关闭功能 closes the 联盟位置 first, then its integration, and reads both back', async () => {
    // An app without a bundle id cannot get new network apps, but what exists can still be closed.
    const { ctx, writes, group } = closeFixture();
    const planned = await planConfig(ctx, group, config, 'close');
    assert.deepEqual(planned.map((op) => [op.kind, op.status, op.message]),
        [['network', 'change', '将关闭联盟位置 1 个、关闭集成 1 个（作用于整个应用）']]);
    assert.equal(writes.length, 0, 'the pre-check only reads');

    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'success');
    assert.deepEqual(writes, [['placement', { id: 'p1', status: 'suspend' }], ['integration', { id: 'i1', status: 'suspend' }]]);
    assert.equal(result.message, '集成位置：home-id：已关闭联盟位置；已关闭集成；feed-id：不存在');

    const again = await planConfig(ctx, group, config, 'close');
    assert.deepEqual(again.map((op) => [op.status, op.message]), [['same', '联盟位置和集成都已关闭']]);
});

test('关闭功能 reports a status CMS does not take and refuses unknown states', async () => {
    const ignored = closeFixture({ integrationTakes: false });
    const partial = await executeConfig(ignored.ctx, ignored.group, config,
        [{ kind: 'network', label: '集成位置', status: 'change' }], 'close');
    assert.equal(partial.status, 'partial');
    assert.match(partial.message, /已关闭联盟位置；集成关闭未生效（CMS 未受理），请到集成页手动关闭并核对/);

    const refused = closeFixture({ placementTakes: false, integrationStatus: 'suspend' });
    const failed = await executeConfig(refused.ctx, refused.group, config,
        [{ kind: 'network', label: '集成位置', status: 'change' }], 'close');
    assert.equal(failed.status, 'failed');
    assert.match(failed.message, /联盟位置关闭未生效/);

    const unknown = closeFixture({ placementStatus: 'pending' });
    const planned = await planConfig(unknown.ctx, unknown.group, config, 'close');
    assert.deepEqual(planned.map((op) => [op.status, op.message]), [['error', '联盟位置 home-id 状态未知（pending）']]);
    assert.equal(unknown.writes.length, 0);
});

function allPlacementsFixture({ ignoredId } = {}) {
    const group = { resources: [], interfaces: [], networkConfig: {
        networkId: 'nw', networkName: 'DSP', placements: [{ nameTemplate: 'home', placementIdTemplate: 'home-id' }]
    } };
    const apps = [
        { id: 'a1', network_id: 'nw', supply_app_id: 3 },
        { id: 'a2', network_id: 'nw', supply_app_id: '3' },
        { id: 'a3', network_id: 'nw', supply_app_id: 4 },
        { id: 'a4', network_id: 'foreign', supply_app_id: 3 }
    ];
    const placements = [
        { id: 41, network_id: 'nw', network_app_id: 'a1', status: 'active' },
        { id: 42, network_id: 'nw', network_app_id: 'a1', placement_id: 'unrelated', status: 'active' },
        { id: 43, network_id: 'nw', network_app_id: 'a1', status: 'suspend' },
        { id: 44, network_id: 'nw', network_app_id: 'a2', status: 'active' }
    ];
    const integrations = [];
    const channels = {};
    const integrationWrites = [];
    function addIntegration(key, lists) {
        integrations.push({ id: key, supply_id: 's1', supply_app_id: 3, supply_placement_id: 'sp-' + key, status: 'active' });
        channels[key] = lists.map((bindings, i) => ({
            id: 'channel-' + i, integration_id: key, cohort_id: i || '', status: 'active',
            cohort_placement_list: bindings.map(([placement, status = 'active']) => ({ network_placement_id: placement, status }))
        }));
    }
    const writes = [];
    const { ctx, calls } = makeCtx({
        '/sdk/integration/index': ({ params }) => {
            assert.equal(params.supply_id, 's1');
            assert.equal(params.supply_app_id, '3');
            return page(integrations.filter((row) => !params.supply_placement_id || row.supply_placement_id === params.supply_placement_id));
        },
        '/sdk/integration/detail/list': ({ params }) => ({ result: channels[params.id] }),
        '/sdk/integration/status/update': ({ data }) => {
            integrationWrites.push(data);
            integrations.find((row) => row.id === data.id).status = data.status;
            return { code: 200 };
        },
        '/sdk/network/app/index': ({ params }) => {
            assert.equal(params.network_id, 'nw');
            return page(apps);
        },
        '/sdk/network/placement/index': ({ params }) => {
            assert.equal(params.network_id, 'nw');
            assert.ok(['a1', 'a2'].includes(params.network_app_id));
            assert.ok(!params.keyword);
            const rows = placements.filter((row) => row.network_app_id === params.network_app_id);
            return page(rows.slice((params.page - 1) * params.size, params.page * params.size), rows.length);
        },
        '/sdk/network/placement/status/update': ({ data }) => {
            writes.push(data);
            if (data.id !== ignoredId) placements.find((row) => String(row.id) === data.id).status = data.status;
            return { code: 200, empty: true };
        }
    }, resourceCore);
    return { ctx, calls, group, apps, placements, writes, addIntegration, channels, integrations, integrationWrites };
}

test('关闭该联盟的所有位置 uses scoped IDs across pages without matching templates, names or external IDs', async () => {
    const { ctx, calls, group, placements, writes } = allPlacementsFixture();
    placements.unshift(...Array.from({ length: 100 }, (_, i) => ({
        id: 'paused-' + i, network_id: 'nw', network_app_id: 'a1', status: 'suspend'
    })));
    const planned = await planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    assert.equal(planned[0].status, 'change', planned[0].message);
    assert.match(planned[0].message, /联盟位置 3 个/);
    assert.deepEqual(writes, []);
    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'success', result.message);
    assert.deepEqual(writes, ['41', '42', '44'].map((id) => ({ id, status: 'suspend' })));
    assert.ok(calls.every(({ path }) => path.startsWith('/sdk/network/') || path === '/sdk/integration/index'));
    // Two pages for a1 and one for a2, once each for preview, execution and verification.
    assert.equal(calls.filter(({ path }) => path === '/sdk/network/placement/index').length, 9);
    assert.equal((await planConfig(ctx, group, config, 'close', { closeAllPlacements: true }))[0].status, 'same');
});

test('关闭该联盟的所有位置 checks bindings across all channels and closes only the integrations not shared with an enabled network', async () => {
    const { ctx, group, calls, writes, addIntegration, integrationWrites, channels } = allPlacementsFixture();
    addIntegration('shared', [[[41]], [['foreign']]]);
    addIntegration('target', [[['42'], [41]], [['foreign', 'suspend']]]);
    addIntegration('unrelated', [[['foreign']]]);
    addIntegration('paused-channel', [[[44]], [['foreign']]]);
    channels['paused-channel'][1].status = 'suspend';
    addIntegration('already-paused-position', [[[43]]]);
    const planned = await planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    assert.match(planned[0].message, /关闭集成 3 个/);
    assert.match(planned[0].message, /保留.*1 个/);
    assert.equal(writes.length + integrationWrites.length, 0);
    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'success', result.message);
    assert.deepEqual(writes.map(({ id }) => id), ['41', '42', '44']);
    assert.deepEqual(integrationWrites, ['target', 'paused-channel', 'already-paused-position'].map((id) => ({ id, status: 'suspend' })));
    const posts = calls.filter(({ data }) => data).map(({ path }) => path);
    assert.deepEqual(posts, [...Array(3).fill('/sdk/network/placement/status/update'), ...Array(3).fill('/sdk/integration/status/update')]);
    assert.equal((await planConfig(ctx, group, config, 'close', { closeAllPlacements: true }))[0].status, 'same');
});

test('关闭该联盟的所有位置 rechecks sharing after placement writes and leaves uncertain or failed integrations alone', async () => {
    const { ctx, group, addIntegration, channels, integrationWrites } = allPlacementsFixture({ ignoredId: '42' });
    addIntegration('changed', [[[41]]]);
    addIntegration('not-closed', [[[42]]]);
    addIntegration('unknown', [[[41]]]);
    addIntegration('unreadable', [[[41]]]);
    addIntegration('ok', [[[44]]]);
    const planned = await planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    channels.changed[0].cohort_placement_list.push({ network_placement_id: 'foreign', status: 'active' });
    channels.unknown[0].cohort_placement_list.push({ network_placement_id: 'foreign', status: 'pending' });
    channels.unreadable = null;
    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'partial');
    assert.deepEqual(integrationWrites, [{ id: 'ok', status: 'suspend' }]);
    assert.match(result.message, /changed.*其他联盟/);
    assert.match(result.message, /unknown.*状态未知/);
    assert.match(result.message, /unreadable.*格式异常/);
});

test('关闭该联盟的所有位置 can finish a missed integration without resubmitting suspended placements', async () => {
    const { ctx, group, addIntegration, placements, writes, integrationWrites } = allPlacementsFixture();
    placements.forEach((row) => { row.status = 'suspend'; });
    addIntegration('only', [[[41]]]);
    const planned = await planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    assert.equal(planned[0].status, 'change');
    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'success', result.message);
    assert.deepEqual(writes, []);
    assert.deepEqual(integrationWrites, [{ id: 'only', status: 'suspend' }]);
});

test('关闭该联盟的所有位置 does not expand the integration scope if a shared binding is disabled after preview', async () => {
    const { ctx, group, addIntegration, channels, integrations, integrationWrites } = allPlacementsFixture();
    addIntegration('shared', [[[41], ['foreign']]]);
    addIntegration('missing', [[[42]]]);
    const planned = await planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    channels.shared[0].cohort_placement_list[1].status = 'suspend';
    integrations.pop();
    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'partial');
    assert.match(result.message, /未找到预检时的集成 missing/);
    assert.deepEqual(integrationWrites, []);
});

test('关闭该联盟的所有位置 stops on expired login without submitting subsequent placements or integrations', async () => {
    const { ctx, group, addIntegration, writes, integrationWrites } = allPlacementsFixture();
    addIntegration('only', [[[41]]]);
    const planned = await planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    const request = ctx.request;
    ctx.request = async (service, path, options) => {
        if (options.data?.id === '42') throw Object.assign(new Error('登录失效'), { auth: true });
        return request(service, path, options);
    };
    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'failed');
    assert.equal(result.details[0].written, true);
    assert.match(result.message, /登录失效/);
    assert.deepEqual(writes, [{ id: '41', status: 'suspend' }]);
    assert.deepEqual(integrationWrites, []);
});

test('关闭该联盟的所有位置 handles missing apps, unknown states and changes after preview', async () => {
    const { ctx, group, apps, placements, writes } = allPlacementsFixture();
    group.networkConfig.placements = [];
    const preview = () => planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    const planned = await preview();
    assert.equal(planned[0].status, 'change');
    placements[0].status = 'pending';
    assert.match((await preview())[0].message, /状态未知/);
    placements[0].status = 'suspend';
    placements[2].status = 'active';
    const drift = await executeConfig(ctx, group, config, planned, 'close');
    assert.match(drift.message, /重新预检/);
    assert.deepEqual(writes, []);
    apps.length = 0;
    assert.equal((await preview())[0].status, 'same');
});

test('关闭该联盟的所有位置 refuses foreign placements and reports ignored status writes by ID', async () => {
    const { ctx, group, placements, writes } = allPlacementsFixture({ ignoredId: '42' });
    const preview = () => planConfig(ctx, group, config, 'close', { closeAllPlacements: true });
    placements[0].network_id = 'other';
    assert.match((await preview())[0].message, /归属不符/);
    placements[0].network_id = 'nw';
    const planned = await preview();
    placements[0].status = 'suspend';
    const result = await executeConfig(ctx, group, config, planned, 'close');
    assert.equal(result.status, 'partial');
    assert.match(result.message, /42.*未生效/);
    assert.deepEqual(writes.map(({ id }) => id), ['42', '44']);
});

test('关闭该联盟的所有位置 is opt-in per session and counted once per app, while removing resources per config', async () => {
    const { ctx, group, calls, writes } = allPlacementsFixture();
    group.resources.push({ channel: 'resource', resource: 'banner', remark: '' });
    const bindings = new Map(['10', '11'].map((id) => [id, { id, resource_resource: 'banner' }]));
    const sdk = ctx.sdk;
    ctx.sdk = async (path, options) => {
        if (path === '/sdk/config/resource/index') return page([bindings.get(options.params.config_id)].filter(Boolean));
        if (path === '/sdk/config/resource/delete') return bindings.delete(options.data.id);
        return sdk(path, options);
    };
    const { vm } = groupsPage(ctx);
    await vm.openApply(group, 'close');
    assert.equal(vm.session.closeAllPlacements, false);
    vm.session.closeAllPlacements = true;
    vm.session.supplyIds = ['s1'];
    assert.match(vm.sessionSummary[1].text, /DSP.*所有联盟位置/);
    vm.session.configs = [config, { ...config, id: '11', key: '11' }];
    vm.session.selected = { '10': true, '11': true };
    await vm.startPreview();
    assert.deepEqual(vm.session.preview.rows.map((row) => row.ops.map((op) => op.status)), [['change', 'change'], ['change', 'skip']]);
    assert.equal(calls.filter(({ path }) => path === '/sdk/network/app/index').length, 1);
    await vm.startRun();
    assert.match(vm.confirmation, /1 个应用.*DSP.*共 3 个/);
    assert.equal(writes.length, 3);
    assert.equal(bindings.size, 0);
    vm.closeApply();
    await vm.openApply(group, 'close');
    assert.equal(vm.session.closeAllPlacements, false);
});

test('template presets fill only empty values like the module edit page', () => {
    const nodes = [
        { type: 'object', children: [
            { type: 'select', field_value: '', preset: 'a,b' },
            { type: 'number', field_value: '', preset: '3' },
            { type: 'range', field_value: '', preset: '5-10' },
            { type: 'switch', field_value: '', preset: '1', optional_value: 0 },
            { type: 'string', field_value: 'keep', preset: 'x' },
            { type: 'string', field_value: '', preset: 'y', optional_value: 1 }
        ] },
        { type: 'object_array', children_object_array: [[{ type: 'number_array', field_value: '', preset: '1,2' }]] }
    ];
    assert.equal(fillPresets(nodes), 6);
    assert.equal(nodes[0].children[0].field_value, 'a');
    assert.equal(nodes[0].children[1].field_value, '3');
    assert.equal(nodes[0].children[2].field_value, '5,10');
    assert.equal(nodes[0].children[3].field_value, '1');
    assert.equal(nodes[0].children[4].field_value, 'keep');
    // The page fills a switched-off optional field too.
    assert.equal(nodes[0].children[5].field_value, 'y');
    assert.equal(nodes[1].children_object_array[0][0].field_value, '1,2');

    // A field the 功能组 sets keeps the 功能组 value, even an empty one.
    const kept = [{ type: 'string', export: 'title', field_value: '', preset: 'p' }, { type: 'string', export: 'other', field_value: '', preset: 'q' }];
    assert.equal(fillPresets(kept, new Set(['title'])), 1);
    assert.deepEqual(kept.map((node) => node.field_value), ['', 'q']);
});

test('a rebuild names mandatory template fields that would be saved empty', () => {
    const nodes = [
        { type: 'string', field_value: '', preset: '', mandatory: 1, name: '必填' },
        { type: 'string', field_value: '', mandatory: 1, name: '已关可选项', optional_value: 1 },
        { type: 'string', field_value: 'x', mandatory: 1, name: '有值' }
    ];
    assert.deepEqual(emptyMandatory(nodes), ['必填']);
});

test('only interfaces a config lacks are added, and the addition is read back', async () => {
    const wanted = [{ id: 1, api: 'ad', route: '/ad' }, { id: 2, api: 'log', route: '/log' }, { id: 3, api: 'gone', route: '/gone' }];
    const state = inspectInterfaces(wanted, { bound: [{ id: 'x', api_api: 'ad', api_route: '/ad' }], candidates: [{ id: 2 }] });
    assert.deepEqual(state.add.map((item) => item.id), [2]);
    assert.deepEqual(state.unavailable.map((item) => item.id), [3]);
    assert.equal(state.status, 'change');
    assert.equal(inspectInterfaces(wanted.slice(0, 1), { bound: [{ api_id: 1 }], candidates: [] }).status, 'same');
    assert.equal(inspectInterfaces(wanted.slice(2), { bound: [], candidates: [] }).status, 'error');

    let bound = [{ id: 'x', api_id: 1, api_api: 'ad', api_route: '/ad' }];
    const added = [];
    const { ctx } = makeCtx({
        '/sdk/config/router/index': ({ params }) => { assert.equal(params.config_id, '10'); return page(bound); },
        '/sdk/config/router/add/index': () => page(bound.some((row) => row.api_id === 2) ? [] : [{ id: 2 }]),
        '/sdk/config/router/add': ({ data }) => {
            added.push(data);
            bound = [...bound, { id: 'y', api_id: 2, api_api: 'log', api_route: '/log' }];
            return { code: 200 };
        }
    });
    const group = { module: null, resources: [], interfaces: wanted.slice(0, 2) };
    const planned = await planConfig(ctx, group, config);
    assert.deepEqual(planned.map((op) => [op.status, op.message]), [['change', '新增 log']]);
    const result = await executeConfig(ctx, group, config, planned);
    assert.equal(result.status, 'success');
    assert.deepEqual(added, [{ config_id: '10', api_id: [2] }]);
});

test('an expired login stops the pre-check and the remaining operations of a config', async () => {
    const authError = Object.assign(new Error('401'), { auth: true });
    const { ctx } = makeCtx({ '/system/module_config/detail': () => { throw authError; } });
    const group = { module: { templateId: '7', fields: groupFields }, resources: [], interfaces: [] };
    await assert.rejects(planConfig(ctx, group, config), (error) => error.auth === true);

    const added = [];
    const core = {
        allRows: async () => [],
        replace: async () => { added.push(1); return {}; }
    };
    const second = makeCtx({
        '/sdk/config/resource/add/duplication': () => { throw authError; }
    }, core);
    const rule = { channel: 'resource', resource: 'banner', remark: '', targetId: '2', target: { id: 2 } };
    const result = await executeConfig(second.ctx, { module: null, resources: [rule], interfaces: [] }, config,
        [{ kind: 'resource', label: '辅料', status: 'change' }]);
    assert.equal(result.status, 'failed');
    assert.equal(result.details.length, 1);
    assert.equal(added.length, 0);
});

function sdkAside() {
    return [
        { path: '/dashboard', title: '首页' },
        { path: '/ssp', title: 'SSP', children: [{ path: '/ssp/media', title: '媒体' }] },
        { path: '/sdk', title: 'SDK', children: [
            { path: '/sdk/config', title: '配置管理', children: [{ path: '/sdk/config/overview', title: '配置总览' }, { path: '/sdk/config/resources', title: '资源' }] },
            { path: '/sdk/integration/overview', title: '集成' }
        ] }
    ];
}

test('the entries are added once to the SDK menu section and removed when switched off', () => {
    const aside = sdkAside();
    assert.equal(findSdkMenu(aside).title, 'SDK');
    const store = { state: { d2admin: { menu: { aside }, page: { pool: [{ name: 'dashboard' }] } } } };
    assert.equal(ensureMenu(store), true);
    assert.equal(ensureMenu(store), true);
    const sdk = aside[2].children;
    assert.deepEqual(sdk.slice(-1).map((item) => [item.path, item.title, item.enable, item.isEle, item.service, item[MENU_MARK]]),
        PAGES.slice(0, 1).map((page) => [page.path, page.title, true, true, 'cms', true]));
    assert.equal(sdk.length, 3);
    ensurePool(store);
    ensurePool(store);
    assert.deepEqual(store.state.d2admin.page.pool.map((entry) => entry.name), ['dashboard', ...PAGES.map((page) => page.name)]);
    removeMenu(store);
    assert.equal(sdk.length, 2);

    const noSdk = { state: { d2admin: { menu: { aside: [{ path: '/ssp', title: 'SSP', children: [{ path: '/ssp/a' }] }] } } } };
    assert.equal(ensureMenu(noSdk), false);
    const mixed = [{ title: '流量', children: [{ title: 'SDK', children: [{ path: '/sdk/a' }, { path: '/sdk/b' }] }, { path: '/ssp/c' }] }];
    assert.equal(findSdkMenu(mixed).title, 'SDK');
});

const LAYOUT = { name: 'layout' };

function fakeRouter() {
    const names = new Map();
    const router = {
        options: { routes: [{ path: '/', component: LAYOUT, children: [] }, { path: '/*', name: '404' }] },
        added: [], cmsAdded: [], replaced: [], beforeHooks: [],
        currentRoute: { path: '/dashboard', name: 'dashboard', query: {}, hash: '', fullPath: '/dashboard' },
        // vue-router 3: the matcher registers routes without navigating; router.addRoutes also re-resolves the URL.
        matcher: {
            addRoutes(routes) {
                router.added.push(...routes);
                routes.forEach((route) => (route.children || []).forEach((child) => names.set(child.name, child)));
            }
        },
        addRoutes(routes) { router.cmsAdded.push(routes); },
        resolve(location) {
            const record = names.get(location.name);
            return { route: { matched: record ? [{}, record] : [] } };
        },
        replace(location) { router.replaced.push(location); },
        beforeEach(guard) { router.beforeHooks.push(guard); },
        reset() { names.clear(); }
    };
    return router;
}

test('the pages are registered inside the CMS layout without re-resolving the current page', () => {
    const router = fakeRouter();
    const components = { groups: { name: 'g' } };
    assert.equal(ensureRoutes(router, components), true);
    assert.equal(router.added.length, 1);
    assert.equal(router.cmsAdded.length, 0, 'router.addRoutes would navigate, so only the matcher is used');
    assert.equal(router.added[0].component, LAYOUT);
    assert.deepEqual(router.added[0].children.map((child) => [child.path, child.name, child.component, child.meta.auth]),
        PAGES.map((page) => [page.path, page.name, components[page.key], true]));
    ensureRoutes(router, components);
    assert.equal(router.added.length, 1, 'existing routes are not added twice');
    router.reset();
    ensureRoutes(router, components);
    assert.equal(router.added.length, 2, 'routes are added again after the CMS rebuilds its matcher');
});

test('when the CMS rebuilds its routes the tool routes are added first, so a tool page never resolves to nothing', () => {
    const router = fakeRouter();
    const components = { groups: {} };
    let enabled = true;
    patchAddRoutes(router, () => enabled, components);
    patchAddRoutes(router, () => enabled, components);
    const order = [];
    const original = router.matcher.addRoutes;
    router.matcher.addRoutes = (routes) => { order.push('tools'); original(routes); };
    const cms = router.cmsAdded;
    router.addRoutes([{ path: '/sdk' }]);
    assert.deepEqual(order, ['tools']);
    assert.deepEqual(cms, [[{ path: '/sdk' }]], 'the CMS routes are still added, once');
    router.addRoutes([{ path: '/ssp' }]);
    assert.deepEqual(order, ['tools'], 'nothing is added while the tool routes exist');
    router.reset();
    enabled = false;
    router.addRoutes([{ path: '/x' }]);
    assert.deepEqual(order, ['tools'], 'a disabled feature adds nothing');
    assert.equal(cms.length, 3);
});

test('a path visit is redirected by name before the CMS guard can send it to login', () => {
    const router = fakeRouter();
    const components = { groups: { name: 'g' } };
    const cmsGuard = () => {};
    router.beforeEach(cmsGuard);
    let enabled = true;
    installGuard(router, () => enabled, components);
    assert.equal(router.beforeHooks.length, 2);
    assert.equal(router.beforeHooks[1], cmsGuard, 'the tool guard runs first');
    const [guard] = router.beforeHooks;
    const visit = (to) => { let result; guard(to, {}, (value) => { result = value; }); return result; };
    assert.deepEqual(visit({ path: PAGES[0].path, name: '404', query: { a: '1' }, hash: '' }),
        { name: PAGES[0].name, query: { a: '1' }, hash: '', replace: true });
    assert.equal(visit({ path: PAGES[0].path, name: PAGES[0].name }), undefined);
    assert.equal(visit({ path: '/sdk/config/overview', name: 'x' }), undefined);
    enabled = false;
    assert.equal(visit({ path: PAGES[0].path, name: '404' }), undefined);
});

test('a reload on a tool page leaves the 404 page once the routes exist', () => {
    const router = fakeRouter();
    const components = { groups: {} };
    const attempts = new Map();
    router.currentRoute = { path: PAGES[0].path, name: '404', query: {}, hash: '', fullPath: PAGES[0].path };
    fixCurrentRoute(router, components, attempts);
    assert.deepEqual(router.replaced, [{ name: PAGES[0].name, query: {}, hash: '' }]);
    fixCurrentRoute(router, components, attempts);
    fixCurrentRoute(router, components, attempts);
    fixCurrentRoute(router, components, attempts);
    assert.equal(router.replaced.length, 3, 'retries are limited');
    router.currentRoute = { path: PAGES[0].path, name: PAGES[0].name, fullPath: PAGES[0].path };
    fixCurrentRoute(router, components, new Map());
    assert.equal(router.replaced.length, 3);
});

test('boot waits for the CMS app, then adds the menu, routes and tab entries, and removes them when disabled', () => {
    const aside = sdkAside();
    const subscribers = [];
    const store = { state: { d2admin: { menu: { aside }, page: { pool: [] } } }, subscribe: (fn) => subscribers.push(fn) };
    const router = fakeRouter();
    const root = { $router: router, $store: store, constructor: { observable: (value) => value } };
    const appended = [];
    const listeners = [];
    let mounted = false;
    const win = {
        localStorage: { getItem: () => null, setItem() {} },
        addEventListener: (type) => listeners.push(type),
        setTimeout, clearTimeout,
        document: {
            cookie: '',
            getElementById: (elementId) => (elementId === 'app' && mounted ? { __vue__: { $root: root } } : appended.find((node) => node.id === elementId) || null),
            createElement: () => ({}),
            head: { appendChild: (node) => appended.push(node) }
        }
    };
    let enabled = true;
    let tick;
    boot(win, { isEnabled: () => enabled, getCmsVersion: () => '8.3.3', watch: (fn) => { tick = fn; } }, { allRows: async () => [] });
    assert.equal(router.added.length, 0, 'nothing happens before the CMS mounts');

    mounted = true;
    tick();
    assert.equal(router.added.length, 1);
    assert.equal(router.beforeHooks.length, 1);
    assert.equal(router.addRoutes[MENU_MARK], true, 'the CMS route rebuild is wrapped');
    assert.equal(subscribers.length, 1);
    assert.equal(aside[2].children.filter((item) => item[MENU_MARK]).length, 1);
    assert.equal(store.state.d2admin.page.pool.length, 1);
    assert.equal(appended.filter((node) => node.id === 'apicmob-sdk-group-tools-style').length, 1);
    assert.deepEqual(listeners.sort(), ['beforeunload', 'storage']);

    store.state.d2admin.menu.aside = sdkAside();
    subscribers[0]({ type: 'd2admin/menu/asideSet' });
    assert.equal(store.state.d2admin.menu.aside[2].children.filter((item) => item[MENU_MARK]).length, 1, 'a rebuilt menu gets the entries back');

    tick();
    assert.equal(router.beforeHooks.length, 1, 'the guard is installed once');
    assert.equal(appended.length, 1, 'the style is added once');

    enabled = false;
    tick();
    assert.equal(store.state.d2admin.menu.aside[2].children.some((item) => item[MENU_MARK]), false);
});

test('export envelope carries the kind, schema, groups and source metadata', () => {
    const groups = [
        { id: 'g1', name: '功能组1', remark: 'test', module: null, resources: [], interfaces: [], networkConfig: null, createdAt: 1, updatedAt: 2 },
        { id: 'g2', name: '功能组2', remark: '', module: null, resources: [], interfaces: [], networkConfig: null, createdAt: 3, updatedAt: 4 }
    ];
    const doc = buildExportDoc(groups, { host: 'cms.apicmob.com', cmsVersion: '8.3.2', now: 1700000000000 });
    assert.equal(doc.kind, EXPORT_KIND);
    assert.equal(doc.schema, EXPORT_SCHEMA);
    assert.equal(doc.exportedAt, '2023-11-14T22:13:20.000Z');
    assert.equal(doc.source.host, 'cms.apicmob.com');
    assert.equal(doc.source.cmsVersion, '8.3.2');
    assert.equal(doc.groups.length, 2);
    assert.deepEqual(normalizeGroup(doc.groups[0]), normalizeGroup(groups[0]));
    assert.equal(buildExportDoc([]).groups.length, 0);
});

test('parseImportDoc accepts the envelope, storage doc, bare list or single group', () => {
    const group = { id: 'g', name: 'test', module: null, resources: [], interfaces: [], networkConfig: null };
    const envelope = { kind: EXPORT_KIND, schema: 1, exportedAt: '2023-11-14T22:13:20.000Z', source: { host: 'cms.apicmob.com', cmsVersion: '8.3.2' }, groups: [group] };
    assert.equal(parseImportDoc(envelope).groups.length, 1);
    assert.equal(parseImportDoc({ version: 1, groups: [group] }).groups.length, 1);
    assert.equal(parseImportDoc([group]).groups.length, 1);
    assert.equal(parseImportDoc(group).groups.length, 1);
    assert.equal(parseImportDoc(JSON.stringify(envelope)).groups.length, 1);
    const meta = parseImportDoc(envelope).meta;
    assert.equal(meta.source.host, 'cms.apicmob.com');
});

test('parseImportDoc rejects wrong kind, future schema, missing names and backup files', () => {
    assert.match(parseImportDoc({ kind: 'other', groups: [] }).error, /不是功能组导出文件/);
    assert.match(parseImportDoc({ kind: EXPORT_KIND, schema: 999, groups: [] }).error, /格式 999/);
    const result = parseImportDoc({ groups: [{ id: 'g', name: 'ok' }, { id: 'x' }] });
    assert.equal(result.groups.length, 1);
    assert.equal(result.skipped.length, 1);
    assert.match(result.skipped[0].reason, /缺少功能组名称/);
    assert.match(parseImportDoc('{oops').error, /不是有效的 JSON/);
    assert.match(parseImportDoc({ savedAt: '2023-11-14', configId: '10' }).error, /模组备份文件/);
    assert.match(parseImportDoc({ random: true }).error, /不是功能组导出格式/);
    assert.match(parseImportDoc({ groups: [] }).error, /没有可导入的功能组/);
});

test('inspectImportGroups matches template by name, resource by key+version, interface by api+route', () => {
    const dirs = {
        templates: [{ id: '10', name: '开屏模板' }, { id: '11', name: '信息流' }],
        resources: [
            { id: '20', resource: 'banner', remark: 'v1', resource_ver: '01', status: 'active' },
            { id: '21', resource: 'banner', remark: 'v1', resource_ver: '02', status: 'active' },
            { id: '22', resource: 'icon', remark: '', resource_ver: '1.0', status: 'deleted' }
        ],
        interfaces: [{ id: '30', api: 'ad_request', route: '/ad', domain_group: 'A' }, { id: '31', api: 'click', route: '/click', domain_group: '' }],
        networks: [{ id: '40', name: 'APPICDSP', network: 'appicdsp' }],
        types: { '40': [{ id: '50', name: '开屏', type: 'splash', value: 'splash' }] }
    };
    const groups = [{
        name: 'test', remark: '',
        module: { templateId: '99', templateName: '开屏模板', fields: [{ path: ['ad', 'enable'], names: ['开关'], type: 'switch', value: '1' }] },
        resources: [{ channel: 'resource', resource: 'banner', remark: 'v1', targetId: '999', target: { id: '999', resource: 'banner', resource_ver: '02' } }],
        interfaces: [{ id: '888', api: 'ad_request', route: '/ad', name: '', domain_group: '' }],
        networkConfig: { networkId: '777', networkName: 'APPICDSP', placements: [{ nameTemplate: 'splash', placementIdTemplate: 'splash_001', typeId: '666', typeName: '开屏', typeCode: 'splash', width: 1080, height: 1920 }] }
    }];
    const inspected = inspectImportGroups(groups, dirs);
    assert.equal(inspected.length, 1);
    const row = inspected[0];
    assert.equal(row.deps.length, 5);
    assert.equal(row.deps.find((d) => d.kind === 'template').choice, '10');
    const resourceDep = row.deps.find((d) => d.kind === 'resource');
    assert.equal(resourceDep.choice, '21');
    assert.equal(resourceDep.options.some((option) => option.value === '22'), false, 'deleted 辅料 is not a candidate');
    assert.equal(row.deps.find((d) => d.kind === 'interface').choice, '30');
    assert.equal(row.deps.find((d) => d.kind === 'network').choice, '40');
    assert.equal(row.deps.find((d) => d.kind === 'placementType').choice, '50');
});

test('inspectImportGroups leaves choice empty when versions are missing or matches are ambiguous', () => {
    const dirs = {
        templates: [{ id: '10', name: 'T1' }, { id: '11', name: 'T1' }],
        resources: [{ id: '20', resource: 'banner', remark: '', resource_ver: '01', status: 'active' }],
        interfaces: [{ id: '30', api: 'ad', route: '/ad', domain_group: 'A' }, { id: '31', api: 'ad', route: '/ad', domain_group: 'B' }],
        networks: [], types: {}
    };
    const groups = [{
        name: 'test', module: { templateId: '1', templateName: 'T1', fields: [{ path: ['a'], names: ['A'], type: 'string', value: 'v' }] },
        resources: [{ channel: 'resource', resource: 'banner', remark: '', targetId: '1', target: { resource_ver: '99' } }],
        interfaces: [{ id: '1', api: 'ad', route: '/ad', domain_group: '' }]
    }];
    const inspected = inspectImportGroups(groups, dirs);
    const templateDep = inspected[0].deps.find((d) => d.kind === 'template');
    assert.equal(templateDep.choice, '');
    const resourceDep = inspected[0].deps.find((d) => d.kind === 'resource');
    assert.equal(resourceDep.choice, '');
    assert.match(resourceDep.note, /没有版本/);
    const interfaceDep = inspected[0].deps.find((d) => d.kind === 'interface');
    assert.equal(interfaceDep.choice, '');
    assert.match(interfaceDep.note, /2 个相同接口/);
});

test('checkImportModuleFields drops missing or type-changed fields and reports them', () => {
    const inspections = [{
        name: 'test', issues: [], module: { templateId: '10', templateName: 'T', fields: [
            { path: ['ad', 'enable'], names: ['开关'], type: 'switch', value: '1' },
            { path: ['ad', 'timeout'], names: ['超时'], type: 'number', value: '5000' },
            { path: ['missing'], names: ['不存在'], type: 'string', value: 'x' }
        ], fieldIssues: [], unverified: true },
        deps: [{ kind: 'template', slot: '', choice: '10', options: [{ value: '10', row: { id: '10', name: 'T' } }] }]
    }];
    const fieldTrees = { '10': [{ name: '广告', export: 'ad', type: 'object', children: [
        { name: '开关', export: 'enable', type: 'switch' },
        { name: '超时', export: 'timeout', type: 'string' }
    ] }] };
    const checked = checkImportModuleFields(inspections, fieldTrees);
    assert.equal(checked[0].module.fields.length, 1);
    assert.equal(checked[0].module.fields[0].path.join('/'), 'ad/enable');
    assert.equal(checked[0].module.fieldIssues.length, 2);
    assert.match(checked[0].module.fieldIssues.join(';'), /超时/);
    assert.match(checked[0].module.fieldIssues.join(';'), /不存在/);
    assert.equal(checked[0].module.templateName, 'T');
});

test('re-checking after picking a template restores the fields the first pass dropped', () => {
    const inspections = [{
        name: 'test', issues: [], module: null,
        source: { module: { templateId: '1', templateName: 'T', fields: [{ path: ['a'], names: ['A'], type: 'string', value: 'v' }] },
            resources: [], interfaces: [], networkConfig: null },
        deps: [{ kind: 'template', slot: '', choice: '', options: [{ value: '10', row: { id: '10', name: 'T' } }], editing: false }]
    }];
    const first = checkImportModuleFields(inspections, {});
    assert.equal(first[0].module, null);
    assert.match(first[0].issues.join(' '), /未选择模组模板/);
    first[0].deps[0].choice = '10';
    const second = checkImportModuleFields(first, { '10': [{ name: 'A', export: 'a', type: 'string' }] });
    assert.equal(second[0].module.fields.length, 1);
    assert.equal(second[0].module.fields[0].value, 'v');
    assert.equal(second[0].module.templateId, '10');
    assert.equal(second[0].issues.length, 0, 'the stale module warning is cleared');
});

test('buildImportedGroups generates new ids, deduplicates names and keeps resolved modules', () => {
    const inspections = [
        { name: 'test', remark: 'r', source: { module: { fields: [{ path: ['a'], type: 'string' }] }, resources: [], interfaces: [], networkConfig: null },
          module: { templateId: '10', templateName: 'T', fields: [{ path: ['a'], names: ['A'], type: 'string', value: 'v' }] },
          deps: [{ kind: 'template', slot: '', choice: '10', options: [{ value: '10', row: { id: '10', name: 'T' } }] }] },
        { name: 'test', remark: '', source: { module: null, resources: [], interfaces: [{ id: '1', api: 'ad' }], networkConfig: null },
          module: null,
          deps: [{ kind: 'interface', slot: '0', choice: '30', options: [{ value: '30', row: { id: '30', api: 'ad', route: '/ad', name: '备注', domain_group: 'A', timeout: 500 } }] }] },
        { name: 'test', remark: '', source: { module: null, resources: [], interfaces: [], networkConfig: null },
          module: null, deps: [] }
    ];
    const existing = [{ name: 'test' }];
    const { groups, dropped, skipped } = buildImportedGroups(inspections, existing, 1700000000000);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].name, 'test（导入）');
    assert.equal(groups[1].name, 'test（导入 2）');
    assert.notEqual(groups[0].id, groups[1].id);
    assert.equal(groups[0].createdAt, 1700000000000);
    assert.equal(groups[0].module.templateId, '10');
    assert.equal(groups[0].module.fields[0].value, 'v');
    assert.equal(groups[1].interfaces.length, 1);
    assert.equal(groups[1].interfaces[0].id, '30');
    assert.equal(dropped.length, 0);
    assert.equal(skipped.length, 1, 'a group with nothing importable is skipped');
    assert.equal(groups.every((group) => normalizeGroup(group) !== null), true);
});

test('buildImportedGroups drops groups that resolve to nothing and reports what was dropped', () => {
    const inspections = [{
        name: 'empty', remark: '', source: { module: null,
            resources: [{ channel: 'resource', resource: 'x', remark: '', targetId: '1' }],
            interfaces: [{ id: '1', api: 'test' }], networkConfig: null },
        module: null,
        deps: [{ kind: 'resource', slot: '0', choice: '', options: [] }, { kind: 'interface', slot: '0', choice: '', options: [] }]
    }];
    const { groups, dropped, skipped } = buildImportedGroups(inspections, []);
    assert.equal(groups.length, 0);
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].name, 'empty');
    assert.equal(dropped.length, 2);
    assert.match(dropped[0].what, /辅料/);
    assert.match(dropped[1].what, /接口/);
});

test('groupFileName sanitizes names and adds a timestamp', () => {
    assert.equal(groupFileName('开屏广告', '2023-11-14T22:13:20.000Z'), '功能组-开屏广告-20231114-221320.json');
    assert.equal(groupFileName('a/b:c*d', '2023-11-14T22:13:20.000Z'), '功能组-a_b_c_d-20231114-221320.json');
    assert.match(groupFileName('a'.repeat(100), '2023-11-14T22:13:20.000Z'), /^功能组-a{60}-/);
});

test('export and import helpers do not mutate their input', () => {
    const groups = [{ id: 'g', name: 'test', module: null, resources: [], interfaces: [], networkConfig: null }];
    const original = JSON.stringify(groups);
    buildExportDoc(groups, {});
    assert.equal(JSON.stringify(groups), original);
    const parsed = parseImportDoc({ groups });
    assert.equal(JSON.stringify(groups), original);
    inspectImportGroups(parsed.groups, { templates: [], resources: [], interfaces: [], networks: [], types: {} });
    assert.equal(JSON.stringify(groups), original);
});
