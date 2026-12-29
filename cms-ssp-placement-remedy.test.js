'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('./src/features/ssp-placement-bulk-upload');

const position = (id, extra) => ({
    id, publisher_id: 'pub', publisher_app_id: 'app', placement_id: 'display-' + id,
    name: '位置' + id, private: 0, status: 'active', ...extra
});
const page = (list, count = list.length) => ({ result: { list }, count });

test('reads every page and includes only explicitly non-private placements of the selected app', async () => {
    const calls = [];
    const rows = await core.readSspPages(async params => {
        calls.push(params);
        return params.page === 1
            ? page([position('1'), position('2', { private: 1 })], 5)
            : page([position('3', { private: '0', status: 'suspend' }),
                position('4', { private: null }), position('5', { private: '1' })], 5);
    }, '广告位');
    assert.deepEqual(calls, [{ page: 1, size: 100 }, { page: 2, size: 100 }]);
    assert.deepEqual(core.remedyTargets(rows, 'pub', 'app').map(row => row.id), ['1', '3']);
    for (const change of [{ publisher_id: 'foreign' }, { publisher_app_id: 'other' }, { publisher_app_id: '' }]) {
        assert.throws(() => core.remedyTargets([position('1', change)], 'pub', 'app'), /归属/);
    }
});

test('rejects incomplete, duplicate and changing pages and stale selections before adding plans', async () => {
    const first = position('1');
    for (const second of [page([], 2), page([first], 2), page([position('2')], 3), page([position('')], 2)]) {
        await assert.rejects(core.readSspPages(async ({ page: n }) =>
            n === 1 ? page([first], 2) : second, '广告位'), /广告位/);
    }
    for (const change of [{ private: 1 }, { id: '2' }, { name: '变更后' }, { placement_id: 'other' }]) {
        assert.throws(() => core.remedyTargets([position('1', change)], 'pub', 'app', [first]), /变化/);
    }
    assert.deepEqual(core.remedyTargets([position('2'), first], 'pub', 'app', [first]), [first]);
});

test('matches CMS percentage precision and encodes local expiry and current time as seconds', () => {
    const start = new Date(2031, 0, 1, 10, 0, 0, 926).getTime();
    const end = '2031-01-01T11:15:00';
    for (const [value, remedy] of [['-100', -1000], ['-2.7', -27], ['0', 0], ['13.1', 131], ['500', 5000]]) {
        assert.deepEqual(core.buildRemedyPlan(value, end, start), {
            remedy, valid_from: String(Math.floor(start / 1000)), valid_to: String((start - 926) / 1000 + 4500)
        });
    }
    for (const value of ['', ' ', 'abc', '5.01', '-100.1', '500.1', '1e1']) {
        assert.throws(() => core.buildRemedyPlan(value, end, start), /修正比例/);
    }
    for (const value of ['', 'bad', '2031-01-01T10:00', '2030-12-31T23:59']) {
        assert.throws(() => core.buildRemedyPlan('1', value, start), /到期时间/);
    }
});

test('uses one start time and internal IDs, distinguishes saved from effective, and never resends a write', async () => {
    const plan = core.buildRemedyPlan('12.5', '2099-06-01T12:00');
    const sent = [];
    const api = {
        async addRemedy(data) {
            sent.push(data);
            if (data.publisher_placement_id === '3') throw Object.assign(new Error('计划冲突'), { rejected: true });
        },
        async remedyIndex(params) {
            const id = params.publisher_placement_id;
            assert.deepEqual(params, { publisher_placement_id: id, page: 1, size: 100 });
            if (id === '5') throw new Error('读取超时');
            return page([{ id: 'plan', ...plan, publisher_placement_id: id, valid_to: Number(plan.valid_to),
                is_valid: id !== '2', remedy: id === '4' ? 30 : 125 }]);
        }
    };
    const ids = ['1', '2', '3', '4', '5'];
    const results = await core.executeRemedyBatch(ids.map(id => position(id)), plan, api);
    assert.deepEqual(sent, ids.map(id => ({ publisher_placement_id: id, ...plan })));
    assert.deepEqual(results.map(result => result.status), ['active', 'saved', 'failed', 'unknown', 'unknown']);
    assert.match(results[2].text, /计划冲突/);
});

test('no writes after expiry or loss of session and no retry on an uncertain response', async () => {
    const sent = [];
    const api = { async addRemedy(data) {
        sent.push(data.publisher_placement_id);
        throw Object.assign(new Error('会话过期'), { auth: true, rejected: true });
    } };
    const rows = [position('1'), position('2')];
    const plan = core.buildRemedyPlan('0', '2099-06-01T12:00');
    const expired = await core.executeRemedyBatch(rows, { ...plan, valid_to: '1' }, api);
    assert.deepEqual(expired.map(result => result.status), ['skipped', 'skipped']);
    assert.deepEqual(sent, []);
    const results = await core.executeRemedyBatch(rows, plan, api);
    assert.deepEqual(sent, ['1']);
    assert.deepEqual(results.map(result => result.status), ['failed', 'skipped']);
    const [result] = await core.executeRemedyBatch(rows.slice(0, 1), plan, {
        async addRemedy() { sent.push('timeout'); throw new Error('超时'); }
    });
    assert.equal(result.status, 'unknown');
    assert.deepEqual(sent, ['1', 'timeout']);
});

test('switching apps stops the batch and a plan belonging to another position cannot count as active', async () => {
    const sent = [];
    const plan = core.buildRemedyPlan('2', '2099-06-01T12:00');
    const results = await core.executeRemedyBatch([position('1'), position('2')], plan, {
        async addRemedy(data) { sent.push(data.publisher_placement_id); },
        async remedyIndex() {
            return page([{ id: 'plan', ...plan, publisher_placement_id: '2', is_valid: true }]);
        }
    }, undefined, () => !sent.length);
    assert.deepEqual(sent, ['1']);
    assert.deepEqual(results.map(result => result.status), ['unknown', 'skipped']);
});
