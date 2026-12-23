(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./features/cms-themes.js'));
    } else if (typeof window !== 'undefined') {
        window.ApicmobCmsExtensions = factory(window.ApicmobCmsThemes);
    }
})(function createCmsExtensions(themes) {
    'use strict';

    const STORAGE_KEY = 'apicmob-cms-extensions::settings';
    const VERSION = '1.11.0';
    const SETTINGS_PARAM = 'apicmob-cms-settings';
    const PENDING_KEY = 'apicmob-apply-template::pending';
    const DEFAULT_HOST = 'cms.apicmob.com';
    const versionSources = new WeakMap();
    const FEATURES = Object.freeze([
        Object.freeze({ id: 'sessionGuard', name: '登录态临时保护', location: '全站 / 自动退出前复核登录状态', icon: 'shield-check' }),
        Object.freeze({ id: 'reportBack', name: '动态报表返回按钮', location: '数据统计 / 动态报表详情', icon: 'arrow-left' }),
        Object.freeze({ id: 'moduleTemplate', name: '模组配置套用模板', location: '系统管理 / 模组配置编辑', icon: 'layers' }),
        Object.freeze({ id: 'placementBulk', name: 'SDK 广告位批量上传', location: 'SSP / 媒体详情 / SDK 广告位', icon: 'upload' }),
        Object.freeze({ id: 'sdkOverviewLayout', name: 'SDK 配置总览布局', location: 'SDK / 配置管理 / 配置总览', icon: 'layers' }),
        Object.freeze({ id: 'integrationControl', name: '集成渠道控量展示', location: 'SDK / 集成 / 集成概览', icon: 'settings' }),
        Object.freeze({ id: 'integrationNaming', name: '集成模组渠道命名', location: 'SDK / 集成 / 集成详情', icon: 'layers' }),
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

    // A scaled-down CMS workspace, using the same palette as the real page.
    function themePreview({ id }) {
        return `<svg class="preview" viewBox="0 0 216 116" aria-hidden="true">
            <defs>
                <linearGradient id="nav-${id}" x2="0" y2="1">
                    <stop stop-color="var(--apic-nav)"/><stop offset="1" stop-color="var(--apic-end)"/>
                </linearGradient>
            </defs>
            <rect width="216" height="116" fill="var(--apic-canvas)"/>
            <rect width="48" height="116" fill="url(#nav-${id})"/>
            <rect width="48" height="18" fill="var(--apic-logo)"/>
            <path fill="white" d="m7 10 4-6 4 6-4 3z"/><rect x="18" y="7" width="21" height="4" rx="2" fill="white" opacity=".86"/>
            <rect y="35" width="48" height="14" fill="var(--apic-active)"/>
            <rect y="35" width="2" height="14" fill="var(--apic-marker)"/>
            ${[20, 25, 14, 21, 17, 24].map((width, i) => `
                <g transform="translate(8 ${26 + 14 * i})" fill="var(--apic-${i === 1 ? 'marker' : 'menu'})" opacity="${i === 1 ? 1 : .72}">
                    <rect width="4" height="4" rx="1"/><rect x="8" y=".5" width="${width}" height="3" rx="1.5"/>
                </g>`).join('')}
            <rect x="48" width="168" height="18" fill="white"/>
            <g fill="var(--apic-muted)" opacity=".5">
                <rect x="57" y="7" width="6" height="4" rx="1"/><rect x="68" y="7" width="24" height="4" rx="2"/>
                <circle cx="191" cy="9" r="2"/>
            </g>
            <circle cx="203" cy="9" r="4.5" fill="var(--apic-accent)"/>
            <rect x="56" y="25" width="152" height="25" rx="3" fill="white"/>
            <g fill="none" stroke="var(--apic-line)">
                <rect x="63" y="32.5" width="42" height="10" rx="2"/><rect x="110" y="32.5" width="34" height="10" rx="2"/>
            </g>
            <rect x="172" y="32" width="29" height="11" rx="4" fill="var(--apic-accent)"/>
            <rect x="56" y="56" width="152" height="53" rx="3" fill="white"/>
            <rect x="61" y="61" width="142" height="9" rx="1" fill="var(--apic-head)"/>
            ${[31, 46, 38].map((width, i) => `
                <g transform="translate(64 ${76 + i * 12})">
                    <circle cx="2" cy="1.5" r="2.5" fill="var(--apic-accent)" opacity=".8"/>
                    <g fill="var(--apic-muted)" opacity=".35">
                        <rect x="8" width="${width}" height="3" rx="1.5"/><rect x="65" width="18" height="3" rx="1.5"/>
                        <rect x="93" width="16" height="3" rx="1.5"/>
                    </g>
                    <rect x="120" y="-2" width="16" height="7" rx="3.5" fill="var(--apic-${i === 1 ? 'line' : 'accent'})"/>
                    <circle cx="${i === 1 ? 124 : 132}" cy="1.5" r="2.3" fill="white"/>
                </g>`).join('')}
        </svg>`;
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
                :host { display: block; min-height: 100vh; background: var(--apic-canvas); color: var(--apic-ink); font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; letter-spacing: 0; color-scheme: light; }
                *, *::before, *::after { box-sizing: border-box; }
                a { color: inherit; text-decoration: none; }
                svg { display: block; flex: none; }
                .topbar { position: sticky; top: 0; z-index: 2; min-height: 68px; padding: 12px 32px; border-bottom: 1px solid var(--apic-line); background: #fff; display: flex; align-items: center; gap: 24px; }
                .brand { display: flex; align-items: center; gap: 12px; font-size: 16px; font-weight: 600; }
                .brand-mark { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; color: white; background: var(--apic-accent); }
                .back { display: flex; align-items: center; gap: 6px; color: var(--apic-muted); font-size: 13px; white-space: nowrap; }
                .back svg { width: 16px; }
                .back:hover { color: var(--apic-accent); }
                .save-status { display: flex; align-items: center; gap: 5px; margin-left: auto; color: var(--apic-muted); font-size: 12px; }
                .save-status[data-error="true"] { color: #b42339; }
                .save-status[data-error="true"] svg { display: none; }
                .save-status svg { width: 15px; color: #228059; }
                main { max-width: 1040px; margin: 0 auto; padding: 42px 32px 32px; }
                .heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px 16px; flex-wrap: wrap; margin-bottom: 18px; }
                h1, h2 { margin: 0; font-size: 21px; line-height: 1.4; font-weight: 600; }
                .hint, .count, footer { color: var(--apic-muted); font-size: 13px; }
                .themes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; margin-bottom: 38px; }
                .theme { position: relative; cursor: pointer; }
                .theme input, .switch-control input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; z-index: 1; cursor: pointer; }
                .card { display: block; overflow: hidden; border: 1px solid var(--apic-line); border-radius: 12px; background: #fff; box-shadow: 0 2px 5px #181e3306; transition: border-color .15s, box-shadow .15s; }
                .theme:hover .card { border-color: var(--apic-accent); box-shadow: 0 4px 12px #181e3312; }
                .theme input:checked + .card { border-color: var(--apic-accent); box-shadow: 0 0 0 1.5px var(--apic-accent); }
                .preview { width: 100%; height: auto; }
                .caption { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 13px 16px; font-weight: 500; border-top: 1px solid var(--apic-line); }
                .mark { display: grid; place-items: center; height: 18px; width: 18px; border: 1.5px solid #b4bcca; border-radius: 50%; color: transparent; }
                .mark svg { width: 13px; height: 13px; stroke-width: 3; }
                .theme input:checked + .card .mark { background: var(--apic-accent); border-color: transparent; color: white; }
                .theme input:checked + .card .caption { color: var(--apic-strong); font-weight: 600; }
                .features { padding: 0 24px; background: white; border: 1px solid var(--apic-line); border-radius: 14px; }
                .feature { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; align-items: center; gap: 16px; min-height: 86px; padding: 16px 0; cursor: pointer; }
                .feature + .feature { border-top: 1px solid var(--apic-line); }
                .feature-icon { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; color: var(--apic-accent); background: var(--apic-wash); }
                .feature-name { display: block; margin-bottom: 4px; font-size: 15px; font-weight: 500; overflow-wrap: anywhere; }
                .feature-location { display: block; color: var(--apic-muted); font-size: 12px; overflow-wrap: anywhere; }
                .switch-group { display: flex; align-items: center; gap: 12px; }
                .switch-state { min-width: 39px; color: var(--apic-muted); font-size: 12px; }
                .switch-control { position: relative; display: block; width: 40px; height: 24px; flex: none; }
                .switch-track { display: block; width: 40px; height: 24px; background: #b4bcca; border-radius: 12px; transition: background 120ms; }
                .switch-track::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; background: #fff; border-radius: 50%; box-shadow: 0 1px 3px #0002; transition: transform 120ms; }
                input:checked + .switch-track { background: var(--apic-accent); }
                input:checked + .switch-track::after { transform: translateX(16px); }
                input:focus-visible + :is(.card, .switch-track) { outline: 2px solid var(--apic-accent); outline-offset: 4px; }
                footer { padding-top: 16px; text-align: right; font-size: 12px; }
                @media (prefers-reduced-motion: reduce) { .card, .switch-track, .switch-track::after { transition: none; } }
                @media (max-width: 740px) {
                    .themes { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-bottom: 30px; }
                    .topbar { min-height: 60px; gap: 8px 12px; flex-wrap: wrap; padding: 12px 20px; }
                    .back { margin-left: auto; }
                    .save-status { order: 1; width: 100%; }
                    main { padding: 28px 20px; }
                    .heading { margin-bottom: 14px; }
                    .hint { flex-basis: 100%; }
                    .caption { padding: 10px 12px; }
                    .features { padding: 0 14px; }
                    .feature { grid-template-columns: 34px minmax(0, 1fr) 40px; gap: 10px; }
                    .feature-icon { width: 34px; height: 34px; }
                    .feature-name { font-size: 14px; }
                    .switch-state { display: none; }
                }
            </style>
            <header class="topbar">
                <div class="brand"><span class="brand-mark">${icon('settings')}</span>CMS 扩展</div>
                <span class="save-status" role="status" aria-live="polite">${icon('check')}<span data-message>设置已加载</span></span>
                <a class="back" href="https://${site}/">${icon('arrow-left')}<span>${site === DEFAULT_HOST ? '返回 CMS' : '返回 DSP'}</span></a>
            </header>
            <main>
                <div class="heading">
                    <h1 id="theme-title">界面主题</h1>
                    <span class="hint">${preview ? '仅在本地预览，不影响线上设置' : '选择后立即应用到本站已打开的标签页'}</span>
                </div>
                <div class="themes" role="radiogroup" aria-labelledby="theme-title">
                    ${themes.choices.map((theme) => `
                        <label class="theme">
                            <input type="radio" name="theme" id="theme-${theme.id}" value="${theme.id}">
                            <span class="card">
                                <span class="preview-${theme.id}">${themePreview(theme)}</span>
                                <span class="caption">${theme.name}<span class="mark">${icon('check')}</span></span>
                            </span>
                        </label>`).join('')}
                </div>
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

        function render(next) {
            host.dataset.theme = next.theme;
            root.getElementById(`theme-${next.theme}`).checked = true;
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

        render(settings);
        root.addEventListener('change', ({ target }) => {
            // Read again so a different settings tab cannot overwrite unrelated preferences.
            const next = readSettings(win);
            if (target.name === 'theme') {
                next.theme = target.value;
            } else if (Object.hasOwn(next.features, target.id)) {
                next.features[target.id] = target.checked;
            } else {
                return;
            }
            try {
                render(saveSettings(win, next));
                showStatus(target.name === 'theme' && !preview ? '主题已应用' : '已保存');
            } catch (error) {
                render(readSettings(win));
                showStatus('保存失败，请检查浏览器存储权限后重试', true);
            }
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
                a { display:grid; place-items:center; box-sizing:border-box; width:40px; height:40px; color:var(--apic-muted, #4b5e74); background:#fff; border:1px solid var(--apic-line, #dce2e9); border-radius:var(--apic-radius, 6px); box-shadow:0 2px 8px #0001; }
                a:hover { color:var(--apic-accent, #2563b8); border-color:var(--apic-accent, #82afe2); }
                a:focus-visible { outline:3px solid var(--apic-accent, #a2c7f0); outline-offset:2px; }
            </style><a href="${settingsUrl(win)}" target="_blank" rel="noopener" title="CMS 扩展设置" aria-label="CMS 扩展设置">${icon('settings')}</a>`;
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
