'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('./src/features/dsp-placement-deal-batch.js');

const NOW = new Date(2026, 11, 4, 15, 30, 0).getTime();
const seconds = (...args) => Math.floor(new Date(...args).getTime() / 1000);
const cpm = (settle) => ({ unit: 2, settlement: [{ unit: 2, settle, settle_min: 0, settle_max: 0, country: 'ALL', valid_from: '', valid_to: '' }] });
const bidding = (min, max) => ({ unit: 4, settlement: [{ unit: 4, settle: 0, settle_min: min, settle_max: max, country: 'ALL', valid_from: '', valid_to: '' }] });

function createBackend(intercept) {
    const state = {
        supply: { id: 's1', name: '测试用的媒体|sdk', publisher_id: 'p1' },
        apps: [{ id: 'a1', name: 'App 1', bundle_id: 'com.one' }, { id: 'a2', name: 'App 2', bundle_id: 'com.two' }],
        placements: [
            { id: 'd1', supply_id: 's1', supply_app_id: 'a1', supply_app_name: 'App 1', supply_app_bundle_id: 'com.one', name: 'Banner', placement_id: '1001', type: 'banner' },
            { id: 'd2', supply_id: 's1', supply_app_id: 'a1', supply_app_name: 'App 1', supply_app_bundle_id: 'com.one', name: 'Reward', placement_id: '1002', type: 'incentivized' },
            { id: 'd3', supply_id: 's1', supply_app_id: 'a1', supply_app_name: 'App 1', supply_app_bundle_id: 'com.one', name: 'Splash', placement_id: '1003', type: 'splash' },
            { id: 'd4', supply_id: 's1', supply_app_id: 'a2', supply_app_name: 'App 2', supply_app_bundle_id: 'com.two', name: 'Native', placement_id: '2001', type: 'native' }
        ],
        deals: new Map([['d3', [{ id: 'old', supply_placement_id: 'd3', deal: '9', name: '9', price: 9, status: 'suspend' }]]]),
        ssp: [
            { id: 'p-1001', publisher_id: 'p1', placement_id: '1001', name: 'Banner', ...cpm(2.5) },
            { id: 'p-1002', publisher_id: 'p1', placement_id: '1002', name: 'Reward', ...bidding(1, 8) },
            { id: 'p-1003', publisher_id: 'p1', placement_id: '1003', name: 'Splash', ...cpm(9) },
            { id: 'p-2001', publisher_id: 'p1', placement_id: '2001', name: 'Native', ...bidding(0.55, 1.2) }
        ],
        calls: [],
        created: 0
    };
    const page = (all, params) => {
        const start = (params.page - 1) * params.size;
        return { code: 200, count: all.length, result: { list: all.slice(start, start + params.size) } };
    };
    const request = async (service, path, options = {}) => {
        state.calls.push({ service, path, params: options.params, data: options.data });
        const custom = intercept && await intercept({ service, path, options, state, page });
        if (custom !== undefined) return custom;
        const params = options.params || {};
        if (service === 'dsp' && path === core.PATHS.supply) return { code: 200, result: state.supply };
        if (service === 'dsp' && path === core.PATHS.apps) return { code: 200, result: { list: state.apps } };
        if (service === 'dsp' && path === core.PATHS.placements) {
            const ids = params.supply_app_id.split(',');
            return page(state.placements.filter((item) => item.supply_id === params.supply_id
                && (params.supply_app_id === '' || ids.includes(item.supply_app_id))), params);
        }
        if (service === 'dsp' && path === core.PATHS.deals) {
            const list = state.deals.get(String(params.supply_placement_id)) || [];
            return { code: 200, count: list.length, result: { list } };
        }
        if (service === 'dsp' && path === core.PATHS.addDeal) {
            const data = options.data;
            state.created += 1;
            state.deals.set(data.supply_placement_id, (state.deals.get(data.supply_placement_id) || []).concat({
                ...data, id: `new-${state.created}`, status: 'active', valid_from: Number(data.valid_from), valid_to: Number(data.valid_to)
            }));
            return { code: 200, msg: 'ok' };
        }
        if (service === 'ssp' && path === core.PATHS.sspPlacements) {
            return page(state.ssp.filter((item) => item.publisher_id === params.publisher_id), params);
        }
        throw new Error(`unexpected request ${service} ${path}`);
    };
    const paths = (path) => state.calls.filter((call) => call.path === path);
    return { state, request, paths };
}

const authError = () => Object.assign(new Error('登录态失效'), { auth: true });
const load = (backend, appIds = [], extra = {}) => core.loadCandidates({ request: backend.request, supplyId: 's1', appIds, ...extra });
const byId = (rows) => Object.fromEntries(rows.map((row) => [row.id, row]));

test('CPM uses the fixed price and bidding uses the midpoint rounded to two decimals', () => {
    assert.deepEqual(core.sspPrice(cpm(2.5)), { mode: 'cpm', price: 2.5, raw: 2.5, detail: 'CPM 2.5' });
    assert.deepEqual(core.sspPrice(bidding(1, 8)), { mode: 'bidding', price: 4.5, raw: 4.5, detail: 'Bidding 1 ~ 8' });
    assert.equal(core.sspPrice(bidding(0.55, 1.2)).price, 0.88);
    assert.equal(core.sspPrice(bidding('2', '10')).price, 6);
    assert.equal(core.sspPrice(cpm(2.675)).price, 2.68);
    assert.equal(core.sspPrice(bidding(0.1, 0.2)).price, 0.15);
    assert.equal(core.sspPrice(bidding(3, 3)).price, 3);
    assert.equal(core.formatPrice(4.5), '4.5');
    assert.equal(core.formatPrice(2), '2');
    assert.equal(core.formatPrice(0.88), '0.88');
});

test('only an unambiguous base settlement rule can price a placement', () => {
    const base = { unit: 2, settle: 3, country: 'ALL', valid_from: '', valid_to: '' };
    const us = { unit: 2, settle: 7, country: 'US', valid_from: '', valid_to: '' };
    const dated = { unit: 2, settle: 5, country: 'ALL', valid_from: 1796000000, valid_to: 1799000000 };
    assert.equal(core.sspPrice({ unit: 2, settlement: [us, base, dated] }).price, 3);
    assert.equal(core.sspPrice({ unit: 2, settlement: [us] }).price, 7);
    assert.match(core.sspPrice({ unit: 2, settlement: [us, dated] }).error, /2 条结算规则/);
    assert.match(core.sspPrice({ unit: 2, settlement: [base, { ...base, settle: 4 }] }).error, /2 条结算规则/);
    assert.match(core.sspPrice({ unit: 2, settlement: [] }).error, /尚未配置结算规则/);
    assert.match(core.sspPrice({ unit: 2 }).error, /尚未配置结算规则/);
});

test('unsupported modes, inconsistent modes and unusable prices are rejected', () => {
    assert.match(core.sspPrice({ unit: 1, settlement: [{ unit: 1, settle: 3 }] }).error, /unit=1/);
    assert.match(core.sspPrice({ unit: 2, settlement: [{ unit: 4, settle_min: 1, settle_max: 2 }] }).error, /不一致/);
    assert.match(core.sspPrice({ settlement: [{ settle: 3 }] }).error, /缺少结算模式/);
    assert.equal(core.sspPrice({ settlement: [{ unit: 2, settle: 3 }] }).price, 3);
    assert.match(core.sspPrice(cpm(0)).error, /必须大于 0/);
    assert.match(core.sspPrice(cpm('')).error, /CPM 价格无效/);
    assert.match(core.sspPrice(cpm('abc')).error, /CPM 价格无效/);
    assert.match(core.sspPrice(bidding(8, 1)).error, /区间无效/);
    assert.match(core.sspPrice(bidding('', 5)).error, /区间无效/);
    assert.match(core.sspPrice(bidding(0, 0)).error, /必须大于 0/);
});

test('deals run from the start of yesterday to the end of 2099 for every half hour', () => {
    assert.deepEqual(core.dealPeriod(NOW), { validFrom: seconds(2026, 11, 3, 0, 0, 0), validTo: seconds(2099, 11, 31, 23, 59, 59) });
    assert.equal(core.dealPeriod(new Date(2027, 0, 1, 0, 5, 0).getTime()).validFrom, seconds(2026, 11, 31, 0, 0, 0));
    assert.equal(core.dealPeriod(new Date(2028, 2, 1, 23, 59, 59).getTime()).validFrom, seconds(2028, 1, 29, 0, 0, 0));
    assert.deepEqual(core.buildDealPayload('d2', 4.5, NOW), {
        supply_placement_id: 'd2',
        deal: '4.5',
        name: '4.5',
        price: 4.5,
        currency: 'USD',
        valid_from: String(seconds(2026, 11, 3, 0, 0, 0)),
        valid_to: String(seconds(2099, 11, 31, 23, 59, 59)),
        valid_hour: '1'.repeat(336)
    });
});

test('lists every placement of the supply without any deal and prices it from SSP', async () => {
    const backend = createBackend();
    const result = await load(backend);
    assert.deepEqual(result.supply, { id: 's1', name: '测试用的媒体|sdk', publisherId: 'p1' });
    assert.equal(result.total, 4);
    assert.equal(result.existing, 1);
    assert.deepEqual(result.rows.map((row) => [row.id, row.state, row.price, row.sspDetail]), [
        ['d1', 'ready', 2.5, 'CPM 2.5'],
        ['d2', 'ready', 4.5, 'Bidding 1 ~ 8'],
        ['d4', 'ready', 0.88, 'Bidding 0.55 ~ 1.2']
    ]);
    assert.match(byId(result.rows).d4.reason, /0\.875/);
    assert.equal(byId(result.rows).d1.reason, '');
    assert.deepEqual(backend.paths(core.PATHS.placements)[0].params, { supply_id: 's1', supply_app_id: '', keyword: '', page: 1, size: 100 });
    assert.deepEqual(backend.paths(core.PATHS.sspPlacements)[0].params, { publisher_id: 'p1', keyword: '', page: 1, size: 100 });
    assert.equal(backend.paths(core.PATHS.addDeal).length, 0);

    const blank = createBackend();
    assert.deepEqual((await core.loadCandidates({ request: blank.request, supplyId: 's1' })).rows.map((row) => row.id), ['d1', 'd2', 'd4']);
    assert.deepEqual((await load(blank, ['', ' ', null])).rows.map((row) => row.id), ['d1', 'd2', 'd4']);
    assert.deepEqual(blank.paths(core.PATHS.placements).map((call) => call.params.supply_app_id), ['', '']);
});

test('an optional app filter narrows the read to the checked apps', async () => {
    const one = createBackend();
    const result = await load(one, ['a2', 'a2']);
    assert.deepEqual(result.rows.map((row) => row.id), ['d4']);
    assert.deepEqual([result.total, result.existing], [1, 0]);
    assert.equal(one.paths(core.PATHS.placements)[0].params.supply_app_id, 'a2');
    assert.deepEqual(one.paths(core.PATHS.deals).map((call) => call.params.supply_placement_id), ['d4']);

    const two = createBackend();
    assert.deepEqual((await load(two, ['a1', 'a2'])).rows.map((row) => row.id), ['d1', 'd2', 'd4']);
    assert.equal(two.paths(core.PATHS.placements)[0].params.supply_app_id, 'a1,a2');
});

test('SSP is not read when every placement already has a deal', async () => {
    const backend = createBackend();
    backend.state.placements = backend.state.placements.filter((item) => item.id === 'd3');
    const result = await load(backend, ['a1']);
    assert.deepEqual(result, { supply: { id: 's1', name: '测试用的媒体|sdk', publisherId: 'p1' }, total: 1, existing: 1, rows: [] });
    assert.equal(backend.paths(core.PATHS.sspPlacements).length, 0);
});

test('placements that cannot be matched or priced are listed as blocked with the reason', async () => {
    const backend = createBackend();
    backend.state.ssp = [
        { id: 'p-1001', publisher_id: 'p1', placement_id: '1001', unit: 3, settlement: [{ unit: 3, settle: 1 }] },
        { id: 'p-1002a', publisher_id: 'p1', placement_id: '1002', ...cpm(1) },
        { id: 'p-1002b', publisher_id: 'p1', placement_id: '1002', ...cpm(2) }
    ];
    backend.state.placements.push({ id: 'd5', supply_id: 's1', supply_app_id: 'a2', name: 'No ID', placement_id: '' });
    const rows = byId((await load(backend)).rows);
    assert.deepEqual([rows.d1.state, rows.d2.state, rows.d4.state, rows.d5.state], ['blocked', 'blocked', 'blocked', 'blocked']);
    assert.match(rows.d1.reason, /unit=3/);
    assert.match(rows.d2.reason, /2 个相同标识/);
    assert.match(rows.d4.reason, /找不到相同标识/);
    assert.match(rows.d5.reason, /标识为空/);
    assert.equal(rows.d1.price, undefined);
});

test('reads every page and refuses incomplete, repeated or malformed lists', async () => {
    const many = Array.from({ length: 250 }, (_, index) => ({ id: `m${index}`, supply_id: 's1', supply_app_id: 'a1', name: `P${index}`, placement_id: `9${index}` }));
    const full = createBackend();
    full.state.placements = many;
    full.state.ssp = many.map((item) => ({ id: `s-${item.id}`, publisher_id: 'p1', placement_id: item.placement_id, ...cpm(1) }));
    const result = await load(full, ['a1']);
    assert.equal(result.rows.length, 250);
    assert.ok(result.rows.every((row) => row.state === 'ready'));
    assert.deepEqual(full.paths(core.PATHS.placements).map((call) => call.params.page), [1, 2, 3]);
    assert.deepEqual(full.paths(core.PATHS.sspPlacements).map((call) => call.params.page), [1, 2, 3]);

    const short = createBackend(({ path, options, page }) => (path === core.PATHS.placements && options.params.page === 2
        ? { ...page(many, options.params), result: { list: [] } } : undefined));
    short.state.placements = many;
    await assert.rejects(load(short, ['a1']), /DSP 广告位列表未读取完整/);

    const repeated = createBackend(({ path, options, page }) => (path === core.PATHS.placements
        ? page(many, { ...options.params, page: 1 }) : undefined));
    await assert.rejects(load(repeated, ['a1']), /重复分页/);

    const malformed = createBackend(({ path }) => (path === core.PATHS.sspPlacements ? { code: 200, result: {} } : undefined));
    await assert.rejects(load(malformed), /SSP 广告位列表格式异常/);
    const noCount = await core.listAll(async () => ({ code: 200, result: { list: [{ id: 1 }] } }), 'dsp', '/x', {}, '测试');
    assert.deepEqual(noCount, [{ id: 1 }]);
});

test('a failed deal lookup blocks only that placement while a rejected session stops the whole read', async () => {
    const flaky = createBackend(({ path, options }) => {
        if (path === core.PATHS.deals && options.params.supply_placement_id === 'd2') throw new Error('网络错误');
        return undefined;
    });
    const result = await load(flaky);
    const rows = byId(result.rows);
    assert.equal(rows.d2.state, 'error');
    assert.match(rows.d2.reason, /读取优选交易失败：网络错误/);
    assert.equal(rows.d2.price, undefined);
    assert.deepEqual([rows.d1.state, rows.d4.state], ['ready', 'ready']);
    assert.equal(result.existing, 1);

    const expired = createBackend(({ path }) => {
        if (path === core.PATHS.deals) throw authError();
        return undefined;
    });
    await assert.rejects(load(expired), /登录态失效/);
    assert.equal(expired.paths(core.PATHS.sspPlacements).length, 0);

    const sspDown = createBackend(({ service }) => {
        if (service === 'ssp') throw new Error('SSP 不可用');
        return undefined;
    });
    await assert.rejects(load(sspDown), /SSP 不可用/);
});

test('deal lookups never exceed four concurrent requests', async () => {
    let active = 0;
    let peak = 0;
    const backend = createBackend(async ({ path }) => {
        if (path !== core.PATHS.deals) return undefined;
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active -= 1;
        return { code: 200, count: 0, result: { list: [] } };
    });
    backend.state.placements = Array.from({ length: 12 }, (_, index) => ({ id: `c${index}`, supply_id: 's1', supply_app_id: 'a1', name: `C${index}`, placement_id: `7${index}` }));
    await load(backend, ['a1']);
    assert.equal(backend.paths(core.PATHS.deals).length, 12);
    assert.equal(peak, 4);
});

test('records from another supply, app, publisher or placement stop the read instead of being used', async () => {
    const otherApp = createBackend(({ path, state, options, page }) => (path === core.PATHS.placements ? page(state.placements, options.params) : undefined));
    await assert.rejects(load(otherApp, ['a1']), /筛选范围以外应用/);
    assert.equal(otherApp.paths(core.PATHS.deals).length, 0);

    const foreign = createBackend(({ path, state, options, page }) => (path === core.PATHS.placements
        ? page(state.placements.concat({ id: 'x1', supply_id: 's9', supply_app_id: 'a9', name: 'Other', placement_id: '9001' }), options.params) : undefined));
    await assert.rejects(load(foreign), /其他流量/);
    assert.equal(foreign.paths(core.PATHS.deals).length, 0);

    const otherSupply = createBackend();
    otherSupply.state.placements[0] = { ...otherSupply.state.placements[0], supply_id: 's1' };
    otherSupply.state.supply = { id: 's2', name: 'x', publisher_id: 'p1' };
    await assert.rejects(load(otherSupply), /流量详情与当前页面不一致/);

    const otherPublisher = createBackend(({ path, state, options, page }) => (path === core.PATHS.sspPlacements
        ? page(state.ssp.map((item) => ({ ...item, publisher_id: 'p2' })), options.params) : undefined));
    await assert.rejects(load(otherPublisher), /其他媒体/);

    const otherDeals = createBackend(({ path, options }) => (path === core.PATHS.deals && options.params.supply_placement_id === 'd1'
        ? { code: 200, count: 1, result: { list: [{ id: 'x', supply_placement_id: 'd9' }] } } : undefined));
    assert.match(byId((await load(otherDeals)).rows).d1.reason, /其他广告位/);

    const countOnly = createBackend(({ path, options }) => (path === core.PATHS.deals && options.params.supply_placement_id === 'd1'
        ? { code: 200, count: 2, result: { list: [] } } : undefined));
    assert.equal(byId((await load(countOnly)).rows).d1.state, 'error');
});

test('a missing page context or publisher is reported before anything is listed', async () => {
    const backend = createBackend();
    await assert.rejects(core.loadCandidates({ request: backend.request, supplyId: '', appIds: ['a1'] }), /缺少流量 ID/);
    assert.equal(backend.state.calls.length, 0);
    backend.state.supply = { id: 's1', name: 'x', publisher_id: '' };
    await assert.rejects(load(backend), /没有关联 SSP 媒体/);
    assert.equal(backend.paths(core.PATHS.placements).length, 0);

    const cancelled = createBackend();
    await assert.rejects(load(cancelled, ['a1'], { canContinue: () => false }), /已取消/);
    assert.equal(cancelled.paths(core.PATHS.placements).length, 0);
});

test('creates one USD deal per checked placement and confirms it by reading it back', async () => {
    const backend = createBackend();
    const rows = (await load(backend)).rows;
    const updates = [];
    await core.applyDeals({ request: backend.request, rows, now: NOW, onUpdate: (row) => updates.push([row.id, row.state]) });
    assert.deepEqual(rows.map((row) => [row.id, row.state, row.reason]), [['d1', 'success', ''], ['d2', 'success', ''], ['d4', 'success', '']]);
    assert.deepEqual(updates, [['d1', 'running'], ['d1', 'success'], ['d2', 'running'], ['d2', 'success'], ['d4', 'running'], ['d4', 'success']]);
    assert.deepEqual(backend.paths(core.PATHS.addDeal).map((call) => call.data), [
        core.buildDealPayload('d1', 2.5, NOW), core.buildDealPayload('d2', 4.5, NOW), core.buildDealPayload('d4', 0.88, NOW)
    ]);
    assert.equal(backend.paths(core.PATHS.addDeal)[2].data.deal, '0.88');
    assert.equal(rows[0].dealId, 'new-1');
    assert.equal(backend.state.deals.get('d3').length, 1);

    const again = await load(backend);
    assert.equal(again.existing, 4);
    assert.deepEqual(again.rows, []);
});

test('a placement that gained a deal before the write is skipped without another add', async () => {
    const backend = createBackend();
    const rows = (await load(backend)).rows;
    backend.state.deals.set('d1', [{ id: 'manual', supply_placement_id: 'd1', deal: 'x', price: 1 }]);
    await core.applyDeals({ request: backend.request, rows, now: NOW });
    assert.deepEqual(rows.map((row) => row.state), ['skipped', 'success', 'success']);
    assert.match(rows[0].reason, /未重复创建/);
    assert.deepEqual(backend.paths(core.PATHS.addDeal).map((call) => call.data.supply_placement_id), ['d2', 'd4']);
    assert.equal(backend.state.deals.get('d1').length, 1);
});

test('a failed add is not retried and the remaining placements still run', async () => {
    const backend = createBackend(({ path, options }) => {
        if (path === core.PATHS.addDeal && options.data.supply_placement_id === 'd1') throw new Error('交易标识重复');
        return undefined;
    });
    const rows = (await load(backend)).rows;
    await core.applyDeals({ request: backend.request, rows, now: NOW });
    assert.deepEqual(rows.map((row) => row.state), ['failed', 'success', 'success']);
    assert.match(rows[0].reason, /创建失败：交易标识重复/);
    assert.equal(backend.paths(core.PATHS.addDeal).length, 3);

    const recheck = createBackend();
    const recheckRows = (await load(recheck)).rows;
    let fail = true;
    const request = async (service, path, options) => {
        if (path === core.PATHS.deals && fail) {
            fail = false;
            throw new Error('超时');
        }
        return recheck.request(service, path, options);
    };
    await core.applyDeals({ request, rows: recheckRows, now: NOW });
    assert.deepEqual(recheckRows.map((row) => row.state), ['failed', 'success', 'success']);
    assert.match(recheckRows[0].reason, /写入前复查失败：超时/);
    assert.equal(recheck.state.deals.has('d1'), false);
});

test('a rejected session stops the batch and leaves the rest untouched', async () => {
    const backend = createBackend(({ path }) => {
        if (path === core.PATHS.addDeal) throw authError();
        return undefined;
    });
    const rows = (await load(backend)).rows;
    await core.applyDeals({ request: backend.request, rows, now: NOW });
    assert.deepEqual(rows.map((row) => row.state), ['failed', 'unrun', 'unrun']);
    assert.match(rows[1].reason, /登录态或 CMS 版本失效，未执行/);
    assert.equal(backend.paths(core.PATHS.addDeal).length, 1);

    const left = createBackend();
    const leftRows = (await load(left)).rows;
    let allowed = 1;
    await core.applyDeals({ request: left.request, rows: leftRows, now: NOW, canContinue: () => allowed-- > 0 });
    assert.deepEqual(leftRows.map((row) => row.state), ['success', 'unrun', 'unrun']);
    assert.match(leftRows[2].reason, /页面已切换或功能已关闭，未执行/);
    assert.equal(left.paths(core.PATHS.addDeal).length, 1);
});

test('an accepted add is not reported as done unless the saved deal matches', async () => {
    const lost = createBackend(({ path }) => (path === core.PATHS.addDeal ? { code: 200 } : undefined));
    const lostRows = (await load(lost, ['a2'])).rows;
    await core.applyDeals({ request: lost.request, rows: lostRows, now: NOW });
    assert.equal(lostRows[0].state, 'partial');
    assert.match(lostRows[0].reason, /无法确认结果：回读到 0 条/);

    const changed = createBackend(({ path, options, state }) => {
        if (path !== core.PATHS.addDeal) return undefined;
        state.deals.set(options.data.supply_placement_id, [{ ...options.data, id: 'n', price: 1, currency: 'CNY',
            valid_from: Number(options.data.valid_from), valid_to: 0 }]);
        return { code: 200 };
    });
    const changedRows = (await load(changed, ['a2'])).rows;
    await core.applyDeals({ request: changed.request, rows: changedRows, now: NOW });
    assert.equal(changedRows[0].state, 'partial');
    assert.match(changedRows[0].reason, /价格、币种、结束时间与提交值不一致/);

    const paused = createBackend(({ path, options, state }) => {
        if (path !== core.PATHS.addDeal) return undefined;
        state.deals.set(options.data.supply_placement_id, [{ ...options.data, id: 'n', status: 'suspend' }]);
        return { code: 200 };
    });
    const pausedRows = (await load(paused, ['a2'])).rows;
    await core.applyDeals({ request: paused.request, rows: pausedRows, now: NOW });
    assert.equal(pausedRows[0].state, 'success');
    assert.match(pausedRows[0].reason, /不是开启/);
});

test('requests carry the page version and cookies, and report rejected sessions distinctly', async () => {
    const sent = [];
    let reply = { ok: true, status: 200, json: async () => ({ code: 200, result: { list: [{ id: 'a1' }] } }) };
    const win = { fetch: async (url, options) => { sent.push({ url, options }); return reply; } };
    let version = '8.3.2';
    const request = core.createRequest(win, () => version, { dsp: 'https://cms-dsp-api.apicmob.com/api', ssp: 'https://cms-ssp-api.apicmob.com/api' });

    assert.deepEqual(await core.readApps(request, 's1'), [{ id: 'a1' }]);
    assert.equal(sent[0].url, 'https://cms-dsp-api.apicmob.com/api/cms2/dsp/supply/app/all?supply_id=s1');
    assert.equal(sent[0].options.method, 'GET');
    assert.equal(sent[0].options.credentials, 'include');
    assert.equal(sent[0].options.headers['x-token'], '8.3.2');
    assert.equal(sent[0].options.body, undefined);

    await request('ssp', core.PATHS.sspPlacements, { params: { publisher_id: 'p1', keyword: '', skipped: null } });
    assert.equal(sent[1].url, 'https://cms-ssp-api.apicmob.com/api/cms2/ssp/publisher/placement/index?publisher_id=p1&keyword=');

    await request('dsp', core.PATHS.addDeal, { data: { deal: '4.5' } });
    assert.equal(sent[2].options.method, 'POST');
    assert.equal(sent[2].options.body, '{"deal":"4.5"}');
    assert.equal(sent[2].options.headers['content-type'], 'application/json;charset=UTF-8');

    reply = { ok: true, status: 200, json: async () => ({ code: 401, msg: 'token失效' }) };
    await assert.rejects(request('ssp', core.PATHS.sspPlacements), (error) => error.auth === true && /SSP 接口.*401/.test(error.message));
    reply = { ok: false, status: 401, json: async () => ({}) };
    await assert.rejects(request('dsp', core.PATHS.supply), (error) => error.auth === true);
    reply = { ok: false, status: 502, json: async () => ({}) };
    await assert.rejects(request('dsp', core.PATHS.supply), (error) => !error.auth && /HTTP 502/.test(error.message));
    reply = { ok: true, status: 200, json: async () => ({ code: 500, msg: '交易标识已存在' }) };
    await assert.rejects(request('dsp', core.PATHS.addDeal, { data: {} }), /交易标识已存在/);
    reply = { ok: true, status: 200, json: async () => { throw new Error('bad json'); } };
    await assert.rejects(request('dsp', core.PATHS.supply), /不是合法 JSON/);

    version = '';
    const before = sent.length;
    await assert.rejects(request('dsp', core.PATHS.supply), /未找到 CMS 版本/);
    assert.equal(sent.length, before);
});

test('a typed price must be a plain positive amount with at most two decimals', () => {
    for (const [text, price] of [['4.5', 4.5], ['4.50', 4.5], ['4.', 4], ['.5', 0.5], [' 3 ', 3], ['４。５', 4.5], ['０．８８', 0.88],
        ['0.01', 0.01], ['007', 7], ['999999.99', 999999.99], [7, 7]]) {
        assert.deepEqual(core.parsePrice(text), { price }, String(text));
    }
    assert.match(core.parsePrice('').error, /请填写交易价格/);
    assert.match(core.parsePrice(null).error, /请填写交易价格/);
    for (const text of ['abc', '1e3', '-1', '+1', '1,000', '4..5', '.', '4 5', '$4', 'NaN', 'Infinity']) {
        assert.match(core.parsePrice(text).error, /必须是大于 0 的数字/, text);
    }
    for (const text of ['4.567', '4.500', '.125']) assert.match(core.parsePrice(text).error, /最多保留两位小数/, text);
    for (const text of ['0', '0.00', '.0']) assert.match(core.parsePrice(text).error, /必须大于 0/, text);
    assert.match(core.parsePrice('1000000').error, /不能超过 999999\.99/);
    assert.match(core.parsePrice('99999999999999999999999').error, /不能超过/);
});

test('listed placements carry the SSP price as an editable default', async () => {
    const rows = byId((await load(createBackend())).rows);
    assert.deepEqual([rows.d1.autoPrice, rows.d1.price, rows.d1.priceText, rows.d1.sspNote], [2.5, 2.5, '2.5', '']);
    assert.deepEqual([rows.d4.autoPrice, rows.d4.priceText, rows.d4.sspNote], [0.88, '0.88', '中间值 0.875 按两位小数取整']);

    const missing = createBackend();
    missing.state.ssp = missing.state.ssp.filter((item) => item.placement_id !== '2001');
    const blocked = byId((await load(missing)).rows).d4;
    assert.deepEqual([blocked.state, blocked.autoPrice, blocked.price, blocked.priceText], ['blocked', undefined, undefined, '']);
    assert.equal(blocked.sspNote, 'SSP 媒体下找不到相同标识的位置');
    assert.equal(blocked.reason, 'SSP 媒体下找不到相同标识的位置');
});

test('editing a price replaces the SSP price and typing it back restores it', async () => {
    const rows = byId((await load(createBackend())).rows);
    const row = rows.d2;
    row.checked = true;
    assert.equal(core.editPrice(row, ' 5.25 '), row);
    assert.deepEqual([row.state, row.price, row.manual, row.priceText, row.priceError, row.checked], ['ready', 5.25, true, '5.25', '', true]);
    assert.equal(row.reason, '已手动修改，SSP 取价为 4.5');
    assert.equal(row.autoPrice, 4.5);

    core.editPrice(row, '5.2x');
    assert.deepEqual([row.state, row.price, row.manual, row.priceText, row.checked], ['blocked', undefined, false, '5.2x', true]);
    assert.equal(row.priceError, '交易价格必须是大于 0 的数字');
    assert.equal(row.reason, row.priceError);

    core.editPrice(row, '');
    assert.deepEqual([row.state, row.price, row.priceError, row.reason], ['blocked', undefined, '', 'SSP 取价为 4.5']);

    core.editPrice(row, '4.50');
    assert.deepEqual([row.state, row.price, row.manual, row.reason, row.checked], ['ready', 4.5, false, '', true]);

    core.editPrice(rows.d4, '1');
    assert.equal(rows.d4.reason, '已手动修改，SSP 取价为 0.88');
    core.editPrice(rows.d4, '0.88');
    assert.deepEqual([rows.d4.manual, rows.d4.reason], [false, '中间值 0.875 按两位小数取整']);

    // Unticking a row is a choice that survives a cleared and retyped price.
    rows.d1.checked = false;
    core.editPrice(rows.d1, '');
    core.editPrice(rows.d1, '3');
    assert.deepEqual([rows.d1.state, rows.d1.price, rows.d1.checked], ['ready', 3, false]);
});

test('a placement without an SSP price becomes settable once a price is typed', async () => {
    const backend = createBackend();
    backend.state.ssp = backend.state.ssp.filter((item) => item.placement_id !== '2001');
    const row = byId((await load(backend)).rows).d4;
    row.checked = false;
    core.editPrice(row, '1.2');
    assert.deepEqual([row.state, row.price, row.manual, row.checked], ['ready', 1.2, true, true]);
    assert.equal(row.reason, '手动填写价格；SSP 媒体下找不到相同标识的位置');

    row.checked = false;
    core.editPrice(row, '1.25');
    assert.deepEqual([row.price, row.checked], [1.25, false]);
    core.editPrice(row, '0');
    assert.deepEqual([row.state, row.price, row.reason, row.checked], ['blocked', undefined, '交易价格必须大于 0', false]);
    core.editPrice(row, '');
    assert.deepEqual([row.state, row.priceError, row.reason], ['blocked', '', 'SSP 媒体下找不到相同标识的位置']);
    core.editPrice(row, '2');
    assert.deepEqual([row.state, row.price, row.checked], ['ready', 2, true]);
});

test('rows that failed to load or were already submitted cannot be re-priced', () => {
    for (const state of ['error', 'running', 'success', 'skipped', 'failed', 'partial', 'unrun', 'configured']) {
        const row = { id: 'x', state, price: 2, priceText: '2', reason: 'kept', checked: false };
        core.editPrice(row, '9');
        assert.deepEqual(row, { id: 'x', state, price: 2, priceText: '2', reason: 'kept', checked: false }, state);
    }
    assert.equal(core.editPrice(null, '9'), null);
});

test('the edited price is submitted as the price, identifier and name of the deal', async () => {
    const backend = createBackend();
    backend.state.ssp = backend.state.ssp.filter((item) => item.placement_id !== '2001');
    const result = await load(backend);
    const rows = byId(result.rows);
    result.rows.forEach((row) => { row.checked = row.state === 'ready'; });
    core.editPrice(rows.d1, '3.10');
    core.editPrice(rows.d4, '0.5');
    const selected = result.rows.filter((row) => row.state === 'ready' && row.checked);
    assert.deepEqual(selected.map((row) => row.id), ['d1', 'd2', 'd4']);
    await core.applyDeals({ request: backend.request, rows: selected, now: NOW });
    assert.deepEqual(selected.map((row) => [row.id, row.state, row.manual]), [['d1', 'success', true], ['d2', 'success', undefined], ['d4', 'success', true]]);
    assert.deepEqual(backend.paths(core.PATHS.addDeal).map(({ data }) => [data.supply_placement_id, data.deal, data.name, data.price, data.currency]), [
        ['d1', '3.1', '3.1', 3.1, 'USD'], ['d2', '4.5', '4.5', 4.5, 'USD'], ['d4', '0.5', '0.5', 0.5, 'USD']
    ]);
    assert.deepEqual(backend.paths(core.PATHS.addDeal)[0].data, core.buildDealPayload('d1', 3.1, NOW));
    assert.equal(backend.state.deals.get('d1')[0].price, 3.1);
});

test('a row without a usable price is never submitted', async () => {
    const backend = createBackend();
    const rows = [undefined, 0, -1, NaN, Infinity, '4.5', 1000000].map((price, index) => ({ id: `bad${index}`, price, state: 'ready' }));
    await core.applyDeals({ request: backend.request, rows, now: NOW });
    assert.ok(rows.every((row) => row.state === 'failed' && /写入前复查失败：交易价格无效/.test(row.reason)));
    assert.equal(backend.state.calls.length, 0);
});

test('reading reports every step so its progress can be shown', async () => {
    const backend = createBackend();
    const events = [];
    await load(backend, [], { onProgress: (info) => events.push(info) });
    assert.deepEqual(events, [
        { stage: 'supply' },
        { stage: 'placements', loaded: 0 },
        { stage: 'placements', loaded: 4 },
        { stage: 'deals', done: 0, total: 4 },
        { stage: 'deals', done: 1, total: 4 },
        { stage: 'deals', done: 2, total: 4 },
        { stage: 'deals', done: 3, total: 4 },
        { stage: 'deals', done: 4, total: 4 },
        { stage: 'ssp', loaded: 0 },
        { stage: 'ssp', loaded: 4 }
    ]);

    const many = createBackend();
    many.state.placements = Array.from({ length: 250 }, (_, index) => ({ id: `m${index}`, supply_id: 's1', supply_app_id: 'a1', name: `P${index}`, placement_id: `9${index}` }));
    const paged = [];
    await load(many, [], { onProgress: (info) => paged.push(info) });
    assert.deepEqual(paged.filter((info) => info.stage === 'placements').map((info) => info.loaded), [0, 100, 200, 250]);
    const deals = paged.filter((info) => info.stage === 'deals');
    assert.deepEqual(deals.map((info) => info.done), Array.from({ length: 251 }, (_, index) => index));
    assert.ok(deals.every((info) => info.total === 250));
});

test('progress counts placements whose deals could not be read and skips steps that do not run', async () => {
    const flaky = createBackend(({ path, options }) => {
        if (path === core.PATHS.deals && options.params.supply_placement_id === 'd2') throw new Error('网络错误');
        return undefined;
    });
    const events = [];
    await load(flaky, [], { onProgress: (info) => events.push(info) });
    assert.deepEqual(events.filter((info) => info.stage === 'deals').pop(), { stage: 'deals', done: 4, total: 4 });

    const done = createBackend();
    done.state.placements = done.state.placements.filter((item) => item.id === 'd3');
    const configured = [];
    await load(done, [], { onProgress: (info) => configured.push(info.stage) });
    assert.deepEqual(configured, ['supply', 'placements', 'placements', 'deals', 'deals']);

    const empty = createBackend();
    empty.state.placements = [];
    const none = [];
    assert.deepEqual((await load(empty, [], { onProgress: (info) => none.push(info) })).rows, []);
    assert.deepEqual(none, [{ stage: 'supply' }, { stage: 'placements', loaded: 0 }, { stage: 'placements', loaded: 0 }, { stage: 'deals', done: 0, total: 0 }]);

    const stopped = [];
    let allowed = true;
    const cancelled = createBackend();
    await assert.rejects(load(cancelled, [], { canContinue: () => allowed, onProgress: (info) => {
        stopped.push(info.stage);
        if (info.stage === 'deals') allowed = false;
    } }), /已取消/);
    assert.equal(stopped.includes('ssp'), false);
    assert.equal(cancelled.paths(core.PATHS.sspPlacements).length, 0);
});
