'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('./src/features/sdk-resource-replace');
const usage = require('./src/features/sdk-resource-usage');

const source = { id: 'def-old', resource: 'banner', remark: 'family-A', resource_ver: '', status: 'active' };
const target = { ...source, id: 'def-new', resource_ver: '01' };
const envelope = (list, count = list.length) => ({ code: 200, count, result: { list: structuredClone(list) } });
const bindingOf = (configId, channel, definition, weight = 5) => ({ id: `${configId}-${channel}-${definition.id}`,
    config_id: configId, resource_id: definition.id, resource_resource: definition.resource, resource_remark: definition.remark,
    resource_resource_ver: definition.resource_ver, status: 'active', weight });
const dropSource = (rows, key) => rows.set(key, rows.get(key).filter((row) => row.resource_id !== source.id));
// config-1 references the current resource only in 辅料, config-3 only in 辅料2; config-2 and config-4 in both.
const moveSetup = ({ rows }) => {
    dropSource(rows, 'config-1/resource2');
    dropSource(rows, 'config-3/resource');
};

function fixture(options = {}) {
    const apps = [{ id: 'app-1', name: 'App' }, { id: 'app-2', name: 'App' }];
    const configs = [1, 2, 3, 4].map((type, index) => ({ id: 'config-' + type,
        supply_app_id: apps[index % 2].id, name: 'Config', type, status: type === 2 ? 'suspend' : 'active', product_mode: 0 }));
    const rows = new Map();
    for (const config of configs) {
        for (const channel of ['resource', 'resource2']) {
            rows.set(`${config.id}/${channel}`, [{ id: `${config.id}-${channel}-old`, config_id: config.id,
                resource_id: source.id, resource_resource: source.resource, resource_remark: source.remark,
                resource_resource_ver: source.resource_ver, status: 'active', weight: channel === 'resource' ? 37 : 63 },
            { id: `${config.id}-${channel}-other`, config_id: config.id, resource_id: 'other-def',
                resource_resource: 'banner2', resource_remark: 'family-A', resource_resource_ver: '', status: 'active', weight: 11 }]);
        }
    }
    const calls = [];
    let serial = 0;
    const definitions = structuredClone([source, target, { ...target, id: 'wrong-extra', remark: 'family-B' }]);
    options.setup?.({ configs, rows, definitions });
    const request = async (path, { params, data } = {}) => {
        calls.push({ path, params, data });
        if (options.before) await options.before(path, params, data, { configs, rows, definitions });
        if (options.failRead?.(path, params)) throw new Error('read failed');
        if (path === '/sdk/resource/index') return envelope(definitions);
        if (path === '/sdk/resource/app_index') return envelope(apps);
        if (path === '/sdk/config/all') return envelope(options.foreignList && params.supply_app_id === 'app-1'
            ? [configs[1]] : configs.filter((row) => row.supply_app_id === params.supply_app_id), 0);
        if (path === '/sdk/config/detail') return { result: structuredClone(configs.find((row) => row.id === params.id)) };
        if (path === '/sdk/config/version/select') return envelope([
            { id: 'ver-1', version: '3.5.1', release_version: '5.5.2.5', activity: 12 },
            { id: 'ver-2', version: '3.5.0', release_version: '5.5.2.5', activity: 0 },
            { id: 'ver-3', version: '3.4.4', release_version: '5.5.2.4', activity: '2' }
        ]);
        const match = path.match(/^\/sdk\/config\/(resource2?)\/(.+)$/);
        assert.ok(match, path);
        const [, channel, action] = match;
        const key = `${params?.config_id || data?.config_id}/${channel}`;
        if (action === 'index') return envelope(rows.get(key));
        if (action === 'add/index') {
            if (options.noCandidate === params.config_id) return envelope([], 100);
            return envelope(definitions.filter((row) => !rows.get(key).some((binding) => binding.resource_id === row.id)
                && !options.hideCandidate?.(params.config_id, channel, row)), 100);
        }
        if (action === 'add/duplication') return envelope(options.duplicate ? [{ id: 'warning' }] : []);
        if (action === 'delete') {
            for (const [name, list] of rows) rows.set(name, list.filter((row) => row.id !== data.id));
        } else if (action === 'add') {
            if (options.failAdd?.(data.config_id, channel)) throw new Error('network failure');
            const definition = definitions.find((row) => row.id === data.resource_id[0]);
            assert.ok(data.resource_id.length === 1 && definition, 'adds exactly one known definition');
            rows.get(key).push({ id: `new-${++serial}`, config_id: data.config_id, resource_id: definition.id,
                resource_resource: definition.resource, resource_remark: definition.remark,
                resource_resource_ver: definition.resource_ver, status: 'active', weight: 100 });
        } else if (action === 'update') {
            for (const list of rows.values()) {
                const row = list.find((row) => row.id === data.id);
                if (row) row.weight = data.weight;
            }
        } else assert.fail(path);
        return { code: 200 };
    };
    return { apps, configs, rows, definitions, request, calls,
        mutations: () => calls.filter(({ data, path }) => data && !path.endsWith('/duplication')) };
}

test('candidates require exact resource and additional info, exclude the source ID, and retain raw versions', () => {
    const candidates = [source, target, { ...target, id: 'wrong', remark: 'family-a' },
        { ...target, id: 'prefix', resource: 'banner2' }, { ...target, id: 'space', remark: 'family-A ' }];
    assert.deepEqual(core.matchingResources(candidates, source), [target]);
    assert.deepEqual(core.matchingResources(candidates, { resource_id: source.id,
        resource_resource: source.resource, resource_remark: source.remark }), [target]);
    assert.equal(core.matchingResources([{ ...target, remark: '' }], { ...source, remark: null }).length, 1);
    assert.equal(core.matchingResources(candidates, { ...source, remark: '' }).length, 0);
});

test('finds exact definition references across Apps and both channels with all four config types', async () => {
    const api = fixture();
    const read = await usage.readUsage(api.request, source, core);
    assert.equal(read.inventoryComplete, false);
    assert.deepEqual(read.issues, []);
    assert.equal(read.entries.length, 4);
    assert.deepEqual(new Set(read.entries.map((entry) => entry.config.type)), new Set([1, 2, 3, 4]));
    assert.ok(read.entries.every((entry) => entry.references.length === 2));
    assert.ok(read.entries.every((entry) => entry.references.every((ref) => ref.binding.resource_id === source.id)));
    const active = read.entries.find((entry) => entry.config.type === 3);
    assert.deepEqual(active.versions.map((row) => [row.release_version, row.version, row.activity]),
        [['5.5.2.5', '3.5.1', 12], ['5.5.2.4', '3.4.4', '2']]);
    assert.ok(read.entries.filter((entry) => [1, 4].includes(entry.config.type)).every((entry) => entry.versionState === 'na'));
    assert.equal(api.calls.filter(({ path }) => path === '/sdk/config/version/select').length, 2);
    assert.deepEqual(api.mutations(), []);
});

test('keeps partial binding and version errors visible and makes affected references unavailable', async () => {
    const api = fixture({ failRead: (path, params) => (path.endsWith('/resource2/index') && params.config_id === 'config-1')
        || (path.endsWith('/version/select') && params.config_id === 'config-3') });
    const read = await usage.readUsage(api.request, source, core);
    assert.equal(read.issues.length, 2);
    const partial = read.entries.find((entry) => entry.config.id === 'config-1');
    assert.equal(partial.references.length, 1);
    assert.match(usage.unavailable(partial, source), /辅料2.*read failed/);
    const versions = read.entries.find((entry) => entry.config.id === 'config-3');
    assert.equal(versions.versionState, 'error');
    assert.match(usage.unavailable(versions, source), /活跃版本.*read failed/);
});

test('failed App reads and mismatched config ownership never become a clean empty inventory', async () => {
    for (const options of [
        { failRead: (path, params) => path === '/sdk/config/all' && params.supply_app_id === 'app-1' },
        { foreignList: true }
    ]) {
        const api = fixture(options);
        const read = await usage.readUsage(api.request, source, core);
        assert.equal(read.inventoryComplete, false);
        assert.equal(read.issues.length, 1);
        if (options.foreignList) assert.match(read.issues[0], /其他 App/);
        assert.deepEqual(api.mutations(), []);
    }
});

test('stops cancelled reference reads and detects malformed lists and pagination', async () => {
    const api = fixture();
    await assert.rejects(usage.readUsage(api.request, source, core, () => false), /取消/);
    await assert.rejects(usage.readUsage(async () => ({ result: {} }), source, core), /无效/);
    const read = await usage.readUsage(async (path, options) => {
        if (path.endsWith('/resource/index') && options.params.config_id) return envelope([], 2);
        return api.request(path, options);
    }, source, core);
    assert.equal(read.issues.length, 4);
    assert.ok(read.entries.every((entry) => usage.unavailable(entry, source)));
});

test('replaces only selected configs, including both channels, and preserves status, weights and other bindings', async () => {
    const api = fixture();
    const { entries } = await usage.readUsage(api.request, source, core);
    const original = structuredClone([...api.rows]);
    const configs = structuredClone(api.configs);
    const selected = entries.filter((entry) => ['config-2', 'config-4'].includes(entry.config.id));
    const outcome = await usage.replaceBatch(api.request, selected, source, target, core, () => true);
    assert.equal(outcome.stopped, false);
    assert.ok(outcome.results.every((result) => result.status === 'success' && result.completed.length === 2));
    for (const [key, rows] of api.rows) {
        const before = original.find(([name]) => name === key)[1];
        if (key.startsWith('config-2/') || key.startsWith('config-4/')) {
            assert.deepEqual(rows.find((row) => row.resource_id === 'other-def'), before[1]);
            const added = rows.find((row) => row.resource_id === target.id);
            assert.equal(added.weight, before[0].weight);
            assert.ok(!rows.some((row) => row.resource_id === source.id));
        } else assert.deepEqual(rows, before);
    }
    assert.deepEqual(api.configs, configs);
    const preflightCalls = api.calls.slice(0, api.calls.findIndex(({ path }) => path.endsWith('/delete')));
    assert.ok(preflightCalls.some(({ path, params }) => path.endsWith('/add/index') && params.config_id === 'config-4'));
    assert.ok(api.mutations().every(({ path }) => /^\/sdk\/config\/resource2?\/(add|delete|update)$/.test(path)));
    assert.ok(api.mutations().filter(({ path }) => path.endsWith('/add')).every(({ data }) => data.resource_id[0] === target.id));
});

test('any preflight failure prevents all writes, even when an earlier config passed', async () => {
    const api = fixture({ noCandidate: 'config-2' });
    const { entries } = await usage.readUsage(api.request, source, core);
    const selected = ['config-1', 'config-2'].map((id) => entries.find((entry) => entry.config.id === id));
    const outcome = await usage.replaceBatch(api.request, selected, source, target, core, () => true);
    assert.equal(outcome.stopped, true);
    assert.equal(outcome.started, false);
    assert.deepEqual(outcome.results.map((row) => row.status), ['pending', 'failed']);
    assert.deepEqual(api.mutations(), []);
});

test('stale extra info, suspended target, changed source bindings and changed App ownership prevent mutation', async () => {
    for (const change of [
        (api) => { api.definitions[1].remark = 'different'; },
        (api) => { api.definitions[1].status = 'suspend'; },
        (api) => { api.rows.get('config-1/resource')[0].weight = 40; },
        (api) => { api.configs[0].supply_app_id = 'foreign'; },
        (api) => { api.configs[0].status = 'suspend'; }
    ]) {
        const api = fixture();
        const { entries } = await usage.readUsage(api.request, source, core);
        const targetSnapshot = { ...target };
        change(api);
        const outcome = await usage.replaceBatch(api.request, [entries.find((entry) => entry.config.id === 'config-1')],
            source, targetSnapshot, core, () => true);
        assert.equal(outcome.stopped, true);
        assert.deepEqual(api.mutations(), []);
    }
});

test('a partial second-channel failure stops the batch, retains completed IDs and reads back without retry', async () => {
    const api = fixture({ failAdd: (configId, channel) => configId === 'config-2' && channel === 'resource2' });
    const { entries } = await usage.readUsage(api.request, source, core);
    const selected = ['config-1', 'config-2', 'config-3'].map((id) => entries.find((entry) => entry.config.id === id));
    const outcome = await usage.replaceBatch(api.request, selected, source, target, core, () => true);
    assert.deepEqual(outcome.results.map((row) => row.status), ['success', 'partial', 'pending']);
    assert.equal(outcome.results[1].completed.length, 1);
    assert.match(outcome.results[1].message, /新增目标辅料阶段/);
    assert.match(outcome.results[1].message, /旧绑定已不在，目标未绑定.*未自动重试/);
    assert.equal(api.calls.filter(({ path, data }) => path === '/sdk/config/resource2/add' && data.config_id === 'config-2').length, 1);
    assert.ok(!api.mutations().some(({ data }) => data.config_id === 'config-3' || data.id?.startsWith('config-3')));
});

test('a failed weight restoration reports the new binding ID and actual weight without retrying', async () => {
    const api = fixture({ before: (path) => { if (path.endsWith('/update')) throw new Error('weight failed'); } });
    const { entries } = await usage.readUsage(api.request, source, core);
    const outcome = await usage.replaceBatch(api.request, [entries.find((entry) => entry.config.id === 'config-1')],
        source, target, core, () => true);
    assert.equal(outcome.results[0].status, 'partial');
    assert.match(outcome.results[0].message, /恢复原权重阶段.*目标已绑定（ID new-1，权重 100）/);
    assert.equal(api.calls.filter(({ path }) => path.endsWith('/update')).length, 1);
    assert.equal(api.calls.filter(({ path }) => path.endsWith('/delete')).length, 1);
});

test('navigation or disabling prevents the next delete while an in-progress binding finishes', async () => {
    let enabled = true;
    const api = fixture({ before: (path) => { if (path === '/sdk/config/resource/add') enabled = false; } });
    const { entries } = await usage.readUsage(api.request, source, core);
    const selected = ['config-1', 'config-2'].map((id) => entries.find((entry) => entry.config.id === id));
    const outcome = await usage.replaceBatch(api.request, selected, source, target, core, () => enabled);
    assert.deepEqual(outcome.results.map((row) => row.status), ['partial', 'pending']);
    assert.equal(api.rows.get('config-1/resource').find((row) => row.resource_id === target.id).weight, 37);
    assert.equal(api.rows.get('config-1/resource2')[0].resource_id, source.id);
    assert.equal(api.calls.filter(({ path }) => path.endsWith('/delete')).length, 1);
});

test('moving needs one 辅料 reference and refuses a channel that already binds another resource of the key', async () => {
    const api = fixture({ setup: (state) => {
        moveSetup(state);
        state.rows.get('config-2/resource').push(bindingOf('config-2', 'resource', state.definitions[2]));
        dropSource(state.rows, 'config-4/resource2');
        state.rows.get('config-4/resource2').push(bindingOf('config-4', 'resource2', target));
    } });
    const { entries } = await usage.readUsage(api.request, source, core);
    const entry = (configId) => entries.find((row) => row.config.id === configId);
    const reason = (configId, mode) => usage.unavailable(entry(configId), source, mode);
    assert.equal(reason('config-1', 'move'), '');
    assert.match(reason('config-2', 'move'), /辅料中还有同标识的其他资源/);
    assert.match(reason('config-3', 'move'), /辅料中未引用当前资源/);
    assert.match(reason('config-4', 'move'), /辅料2 已有同标识的其他资源/);
    assert.deepEqual(entry('config-4').sameKey.resource2.map((row) => row.resource_id), [target.id]);
    // The existing replacement keeps its own rules.
    assert.ok(['config-1', 'config-2', 'config-3', 'config-4'].every((configId) => reason(configId, 'replace') === ''));
    assert.equal(usage.unavailable(entry('config-1'), source), '');
    assert.deepEqual(api.mutations(), []);
});

test('moving adds the current resource to 辅料2 with the 辅料 weight, then swaps 辅料 to the placeholder', async () => {
    const api = fixture({ setup: moveSetup });
    const { entries } = await usage.readUsage(api.request, source, core);
    const original = new Map(structuredClone([...api.rows]));
    const selected = ['config-1', 'config-2'].map((id) => entries.find((entry) => entry.config.id === id));
    const outcome = await usage.replaceBatch(api.request, selected, source, target, core, () => true, undefined, 'move');
    assert.equal(outcome.stopped, false);
    assert.deepEqual(outcome.results.map((row) => [row.status, row.completed.map((ref) => `${ref.action} ${ref.channel} ${ref.weight}`)]), [
        ['success', ['add resource2 37', 'replace resource 37']],
        ['success', ['replace resource 37']]
    ]);
    assert.match(outcome.results[0].message, /原文件已移到辅料2/);
    assert.match(outcome.results[1].message, /辅料2 原已引用当前资源，未改动/);
    const bound = (key) => api.rows.get(key).map((row) => [row.resource_id, row.weight]);
    assert.deepEqual(bound('config-1/resource'), [['other-def', 11], [target.id, 37]]);
    assert.deepEqual(bound('config-1/resource2'), [['other-def', 11], [source.id, 37]]);
    assert.deepEqual(bound('config-2/resource'), [['other-def', 11], [target.id, 37]]);
    for (const key of ['config-2/resource2', 'config-3/resource', 'config-3/resource2', 'config-4/resource', 'config-4/resource2']) {
        assert.deepEqual(api.rows.get(key), original.get(key), key);
    }
    // 辅料2 receives the current resource before 辅料 loses it; config-2 never writes 辅料2.
    assert.deepEqual(api.mutations().map(({ path, data }) => `${data.config_id || data.id} ${path.slice('/sdk/config/'.length)}`), [
        'config-1 resource2/add', 'new-1 resource2/update',
        'config-1-resource-old resource/delete', 'config-1 resource/add', 'new-2 resource/update',
        'config-2-resource-old resource/delete', 'config-2 resource/add', 'new-3 resource/update'
    ]);
    const preflight = api.calls.slice(0, api.calls.findIndex(({ path, data }) => data && !path.endsWith('/duplication')));
    assert.ok(preflight.some(({ path, data }) => path === '/sdk/config/resource2/add/duplication' && data.config_id === 'config-1'));
    assert.ok(preflight.some(({ path, params }) => path === '/sdk/config/resource/add/index' && params.config_id === 'config-2'));
});

test('a 辅料2 candidate or duplicate problem in any config stops the move before the first write', async () => {
    const setup = (state) => {
        moveSetup(state);
        dropSource(state.rows, 'config-4/resource2');
    };
    for (const [options, statuses] of [
        [{ hideCandidate: (configId, channel, row) => configId === 'config-4' && channel === 'resource2' && row.id === source.id },
            ['pending', 'failed']],
        [{ duplicate: true }, ['failed', 'pending']]
    ]) {
        const api = fixture({ ...options, setup });
        const { entries } = await usage.readUsage(api.request, source, core);
        const selected = ['config-1', 'config-4'].map((id) => entries.find((entry) => entry.config.id === id));
        const outcome = await usage.replaceBatch(api.request, selected, source, target, core, () => true, undefined, 'move');
        assert.equal(outcome.started, false);
        assert.deepEqual(outcome.results.map((row) => row.status), statuses);
        assert.match(outcome.results.find((row) => row.status === 'failed').message, /^辅料2：/);
        assert.deepEqual(api.mutations(), []);
    }
});

test('a failed 辅料2 add stops before 辅料 is touched', async () => {
    const api = fixture({ setup: moveSetup, failAdd: (configId, channel) => configId === 'config-1' && channel === 'resource2' });
    const { entries } = await usage.readUsage(api.request, source, core);
    const before = structuredClone(api.rows.get('config-1/resource'));
    const outcome = await usage.replaceBatch(api.request, [entries.find((entry) => entry.config.id === 'config-1')],
        source, target, core, () => true, undefined, 'move');
    assert.equal(outcome.results[0].status, 'partial');
    assert.match(outcome.results[0].message, /^辅料2：添加资源阶段：添加未完整验证：network failure。资源未绑定.*未自动重试/);
    assert.deepEqual(api.rows.get('config-1/resource'), before);
    assert.ok(!api.calls.some(({ path }) => path.endsWith('/delete')));
});

test('a failed 辅料 swap after the move keeps the current resource in 辅料2 and stops the batch', async () => {
    const api = fixture({ setup: (state) => {
        moveSetup(state);
        dropSource(state.rows, 'config-4/resource2');
    }, failAdd: (configId, channel) => configId === 'config-1' && channel === 'resource' });
    const { entries } = await usage.readUsage(api.request, source, core);
    const selected = ['config-1', 'config-4'].map((id) => entries.find((entry) => entry.config.id === id));
    const outcome = await usage.replaceBatch(api.request, selected, source, target, core, () => true, undefined, 'move');
    assert.deepEqual(outcome.results.map((row) => row.status), ['partial', 'pending']);
    assert.deepEqual(outcome.results[0].completed.map((ref) => `${ref.action} ${ref.channel} ${ref.weight}`), ['add resource2 37']);
    assert.match(outcome.results[0].message, /^辅料：新增目标辅料阶段：.*旧绑定已不在，目标未绑定/);
    assert.deepEqual(api.rows.get('config-1/resource2').map((row) => [row.resource_id, row.weight]), [['other-def', 11], [source.id, 37]]);
    assert.ok(!api.mutations().some(({ data }) => data.config_id === 'config-4' || data.id?.startsWith('config-4')));
});

test('a move interrupted after the 辅料2 add can be finished by moving again, which then only swaps 辅料', async () => {
    let enabled = true;
    const api = fixture({ setup: moveSetup, before: (path) => { if (path === '/sdk/config/resource2/add') enabled = false; } });
    const first = await usage.readUsage(api.request, source, core);
    const outcome = await usage.replaceBatch(api.request, [first.entries.find((entry) => entry.config.id === 'config-1')],
        source, target, core, () => enabled, undefined, 'move');
    assert.equal(outcome.results[0].status, 'partial');
    assert.match(outcome.results[0].message, /^辅料：页面或功能开关已变化/);
    assert.deepEqual(api.rows.get('config-1/resource2').map((row) => [row.resource_id, row.weight]), [['other-def', 11], [source.id, 37]]);
    assert.ok(api.rows.get('config-1/resource').some((row) => row.resource_id === source.id));

    enabled = true;
    const again = (await usage.readUsage(api.request, source, core)).entries.find((entry) => entry.config.id === 'config-1');
    assert.equal(usage.unavailable(again, source, 'move'), '');
    const finish = await usage.replaceBatch(api.request, [again], source, target, core, () => enabled, undefined, 'move');
    assert.deepEqual(finish.results[0].completed.map((ref) => `${ref.action} ${ref.channel}`), ['replace resource']);
    assert.deepEqual(api.rows.get('config-1/resource').map((row) => [row.resource_id, row.weight]), [['other-def', 11], [target.id, 37]]);
    assert.equal(api.calls.filter(({ path }) => path === '/sdk/config/resource2/add').length, 1);
});

test('resource entry is appended without losing native distribution actions and is restored on disable', () => {
    const native = () => ['应用分布'];
    const column = { property: 'xbc_id', width: '150', slots: { default: native } };
    const columns = [column, ...['resource', 'remark', 'resource_ver'].map((property) => ({ property }))];
    const vm = { isActive: true, handleOpenLinkApplyDrawer() {} };
    const element = { getClientRects: () => [1] };
    element.__vue__ = { $parent: vm, getTableColumn: () => ({ fullColumn: columns }), refreshColumn() {} };
    const win = { location: { hash: '#/sdk/config/resources' }, document: { querySelectorAll: () => [element] }, console };
    let enabled = true;
    let sync;
    usage.boot(win, { isEnabled: () => enabled, watch: (callback) => { sync = callback; } }, core);
    const h = (tag, props, children) => ({ tag, props, children });
    sync();
    sync();
    assert.equal(column.width, 250);
    assert.deepEqual(column.slots.default({ row: {} }, h), ['应用分布']);
    const actions = column.slots.default({ row: source }, h);
    assert.equal(actions.length, 2);
    assert.equal(actions[0], '应用分布');
    assert.deepEqual(actions[1].children, ['引用配置']);
    enabled = false;
    sync();
    assert.equal(column.slots.default, native);
    assert.equal(column.width, '150');
});

function dialogHarness(request, options = {}) {
    class Element {
        constructor(tag, value = '') {
            this.tag = tag;
            this.value = value;
            this.children = [];
            this.style = {};
            this.dataset = {};
            this.listeners = {};
        }
        set textContent(value) { this.value = value; this.children = []; }
        get textContent() { return this.value + this.children.map((child) => child.textContent).join(''); }
        append(...nodes) { nodes.forEach((node) => { node.parent = this; this.children.push(node); }); }
        replaceChildren(...nodes) { this.children = []; this.value = ''; this.append(...nodes); }
        setAttribute(name, value) { this[name] = value; }
        addEventListener(name, callback) { this.listeners[name] = callback; }
        showModal() { this.open = true; }
        close() { this.open = false; this.listeners.close?.(); }
        remove() { if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this); }
        all() { return this.children.flatMap((child) => [child, ...child.all()]); }
        querySelectorAll() { return this.all().filter((child) => child.tag === 'input' && child.dataset.choice); }
    }
    const body = new Element('body');
    const column = { property: 'xbc_id', width: 150, slots: { default: () => [] } };
    const vm = { isActive: true, handleOpenLinkApplyDrawer() {} };
    const table = { $parent: vm, refreshColumn() {},
        getTableColumn: () => ({ fullColumn: [column, ...['resource', 'remark', 'resource_ver'].map((property) => ({ property }))] }) };
    const win = { console, location: { hash: '#/sdk/config/resources' }, document: {
        body, querySelectorAll: () => [{ __vue__: table, getClientRects: () => [1] }],
        createElement: (tag) => new Element(tag), createTextNode: (text) => new Element('#text', text)
    } };
    let sync;
    const services = [];
    usage.boot(win, { isEnabled: () => true, isFeatureEnabled: () => options.enabled?.() ?? false,
        watch: (callback) => { sync = callback; } }, { ...core, createRequest: (_win, service = 'sdk') => {
        services.push(service);
        return request;
    } }, options.dau);
    sync();
    const h = (tag, props, children) => ({ tag, props, children });
    column.slots.default({ row: source }, h)[0].props.on.click({ stopPropagation() {} });
    const panel = body.children[0];
    const find = (predicate) => panel.all().find(predicate);
    return { win, panel, sync, find, services, button: (text) => find((el) => el.tag === 'button' && el.textContent.startsWith(text)) };
}

test('dialog locks duplicate submissions and close attempts, then retains partial results after navigation', async () => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let deleting;
    const enteredDelete = new Promise((resolve) => { deleting = resolve; });
    const api = fixture({ before: async (path) => {
        if (path.endsWith('/delete')) { deleting(); await held; }
    } });
    const ui = dialogHarness(api.request);
    await new Promise(setImmediate);
    const submit = ui.button('一键替换');
    assert.equal(submit.disabled, true);
    const config = ui.find((el) => el.dataset.choice === 'config');
    config.checked = true;
    config.onchange();
    assert.equal(submit.disabled, true);
    ui.find((el) => el.dataset.choice === 'target' && el.dataset.unavailable === 'false').onchange();
    assert.equal(submit.disabled, false);
    const execution = submit.onclick();
    await enteredDelete;
    assert.equal(submit.disabled, true);
    assert.equal(ui.button('关闭').disabled, true);
    assert.ok(ui.panel.querySelectorAll().every((input) => input.disabled));
    await submit.onclick();
    ui.button('关闭').onclick();
    let prevented = false;
    ui.panel.listeners.cancel({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(ui.panel.open, true);
    ui.win.location.hash = '#/sdk/config/overview';
    ui.sync();
    release();
    await execution;
    assert.equal(api.calls.filter(({ path }) => path.endsWith('/delete')).length, 1);
    assert.equal(ui.panel.open, true);
    assert.match(ui.panel.textContent, /部分完成/);
    assert.match(ui.panel.textContent, /页面或功能开关已变化/);
    assert.equal(ui.button('关闭').disabled, false);
    ui.button('关闭').onclick();
    assert.equal(ui.panel.open, false);
});

test('dialog keeps IDs out of visible text and drops a target hidden by the filters', async () => {
    const ui = dialogHarness(fixture().request);
    await new Promise(setImmediate);
    assert.doesNotMatch(ui.panel.textContent, /def-(old|new)|app-\d|config-\d/);
    const config = ui.find((el) => el.dataset.choice === 'config' && el.dataset.unavailable === 'false');
    config.checked = true;
    config.onchange();
    const target = () => ui.find((el) => el.dataset.choice === 'target');
    target().onchange();
    const submit = ui.button('一键替换');
    assert.equal(submit.disabled, false);
    const filter = ui.find((el) => el.placeholder === '筛选动态版本');
    filter.value = 'missing';
    filter.oninput();
    assert.equal(target(), undefined);
    assert.equal(submit.disabled, true);
    assert.match(ui.panel.textContent, /没有符合筛选条件的资源/);
    filter.value = '';
    filter.oninput();
    assert.equal(target().checked, false);
    assert.equal(submit.disabled, true);
});

test('DAU defaults off, toggles live and never changes selection or accepts stale report results', async () => {
    let enabled = false;
    const reads = [];
    const dau = {
        yesterday: () => '2026-11-30',
        readDailyActives: async (_request, _apps, _date, _core, canRead, onResult) => { reads.push({ canRead, onResult }); }
    };
    const ui = dialogHarness(fixture().request, { enabled: () => enabled, dau });
    await new Promise(setImmediate);
    const refs = () => ui.find((el) => el['aria-label'] === '引用配置列表').textContent;
    assert.doesNotMatch(refs(), /昨日包日活/);
    assert.deepEqual(ui.services, ['sdk']);
    assert.equal(reads.length, 0);
    const config = ui.find((el) => el.dataset.choice === 'config');
    const label = config['aria-label'];
    config.checked = true;
    config.onchange();
    enabled = true;
    ui.sync();
    assert.match(refs(), /昨日包日活/);
    assert.deepEqual(ui.services, ['sdk', 'cms']);
    assert.equal(reads.length, 1);
    reads[0].onResult('app-1', { date: '2026-11-30', status: 'ok', value: 8125 });
    assert.equal(ui.panel.all().filter((el) => el.className === 'dlg-dau' && el.textContent === '8,125').length, 2);
    assert.equal(ui.find((el) => el['aria-label'] === label).checked, true);
    enabled = false;
    ui.sync();
    assert.equal(reads[0].canRead(), false);
    assert.doesNotMatch(refs(), /昨日包日活|8,125/);
    enabled = true;
    ui.sync();
    assert.equal(reads.length, 2);
    reads[0].onResult('app-1', { status: 'ok', value: 99999 });
    assert.doesNotMatch(refs(), /99,999/);
    reads[1].onResult('app-1', { status: 'error', message: 'report unavailable' });
    assert.match(ui.panel.textContent, /读取失败/);
    assert.equal(ui.find((el) => el['aria-label'] === label).disabled, false);
    assert.equal(ui.find((el) => el['aria-label'] === label).checked, true);
    assert.match(ui.find((el) => el.className === 'dlg-dau dlg-dau-error').title, /2026-11-30.*report unavailable/);
    ui.button('关闭').onclick();
    assert.equal(reads[1].canRead(), false);
});

test('dialog switches to the placeholder move, keeps only configs it can process and reports both channels', async () => {
    const api = fixture({ setup: moveSetup });
    const ui = dialogHarness(api.request);
    await new Promise(setImmediate);
    const mode = (label) => ui.find((el) => el.className === 'dlg-mode' && el.textContent === label).children[0];
    const boxes = () => ui.panel.all().filter((el) => el.dataset.choice === 'config');
    const move = mode('辅料替换为占位，原文件移到辅料2');
    assert.equal(mode('替换为所选资源').checked, true);
    assert.equal(move.disabled, false);
    const selectAll = ui.find((el) => el['aria-label'] === '全选可替换配置');
    selectAll.checked = true;
    selectAll.onchange();
    assert.equal(ui.button('一键替换').textContent, '一键替换（4 个配置）');

    move.checked = true;
    move.onchange();
    // Rows are ordered config-1, config-3 (both App 1), config-2, config-4; config-3 has no 辅料 reference.
    assert.deepEqual(boxes().map((box) => [box.checked, box.dataset.unavailable]),
        [[true, 'false'], [false, 'true'], [true, 'false'], [true, 'false']]);
    assert.match(ui.panel.textContent, /辅料中未引用当前资源/);
    assert.equal(ui.panel.all().filter((el) => el.className === 'dlg-hint').length, 2);
    assert.match(ui.panel.textContent, /选择占位文件/);
    const submit = ui.button('替换为占位并移到辅料2');
    assert.equal(submit.textContent, '替换为占位并移到辅料2（3 个配置）');
    assert.equal(submit.disabled, true);
    ui.find((el) => el.dataset.choice === 'target' && el['aria-label'].includes('01')).onchange();
    assert.equal(submit.disabled, false);

    await submit.onclick();
    assert.match(ui.panel.textContent, /本次占位替换结果/);
    assert.match(ui.panel.textContent, /辅料2：新增 new-1，权重 37/);
    assert.match(ui.panel.textContent, /所选配置已替换为占位，原文件已移到辅料2。/);
    assert.equal(move.disabled, true);
    assert.equal(mode('替换为所选资源').disabled, true);
    assert.deepEqual(api.rows.get('config-1/resource2').map((row) => [row.resource_id, row.weight]), [['other-def', 11], [source.id, 37]]);
    assert.ok(['config-1', 'config-2', 'config-4'].every((configId) =>
        api.rows.get(configId + '/resource').some((row) => row.resource_id === target.id)));
    assert.ok(api.rows.get('config-3/resource2').some((row) => row.resource_id === source.id));
});

test('dialog keeps the move option unavailable when no config references the resource in 辅料', async () => {
    const api = fixture({ setup: ({ rows }) => ['config-1', 'config-2', 'config-3', 'config-4'].forEach((configId) =>
        dropSource(rows, configId + '/resource')) });
    const ui = dialogHarness(api.request);
    await new Promise(setImmediate);
    const option = ui.find((el) => el.className === 'dlg-mode' && el.textContent.startsWith('辅料替换为占位'));
    assert.equal(option.children[0].disabled, true);
    assert.match(option.title, /没有在辅料中引用/);
    assert.ok(ui.panel.all().filter((el) => el.dataset.choice === 'config').every((box) => box.dataset.unavailable === 'false'));
});
