'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const extensions = require('./src/cms-extensions.js');
const themes = require('./src/features/cms-themes.js');
const fs = require('node:fs');
const path = require('node:path');
const allDisabled = Object.fromEntries(extensions.FEATURES.map(({ id }) => [id, false]));
const startable = extensions.FEATURES.filter(({ settingOnly, host }) => !settingOnly && !host);

function createHarness(initial) {
    const stored = new Map();
    const sessions = new Map();
    const listeners = new Map();
    const starts = [];
    const ticks = [];
    const errors = [];
    const runtimes = {};
    if (initial !== undefined) stored.set(extensions.STORAGE_KEY, JSON.stringify(initial));
    const win = {
        location: { hostname: 'cms.apicmob.com', search: '', hash: '#/dashboard' },
        document: { readyState: 'loading', addEventListener() {} },
        localStorage: {
            getItem: (key) => stored.get(key) || null,
            setItem: (key, value) => stored.set(key, value)
        },
        sessionStorage: { getItem: (key) => sessions.get(key) || null },
        console: { error: (...args) => errors.push(args) },
        addEventListener(name, handler) {
            const handlers = listeners.get(name) || [];
            handlers.push(handler);
            listeners.set(name, handlers);
        }
    };
    const factories = Object.fromEntries(extensions.FEATURES.map(({ id }) => [id, (runtime) => {
        starts.push(id);
        runtimes[id] = runtime;
        runtime.watch(() => ticks.push({ id, enabled: runtime.isEnabled() }));
    }]));
    function dispatch(key = extensions.STORAGE_KEY) {
        (listeners.get('storage') || []).forEach((listener) => listener({ key }));
    }
    return { win, stored, sessions, factories, starts, ticks, errors, runtimes, dispatch };
}

test('settings honor feature defaults and accept only known boolean switches', () => {
    assert.deepEqual(extensions.normalizeSettings(null), {
        version: 1,
        theme: 'default',
        features: { sessionGuard: true, reportBack: true, moduleTemplate: true, placementBulk: true, sdkOverviewLayout: true, integrationControl: true, integrationNaming: true, integrationBatch: true, sdkResourceReplace: true, sdkResourceDau: false, moduleEditToolbar: true, dspDealBatch: true, sdkGroupTools: true }
    });
    assert.deepEqual(extensions.normalizeSettings({
        features: { reportBack: false, moduleTemplate: 'false', placementBulk: 0, unknown: true }
    }).features, { sessionGuard: true, reportBack: false, moduleTemplate: true, placementBulk: true, sdkOverviewLayout: true, integrationControl: true, integrationNaming: true, integrationBatch: true, sdkResourceReplace: true, sdkResourceDau: false, moduleEditToolbar: true, dspDealBatch: true, sdkGroupTools: true });
});

test('theme is an optional, allowlisted setting independent of boolean switches', () => {
    const h = createHarness({ version: 1, features: { reportBack: false } });
    const legacy = extensions.readSettings(h.win);
    assert.equal(legacy.theme, 'default');
    for (const { id: theme } of themes.choices) {
        extensions.saveSettings(h.win, { ...legacy, theme });
        assert.deepEqual(extensions.readSettings(h.win), { ...legacy, theme });
    }
    for (const theme of ['unknown', '__proto__', [], { id: 'ocean' }, true, null]) {
        assert.deepEqual(extensions.normalizeSettings({ ...legacy, theme }), legacy);
    }
});

function createThemeDocument(win) {
    const attributes = new Map();
    const styles = [];
    const root = {
        setAttribute: (name, value) => attributes.set(name, value),
        getAttribute: (name) => attributes.get(name),
        removeAttribute: (name) => attributes.delete(name),
        appendChild: (style) => styles.push(style)
    };
    Object.assign(win.document, {
        documentElement: root,
        getElementById: (id) => styles.find((style) => style.id === id),
        createElement(tag) {
            assert.equal(tag, 'style');
            return { remove() { styles.splice(styles.indexOf(this), 1); } };
        }
    });
    return { styles, theme: () => attributes.get('data-apicmob-theme') };
}

test('theme gallery has four base choices and eight distinct illustrated workspaces', () => {
    assert.deepEqual(themes.groups, ['基础主题', '魔兽争霸', '迪士尼', '影之刃零']);
    assert.deepEqual(themes.groups.map(group => themes.choices.filter(theme => theme.group === group).length), [4, 3, 3, 2]);
    assert.equal(new Set(themes.choices.map(theme => theme.id)).size, 12);
    assert.equal(new Set(themes.choices.map(theme => theme.styles['brand-all'])).size, 12);
    assert.equal(new Set(themes.choices.map(theme => theme.styles['brand-icon'])).size, 12);
    for (const theme of themes.choices) {
        const sheet = themes.sheet(theme);
        assert.ok(sheet.includes('--apic-brand-all:url("data:image/svg+xml,'));
        assert.ok(sheet.includes('--apic-brand-icon:url("data:image/svg+xml,'));
        assert.match(sheet, /\.d2-theme-header \.logo-group img/);
    }
    const skins = themes.choices.filter(theme => theme.assets);
    assert.equal(new Set(skins.map(theme => theme.styles.frame)).size, 8);
    assert.equal(new Set(skins.map(theme => theme.assets.portrait)).size, 8);
    for (const theme of skins) {
        const preview = themes.sheet(theme, '.sample');
        assert.equal(preview, themes.sheet(theme).replaceAll('html[data-apicmob-theme]', '.sample'));
        assert.ok(preview.includes('--apic-portrait:'));
        assert.ok(preview.includes('--apic-scene:'));
        for (const file of Object.values(theme.assets)) {
            const webp = fs.readFileSync(path.join(__dirname, 'src/themes', file + '.webp'));
            assert.equal(webp.toString('ascii', 8, 12), 'WEBP');
        }
    }
});

test('switching skins replaces artwork, including when all features are disabled', () => {
    const h = createHarness({ theme: 'frost', features: allDisabled });
    const page = createThemeDocument(h.win);
    extensions.boot(h.win, h.factories);
    const style = page.styles[0];
    for (const { id, assets } of themes.choices.slice(1)) {
        extensions.saveSettings(h.win, { theme: id, features: allDisabled });
        h.dispatch();
        assert.equal(page.theme(), id);
        assert.equal(page.styles.length, 1);
        assert.equal(page.styles[0], style);
        assert.equal(style.textContent.includes('--apic-frame:'), !!assets);
        for (const skin of themes.choices.filter(theme => theme.assets)) {
            assert.equal(style.textContent.includes('/' + skin.id + '.webp'), id === skin.id);
        }
    }
    h.stored.set(extensions.STORAGE_KEY, JSON.stringify({ theme: 'invalid', features: allDisabled }));
    h.dispatch();
    assert.equal(page.theme(), undefined);
    assert.equal(page.styles.length, 0);
    assert.deepEqual(h.starts, []);
});

for (const hostname of extensions.HOSTS) {
    test(`theme applies before DOM ready on ${hostname}, syncs, and fully restores native styles`, () => {
        const h = createHarness({ theme: 'ocean', features: allDisabled });
        h.win.location.hostname = hostname;
        const page = createThemeDocument(h.win);
        extensions.boot(h.win, h.factories);
        assert.equal(page.theme(), 'ocean');
        assert.equal(page.styles.length, 1);
        const [style] = page.styles;
        assert.match(style.textContent, /\.appic-table-form-header/);
        assert.match(style.textContent, /\.vxe-table--header-wrapper/);
        assert.match(style.textContent, /\.el-button--primary/);
        extensions.saveSettings(h.win, { theme: 'celadon', features: allDisabled });
        h.dispatch('other');
        assert.equal(page.theme(), 'ocean');
        h.dispatch();
        h.dispatch();
        assert.equal(page.theme(), 'celadon');
        assert.equal(page.styles.length, 1);
        assert.equal(page.styles[0], style);
        extensions.saveSettings(h.win, { theme: 'default', features: allDisabled });
        h.dispatch();
        assert.equal(page.theme(), undefined);
        assert.equal(page.styles.length, 0);
        assert.deepEqual(h.starts, []);
        extensions.saveSettings(h.win, { theme: 'clay', features: allDisabled });
        h.dispatch();
        assert.equal(page.theme(), 'clay');
        h.stored.clear();
        h.dispatch(null);
        assert.equal(page.theme(), undefined);
        assert.equal(page.styles.length, 0);
    });
}

test('malformed or unavailable storage does not prevent default startup', () => {
    const harness = createHarness();
    harness.stored.set(extensions.STORAGE_KEY, '{broken');
    assert.equal(extensions.readSettings(harness.win).features.reportBack, true);
    Object.defineProperty(harness.win, 'localStorage', { get() { throw new Error('Access denied'); } });
    extensions.boot(harness.win, harness.factories);
    assert.equal(harness.starts.length, startable.length);
});

test('save failures are reported to the settings UI instead of silently succeeding', () => {
    const harness = createHarness();
    harness.win.localStorage.setItem = () => { throw new Error('Quota exceeded'); };
    assert.throws(() => extensions.saveSettings(harness.win, extensions.normalizeSettings(null)), /Quota exceeded/);
});

test('disabled features do not start until enabled by another tab', () => {
    const harness = createHarness({ features: { ...allDisabled, reportBack: true } });
    extensions.boot(harness.win, harness.factories);
    assert.deepEqual(harness.starts, ['reportBack']);
    extensions.saveSettings(harness.win, { features: { ...allDisabled, moduleTemplate: true } });
    harness.dispatch();
    assert.deepEqual(harness.starts, ['reportBack', 'moduleTemplate']);
    assert.equal(harness.runtimes.reportBack.isEnabled(), false);
    assert.equal(harness.runtimes.moduleTemplate.isEnabled(), true);
    harness.dispatch();
    assert.deepEqual(harness.starts, ['reportBack', 'moduleTemplate']);
});

test('storage clearing restores defaults while unrelated changes are ignored', () => {
    const harness = createHarness({ features: allDisabled });
    extensions.boot(harness.win, harness.factories);
    harness.stored.clear();
    harness.dispatch('some-other-setting');
    assert.equal(harness.starts.length, 0);
    harness.dispatch(null);
    assert.equal(harness.starts.length, startable.length);
});

test('duplicate script injection and non-CMS pages cannot start additional features', () => {
    const harness = createHarness();
    extensions.boot(harness.win, harness.factories);
    assert.equal(harness.win.__apicmobCmsExtensionsVersion, extensions.VERSION);
    extensions.boot(harness.win, harness.factories);
    assert.equal(harness.starts.length, startable.length);
    const other = createHarness();
    other.win.location.hostname = 'other.example';
    extensions.boot(other.win, other.factories);
    assert.equal(other.starts.length, 0);
});

test('each site starts only its own features and keeps its own switches', () => {
    const dsp = createHarness();
    dsp.win.location.hostname = 'cms-dsp.apicmob.com';
    extensions.boot(dsp.win, dsp.factories);
    assert.deepEqual(dsp.starts, ['dspDealBatch']);
    assert.equal(dsp.runtimes.dspDealBatch.isEnabled(), true);
    extensions.saveSettings(dsp.win, { features: { dspDealBatch: false } });
    dsp.dispatch();
    assert.equal(dsp.runtimes.dspDealBatch.isEnabled(), false);
    assert.deepEqual(dsp.starts, ['dspDealBatch']);

    const off = createHarness({ features: { dspDealBatch: false } });
    off.win.location.hostname = 'cms-dsp.apicmob.com';
    extensions.boot(off.win, off.factories);
    assert.deepEqual(off.starts, []);

    const cms = createHarness();
    extensions.boot(cms.win, cms.factories);
    assert.equal(cms.starts.includes('dspDealBatch'), false);
    assert.deepEqual(extensions.featuresFor(dsp.win).map(({ id }) => id), ['dspDealBatch']);
    assert.equal(extensions.featuresFor(cms.win).some(({ id }) => id === 'dspDealBatch'), false);
    assert.equal(extensions.featuresFor({ location: { hostname: '' } }).length, extensions.FEATURES.length - 1);
});

test('one failed feature does not prevent other features from starting or updating', () => {
    const harness = createHarness();
    harness.factories.reportBack = () => { throw new Error('Failed to boot'); };
    extensions.boot(harness.win, harness.factories);
    assert.deepEqual(harness.starts, ['sessionGuard', 'moduleTemplate', 'placementBulk', 'sdkOverviewLayout', 'integrationControl', 'integrationNaming', 'integrationBatch', 'sdkResourceReplace', 'moduleEditToolbar', 'sdkGroupTools']);
    assert.equal(harness.errors.length, 1);
    assert.deepEqual(harness.ticks.map(({ id }) => id), ['sessionGuard', 'moduleTemplate', 'placementBulk', 'sdkOverviewLayout', 'integrationControl', 'integrationNaming', 'integrationBatch', 'sdkResourceReplace', 'moduleEditToolbar', 'sdkGroupTools']);
});

test('disabled template feature still resumes an unexpired migration for the current module', () => {
    const harness = createHarness({ features: allDisabled });
    harness.win.location.hash = '#/system/custom-configuration/module-edit?id=new-module';
    harness.sessions.set('apicmob-apply-template::pending', JSON.stringify({ moduleId: 'new-module', ts: Date.now() }));
    extensions.boot(harness.win, harness.factories);
    assert.deepEqual(harness.starts, ['moduleTemplate']);
    assert.equal(harness.runtimes.moduleTemplate.isEnabled(), false);
});

test('expired migrations and migrations for another module do not activate disabled features', () => {
    const harness = createHarness();
    harness.win.location.hash = '#/system/custom-configuration/module-edit?id=module-1';
    const pendingKey = 'apicmob-apply-template::pending';
    harness.sessions.set(pendingKey, JSON.stringify({ moduleId: 'module-2', ts: Date.now() }));
    assert.equal(extensions.hasPendingMigration(harness.win), false);
    harness.sessions.set(pendingKey, JSON.stringify({ moduleId: 'module-1', ts: Date.now() - 6 * 60 * 1000 }));
    assert.equal(extensions.hasPendingMigration(harness.win), false);
});

test('settings links use a separate page without taking over CMS hash routes', () => {
    const url = new URL(extensions.settingsUrl());
    assert.equal(url.origin, 'https://cms.apicmob.com');
    assert.equal(url.hash, '');
    assert.equal(extensions.isSettingsPage(url), true);
    assert.equal(extensions.isSettingsPage({ search: '' }), false);
    assert.equal(extensions.isSettingsPage({ search: '?apicmob-cms-settings=0' }), false);
    const dsp = new URL(extensions.settingsUrl({ location: { hostname: 'cms-dsp.apicmob.com' } }));
    assert.equal(dsp.origin, 'https://cms-dsp.apicmob.com');
    assert.equal(extensions.isSettingsPage(dsp), true);
    assert.equal(new URL(extensions.settingsUrl({ location: { hostname: 'other.example' } })).origin, 'https://cms.apicmob.com');
});

test('integration display, naming and batch switches start and stop independently', () => {
    const harness = createHarness({ features: { ...allDisabled, integrationControl: true } });
    extensions.boot(harness.win, harness.factories);
    assert.deepEqual(harness.starts, ['integrationControl']);
    extensions.saveSettings(harness.win, { features: { ...allDisabled, integrationNaming: true } });
    harness.dispatch();
    assert.equal(harness.runtimes.integrationControl.isEnabled(), false);
    assert.equal(harness.runtimes.integrationNaming.isEnabled(), true);
    assert.deepEqual(harness.starts, ['integrationControl', 'integrationNaming']);
    extensions.saveSettings(harness.win, { features: { ...allDisabled, integrationBatch: true } });
    harness.dispatch();
    assert.equal(harness.runtimes.integrationNaming.isEnabled(), false);
    assert.equal(harness.runtimes.integrationBatch.isEnabled(), true);
    assert.deepEqual(harness.starts, ['integrationControl', 'integrationNaming', 'integrationBatch']);
});

test('yesterday DAU stays off for existing settings and changes through the existing feature runtime', () => {
    const harness = createHarness({ features: { sdkResourceReplace: true } });
    extensions.boot(harness.win, harness.factories);
    assert.equal(harness.runtimes.sdkResourceReplace.isFeatureEnabled('sdkResourceDau'), false);
    assert.equal(harness.starts.includes('sdkResourceDau'), false);
    extensions.saveSettings(harness.win, { features: { sdkResourceReplace: true, sdkResourceDau: true } });
    harness.dispatch();
    assert.equal(harness.runtimes.sdkResourceReplace.isFeatureEnabled('sdkResourceDau'), true);
    assert.equal(harness.starts.includes('sdkResourceDau'), false);
    assert.equal(extensions.readSettings(harness.win).features.sdkResourceDau, true);
    harness.stored.clear();
    harness.dispatch(null);
    assert.equal(harness.runtimes.sdkResourceReplace.isFeatureEnabled('sdkResourceDau'), false);
});

for (const initiallyEnabled of [true, false]) {
    test(`resource readers retain the startup version despite a stale cookie (initially enabled: ${initiallyEnabled})`, async () => {
        const resources = require('./src/features/sdk-resource-replace');
        const h = createHarness({ features: { ...allDisabled, sdkResourceReplace: initiallyEnabled } });
        class Xhr { open() {} setRequestHeader() {} }
        h.win.XMLHttpRequest = Xhr;
        h.win.AbortSignal = AbortSignal;
        h.win.document.cookie = 'appic_cms_main_version=8.3.1';
        const requests = [];
        h.win.fetch = async (_url, options) => {
            requests.push(options);
            return { ok: true, json: async () => options.headers['x-token'] === '8.3.2'
                ? { code: 200, count: 0, result: { list: [] } } : { code: 401, msg: 'token失效' } };
        };
        extensions.boot(h.win, h.factories);
        const startup = new Xhr();
        startup.open('GET', 'https://cms-sdk-api.apicmob.com/api/cms2/sdk/resource/index');
        startup.setRequestHeader('X-Token', '8.3.2');
        if (!initiallyEnabled) {
            extensions.saveSettings(h.win, { features: { ...allDisabled, sdkResourceReplace: true } });
            h.dispatch();
        }
        const runtime = h.runtimes.sdkResourceReplace;
        const readResources = resources.createRequest(h.win, 'sdk', runtime.getCmsVersion);
        const readReports = resources.createRequest(h.win, 'cms', runtime.getCmsVersion);
        await resources.allRows(readResources, '/sdk/resource/index');
        await readReports('/data/report/index');
        assert.equal(requests.length, 2);
        assert.ok(requests.every((request) => request.headers['x-token'] === '8.3.2' && request.credentials === 'include'));
        assert.equal(h.win.document.cookie, 'appic_cms_main_version=8.3.1');
    });
}

test('the shared version observer is installed once and only accepts headers sent to CMS API services', () => {
    const calls = [];
    class Xhr {
        open(...args) { calls.push(['open', this, ...args]); return 'opened'; }
        setRequestHeader(...args) {
            if (args[1] === 'rejected') throw new Error('native header rejected');
            calls.push(['header', this, ...args]);
            return 'set';
        }
    }
    const win = { document: { cookie: 'appic_cms_main_version=8.3.1' }, XMLHttpRequest: Xhr };
    const getVersion = extensions.createVersionSource(win);
    const hookedOpen = Xhr.prototype.open;
    assert.equal(extensions.createVersionSource(win), getVersion);
    assert.equal(Xhr.prototype.open, hookedOpen);
    assert.equal(getVersion(), '8.3.1');
    const request = new Xhr();
    assert.equal(request.open('GET', 'https://cms-sdk-api.apicmob.com/api/cms2/sdk/resource/index', true), 'opened');
    assert.equal(request.setRequestHeader('X-Token', '8.3.2'), 'set');
    assert.equal(getVersion(), '8.3.2');
    win.document.cookie = 'appic_cms_main_version=8.3.0';
    assert.equal(getVersion(), '8.3.2');
    assert.throws(() => request.setRequestHeader('x-token', 'rejected'), /native header rejected/);
    assert.equal(getVersion(), '8.3.2');
    for (const url of ['https://example.com/api/cms2/sdk/resource/index', 'https://cms-sdk-api.apicmob.com/other',
        'https://cms-sdk-api.apicmob.com.example.com/api/cms2/sdk/resource/index', 'http://cms-sdk-api.apicmob.com/api/cms2/sdk/resource/index']) {
        request.open('GET', url);
        request.setRequestHeader('x-token', '9.0.0');
        assert.equal(getVersion(), '8.3.2');
    }
    ['cmsapi', 'cms-ssp-api', 'cms-sdk-api', 'cms-dsp-api'].forEach((host, index) => {
        request.open('GET', `https://${host}.apicmob.com/api/cms2/list`);
        request.setRequestHeader('x-token', `8.4.${index}`);
        assert.equal(getVersion(), `8.4.${index}`);
    });
    assert.equal(calls[0][1], request);
    assert.deepEqual(calls[0].slice(2), ['GET', 'https://cms-sdk-api.apicmob.com/api/cms2/sdk/resource/index', true]);
});

test('unreadable or malformed version cookies do not break bootstrap or invent a CMS version', () => {
    const win = { document: { cookie: 'appic_cms_main_version=%invalid' } };
    const getVersion = extensions.createVersionSource(win);
    assert.equal(getVersion(), '');
    Object.defineProperty(win.document, 'cookie', { get() { throw new Error('cookie access denied'); } });
    assert.equal(getVersion(), '');
});
