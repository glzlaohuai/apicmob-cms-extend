'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const batch = require('./src/features/sdk-integration-batch');

const apps = [
    { supplyId: 's1', id: 'a1', name: '应用一' },
    { supplyId: 's2', id: 'a2', name: '应用二' }
];
const placement = (key, app = apps[0], type = 'banner') => ({
    id: key, supply_id: app.supplyId, supply_name: app.supplyId, supply_app_name: app.name, supply_app_id: app.id,
    supply_placement_id: 'p' + key, supply_placement_name: '首页', supply_placement_placement_id: '9999999999999999999',
    supply_placement_type: type
});
const channel = (parent, key, extra) => ({
    id: key, integration_id: parent, cohort_id: '', module_config_id: '', module_config_json: {}, ...extra
});
const template = [
    { type: 'object', export: 'limit', name: '控量', children: [
        { type: 'switch', name: '开关', export: 'enabled', mandatory: 1, preset: '0', field_value: '' },
        { type: 'number', name: '周期', export: 'period', min: 1, max: 90, preset: '30', mandatory: 1, field_value: '' },
        { type: 'select', name: '来源', export: 'source', preset: 'a,b,c', field_value: '' }
    ] },
    { type: 'string', name: '标题', export: 'title', preset: 'demo', field_value: '' }
];
const page = list => ({ result: { list }, count: list.length });
const scan = request => batch.scan(request, [apps[0]], ['banner'], () => {}, () => false);

test('scan limits concurrency, follows all pages and retains the empty channel of a partially configured position', async () => {
    const rows = [...Array.from({ length: 100 }, (_, i) => placement('i' + i)), placement('last'), placement('foreign', apps[1]), placement('wrong', apps[0], 'native')];
    const calls = [];
    let pending = 0;
    let peak = 0;
    const { rows: targets, failures, excluded } = await scan(async (service, path, { params }) => {
        assert.equal(service, 'sdk');
        if (path === '/sdk/integration/index') {
            assert.deepEqual(params, { page: calls.length + 1, size: 100, supply_id: 's1', supply_app_id: 'a1', placement_type: 'banner' });
            calls.push(params.page);
            return { count: rows.length, result: { list: rows.slice((params.page - 1) * 100, params.page * 100) } };
        }
        assert.equal(path, '/sdk/integration/detail/list');
        peak = Math.max(++pending, peak);
        await new Promise(resolve => setImmediate(resolve));
        pending--;
        const { id } = params;
        if (id === 'i2') throw new Error('读取失败');
        if (id === 'i3') return { result: [channel('wrong', 'orphan')] };
        const channels = [channel(id, 'default' + id, { module_config_id: 'exists' })];
        if (id === 'last') channels.push(channel(id, 'direct', { cohort_id: 'cohort', cohort_name: '定向' }));
        return { result: channels };
    });
    assert.deepEqual(calls, [1, 2]);
    assert.equal(peak, 4);
    assert.equal(failures.length, 2);
    assert.equal(excluded, 99);
    assert.deepEqual(targets.map(row => [row.integrationId, row.channelId, row.channel, row.checked]), [['last', 'direct', '定向', false]]);
});

test('missing, occupied and inconsistent references are never considered empty', () => {
    assert.ok(batch.emptyChannel(channel('a', '1')));
    for (const extra of [{ module_config_id: null }, { module_config_id: undefined }, { module_config_id: 'existing' },
        { module_config_template_id: 'template' }, { module_config_name: 'config' }, { module_config_json: { enabled: 0 } }]) {
        assert.equal(batch.emptyChannel(channel('a', '1', extra)), false);
    }
});

test('an incomplete integration list or an expired login cannot produce a selectable result', async () => {
    await assert.rejects(scan(async () => ({ result: { list: [] }, count: 2 })), /完整/);
    await assert.rejects(scan(async (service, path) => {
        if (path.endsWith('/index')) return page([placement('i')]);
        throw Object.assign(new Error('401'), { auth: true });
    }), /401/);
});

test('nested edits use typed values, set optional parents and keep untouched defaults and explicit empty values', async () => {
    const nodes = structuredClone(template);
    nodes[0].optional = 1;
    nodes[0].optional_value = 1;
    const { choices } = await batch.readTemplate(async () => page(nodes), 'template');
    assert.deepEqual(choices.map(field => field.ui), ['0', 30, ['a'], 'demo']);
    const [flag, period, source, title] = choices;
    assert.throws(() => batch.serialized([{ ...period, ui: 91 }]), /90/);
    assert.throws(() => batch.serialized([{ ...period, ui: undefined }]), /必填/);
    assert.equal(batch.serialized([{ ...source, ui: ['a', 'b'] }])[0].value, 'a,b');
    const edits = batch.serialized([{ ...flag, ui: '1' }, { ...title, ui: '' }]);
    const saved = batch.prepare(nodes, edits);
    assert.equal(saved[0].optional_value, 0);
    assert.deepEqual(saved[0].children.map(item => item.field_value), ['1', '30', 'a']);
    assert.equal(saved[1].field_value, '');
    assert.equal(nodes[0].optional_value, 1);
    assert.equal(nodes[0].children[0].field_value, '');
    assert.throws(() => batch.prepare([{ ...nodes[1], mandatory: 1, preset: '' }], []), /标题/);
    assert.throws(() => batch.prepare([nodes[1]], edits), /limit\/enabled/);
    await assert.rejects(batch.readTemplate(async () => page([...nodes, nodes[1]]), 'template'), /重复/);
});

test('a selected list field uses the native row template, leaving unselected empty lists empty', () => {
    const nodes = [{ type: 'object_array', export: 'rules', template_object_array: template, children_object_array: [] }];
    assert.deepEqual(batch.prepare(nodes, [])[0].children_object_array, []);
    const [list] = batch.prepare(nodes, [{ path: ['rules', 'title'], type: 'string', value: 'value' }]);
    assert.equal(list.children_object_array[0][1].field_value, 'value');
    assert.equal(list.children_object_array[0][0].children[1].field_value, '30');
    assert.equal('template_object_array' in list, false);
});

function harness() {
    const state = {
        posts: [], modules: new Map(), refreshed: 0, template: structuredClone(template),
        positions: [placement('i1'), placement('i2', apps[1], 'splash')],
        channels: [channel('i1', 'c1'), channel('i1', 'c2', { cohort_id: 'c', cohort_name: '定向' }),
            channel('i2', 'c3'), channel('i2', 'c4', { module_config_id: 'already' })]
    };
    state.request = async (service, path, { params, data } = {}) => {
        assert.equal(service, path.startsWith('/sdk/') ? 'sdk' : 'cms');
        if (data) state.posts.push([path, data]);
        switch (path) {
        case '/sdk/supply/all': return page(apps.map(app => ({ id: app.supplyId, name: app.supplyId })));
        case '/sdk/supply/app/all': return page(apps.map(app => ({ ...app, supply_id: app.supplyId })));
        case '/system/config_template/all': return page([{ id: 't1', name: '模板' }]);
        case '/system/config_template/module/index': return page(structuredClone(state.template));
        case '/sdk/integration/index':
            return page(state.positions.filter(row => row.supply_app_id === params.supply_app_id));
        case '/sdk/integration/detail':
            return { result: state.positions.find(row => row.id === params.id) };
        case '/sdk/integration/detail/list':
            return { result: structuredClone(state.channels.filter(row => row.integration_id === params.id)) };
        case '/sdk/integration/channel/module_config/delete': {
            const item = state.channels.find(row => row.id === data.id);
            assert.ok(item.module_config_id);
            Object.assign(item, { module_config_id: '', module_config_name: '', module_config_template_id: '',
                module_config_template_name: '', module_config_json: {} });
            return {};
        }
        case '/sdk/integration/channel/module_config/add': {
            const item = state.channels.find(row => row.id === data.id);
            assert.equal(item.module_config_id, '');
            if (state.addError) throw state.addError;
            item.module_config_id = 'm' + data.id;
            item.module_config_template_id = data.module_config_template_id;
            state.modules.set(item.module_config_id, { id: item.module_config_id, name: data.name,
                module_config_template_id: data.module_config_template_id, field_list: structuredClone(state.template),
                ...state.newModule });
            return {};
        }
        case '/system/module_config/detail': return { result: structuredClone(state.modules.get(params.id)) };
        case '/system/module_config/update':
            if (!state.ignoreSave) state.modules.get(data.id).field_list = structuredClone(data.field_list);
            return {};
        default: throw new Error('unexpected path ' + path);
        }
    };
    const options = batch.createDialog({ request: (...args) => state.request(...args), typeRows: [{ type: 'banner' }, { type: 'splash' }],
        refresh: () => state.refreshed++, active: () => true });
    const vm = Object.assign(options.data(), options.methods);
    for (const [key, fn] of Object.entries(options.computed)) Object.defineProperty(vm, key, { get: fn });
    return { state, vm };
}

async function loaded() {
    const { state, vm } = harness();
    await vm.initialize();
    vm.changeSupplies(['s1', 's2']);
    vm.appIds = ['a1', 'a2'];
    vm.types = ['banner', 'splash'];
    await vm.changeTemplate('t1');
    return { state, vm };
}

function configure(state, index, templateId = 'old') {
    const item = state.channels[index];
    const module = { id: 'old-' + item.id, name: '原模组', module_config_template_id: templateId,
        encrypted: 0, field_list: batch.prepare(state.template, [{ path: ['title'], type: 'string', value: '原值' }]) };
    state.modules.set(module.id, module);
    Object.assign(item, { module_config_id: module.id, module_config_name: module.name,
        module_config_template_id: templateId, module_config_template_name: '原模板', module_config_json: { title: '原值' } });
    return module;
}

test('overwrite is opt-in and only replaces selected, identified channel modules alongside new ones', async () => {
    const { state, vm } = await loaded();
    const old = configure(state, 0);
    configure(state, 3, 't1');
    state.channels.push(channel('i1', 'ambiguous', { module_config_name: '缺少 ID' }),
        channel('i1', 'missing', { module_config_id: null }),
        channel('i1', 'invalid', { module_config_id: '0' }));
    assert.equal(vm.overwrite, false);
    await vm.search();
    assert.deepEqual(vm.rows.map(row => row.channelId), ['c2', 'c3']);
    vm.back();
    vm.overwrite = true;
    vm.keys = ['limit/period'];
    await vm.search();
    assert.equal(vm.excluded, 3);
    assert.deepEqual(vm.rows.map(row => row.channelId), ['c1', 'c2', 'c3', 'c4']);
    assert.equal(vm.selected.length, 0);
    vm.edit(vm.rows[0]);
    vm.draft[0].ui = 12;
    vm.endEdit(true);
    vm.rows[1].checked = true;
    vm.review();
    assert.equal(vm.overwriteCount, 1);
    assert.equal(vm.positionCount, 1);
    assert.equal(state.posts.length, 0);
    await vm.execute();
    assert.deepEqual(vm.jobs.map(job => job.status), ['成功', '成功']);
    assert.deepEqual(state.posts[0], ['/sdk/integration/channel/module_config/delete', { id: 'c1' }]);
    assert.deepEqual(state.posts.map(([, body]) => body.id), ['c1', 'c1', 'mc1', 'c2', 'mc2']);
    assert.equal(state.modules.get('mc1').field_list[0].children[1].field_value, '12');
    assert.equal(state.modules.get('mc1').field_list[1].field_value, 'demo');
    assert.equal(state.channels[3].module_config_id, 'old-c4');
    assert.deepEqual(vm.jobs[0].backup.module, old);
});

test('refreshing or executing an overwrite preview never transfers consent to a changed module', async () => {
    const { state, vm } = await loaded();
    configure(state, 0);
    configure(state, 3);
    vm.overwrite = true;
    await vm.search();
    vm.toggleAll(true);
    configure(state, 1);
    state.channels[3].module_config_json.title = '修改';
    await vm.search();
    assert.deepEqual(vm.selected.map(row => row.channelId), ['c1', 'c3']);
    vm.toggleAll(true);
    vm.review();
    state.channels[0].module_config_id = 'different';
    state.channels[1].module_config_json.title = '其他人改过';
    configure(state, 2);
    state.channels[3] = channel('i2', 'c4');
    await vm.execute();
    assert.deepEqual(vm.jobs.map(job => job.status), ['跳过', '跳过', '跳过', '跳过']);
    assert.equal(state.posts.length, 0);
});

test('encrypted or mismatched module details block removal, including when the template is unchanged', async () => {
    const { state, vm } = await loaded();
    configure(state, 0, 't1').encrypted = 1;
    configure(state, 1).module_config_template_id = 'different';
    vm.overwrite = true;
    await vm.search();
    vm.rows[0].checked = vm.rows[1].checked = true;
    vm.review();
    await vm.execute();
    assert.deepEqual(vm.jobs.map(job => job.status), ['失败', '失败']);
    assert.equal(state.posts.length, 0);
});

test('overwrite rechecks the channel after reading its backup and rejects an invalid replacement name before removal', async () => {
    const { state, vm } = await loaded();
    const original = configure(state, 0);
    configure(state, 3);
    state.positions[1].supply_placement_name = '长'.repeat(200);
    vm.overwrite = true;
    await vm.search();
    vm.rows[0].checked = vm.rows[3].checked = true;
    vm.review();
    const request = state.request;
    state.request = async (...args) => {
        const result = await request(...args);
        if (args[1] === '/system/module_config/detail' && result.result.id === original.id) {
            state.channels[0].module_config_id = 'other';
        }
        return result;
    };
    await vm.execute();
    assert.deepEqual(vm.jobs.map(job => job.status), ['跳过', '失败']);
    assert.match(vm.jobs[1].message, /名称/);
    assert.equal(vm.backups.length, 0);
    assert.equal(state.posts.length, 0);
});

test('overwrite verifies removal, stops on uncertainty and completes a started replacement before stopping', async () => {
    for (const reason of ['still-bound', 'add-error', 'stop']) {
        const { state, vm } = await loaded();
        const old = configure(state, 0, 't1');
        vm.overwrite = true;
        await vm.search();
        vm.toggleAll(true);
        vm.review();
        const request = state.request;
        state.request = async (...args) => {
            const result = await request(...args);
            if (args[1].endsWith('/delete')) {
                if (reason === 'still-bound') configure(state, 0);
                if (reason === 'add-error') state.addError = new Error('添加超时');
                if (reason === 'stop') vm.stopping = true;
            }
            return result;
        };
        await vm.execute();
        assert.deepEqual(vm.jobs[0].backup.module, old);
        assert.equal(vm.jobs[0].status, reason === 'stop' ? '成功' : '待核对');
        assert.equal(state.posts.length, { 'still-bound': 1, 'add-error': 2, stop: 3 }[reason]);
        assert.ok(vm.jobs.slice(1).every(job => job.status === '未执行'));
    }
});

test('cascading filters, select all, per-channel overrides, preview and exact creation/save bodies', async () => {
    const { state, vm } = await loaded();
    vm.changeSupplies(['s2']);
    assert.deepEqual(vm.appIds, ['a2']);
    vm.changeSupplies(['s1', 's2']);
    vm.appIds.push('a1');
    vm.keys = ['limit/period'];
    vm.fields[0].ui = 45;
    await vm.search();
    assert.deepEqual(vm.rows.map(row => row.channelId), ['c1', 'c2', 'c3']);
    vm.cohorts = ['default'];
    vm.toggleAll(true);
    assert.equal(vm.all, true);
    assert.equal(vm.selected.length, 2);
    vm.cohorts = [];
    assert.equal(vm.some, true);
    vm.query = '定向';
    vm.edit(vm.filtered[0]);
    vm.draft[0].ui = 100;
    vm.endEdit(true);
    assert.match(vm.error, /90/);
    assert.equal(vm.selected.length, 2);
    vm.draft[0].ui = 12;
    vm.endEdit(true);
    vm.review();
    assert.equal(vm.positionCount, 2);
    assert.equal(vm.jobs.length, 3);
    assert.equal(state.posts.length, 0);
    await Promise.all([vm.execute(), vm.execute()]);
    assert.deepEqual(vm.jobs.map(job => job.status), ['成功', '成功', '成功']);
    assert.equal(state.refreshed, 1);
    assert.equal(state.posts.length, 6);
    assert.deepEqual(state.posts[2], ['/sdk/integration/channel/module_config/add', {
        id: 'c2', integration_id: 'i1', module_config_template_id: 't1', name: '首页_9999999999999999999_定向'
    }]);
    assert.deepEqual(state.posts[3][0], '/system/module_config/update');
    assert.deepEqual(Object.keys(state.posts[3][1]).sort(), ['field_list', 'id', 'name']);
    assert.equal(state.posts[3][1].id, 'mc2');
    assert.deepEqual([...state.modules.values()].map(m => m.field_list[0].children.map(f => f.field_value)),
        [['0', '45', 'a'], ['0', '12', 'a'], ['0', '45', 'a']]);
});

test('changing template discards old fields and ignores out-of-order responses', async () => {
    const { state, vm } = await loaded();
    vm.keys = ['limit/enabled'];
    let resolve;
    const prev = state.request;
    state.request = () => new Promise(done => { resolve = done; });
    const outOfOrder = vm.changeTemplate('other');
    state.request = prev;
    await vm.changeTemplate('t1');
    resolve(page([template[1]]));
    await outOfOrder;
    assert.deepEqual(vm.keys, []);
    assert.equal(vm.choices.length, 4);
    assert.equal(vm.templateId, 't1');
});

test('executing a stale preview cannot overwrite a concurrently configured channel or a changed placement', async () => {
    const { state, vm } = await loaded();
    await vm.search();
    vm.toggleAll(true);
    vm.review();
    state.channels[0].module_config_id = 'new';
    state.positions[1].supply_app_id = 'wrong';
    await vm.execute();
    assert.deepEqual(vm.jobs.map(job => job.status), ['跳过', '成功', '失败']);
    assert.deepEqual(state.posts.map(([, body]) => body.id), ['c2', 'mc2']);
    assert.equal(state.modules.get('mc2').field_list[1].field_value, 'demo');
});

test('template drift aborts before creation, authentication failure stops subsequent writes without retry', async () => {
    for (const reason of ['drift', 'login']) {
        const { state, vm } = await loaded();
        await vm.search();
        vm.toggleAll(true);
        vm.review();
        if (reason === 'drift') state.template[1].preset = 'different';
        else state.addError = Object.assign(new Error('401'), { auth: true });
        await vm.execute();
        assert.match(vm.error, reason === 'drift' ? /模板已变化/ : /401/);
        assert.equal(state.posts.length, reason === 'drift' ? 0 : 1);
        assert.equal(vm.jobs[1].status, '未执行');
    }
});

test('a wrong new instance or a mismatched readback cannot be counted as success', async () => {
    for (const wrong of [true, false]) {
        const { state, vm } = await loaded();
        await vm.search();
        vm.rows[0].checked = true;
        vm.review();
        if (wrong) state.newModule = { name: 'other' };
        else state.ignoreSave = true;
        await vm.execute();
        assert.equal(vm.jobs[0].status, '待核对');
        assert.match(vm.jobs[0].message, /mc1/);
        assert.equal(state.posts.length, wrong ? 1 : 2);
    }
});

test('a fresh query keeps only still-empty selections and a new field selection resets old overrides', async () => {
    const { state, vm } = await loaded();
    vm.keys = ['title'];
    await vm.search();
    vm.toggleAll(true);
    vm.edit(vm.rows[1]);
    vm.draft[0].ui = 'row value';
    vm.endEdit(true);
    state.channels[0].module_config_id = 'now-set';
    await vm.search();
    assert.deepEqual(vm.selected.map(row => row.channelId), ['c2', 'c3']);
    assert.equal(vm.rows[0].custom[0].ui, 'row value');
    vm.back();
    vm.keys = [];
    await vm.search();
    assert.equal(vm.selected.length, 0);
    assert.equal(vm.rows[0].custom, null);
});

test('stopping after create completes the current save, and an uncertain save stops the remaining batch', async () => {
    for (const stop of [true, false]) {
        const { state, vm } = await loaded();
        await vm.search();
        vm.toggleAll(true);
        vm.review();
        const request = state.request;
        state.request = (...args) => {
            if (args[1].endsWith('/add') && stop) vm.stopping = true;
            return request(...args);
        };
        state.ignoreSave = !stop;
        await vm.execute();
        assert.deepEqual(vm.jobs.map(row => row.status), [stop ? '成功' : '待核对', '未执行', '未执行']);
        assert.equal(state.posts.length, 2);
        if (!stop) assert.match(vm.error, /停止/);
    }
});

test('button is scoped to the integration overview, can be disabled and survives toolbar remounts', () => {
    const buttons = [];
    const form = { querySelector: () => null, insertBefore(el) { buttons.push(el); el.isConnected = true; } };
    const page = { $options: { name: 'sdk-integration-overview' }, $refs: { integrationForm: { $el: form } } };
    const win = { location: { hash: '#/sdk/integration/overview' }, Vue: {}, addEventListener() {},
        document: { body: {}, head: { appendChild(el) { el.isConnected = true; } },
            getElementById: () => ({ __vue__: page }),
            createElement: () => ({ remove() { this.isConnected = false; }, addEventListener() {} }) } };
    let tick;
    let enabled = true;
    batch.boot(win, { isEnabled: () => enabled, watch(fn) { tick = fn; } });
    tick();
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].textContent, '批量设置模组');
    buttons[0].remove();
    tick();
    assert.equal(buttons.length, 2);
    enabled = false;
    tick();
    assert.equal(buttons[1].isConnected, false);
    enabled = true;
    win.location.hash = '#/sdk/integration/overview/details?id=1';
    tick();
    assert.equal(buttons.length, 2);
    win.location.hash = '#/sdk/integration/overview?x';
    tick();
    assert.equal(buttons.length, 3);
});
