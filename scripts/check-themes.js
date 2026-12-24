'use strict';

// Optional end-to-end check. All documents are fixtures, including both origins.
// Playwright provides an isolated profile. No account or running CMS is needed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const extensions = require('../src/cms-extensions.js');
const themes = require('../src/features/cms-themes.js');

const fixture = `<!doctype html><meta charset="utf-8">
<style>
body{margin:0;font:14px/1.6 system-ui}
.d2-layout-header-aside-group{display:grid;grid-template-columns:210px 1fr;grid-template-rows:60px 1fr;height:100vh}
.d2-theme-header{grid-column:span 2;display:grid;grid-template-columns:210px 1fr;height:60px}
.logo-group{display:flex;align-items:center;justify-content:center;gap:6px;background:#727cf5;color:white}
.el-menu-item,.appic-header-right,.appic-table-form-header,.appic-content,.dlg-head,.adb-head{padding:16px 20px}
.appic-content,.appic-table-form-header{margin:16px}
.el-button,.el-input__inner{height:32px;border:1px solid #eee;padding:0 18px}
.el-button--danger{background-color:rgb(220,30,40);color:white}
.el-table,.vxe-table{width:100%;table-layout:fixed;text-align:left;border-collapse:collapse;background:white}
td,th{padding:8px 12px}
.fixed{position:sticky;left:0;background:white}
.list{height:215px;overflow:auto}
.el-select-dropdown,.adb-modal,.apicmob-dialog{margin:24px;padding:0 0 18px;background:white}
</style>
<div class="d2-layout-header-aside-group">
    <div class="d2-theme-header">
        <div class="logo-group"><div><div class="bage-wrapper"><img data-logo-open src="data:image/gif;base64,R0lGODlhAQABAAAAACw=#/logo/all.png"><span class="suffix-bage">DSP</span></div><img data-logo-collapsed src="data:image/gif;base64,R0lGODlhAQABAAAAACw=#/logo/icon-only.png" hidden><div>v8.3.4</div></div></div>
        <div class="appic-header-right">CMS　/　应用管理</div>
    </div>
    <div class="d2-theme-container-aside"><div class="el-menu"><div class="el-menu-item">数据统计</div><div class="el-menu-item is-active">应用管理</div></div></div>
    <div class="d2-container-full">
    <div class="appic-table-form-header">
        <input class="el-input__inner" placeholder="应用名称"> <button class="el-button el-button--primary">查询</button>
        <button class="el-button el-button--danger">删除</button>
    </div>
    <div class="appic-content"><div class="list"><table class="el-table">
    <thead><tr><th>应用 ID</th><th>应用名称</th><th>状态</th></tr></thead>
    <tbody class="el-table__body">${Array.from({ length: 40 }, (_, i) =>
        '<tr><td class="fixed">' + (1000 + i) + '</td><td>示例应用</td><td style="background-color:rgb(236,252,231)">正常</td></tr>').join('')}</tbody></table></div>
    <table class="vxe-table"><thead class="vxe-table--header-wrapper"><tr><th>应用 ID</th><th>平台</th></tr></thead></table></div>
    <div class="apicmob-dialog"><div class="dlg-head">辅料替换</div></div><div class="adb-modal"><div class="adb-head">批量优选交易</div></div>
    </div>
</div>
<div class="el-select-dropdown">全部平台</div>`;

async function checkSite(browser, hostname) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 925 }, reducedMotion: 'reduce' });
    const unexpected = [];
    const errors = [];
    const base = 'https://' + hostname + '/';
    const settings = base + '?' + extensions.SETTINGS_PARAM + '=1';
    await context.route('**/*', route => {
        if (![settings, base].includes(route.request().url())) {
            unexpected.push(route.request().url());
            return route.abort();
        }
        return route.fulfill({ contentType: 'text/html', body: fixture });
    });
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    context.setDefaultTimeout(4000);
    await context.addInitScript(({ key, features }) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ features }));
    }, { key: extensions.STORAGE_KEY, features: Object.fromEntries(extensions.FEATURES.map(f => [f.id, false])) });
    await context.addInitScript({ path: path.resolve(__dirname, '../cms-extensions.user.js') });
    const [page, other, cms] = await Promise.all([settings, settings, base].map(async url => {
        const tab = await context.newPage();
        await tab.goto(url);
        return tab;
    }));
    const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), extensions.STORAGE_KEY);
    const pick = async (tab, id) => {
        const { group } = themes.choices.find(t => t.id === id);
        await tab.locator('[data-group="' + group + '"]').click();
        await tab.locator('#theme-' + id).check();
    };
    const active = async id => {
        await cms.waitForFunction(value => document.documentElement.getAttribute('data-apicmob-theme') === value, id);
        await page.locator('#apicmob-cms-settings[data-theme="' + (id || 'default') + '"]').waitFor();
    };
    const geometry = () => cms.evaluate(() => ['.el-button--primary', '.el-input__inner', 'tbody td:nth-child(2)', '.fixed', '.list']
        .map(selector => { const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect(); return [x, y, width, height]; }));
    const before = await geometry();
    await cms.locator('.list').evaluate(list => { list.scrollTop = 160; });
    const scrolled = await geometry();
    assert.ok(scrolled[2][1] < before[2][1]);
    await cms.locator('.list').evaluate(list => { list.scrollTop = 0; });
    await pick(page, 'frost');
    assert.equal((await saved()).theme, undefined);
    await page.locator('.switch-control input').first().check();
    assert.equal((await saved()).theme, 'default');
    assert.equal(await page.locator('#theme-frost').isChecked(), true);
    await pick(other, 'magic');
    await other.locator('.apply').click();
    await active('magic');
    assert.equal(await page.locator('#theme-frost').isChecked(), true);
    await page.locator('.cancel').click();
    assert.equal(await page.locator('#theme-magic').isChecked(), true);
    await pick(page, 'ink');
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; });
    await page.locator('.apply').click();
    assert.equal(await page.locator('.save-status').getAttribute('data-error'), 'true');
    assert.equal((await saved()).theme, 'magic');
    await page.reload();
    assert.equal(await page.locator('#theme-magic').isChecked(), true);
    await page.locator('.switch-control input').first().uncheck();

    for (const { id, assets } of themes.choices.slice(1)) {
        await pick(page, id);
        const sample = page.locator('.sample');
        const portrait = await sample.locator('.d2-theme-container-aside').evaluate(node => getComputedStyle(node).backgroundImage);
        const sampleLogo = await sample.locator('.logo-group img').evaluate(node => getComputedStyle(node).content);
        assert.equal(portrait.includes('data:image/webp;base64,'), !!assets, id);
        assert.ok(sampleLogo.includes('data:image/svg+xml,'), id);
        await sample.locator('[data-detail="0"]').click();
        assert.ok(await sample.locator('dialog').isVisible());
        await page.keyboard.press('Escape');
        await page.locator('.apply').click();
        await active(id);
        await other.locator('#apicmob-cms-settings[data-theme="' + id + '"]').waitFor();
        assert.deepEqual(await geometry(), before, id);
        const state = await cms.evaluate(() => {
            const style = selector => getComputedStyle(document.querySelector(selector));
            return {
                sidebar: style('.d2-theme-container-aside').backgroundImage,
                logoOpen: style('[data-logo-open]').content,
                logoCollapsed: style('[data-logo-collapsed]').content,
                danger: style('.el-button--danger').backgroundColor,
                cell: style('tr td:last-child').backgroundColor,
                art: ['.appic-table-form-header', '.el-button--primary', '.vxe-table--header-wrapper', '.dlg-head', '.adb-head']
                    .map(selector => style(selector).backgroundImage !== 'none'),
                count: document.querySelectorAll('#apicmob-cms-theme-style').length
            };
        });
        assert.equal(state.sidebar, portrait);
        assert.equal(state.logoOpen, sampleLogo, id);
        assert.ok(state.logoCollapsed.includes('data:image/svg+xml,') && state.logoCollapsed !== state.logoOpen, id);
        assert.deepEqual(state.art, Array(5).fill(!!assets), id);
        assert.equal(state.danger, 'rgb(220, 30, 40)');
        assert.equal(state.cell, 'rgb(236, 252, 231)');
        assert.equal(state.count, 1);
        await cms.locator('.list').evaluate(list => { list.scrollTop = 160; });
        assert.deepEqual(await geometry(), scrolled);
        await cms.locator('.list').evaluate(list => { list.scrollTop = 0; });
        const launcher = cms.locator('#apicmob-cms-extensions-launcher');
        assert.equal(await launcher.locator('svg:last-child').isVisible(), !!assets);
        assert.equal(await launcher.locator('a').getAttribute('href'), settings);
        if (process.env.THEME_SCREENSHOTS && assets) {
            for (const [name, tab] of [['settings', page], ['cms', cms]]) {
                await tab.screenshot({ path: path.join(process.env.THEME_SCREENSHOTS, hostname + '-' + id + '-' + name + '.png') });
            }
        }
    }
    for (const width of [1024, 768, 375]) {
        await page.setViewportSize({ width, height: 800 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await page.locator('.sample select').selectOption('iOS');
    await page.locator('.sample [type=submit]').click();
    assert.equal(await page.locator('[data-row]:visible').count(), 1);
    await page.locator('.sample [type=reset]').click();
    assert.equal(await page.locator('[data-row]:visible').count(), 3);
    await pick(page, 'default');
    await page.locator('.apply').click();
    await active(null);
    assert.equal(await cms.locator('#apicmob-cms-theme-style').count(), 0);
    assert.equal(await cms.locator('[data-logo-open]').evaluate(node => getComputedStyle(node).content), 'normal');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    await context.close();
    console.log(hostname, 'OK');
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        for (const host of extensions.HOSTS) await checkSite(browser, host);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
