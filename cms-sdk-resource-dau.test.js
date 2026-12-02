'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const dau = require('./src/features/sdk-resource-dau');
const core = require('./src/features/sdk-resource-replace');

function fixture(options = {}) {
    const report = { id: 'daily', name: 'SDK-应用日活日报-汇总版', status: 'active', event_type: 'sdk', granularity: '60,1440' };
    const fields = [{ id: 'app', name: 'app~id', type: 'pivot' },
        { id: 'bundle', name: 'app~bundle_id', type: 'pivot' }, { id: 'region', name: 'sdk~region', type: 'pivot' },
        { id: 'dau', name: 'sdk~dau', type: 'funnel', precision: options.precision ?? 1 }];
    const filters = [{ id: 'app-filter', report_field_name: 'app~id' }, { id: 'region-filter', report_field_name: 'sdk~region' }];
    const calls = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const request = async (path, { params, data } = {}) => {
        calls.push({ path, params, data });
        if (path === '/data/report/index') return { count: 1, result: { list: [report] } };
        if (path === '/data/report/detail') return { result: report };
        if (path === '/data/report/table/field/all') return { result: fields };
        if (path === '/data/report/data/searchable/all') return { result: { list: filters } };
        assert.equal(path, '/data/report/data/index');
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
            await new Promise(setImmediate);
            const appId = data.list.find((filter) => filter.id === 'app-filter').meta_key[0];
            if (options.fail === appId) throw new Error('report unavailable');
            const rows = options.rows ? options.rows(appId, data) : [{ 'app~id': appId, date: data.start_date, 'sdk~dau': '8125.00000000' }];
            return { count: options.count ?? rows.length, result: { list: rows } };
        } finally {
            inFlight--;
        }
    };
    return { request, calls, report, fields, filters, maxInFlight: () => maxInFlight };
}

test('yesterday uses Shanghai calendar days across midnight, months and leap years', () => {
    assert.equal(dau.yesterday(Date.parse('2026-11-30T15:59:59Z')), '2026-11-29');
    assert.equal(dau.yesterday(Date.parse('2026-11-30T16:00:00Z')), '2026-11-30');
    assert.equal(dau.yesterday(Date.parse('2026-12-31T16:00:00Z')), '2026-12-31');
    assert.equal(dau.yesterday(Date.parse('2024-02-29T16:00:00Z')), '2024-02-29');
});

test('queries each App once, shares metadata, scales the metric and caps concurrency at four', async () => {
    const api = fixture({ precision: 100, rows: (id, data) => [{ 'app~id': id, date: data.start_date, 'sdk~dau': '812500' }] });
    const apps = Array.from({ length: 7 }, (_, index) => ({ id: 'app-' + index }));
    const results = await dau.readDailyActives(api.request, [...apps, apps[0]], '2026-11-30', core);
    assert.equal(results.size, 7);
    assert.equal(api.maxInFlight(), 4);
    assert.equal(api.calls.filter(({ path }) => path.endsWith('/detail')).length, 1);
    const queries = api.calls.filter(({ data }) => data);
    assert.equal(queries.length, 7);
    for (const { data } of queries) {
        assert.equal(data.start_date, '2026-11-30');
        assert.equal(data.end_date, '2026-11-30');
        assert.equal(data.granularity, 1440);
        assert.deepEqual(data.ignore_field_id, ['bundle', 'region']);
        assert.deepEqual(data.list[1].meta_key, []);
    }
    assert.ok([...results.values()].every((result) => result.status === 'ok' && result.value === 8125));
});

test('keeps zero, missing data and individual read failures separate without affecting other Apps', async () => {
    const api = fixture({ fail: 'failure', rows: (id, data) => id === 'empty' ? []
        : [{ 'app~id': id, date: data.start_date, 'sdk~dau': id === 'zero' ? '0.00000000' : '8125' }] });
    const results = await dau.readDailyActives(api.request, ['ok', 'zero', 'empty', 'failure'].map((id) => ({ id })), '2026-11-30', core);
    assert.deepEqual(results.get('zero'), { date: '2026-11-30', status: 'ok', value: 0 });
    assert.equal(results.get('ok').value, 8125);
    assert.equal(results.get('empty').status, 'empty');
    assert.match(results.get('failure').message, /report unavailable/);
});

test('rejects foreign Apps, wrong dates, duplicate aggregates, partial rows and invalid metrics', async () => {
    for (const options of [
        { rows: (_id, data) => [{ 'app~id': 'foreign', date: data.start_date, 'sdk~dau': 1 }] },
        { rows: (id) => [{ 'app~id': id, date: '2026-11-29', 'sdk~dau': 1 }] },
        { rows: (id, data) => [1, 2].map(() => ({ 'app~id': id, date: data.start_date, 'sdk~dau': 1 })) },
        { count: 2 },
        ...[null, '', '\\', -1, '1.5', '9007199254740992'].map((raw) => ({ rows: (id, data) => [{ 'app~id': id, date: data.start_date, 'sdk~dau': raw }] }))
    ]) {
        const api = fixture(options);
        const results = await dau.readDailyActives(api.request, [{ id: 'app' }], '2026-11-30', core);
        assert.equal(results.get('app').status, 'error');
    }
});

test('metadata failures are visible and cancellation discards in-flight results and stops the next Apps', async () => {
    const invalid = fixture();
    invalid.filters.length = 0;
    const results = await dau.readDailyActives(invalid.request, [{ id: 'app' }], '2026-11-30', core);
    assert.match(results.get('app').message, /App 筛选/);
    assert.equal(invalid.calls.some(({ data }) => data), false);
    const api = fixture();
    let enabled = true;
    const read = async (...args) => {
        const result = await api.request(...args);
        if (args[1]?.data) enabled = false;
        return result;
    };
    const cancelled = await dau.readDailyActives(read, Array.from({ length: 8 }, (_, i) => ({ id: String(i) })),
        '2026-11-30', core, () => enabled, () => assert.fail('cancelled results must not be published'));
    assert.equal(cancelled.size, 0);
    assert.equal(api.calls.filter(({ data }) => data).length, 4);
    await dau.readDailyActives(api.request, [{ id: 'unused' }], '2026-11-30', core, () => false);
    assert.equal(api.calls.filter(({ data }) => data).length, 4);
});
