'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
    TOOLS_PARAM, SDK_ROUTE, createRequest, listOf, listAll,
    resourceReplace, findFieldByExport, collectLeafFields,
    readGroups, saveGroups, boot
} = require('./src/features/sdk-group-tools');

const result = (list, count = list.length) => ({ count, result: { list } });

test('request picks the service host, sends the token, and flags auth failure', async () => {
    const calls = [];
    const win = { document: { cookie: '' }, fetch: async (url, options) => {
        calls.push({ url: String(url), options });
        return { ok: true, json: async () => ({ code: 200, result: { list: [] } }) };
    }, AbortSignal };
    const request = createRequest(win, () => '9.9.9');
    await request('sdk', '/sdk/supply/all', {});
    await request('cms', '/system/config_template/all', { params: { id: 5 } });
    assert.equal(new URL(calls[0].url).origin, 'https://cms-sdk-api.apicmob.com');
    assert.equal(new URL(calls[0].url).pathname, '/api/cms2/sdk/supply/all');
    assert.equal(new URL(calls[1].url).origin, 'https://cmsapi.apicmob.com');
    assert.equal(calls[0].options.headers['x-token'], '9.9.9');
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[1].options.method, 'GET');
    assert.equal(new URL(calls[1].url).searchParams.get('id'), '5');

    const win401 = { document: { cookie: '' }, fetch: async () => ({ ok: true, json: async () => ({ code: 401, msg: 'token失效' }) }), AbortSignal };
    const failing = createRequest(win401, () => '9.9.9');
    await assert.rejects(failing('sdk', '/sdk/supply/all', {}), (err) => err.auth === true);
});

test('request POSTs JSON bodies with content-type', async () => {
    const calls = [];
    const win = { document: { cookie: '' }, fetch: async (url, options) => {
        calls.push(options);
        return { ok: true, json: async () => ({ code: 200 }) };
    }, AbortSignal };
    const request = createRequest(win, () => '1.0');
    await request('sdk', '/sdk/config/module_config/add', { data: { id: 7, name: 'x' } });
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].headers['content-type'], 'application/json;charset=UTF-8');
    assert.deepEqual(JSON.parse(calls[0].body), { id: 7, name: 'x' });
});

test('listOf accepts both bare arrays and paged result shapes', () => {
    assert.deepEqual(listOf({ result: [1, 2] }), [1, 2]);
    assert.deepEqual(listOf({ result: { list: [3] } }), [3]);
    assert.deepEqual(listOf({}), []);
    assert.deepEqual(listOf(null), []);
});

test('listAll pages until a short page and collects rows', async () => {
    const pages = [result(Array.from({ length: 100 }, (_, i) => i)), result([100])];
    let call = 0;
    const request = async () => pages[call++];
    const rows = await listAll(request, 'sdk', '/sdk/config/all', { supply_app_id: 'a1' });
    assert.equal(rows.length, 101);
    assert.equal(call, 2);
});

test('resourceReplace runs delete, duplicate-check, add and weight-restore in order', async () => {
    const calls = [];
    let bindings = [{ id: 'b-old', config_id: 'c1', resource_id: 'r-old', weight: 40, status: 'active' }];
    const request = async (service, path, { params, data } = {}) => {
        calls.push({ path, data });
        if (path === '/sdk/config/resource/index') return result(bindings);
        if (path === '/sdk/config/resource/add/duplication') return result([]);
        if (path === '/sdk/config/resource/add') { bindings = [{ id: 'b-new', config_id: 'c1', resource_id: 'r-new', weight: 0, status: 'active' }]; return { code: 200 }; }
        if (path === '/sdk/config/resource/update') { bindings[0].weight = data.weight; return { code: 200 }; }
        return { code: 200 };
    };
    const added = await resourceReplace(request, 'resource', 'c1', 'b-old', 'r-new', 40);
    // resourceReplace does not pre-read bindings; it goes straight to delete
    assert.equal(calls.map(({ path }) => path).join('|'),
        '/sdk/config/resource/delete|/sdk/config/resource/add/duplication|/sdk/config/resource/add|/sdk/config/resource/index|/sdk/config/resource/update');
    assert.equal(added.weight, 40);
});

test('resourceReplace does not update the weight when it already matches', async () => {
    const calls = [];
    const bindings = [{ id: 'b-new', resource_id: 'r-new', weight: 30 }];
    const request = async (_s, path) => {
        calls.push(path);
        if (path === '/sdk/config/resource2/index') return result(bindings);
        return { code: 200, result: { list: [] } };
    };
    await resourceReplace(request, 'resource2', 'c1', 'b-old', 'r-new', 30);
    assert.ok(!calls.includes('/sdk/config/resource2/update'));
});

test('findFieldByExport walks children and array row templates', () => {
    const tree = [
        { name: 'a', export: 'a', type: 'object', children: [
            { name: 'b', export: 'b', type: 'string', field_value: 'x' },
            { name: 'c', export: 'c', type: 'object_array', template_object_array: [
                { name: 'd', export: 'd', type: 'number', field_value: 1 }
            ], children_object_array: [] }
        ] }
    ];
    assert.equal(findFieldByExport(tree, 'b').name, 'b');
    assert.equal(findFieldByExport(tree, 'd').field_value, 1);
    assert.equal(findFieldByExport(tree, 'missing'), null);
});

test('collectLeafFields flattens leaves with dotted paths and skips containers', () => {
    const tree = [
        { name: 'sw', export: 'sw', type: 'boolean', field_value: 0 },
        { name: 'grp', export: 'grp', type: 'object', children: [
            { name: 'url', export: 'url', type: 'string', field_value: '' }
        ] }
    ];
    const leaves = collectLeafFields(tree, '');
    assert.deepEqual(leaves.map(({ export: e }) => e), ['sw', 'url']);
    assert.equal(leaves[1].path, 'grp.url');
});

test('group storage round-trips through readGroups/saveGroups', () => {
    const store = new Map();
    const win = { localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, v)
    } };
    assert.deepEqual(readGroups(win), []);
    saveGroups(win, [{ name: 'g1', configs: ['c1', 'c2'] }]);
    assert.deepEqual(readGroups(win), [{ name: 'g1', configs: ['c1', 'c2'] }]);
});

test('route regex matches SDK pages only', () => {
    assert.ok(SDK_ROUTE.test('#/sdk/config/overview'));
    assert.ok(SDK_ROUTE.test('#/sdk/integration/overview?id=3'));
    assert.ok(!SDK_ROUTE.test('#/dsp/supply/manage'));
    assert.ok(!SDK_ROUTE.test('#/ssp/media-details'));
    assert.equal(TOOLS_PARAM, 'apicmob-sdk-group-tools');
});

test('boot adds and removes the entry button with the SDK route', () => {
    const appended = [];
    let removedId = null;
    const makeNode = (id) => {
        const node = {
            id: id || '',
            isConnected: false,
            style: { cssText: '' },
            attachShadow: () => ({ set innerHTML(_) {} }),
            remove() { removedId = this.id; this.isConnected = false; }
        };
        return node;
    };
    const doc = {
        createElement: (tag) => makeNode(),
        body: { appendChild: (n) => { n.isConnected = true; appended.push(n); } }
    };
    const win = { location: { hash: '#/other' }, document: doc, console };
    let watchCb = null;
    const runtime = { isEnabled: () => true, watch: (cb) => { watchCb = cb; } };

    boot(win, runtime);
    assert.equal(appended.filter((n) => n.id === 'apicmob-sdk-group-tools-entry').length, 0);

    // simulate navigation to SDK page
    win.location.hash = '#/sdk/config/overview';
    watchCb();
    const btn = appended.find((n) => n.id === 'apicmob-sdk-group-tools-entry');
    assert.ok(btn, 'entry button should be appended on SDK page');

    // simulate navigation away
    win.location.hash = '#/dsp/supply/manage';
    watchCb();
    assert.equal(removedId, 'apicmob-sdk-group-tools-entry');
});
