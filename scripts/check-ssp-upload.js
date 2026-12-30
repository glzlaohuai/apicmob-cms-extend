'use strict';

// Optional real XLSX round trip with the unpacked extension. All CMS calls are intercepted.
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { HEADERS } = require('../src/features/ssp-placement-bulk-upload');

module.exports = async function checkSspUpload(context) {
    const page = await context.newPage();
    const writes = [];
    let sdkRequests = 0;
    const book = XLSX.utils.book_new();
    const input = [HEADERS, ['New', 'banner', 'cpm', 2], [], ['Bound', 'banner', 'cpm', 2],
        ['NoDSP', 'banner', 'cpm', 2], ['Paused', 'banner', 'cpm', 2]];
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(input), '广告位');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['保留']]), '说明');
    const original = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
    const placements = ['Bound-banner-2', '示例应用-NoDSP-banner-2', 'Paused-2'].map((name, i) => ({
        name, id: 'p' + i, placement_id: '00123456789012345' + i, publisher_id: 'pub', publisher_app_id: 'app',
        placement_type_id: 'type', width: 320, height: 50, private: 0, actions: '1,3,5',
        status: i === 2 ? 'suspend' : 'active', unit: 2, settlement: i === 2 ? [] : [{
            id: 'r' + i, publisher_placement_id: 'p' + i, unit: 2, settle: 2, settle_min: 0,
            settle_max: 0, valid_from: 0, valid_to: 0, country: 'ALL'
        }]
    }));
    const bound = new Set(['p0']);
    const app = { os: 'android', bundle_id: 'com.fixture' };
    const parent = { supply_id: 'supply', supply_app_id: 'app' };
    const network = { network_id: 'dsp', network_app_id: 'network-app' };
    let pending;
    const intercepted = new Promise(resolve => { pending = resolve; });
    let heldRequest;
    await page.route(/^https:\/\/cms-(ssp|sdk)-api\.apicmob\.com\//, async route => {
        const req = route.request();
        const url = new URL(req.url());
        const path = url.pathname.replace('/api/cms2/', '');
        const headers = { 'access-control-allow-origin': 'https://cms.apicmob.com',
            'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'x-token,content-type' };
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        if (path.startsWith('sdk/')) sdkRequests++;
        const send = (result, count) => route.fulfill({ headers, json: { code: 200, result, count } });
        const list = rows => send({ list: rows }, rows.length);
        const query = Object.fromEntries(url.searchParams);
        const id = query.id?.slice(1);
        if (req.method() === 'POST') {
            const body = req.postDataJSON();
            writes.push([path, body.id || body.publisher_placement_id || body.integration_id]);
            const target = placements.find(p => p.id === (body.id || body.publisher_placement_id));
            switch (path) {
            case 'ssp/publisher/placement/add':
                placements.push({ ...body, id: 'p3', placement_id: '001234567890123453', status: 'suspend', unit: 0 });
                // Simulate a successful server write with the tab frozen waiting for a response.
                heldRequest = route;
                pending();
                return;
            case 'ssp/publisher/placement/setSettlementMode': target.unit = body.unit; break;
            case 'ssp/publisher/placement/settlement/add': target.settlement.push({ ...body, id: 'r' + target.id }); break;
            case 'ssp/publisher/placement/status/update': target.status = body.status; break;
            case 'ssp/publisher/placement/sync': break;
            case 'sdk/integration/placement/add':
                assert.equal(body.network_placement_list[0].network_placement_id, 'n' + body.integration_id.slice(1));
                bound.add(body.integration_id.slice(1));
                break;
            default: throw new Error('Unexpected write ' + path);
            }
            return send({});
        }
        const candidates = placements.map(p => ({ id: 'n' + p.id, ...network, placement_id: p.placement_id,
            placement_type_type: 'banner', integration: ['c2s'], network_app_os: app.os, network_app_bundle_id: app.bundle_id }));
        switch (path) {
        case 'ssp/publisher/app/all': return list([{ id: 'app', name: '示例应用' }]);
        case 'ssp/publisher/app/detail': return send({ id: 'app', publisher_id: 'pub', ...app });
        case 'ssp/publisher/placement/type/all': return list([{ id: 'type', name: 'banner' }]);
        case 'ssp/publisher/placement/index': return list(placements.filter(p => p.name.includes(query.keyword)));
        case 'ssp/publisher/placement/settlement/index': return list(placements.find(p => p.id === query.publisher_placement_id).settlement);
        case 'sdk/supply/all': return list([{ id: 'supply', publisher_id: 'pub' }]);
        case 'sdk/supply/app/index': return list([{ id: 'app', supply_id: 'supply', ...app }]);
        case 'sdk/network/all': return list([{ id: 'dsp', network: 'appicdsp' }]);
        case 'sdk/supply/placement/index': return list(placements.map(p => ({ id: p.id, ...parent, placement_id: p.placement_id,
            type: 'banner', supply_app_os: app.os, supply_app_bundle_id: app.bundle_id })));
        case 'sdk/integration/index': return list(placements.map(p => ({ id: 'i' + p.id, ...parent,
            supply_placement_id: p.id, supply_placement_placement_id: p.placement_id })));
        case 'sdk/integration/detail': return send({ id: query.id, ...parent, supply_placement_id: id });
        case 'sdk/integration/detail/list': return send([{ id: 'c' + id, integration_id: query.id, cohort_id: '',
            cohort_placement_list: bound.has(id) ? [{ network_placement_id: 'n' + id, integration: 'c2s',
                integration_id: query.id, integration_channel_id: 'c' + id }] : [] }]);
        case 'sdk/network/app/index': return list([{ id: network.network_app_id, network_id: 'dsp', supply_app_id: 'app', ...app }]);
        case 'sdk/network/placement/index':
        case 'sdk/integration/placement/add/index': return list(candidates);
        default: throw new Error('Unexpected read ' + path);
        }
    });

    const button = name => page.getByRole('button', { name, exact: true });
    const upload = async buffer => {
        await page.locator('[data-role=file]').setInputFiles({ name: '上传.xlsx',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
    };
    const open = async () => {
        await page.addScriptTag({ path: require.resolve('xlsx/dist/xlsx.full.min.js') });
        await page.evaluate(() => { document.cookie = 'appic_cms_main_version=fixture'; });
        await page.setContent(`<div class="appic-sp-show-row"><div class="appic-table-toolbar">
            <span>应用</span><div><input value="示例应用"></div><button>新增</button></div>广告位名称 结算模式</div>`);
        await button('批量上传').click();
    };
    await page.goto('https://cms.apicmob.com/#/ssp/media-details?id=pub&interface=sdk');
    await open();
    await page.locator('[data-role=prefix]').fill('前缀');
    const dsp = page.locator('[data-role=auto-dsp]');
    await dsp.uncheck();
    await upload(original);
    await page.getByText(/已配置 2 条/).waitFor();
    assert.equal(sdkRequests, 0);
    await dsp.check();
    await page.getByText('DSP 已绑定', { exact: true }).waitFor();
    const [before] = await Promise.all([page.waitForEvent('download'), button('下载结果 Excel').click()]);
    const preview = XLSX.readFile(await before.path()).Sheets.广告位;
    assert.equal(preview.H4.v, placements[0].placement_id);
    assert.equal(preview.H5.v, placements[1].placement_id);
    assert.equal(preview.H6.v, placements[2].placement_id);
    assert.ok(!preview.H2?.v);
    assert.deepEqual(writes, []);
    await button('继续配置 2 条').click();
    await button('确认执行').click();
    await Promise.race([intercepted, page.waitForTimeout(5000).then(() => assert.fail('add was not intercepted'))]);
    await page.reload();
    await heldRequest.abort().catch(() => {});
    await open();
    await upload(original);
    await page.getByText('DSP 已绑定', { exact: true }).waitFor();
    assert.equal(await page.locator('[data-role=prefix]').inputValue(), '前缀');
    assert.equal(await page.getByRole('checkbox', { name: '选择第 6 行' }).isChecked(), false);
    await page.getByRole('checkbox', { name: '选择第 6 行' }).check();
    await button('继续配置 3 条').click();
    const [after] = await Promise.all([page.waitForEvent('download'), button('确认执行').click()]);
    const result = XLSX.readFile(await after.path());
    assert.equal(result.Sheets.说明.A1.v, '保留');
    assert.equal(result.Sheets.广告位.H2.t, 's');
    assert.equal(result.Sheets.广告位.H2.v, placements[3].placement_id);
    assert.equal(result.Sheets.广告位.H3, undefined);
    const expectedWrites = [
        ['ssp/publisher/placement/add', undefined],
        ['ssp/publisher/placement/setSettlementMode', 'p3'],
        ['ssp/publisher/placement/settlement/add', 'p3'],
        ['ssp/publisher/placement/status/update', 'p3'],
        ['ssp/publisher/placement/sync', 'p3'],
        ['sdk/integration/placement/add', 'ip3'],
        ['sdk/integration/placement/add', 'ip1'],
        ['ssp/publisher/placement/settlement/add', 'p2'],
        ['ssp/publisher/placement/status/update', 'p2'],
        ['ssp/publisher/placement/sync', 'p2'],
        ['sdk/integration/placement/add', 'ip2']
    ];
    assert.deepEqual(writes, expectedWrites);
    await upload(XLSX.write(result, { type: 'buffer', bookType: 'xlsx' }));
    await page.getByText('已配置 4 条', { exact: true }).waitFor();
    await button('重新拉取进度').click();
    await page.getByText('已配置 4 条', { exact: true }).waitFor();
    assert.equal(await button('无待处理行').isDisabled(), true);
    assert.deepEqual(writes, expectedWrites);
    await page.close();
};
