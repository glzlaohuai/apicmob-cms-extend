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
