'use strict';

// Load the unpacked extension in a fresh profile. No page scripts are injected by Playwright.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { STORAGE_KEY, VERSION, settingsUrl } = require('../src/cms-extensions.js');

const dir = path.resolve(__dirname, '../dist/chrome');
const fixture = `<!doctype html><script>
    window.versionAtStartup = window.__apicmobCmsExtensionsVersion;
</script><div id="app"></div>`;

async function checkPlacementRemedy(context) {
    const page = await context.newPage();
    const writes = [];
    const rows = ['首页', '私有位置', '开屏', '插屏'].map((name, index) => ({
        name, id: 'p' + index, placement_id: 'display-' + index, publisher_id: 'pub',
        publisher_app_id: 'app', private: index === 1 ? 1 : 0
    }));
    await page.route('https://cms-ssp-api.apicmob.com/api/cms2/ssp/publisher/**', route => {
        const req = route.request();
        const url = new URL(req.url());
        const headers = { 'access-control-allow-origin': 'https://cms.apicmob.com',
            'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'x-token,content-type' };
        const send = list => route.fulfill({ headers, json: { code: 200, count: list.length, result: { list } } });
        if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
        if (url.pathname.endsWith('/app/all')) return send([{ id: 'app', name: '示例应用' }]);
        if (url.pathname.endsWith('/placement/index')) return send(rows);
        if (url.pathname.endsWith('/remedy/add')) {
            writes.push(req.postDataJSON());
            return send([]);
        }
        if (url.pathname.endsWith('/remedy/index')) {
            const id = url.searchParams.get('publisher_placement_id');
            return send([{ ...writes.find(w => w.publisher_placement_id === id), id: 'plan', is_valid: true }]);
        }
        return route.abort();
    });
    await page.goto('https://cms.apicmob.com/#/ssp/media-details?id=pub&interface=sdk');
    await page.evaluate(() => { document.cookie = 'appic_cms_main_version=fixture'; });
    await page.setContent(`<div class="appic-sp-show-row">
        <div class="appic-table-toolbar"><span>应用</span><div><input></div><button>新增</button></div>
        广告位名称 结算模式</div>`);
    const entry = page.getByRole('button', { name: '批量修正' });
    const prompt = page.getByRole('alertdialog');
    await entry.click();
    await prompt.getByText('请先选择应用').waitFor();
    await prompt.getByRole('button', { name: '知道了' }).click();
    await prompt.waitFor({ state: 'detached' });
    await page.locator('.appic-table-toolbar input').fill('示例应用');
    await entry.click();
    const all = page.getByRole('checkbox', { name: '全选位置' });
    await all.waitFor();
    const checked = page.locator('.apu-remedy-list tbody input:checked');
    assert.equal(await checked.count(), 3);
    await all.uncheck();
    assert.equal(await checked.count(), 0);
    await all.check();
    await page.getByRole('checkbox', { name: '开屏' }).uncheck();
    await page.locator('#apu-remedy-percent').fill('-12.5');
    await page.locator('#apu-remedy-expiry').fill('2099-01-01T23:59:59');
    const submit = page.getByRole('button', { name: '批量设置生效' });
    await submit.click();
    await prompt.getByText('确认批量修正').waitFor();
    for (const text of ['示例应用', '2 个', '-12.5%', '2099-01-01 23:59:59']) {
        await prompt.getByText(text, { exact: true }).waitFor();
    }
    await page.keyboard.press('Escape');
    await prompt.waitFor({ state: 'detached' });
    assert.equal(await checked.count(), 2);
    assert.equal(await page.locator('#apu-remedy-percent').inputValue(), '-12.5');
    await submit.click();
    await prompt.getByRole('button', { name: '返回修改' }).click();
    await prompt.waitFor({ state: 'detached' });
    await page.getByText(/已取消，未提交/).waitFor();
    assert.equal(writes.length, 0);
    await submit.click();
    await prompt.getByRole('button', { name: '确认生效' }).click();
    await page.getByText(/已生效 2 个/).waitFor();
    assert.deepEqual(writes.map(w => w.publisher_placement_id), ['p0', 'p3']);
    assert.equal(writes[0].valid_from, writes[1].valid_from);
    assert.ok(writes.every(w => w.remedy === -125));
    await page.close();
}

async function check(context) {
    context.setDefaultTimeout(6000);
    const errors = [];
    context.on('page', page => {
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', msg => {
            if (msg.type() === 'error' && msg.text().includes('[CMS 扩展]')) errors.push(msg.text());
        });
    });
    await context.route(/^https?:/, route => {
        if (route.request().resourceType() !== 'document') {
            errors.push(route.request().url());
            return route.abort();
        }
        return route.fulfill({ contentType: 'text/html', body: fixture });
    });

    const popup = await context.newPage();
    await popup.goto('chrome://extensions/');
    const id = await popup.locator('extensions-item').filter({ hasText: 'CMS 功能扩展' }).getAttribute('id');
    await popup.goto(`chrome-extension://${id}/popup.html`);
    const manifest = await popup.evaluate(() => chrome.runtime.getManifest());
    assert.equal(manifest.version, VERSION);
    assert.equal(manifest.action.default_popup, 'popup.html');
    assert.deepEqual(manifest.content_scripts.flatMap(script => script.matches).sort(),
        ['https://cms-dsp.apicmob.com/*', 'https://cms.apicmob.com/*']);
    async function openSettings(hostname) {
        const url = settingsUrl({ location: { hostname } });
        const [page] = await Promise.all([
            context.waitForEvent('page'),
            popup.locator(`a[href="${url}"]`).click()
        ]);
        await page.locator('#apicmob-cms-settings').waitFor();
        assert.equal(page.url(), url);
        assert.equal(await page.evaluate(() => window.versionAtStartup), VERSION);
        return page;
    }

    const cms = await context.newPage();
    await cms.goto('https://cms.apicmob.com/#/data-statistics/dynamic-report/1');
    assert.equal(await cms.evaluate(() => window.versionAtStartup), VERSION);
    // Simulate preferences already saved by the userscript.
    await cms.evaluate(key => localStorage.setItem(key, JSON.stringify({
        theme: 'ocean', features: { reportBack: false }
    })), STORAGE_KEY);
    await cms.reload();
    assert.equal(await cms.locator('html').getAttribute('data-apicmob-theme'), 'ocean');
    assert.equal(await cms.locator('#dynamic-report-back-btn').count(), 0);
    const mainSettings = await openSettings('cms.apicmob.com');
    assert.equal(await mainSettings.locator('#reportBack').isChecked(), false);
    await mainSettings.locator('#reportBack').check();
    await cms.locator('#dynamic-report-back-btn').waitFor();
    assert.equal(await cms.locator('#apicmob-cms-extensions-launcher').count(), 1);
    assert.equal(await mainSettings.locator('#dspDealBatch').count(), 0);

    const dsp = await openSettings('cms-dsp.apicmob.com');
    assert.equal(await dsp.locator('#dspDealBatch').isChecked(), true);
    assert.equal(await dsp.locator('#reportBack').count(), 0);
    assert.equal(await dsp.locator('#apicmob-cms-settings').getAttribute('data-theme'), 'default');
    await dsp.goto('https://cms-dsp.apicmob.com/');
    const launcher = dsp.locator('#apicmob-cms-extensions-launcher a');
    assert.equal(await launcher.getAttribute('href'), settingsUrl({ location: { hostname: 'cms-dsp.apicmob.com' } }));

    const other = await context.newPage();
    await other.goto('https://unrelated.example/');
    assert.equal(await other.evaluate(() => window.__apicmobCmsExtensions), undefined);
    await other.setContent('<iframe src="https://cms.apicmob.com/"></iframe>');
    assert.equal(await other.frames()[1].evaluate(() => window.__apicmobCmsExtensions), undefined);
    await checkPlacementRemedy(context);
    if (process.env.CHECK_SSP_UPLOAD) await require('./check-ssp-upload')(context);
    assert.deepEqual(errors, []);
}

(async () => {
    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        executablePath: process.env.CHROMIUM_PATH,
        args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`]
    });
    try {
        await check(context);
        console.log('Chrome extension OK');
    } finally {
        await context.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
