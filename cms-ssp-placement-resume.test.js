'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('./src/features/ssp-placement-bulk-upload');

const input = ['Home', 'banner', 'cpm', 2.5, '', '', ''];
const options = { appName: 'App', prefix: 'Custom' };

function parse(values = input, opts = options) {
    const headers = values.length === 8 ? [...core.HEADERS, '位置ID'] : core.HEADERS;
    return core.resolveTypeIds(core.normalizeRows([headers, values], opts), [{ name: 'banner', id: 'type' }])[0];
}

function fixture(values = input) {
    const row = parse(values);
    const store = new Map();
    const win = { crypto: globalThis.crypto, localStorage: {
        getItem: key => store.get(key), setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key)
    } };
    const scope = { appId: 'app', publisherId: 'pub' };
    const existing = { ...core.buildPlacementPayload(row, scope), id: 'internal', placement_id: '00123456789012345678',
        status: 'suspend', unit: 0 };
    const rule = { ...core.buildSettlementPayload(row, existing.id), id: 'rule', valid_to: 0, valid_from: '0' };
    const calls = [];
    const list = [existing];
    const context = {
        ...scope, progress: core.uploadProgress(win, 'pub', 'app'),
        findExistingPlacements: async () => list,
        readSettlements: async id => {
            assert.equal(id, existing.id);
            return existing.settlement;
        },
        api: {
            addPlacement: async () => { calls.push('add'); list.push(existing); return { result: { id: existing.id } }; },
            setSettlementMode: async body => { calls.push('mode'); existing.unit = body.unit; },
            addSettlement: async body => { calls.push('settlement'); existing.settlement.push({ ...body, id: 'rule' }); },
            activatePlacement: async body => { calls.push('activation'); existing.status = body.status; },
            syncPlacement: async () => calls.push('sync')
        }
    };
    function preview(valuesOverride = values) {
        context.progress = core.uploadProgress(win, 'pub', 'app');
        return core.classifyRows([parse(valuesOverride)], list, context)[0];
    }
    return { existing, rule, calls, win, context, list, preview };
}

test('all four naming switches match from either current selection, including app and custom prefixes', () => {
    const { existing, context } = fixture();
    for (const includeType of [true, false]) {
        for (const includePrefix of [true, false]) {
            for (const prefix of ['', 'Custom']) {
                existing.name = parse(input, { ...options, prefix, includeType, includePrefix }).name;
                const row = parse(input, { ...options, includeType: !includeType, includePrefix: !includePrefix });
                core.classifyRows([row], [existing], context);
                assert.equal(row.status, 'resume');
                assert.equal(row.name, existing.name);
                assert.equal(row.publicPlacementId, existing.placement_id);
                assert.equal(row.selected, false);
            }
        }
    }
});

test('multiple matching naming variants are ambiguous, unrelated suffixes and foreign apps never match', async () => {
    const f = fixture();
    f.list.push({ ...f.existing, id: 'other', placement_id: 'new-id', name: 'Home-banner-2.5' });
    const row = f.preview();
    assert.equal(row.status, 'conflict');
    assert.match(row.reason, /Home-banner-2.5/);
    assert.equal(row.publicPlacementId, '');
    assert.equal((await core.executePlacementRow(row, f.context)).skipped, true);
    assert.deepEqual(f.calls, []);
    f.existing.publisher_app_id = 'other-app';
    f.list[1].name += '-01';
    assert.equal(f.preview().status, 'ready');
});

test('a result ID never creates a replacement when missing, changed, or scoped to another position', async () => {
    const f = fixture();
    for (const id of [f.existing.placement_id, 'wrong-id']) {
        const row = f.preview([...input, id]);
        assert.equal(row.publicPlacementId, id);
        assert.equal(row.status, id === 'wrong-id' ? 'conflict' : 'resume');
    }
    f.list.length = 0;
    const missing = f.preview([...input, f.existing.placement_id]);
    assert.equal(missing.status, 'conflict');
    assert.equal((await core.executePlacementRow(missing, f.context)).skipped, true);
    assert.deepEqual(f.calls, []);
    const duplicate = core.normalizeRows([[...core.HEADERS, '位置ID'], [...input, '123'], ['Other', ...input.slice(1), '123']], options);
    assert.deepEqual(duplicate.map(r => r.status), ['invalid', 'invalid']);
});

test('same file data reuses naming settings independently of the result column and within one app only', async () => {
    const f = fixture();
    const matrix = [core.HEADERS, input];
    const key = await f.context.progress.namingKey(matrix);
    assert.equal(await f.context.progress.namingKey([[...core.HEADERS, '位置ID'], [...input, '001']]), key);
    assert.notEqual(await core.uploadProgress(f.win, 'pub', 'other').namingKey(matrix), key);
});

test('re-upload reconciles every interrupted write even if the response was lost', async () => {
    const stages = ['addPlacement', 'setSettlementMode', 'addSettlement', 'activatePlacement', 'syncPlacement'];
    for (const broken of stages) {
        const f = fixture();
        f.list.length = 0;
        const send = f.context.api[broken];
        f.context.api[broken] = async data => { await send(data); throw new Error('lost response'); };
        await assert.rejects(core.executePlacementRow(f.preview(), f.context), /lost response/);
        const next = f.preview();
        assert.equal(next.publicPlacementId, f.existing.placement_id);
        if (broken === 'syncPlacement') {
            assert.equal(next.syncUncertain, true);
        } else {
            assert.equal(next.status, 'resume');
            assert.equal(next.selected, true);
            await core.executePlacementRow(next, f.context);
        }
        const final = f.preview([...input, f.existing.placement_id]);
        assert.equal(final.status, 'complete');
        assert.equal((await core.executePlacementRow(final, f.context)).skipped, true);
        assert.deepEqual(f.calls, ['add', 'mode', 'settlement', 'activation', 'sync'], broken);
    }
});

test('an accepted but invisible creation blocks repeat POST, including a changed prefix switch', async () => {
    const f = fixture();
    f.list.length = 0;
    f.context.api.addPlacement = async () => { f.calls.push('add'); throw new Error('timeout'); };
    await assert.rejects(core.executePlacementRow(f.preview(), f.context), /timeout/);
    const row = parse(input, { ...options, includePrefix: false, includeType: true });
    core.classifyRows([row], [], f.context);
    assert.equal(row.status, 'conflict');
    assert.equal((await core.executePlacementRow(row, f.context)).skipped, true);
    assert.deepEqual(f.calls, ['add']);
});

test('an unambiguously rejected sync can be resumed without replaying other actions', async () => {
    const f = fixture();
    const sync = f.context.api.syncPlacement;
    f.context.api.syncPlacement = async () => { throw Object.assign(new Error('rejected'), { rejected: true }); };
    await assert.rejects(core.executePlacementRow(f.preview(), f.context), /rejected/);
    f.context.api.syncPlacement = sync;
    const next = f.preview();
    assert.deepEqual(next.steps, ['sync']);
    await core.executePlacementRow(next, f.context);
    assert.deepEqual(f.calls, ['mode', 'settlement', 'activation', 'sync']);
});

test('legacy Bidding position with completed settlement only needs activation and sync', async () => {
    const f = fixture(['Before', 'banner', 'bidding', '', 0.5, 8, '']);
    Object.assign(f.existing, { name: 'Before-banner-bidding', unit: '4', settlement: [f.rule] });
    const row = f.preview();
    assert.equal(row.name, 'Before-banner-bidding');
    assert.deepEqual(row.steps, ['activation', 'sync']);
    await core.executePlacementRow(row, f.context);
    assert.deepEqual(f.calls, ['activation', 'sync']);
    f.context.autoDsp = true;
    const dspOnly = f.preview();
    assert.deepEqual(dspOnly.steps, ['dsp']);
    await core.executePlacementRow(dspOnly, f.context);
    assert.deepEqual(f.calls, ['activation', 'sync']);
});

test('a changed or vanished preview target cannot fall back to creating a new placement', async () => {
    for (const change of [{ id: 'swapped' }, { placement_id: 'changed' }, { name: 'Home-2.5' }, { name: 'gone' }]) {
        const f = fixture();
        const row = f.preview();
        Object.assign(f.existing, change);
        assert.equal((await core.executePlacementRow(row, f.context)).skipped, true);
        assert.deepEqual(f.calls, []);
    }
});

test('a matching alternate name appearing between preview and add is skipped instead of modified', async () => {
    const f = fixture();
    f.list.length = 0;
    const row = f.preview();
    f.list.push({ ...f.existing, name: 'Home-banner-2.5' });
    const result = await core.executePlacementRow(row, f.context);
    assert.equal(result.skipped, true);
    assert.equal(result.publicPlacementId, f.existing.placement_id);
    assert.deepEqual(f.calls, []);
});

test('incompatible or unverifiable existing placements never get changed', async () => {
    for (const change of [{ publisher_id: 'foreign' }, { private: 1 }, { actions: '1' }, { width: 1 }, { unit: 4 },
        { placement_type_id: 'native' }, { settlement: null }, { status: 'unknown' }, { unit: undefined },
        { unit: 2, settlement: [{ country: 'US' }] }]) {
        const f = fixture();
        Object.assign(f.existing, change);
        const row = f.preview();
        assert.equal(row.status, 'conflict');
        assert.equal((await core.executePlacementRow(row, f.context)).skipped, true);
        assert.deepEqual(f.calls, []);
    }
});

test('settlement list recheck prevents writes when a rule is hidden or belongs to another placement', async () => {
    for (const publisher_placement_id of ['internal', 'other']) {
        const f = fixture();
        f.context.readSettlements = async () => [{ ...f.rule, publisher_placement_id }];
        await assert.rejects(core.executePlacementRow(f.preview(), f.context), /结算规则/);
        assert.deepEqual(f.calls, []);
    }
});

test('a unique legacy prefix can be inferred only at a name boundary and requires selection', async () => {
    const f = fixture();
    const row = () => parse(input, { appName: 'App' });
    f.existing.name = 'Legacy-Brand-Home-banner-2.5';
    const [match] = core.classifyRows([row()], f.list, f.context);
    assert.equal(match.inferredPrefix, true);
    assert.equal(match.selected, false);
    assert.equal(match.publicPlacementId, f.existing.placement_id);
    await core.executePlacementRow(match, f.context);
    assert.deepEqual(f.calls, ['mode', 'settlement', 'activation', 'sync']);
    const f2 = fixture();
    f2.existing.name = 'NotHome-banner-2.5';
    assert.equal(core.classifyRows([row()], f2.list, f2.context)[0].status, 'ready');
    f2.existing.name = 'X-Home-banner-2.5';
    f2.list.push({ ...f2.existing, name: 'Y-Home-2.5', id: 'y', placement_id: 'yyy' });
    assert.equal(core.classifyRows([row()], f2.list, f2.context)[0].status, 'conflict');
});

test('two Excel rows cannot claim a single position via aliases', () => {
    const f = fixture();
    const rows = [parse(), parse(['Custom-Home', ...input.slice(1)])];
    core.classifyRows(rows, f.list, f.context);
    assert.deepEqual(rows.map(row => row.status), ['invalid', 'invalid']);
    assert.ok(rows.every(row => !row.publicPlacementId));
});

test('an unacknowledged absent rule requires selection and a fresh rule read before resuming', async () => {
    const f = fixture();
    const send = f.context.api.addSettlement;
    f.context.api.addSettlement = async () => { throw new Error('offline'); };
    await assert.rejects(core.executePlacementRow(f.preview(), f.context), /offline/);
    const next = f.preview();
    assert.equal(next.status, 'resume');
    assert.equal(next.selected, false);
    assert.equal(next.settlementPending, true);
    f.context.api.addSettlement = send;
    await core.executePlacementRow(next, f.context);
    assert.deepEqual(f.calls, ['mode', 'settlement', 'activation', 'sync']);
});

test('no POST when the browser cannot save an intent or when the app changes', async () => {
    for (const blocked of ['progress', 'scope']) {
        const f = fixture();
        f.list.length = 0;
        if (blocked === 'scope') f.context.inScope = () => false;
        else f.win.localStorage.setItem = () => { throw new Error('storage unavailable'); };
        await assert.rejects(core.executePlacementRow(f.preview(), f.context), /storage|已切换/);
        assert.deepEqual(f.calls, []);
    }
});
