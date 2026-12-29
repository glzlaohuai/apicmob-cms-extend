(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./features/cms-themes.js'), require('./features/cms-theme-gallery.js'));
    } else if (typeof window !== 'undefined') {
        window.ApicmobCmsExtensions = factory(window.ApicmobCmsThemes, window.ApicmobThemeGallery);
    }
})(function createCmsExtensions(themes, createGallery) {
    'use strict';

    const STORAGE_KEY = 'apicmob-cms-extensions::settings';
    const VERSION = '1.15.0';
    const SETTINGS_PARAM = 'apicmob-cms-settings';
    const PENDING_KEY = 'apicmob-apply-template::pending';
    const DEFAULT_HOST = 'cms.apicmob.com';
    const versionSources = new WeakMap();
    const FEATURES = Object.freeze([
        Object.freeze({ id: 'sessionGuard', name: '登录态临时保护', location: '全站 / 自动退出前复核登录状态', icon: 'shield-check' }),
        Object.freeze({ id: 'reportBack', name: '动态报表返回按钮', location: '数据统计 / 动态报表详情', icon: 'arrow-left' }),
        Object.freeze({ id: 'moduleTemplate', name: '模组配置套用模板', location: '系统管理 / 模组配置编辑', icon: 'layers' }),
        Object.freeze({ id: 'placementBulk', name: 'SDK 广告位批量上传与修正', location: 'SSP / 媒体详情 / SDK 广告位', icon: 'upload' }),
        Object.freeze({ id: 'sdkOverviewLayout', name: 'SDK 配置总览布局', location: 'SDK / 配置管理 / 配置总览', icon: 'layers' }),
        Object.freeze({ id: 'integrationControl', name: '集成渠道控量展示', location: 'SDK / 集成 / 集成概览', icon: 'settings' }),
        Object.freeze({ id: 'integrationNaming', name: '集成模组渠道命名', location: 'SDK / 集成 / 集成详情', icon: 'layers' }),
        Object.freeze({ id: 'integrationBatch', name: '集成位置批量设置模组', location: 'SDK / 集成 / 集成概览', icon: 'layers' }),
        Object.freeze({ id: 'sdkResourceReplace', name: 'SDK 辅料替换', location: 'SDK / 配置 / 资源及配置详情 / 辅料与辅料2', icon: 'layers' }),
        Object.freeze({ id: 'sdkResourceDau', name: '引用配置昨日包日活', location: 'SDK / 配置 / 资源 / 引用配置', icon: 'layers', defaultEnabled: false, settingOnly: true }),
        Object.freeze({ id: 'moduleEditToolbar', name: '模组编辑布局', location: '系统管理 / 模组配置编辑', icon: 'settings' }),
        Object.freeze({ id: 'dspDealBatch', name: 'DSP 广告位批量优选交易', location: 'DSP / 流量管理 / 广告位', icon: 'layers', host: 'cms-dsp.apicmob.com' }),
        Object.freeze({ id: 'sdkGroupTools', name: 'SDK 功能组', location: 'SDK / 导航 / 功能组（模组字段、辅料、接口、集成位置，可关闭功能）', icon: 'layers' })
    ]);
    // Each CMS site keeps its own localStorage, so a feature belongs to exactly one host.
    const HOSTS = Object.freeze([...new Set(FEATURES.map(({ host = DEFAULT_HOST }) => host))]);

    function siteHost(win) {
        const hostname = win && win.location && win.location.hostname;
        return HOSTS.includes(hostname) ? hostname : DEFAULT_HOST;
    }

    function featuresFor(win) {
        const current = siteHost(win);
        return FEATURES.filter(({ host = DEFAULT_HOST }) => host === current);
    }

    // Lucide icons (ISC license); kept inline so the userscript works without a CDN.
    const ICON_PATHS = {
        'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M5 12h14"/>',
        layers: '<path d="m12.83 2.18 8.6 4.3a.58.58 0 0 1 0 1.04l-8.6 4.3a1.86 1.86 0 0 1-1.66 0l-8.6-4.3a.58.58 0 0 1 0-1.04l8.6-4.3a1.86 1.86 0 0 1 1.66 0"/><path d="m22 12-9.17 4.59a1.86 1.86 0 0 1-1.66 0L2 12"/><path d="m22 17-9.17 4.59a1.86 1.86 0 0 1-1.66 0L2 17"/>',
        upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
        settings: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
        'shield-check': '<path d="M20 13c0 5-8 9-8 9s-8-4-8-9V5l8-3 8 3z"/><path d="m9 12 2 2 4-4"/>',
        gear: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3"/><path stroke-width="3.3" d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
        check: '<path d="m20 6-11 11-5-5"/>'
    };

    function icon(name) {
        return `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
    }

    function normalizeSettings(value) {
        const source = value && value.features;
        const features = {};
        FEATURES.forEach(({ id, defaultEnabled = true }) => {
            features[id] = source && typeof source[id] === 'boolean' ? source[id] : defaultEnabled;
        });
        return { version: 1, theme: themes.normalize(value?.theme), features };
    }

    function readSettings(win) {
        try {
            return normalizeSettings(JSON.parse(win.localStorage.getItem(STORAGE_KEY)));
        } catch (error) {
            return normalizeSettings(null);
        }
    }

    function saveSettings(win, value) {
        const settings = normalizeSettings(value);
        win.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        return settings;
    }

    function settingsUrl(win) {
        return `https://${siteHost(win)}/?${SETTINGS_PARAM}=1`;
    }

    function isSettingsPage(location) {
        return new URLSearchParams(location.search).get(SETTINGS_PARAM) === '1';
    }

    function createVersionSource(win) {
        if (versionSources.has(win)) return versionSources.get(win);
        let observed = '';
        const requests = new WeakMap();
        const prototype = win.XMLHttpRequest?.prototype;
        if (typeof prototype?.open === 'function' && typeof prototype.setRequestHeader === 'function') {
            const open = prototype.open;
            const setHeader = prototype.setRequestHeader;
            prototype.open = function (method, url) {
                const result = open.apply(this, arguments);
                let cms = false;
                try {
                    const target = new URL(url, 'https://cms.apicmob.com/');
                    cms = ['https://cmsapi.apicmob.com', 'https://cms-sdk-api.apicmob.com', 'https://cms-ssp-api.apicmob.com',
                        'https://cms-dsp-api.apicmob.com'].includes(target.origin) && target.pathname.startsWith('/api/cms2/');
                } catch { /* An invalid URL must not change the captured CMS version. */ }
                requests.set(this, cms);
                return result;
            };
            prototype.setRequestHeader = function (name, value) {
                const result = setHeader.apply(this, arguments);
                if (requests.get(this) && String(name).toLowerCase() === 'x-token' && value) observed = String(value);
                return result;
            };
        }
        const getVersion = () => {
            if (observed) return observed;
            try {
                const entry = String(win.document.cookie || '').split(';').map((part) => part.trim())
                    .find((part) => part.startsWith('appic_cms_main_version='));
                return entry ? decodeURIComponent(entry.slice('appic_cms_main_version='.length)) : '';
            } catch { return ''; }
        };
        versionSources.set(win, getVersion);
        return getVersion;
    }

    function mountSettings(win, host) {
        if (host.shadowRoot) {
            return;
        }
        const root = host.attachShadow({ mode: 'open' });
        const settings = readSettings(win);
        const site = siteHost(win);
        const features = featuresFor(win);
        const preview = !HOSTS.includes(win.location.hostname);
        root.innerHTML = `
            <style>
                ${themes.choices.map((theme) => `
                    :host([data-theme="${theme.id}"]), .preview-${theme.id} { ${themes.variables(theme)} }
                `).join('')}
                :host {
                    display: block; min-height: 100vh;
                    background: radial-gradient(900px 380px at 50% 0%, color-mix(in srgb, var(--apic-wash) 55%, transparent), transparent 72%), var(--apic-canvas);
                    color: var(--apic-ink);
                    font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
                    letter-spacing: 0; color-scheme: light;
                }
                *, *::before, *::after { box-sizing: border-box; }
                a { color: inherit; text-decoration: none; }
                svg { display: block; flex: none; }
                .topbar {
                    position: sticky; top: 0; z-index: 10; min-height: 64px; padding: 10px 32px;
                    border-bottom: 1px solid color-mix(in srgb, var(--apic-line) 85%, transparent);
                    background: color-mix(in srgb, #ffffff 86%, var(--apic-canvas));
                    backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4);
                    box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
                    display: flex; align-items: center; gap: 16px;
                }
                .brand { display: flex; align-items: center; gap: 11px; font-size: 16px; font-weight: 650; letter-spacing: .2px; }
                .brand-mark {
                    display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px;
                    color: #ffffff; background: linear-gradient(155deg, var(--apic-accent), var(--apic-strong));
                    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .28), 0 2px 6px -1px color-mix(in srgb, var(--apic-accent) 40%, transparent);
                }
                .current {
                    display: inline-flex; align-items: center; gap: 5px;
                    padding: 4px 12px; border-radius: 999px;
                    background: color-mix(in srgb, var(--apic-wash) 55%, #ffffff);
                    border: 1px solid color-mix(in srgb, var(--apic-accent) 20%, var(--apic-line));
                    color: var(--apic-muted); font-size: 12.5px;
                }
                .current b { color: var(--apic-strong); font-weight: 600; }
                :host([data-skin]) .brand-mark {
                    background: var(--apic-relic, var(--apic-crest)) center / var(--apic-crest-size, 68%) no-repeat, linear-gradient(155deg, var(--apic-badge, var(--apic-logo)), color-mix(in srgb, var(--apic-badge, var(--apic-logo)) 80%, #000000));
                    box-shadow: var(--apic-rim), 0 2px 6px rgba(15, 23, 42, .18);
                    border-radius: var(--apic-control);
                }
                :host([data-skin]) .brand-mark svg { display: none; }
                :host([data-skin]) input:checked + .switch-track {
                    background: linear-gradient(180deg, color-mix(in srgb, var(--apic-light) 30%, var(--apic-accent)), var(--apic-strong));
                    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .26);
                }
                .back {
                    display: inline-flex; align-items: center; gap: 6px; padding: 6px 13px;
                    border-radius: 8px; border: 1px solid var(--apic-line); background: #ffffff;
                    color: var(--apic-ink); font-size: 13px; font-weight: 500; white-space: nowrap;
                    box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
                    transition: border-color .15s ease, color .15s ease, box-shadow .15s ease;
                }
                .back svg { width: 15px; color: var(--apic-muted); transition: color .15s ease, transform .15s ease; }
                .back:hover { color: var(--apic-accent); border-color: color-mix(in srgb, var(--apic-accent) 42%, var(--apic-line)); box-shadow: 0 2px 6px rgba(15, 23, 42, .06); }
                .back:hover svg { color: var(--apic-accent); transform: translateX(-1.5px); }
                .save-status { display: flex; align-items: center; gap: 5px; margin-left: auto; color: var(--apic-muted); font-size: 12.5px; }
                .save-status[data-error="true"] { color: #b42339; font-weight: 500; }
                .save-status[data-error="true"] svg { display: none; }
                .save-status svg { width: 15px; color: #16805c; }
                main { max-width: 1152px; margin: 0 auto; padding: 28px 32px 36px; }
                .heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px 16px; flex-wrap: wrap; margin-bottom: 16px; }
                h1, h2 { margin: 0; font-size: 20px; line-height: 1.4; font-weight: 650; letter-spacing: -.1px; }
                .hint, .count, footer { color: var(--apic-muted); font-size: 13px; }
                .count { padding: 2px 10px; border-radius: 999px; background: color-mix(in srgb, var(--apic-head) 75%, #ffffff); border: 1px solid var(--apic-line); font-size: 12px; font-weight: 500; }
                .switch-control input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; z-index: 1; cursor: pointer; }
                .features { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
                .feature {
                    display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; align-items: center; gap: 14px;
                    min-height: 78px; padding: 15px 18px; cursor: pointer;
                    background: #ffffff; border: 1px solid var(--apic-line); border-radius: 12px;
                    box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
                    transition: border-color .16s ease, box-shadow .16s ease, transform .16s ease;
                }
                .feature:only-child { grid-column: 1 / -1; }
                .feature:hover {
                    border-color: color-mix(in srgb, var(--apic-accent) 38%, var(--apic-line));
                    box-shadow: 0 6px 16px -6px rgba(15, 23, 42, .08);
                }
                .feature-icon {
                    display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px;
                    color: var(--apic-accent); background: var(--apic-wash);
                    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .65), inset 0 0 0 1px color-mix(in srgb, var(--apic-accent) 14%, transparent);
                }
                .feature-name { display: block; margin-bottom: 3px; font-size: 14.5px; font-weight: 600; color: var(--apic-ink); overflow-wrap: anywhere; }
                .feature-location { display: block; color: var(--apic-muted); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
                .switch-group { display: flex; align-items: center; gap: 10px; }
                .switch-state { min-width: 38px; text-align: right; color: var(--apic-muted); font-size: 12px; }
                .switch-control { position: relative; display: block; width: 42px; height: 24px; flex: none; }
                .switch-track { display: block; width: 42px; height: 24px; background: #c3cbd8; border-radius: 12px; box-shadow: inset 0 1px 2px rgba(15, 23, 42, .12); transition: background 140ms ease; }
                .switch-track::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; background: #ffffff; border-radius: 50%; box-shadow: 0 1px 3px rgba(15, 23, 42, .22); transition: transform 140ms ease; }
                input:checked + .switch-track { background: var(--apic-accent); }
                input:checked + .switch-track::after { transform: translateX(18px); }
                input:focus-visible + :is(.card, .switch-track) { outline: 2px solid var(--apic-accent); outline-offset: 3px; }
                footer { padding-top: 20px; text-align: right; font-size: 12px; opacity: .82; }
                @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; } }
                @media (max-width: 820px) {
                    .features { grid-template-columns: minmax(0, 1fr); }
                }
                @media (max-width: 740px) {
                    .topbar { min-height: 58px; gap: 8px 10px; flex-wrap: wrap; padding: 10px 18px; }
                    .current { font-size: 12px; padding: 3px 10px; }
                    .back { margin-left: auto; padding: 5px 10px; font-size: 12.5px; }
                    .save-status { order: 1; width: 100%; margin-left: 0; }
                    main { padding: 22px 18px 28px; }
                    .heading { margin-bottom: 14px; }
                    .hint { flex-basis: 100%; }
                    .feature { grid-template-columns: 34px minmax(0, 1fr) 42px; gap: 10px; padding: 13px 14px; min-height: 68px; }
                    .feature-icon { width: 34px; height: 34px; border-radius: 8px; }
                    .feature-name { font-size: 14px; }
                    .switch-state { display: none; }
                }
            </style>
            <header class="topbar">
                <div class="brand"><span class="brand-mark">${icon('settings')}</span>CMS 扩展</div>
                <span class="current">当前主题 <b data-current></b></span>
                <span class="save-status" role="status" aria-live="polite">${icon('check')}<span data-message>设置已加载</span></span>
                <a class="back" href="https://${site}/">${icon('arrow-left')}<span>${site === DEFAULT_HOST ? '返回 CMS' : '返回 DSP'}</span></a>
            </header>
            <main>
                <section id="gallery" aria-labelledby="theme-title"></section>
                <div class="heading"><h2>功能设置</h2><span class="count" data-count></span></div>
                <div class="features" role="group" aria-label="功能开关">
                    ${features.map((feature) => `
                        <label class="feature" for="${feature.id}">
                            <span class="feature-icon">${icon(feature.icon)}</span>
                            <span><span class="feature-name">${feature.name}</span><span class="feature-location">${feature.location}</span></span>
                            <span class="switch-group"><span class="switch-state" data-state="${feature.id}"></span><span class="switch-control"><input id="${feature.id}" type="checkbox" role="switch" aria-label="${feature.name}"><span class="switch-track"></span></span></span>
                        </label>`).join('')}
                </div>
                <footer>v${VERSION}</footer>
            </main>`;

        const gallery = createGallery(themes, root, icon, preview, (theme) => {
            persist({ ...readSettings(win), theme }, preview ? '已应用到本地预览' : '主题已应用');
        });

        function render(next) {
            host.dataset.theme = next.theme;
            const current = themes.choices.find(theme => theme.id === next.theme);
            host.toggleAttribute('data-skin', !!current.assets);
            root.querySelector('[data-current]').textContent = current.name;
            gallery.sync(next.theme);
            features.forEach(({ id }) => {
                root.getElementById(id).checked = next.features[id];
                root.querySelector(`[data-state="${id}"]`).textContent = next.features[id] ? '已启用' : '已关闭';
            });
            const count = features.filter(({ id }) => next.features[id]).length;
            root.querySelector('[data-count]').textContent = `${count} / ${features.length} 已启用`;
        }

        function showStatus(message, error = false) {
            root.querySelector('.save-status').dataset.error = String(error);
            root.querySelector('[data-message]').textContent = message;
        }

        function persist(next, message) {
            try {
                render(saveSettings(win, next));
                showStatus(message);
            } catch (error) {
                render(readSettings(win));
                showStatus('保存失败，请检查浏览器存储权限后重试', true);
            }
        }

        render(settings);
        root.querySelector('.features').addEventListener('change', ({ target }) => {
            const next = readSettings(win);
            if (!Object.hasOwn(next.features, target.id)) return;
            next.features[target.id] = target.checked;
            persist(next, '已保存');
        });
        win.addEventListener('storage', (event) => {
            if (event.key === STORAGE_KEY || event.key === null) {
                render(readSettings(win));
                showStatus('设置已同步');
            }
        });
        win.document.title = 'CMS 扩展 - 功能设置';
    }

    function hasPendingMigration(win) {
        try {
            const pending = JSON.parse(win.sessionStorage.getItem(PENDING_KEY));
            const params = new URLSearchParams(win.location.hash.split('?')[1] || '');
            return Boolean(pending && pending.moduleId && String(pending.moduleId) === params.get('id')
                && Date.now() - pending.ts <= 5 * 60 * 1000);
        } catch (error) {
            return false;
        }
    }

    function boot(win, factories) {
        if (!HOSTS.includes(win.location.hostname) || win.__apicmobCmsExtensions) {
            return;
        }
        win.__apicmobCmsExtensions = true;
        win.__apicmobCmsExtensionsVersion = VERSION;
        // Observe startup requests before any feature is enabled or creates a lazy API client.
        const getCmsVersion = createVersionSource(win);

        const document = win.document;
        const ready = (callback) => {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', callback, { once: true });
            } else {
                callback();
            }
        };

        if (isSettingsPage(win.location)) {
            const style = document.createElement('style');
            style.textContent = `
                html, html body { height: auto !important; overflow: visible !important; }
                html body { margin: 0 !important; padding: 0 !important; background: #f7f8fa !important; }
                body > :not(#apicmob-cms-settings) { display: none !important; }
            `;
            const hideCms = () => {
                if (!style.isConnected) document.documentElement?.appendChild(style);
            };
            hideCms();
            ready(() => {
                hideCms();
                const host = document.createElement('div');
                host.id = 'apicmob-cms-settings';
                document.body.appendChild(host);
                mountSettings(win, host);
            });
            return;
        }

        let settings = readSettings(win);
        const started = new Set();
        const watchers = new Set();
        const watch = (callback) => watchers.add(callback);
        const tick = () => watchers.forEach((callback) => {
            try {
                callback();
            } catch (error) {
                win.console.error('[CMS 扩展]', error);
            }
        });

        const siteFeatures = featuresFor(win);
        function applySettings() {
            themes.apply(document, settings.theme);
            siteFeatures.forEach(({ id, settingOnly }) => {
                if (settingOnly || started.has(id) || (!settings.features[id] && !(id === 'moduleTemplate' && hasPendingMigration(win)))) {
                    return;
                }
                try {
                    factories[id]({ isEnabled: () => settings.features[id], getCmsVersion,
                        isFeatureEnabled: (featureId) => settings.features[featureId] === true, watch, right: '76px' });
                    started.add(id);
                } catch (error) {
                    win.console.error(`[CMS 扩展] ${id} 启动失败`, error);
                }
            });
            tick();
        }

        applySettings();
        win.addEventListener('storage', (event) => {
            if (event.key === STORAGE_KEY || event.key === null) {
                settings = readSettings(win);
                applySettings();
            }
        });

        ready(() => {
            // At document-start the parser may not have created <html> yet.
            themes.apply(document, settings.theme);
            const host = document.createElement('div');
            host.id = 'apicmob-cms-extensions-launcher';
            host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:99998;width:40px;height:40px;';
            const root = host.attachShadow({ mode: 'open' });
            root.innerHTML = `<style>
                :host { color-scheme: light; }
                a {
                    display:grid; place-items:center; box-sizing:border-box; width:40px; height:40px;
                    border:1px solid color-mix(in srgb, var(--apic-line, #dce2e9) 85%, transparent);
                    border-radius:var(--apic-radius, 10px);
                    background: var(--apic-launch, #ffffff);
                    color:var(--apic-launch-ink, var(--apic-muted, #4b5e74));
                    box-shadow: var(--apic-rim, inset 0 1px 0 #ffffff), 0 4px 14px rgba(15, 23, 42, .14), 0 1px 3px rgba(15, 23, 42, .08);
                    transition: transform .16s ease, box-shadow .16s ease, border-color .16s ease, color .16s ease;
                }
                a svg:first-child { display:var(--apic-sliders, block); }
                a svg:last-child { display:var(--apic-gear, none); }
                a:hover {
                    transform: translateY(-1px);
                    color:var(--apic-metal, var(--apic-accent, #2563b8));
                    border-color:var(--apic-accent, #82afe2);
                    box-shadow: var(--apic-rim, inset 0 1px 0 #ffffff), 0 8px 20px rgba(15, 23, 42, .20), 0 2px 5px rgba(15, 23, 42, .10);
                }
                a:focus-visible { outline:2px solid var(--apic-accent, #2563b8); outline-offset:2px; }
            </style><a href="${settingsUrl(win)}" target="_blank" rel="noopener" title="CMS 扩展设置" aria-label="CMS 扩展设置">${icon('settings')}${icon('gear')}</a>`;
            document.body.appendChild(host);

            ['pushState', 'replaceState'].forEach((method) => {
                const original = win.history[method];
                win.history[method] = function () {
                    const result = original.apply(this, arguments);
                    win.setTimeout(tick, 0);
                    return result;
                };
            });
            win.addEventListener('hashchange', tick);
            win.addEventListener('popstate', tick);
            win.setInterval(tick, 500);
            tick();
        });
    }

    return { STORAGE_KEY, VERSION, SETTINGS_PARAM, FEATURES, HOSTS, featuresFor, normalizeSettings, readSettings, saveSettings, settingsUrl, isSettingsPage, createVersionSource, mountSettings, hasPendingMigration, boot };
});
