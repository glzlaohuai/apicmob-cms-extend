(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./cms-skins.js'));
    } else if (typeof window !== 'undefined') {
        window.ApicmobCmsThemes = factory(window.ApicmobCmsSkins);
    }
})(function createCmsThemes(skins) {
    'use strict';

    const STYLE_ID = 'apicmob-cms-theme-style';
    const ATTRIBUTE = 'data-apicmob-theme';
    const WORDMARK = 'M2.5 0H15V3H3.5V6H13.2C14.3 6 15 6.7 15 7.8V12.5C15 13.9 13.9 15 12.5 15H0V12H11.5V9H1.8C.7 9 0 8.3 0 7.2V2.5C0 1.1 1.1 0 2.5 0ZM18 0H22L26.5 6.2L31 0H35L28.3 9V15H24.7V9ZM39.5 0H52V3H40.5V6H50.2C51.3 6 52 6.7 52 7.8V12.5C52 13.9 50.9 15 49.5 15H37V12H48.5V9H38.8C37.7 9 37 8.3 37 7.2V2.5C37 1.1 38.1 0 39.5 0ZM55 0H70V3H64.3V15H60.7V3H55ZM73 0H87V3H76.5V6H85.5V9H76.5V12H87V15H73ZM90 0H94.2L100 8.2L105.8 0H110V15H106.5V5.4L101.2 12.8H98.8L93.5 5.4V15H90Z';

    // Re-lights the authentic 3-ribbon interlocking isometric hexagon & SYSTEM
    // wordmark in each base theme's palette for both expanded & collapsed states.
    function baseLogo([c1, c2, c3, c4], textInk, open) {
        const width = open ? 156 : 34;
        const word = open ? `<g transform="translate(44 11.5) skewX(-10)" fill="${textInk}"><path d="${WORDMARK}"/></g>` : '';
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="38" viewBox="0 0 ${width} 38"><defs>
            <linearGradient id="cb1" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
            <linearGradient id="cb2" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient>
            <linearGradient id="cb3" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c1}"/><stop offset="1" stop-color="${c4}"/></linearGradient>
            </defs>
            <path fill="url(#cb1)" d="M17 1.5L31.5 9.8V24.5L25.2 28.1V13.4L13.5 6.7V3.5Z"/><path fill="${c4}" opacity=".35" d="M25.2 13.4L31.5 9.8V24.5L25.2 28.1Z"/>
            <path fill="url(#cb2)" d="M13.5 6.7L19.8 10.3L8.8 16.6V27.6L2.5 24V13Z"/><path fill="${c1}" opacity=".42" d="M2.5 13L13.5 6.7L19.8 10.3L8.8 16.6Z"/>
            <path fill="url(#cb3)" d="M8.8 24L17 28.7L25.2 24L31.5 27.6L17 36L2.5 27.6Z"/><path fill="${c4}" opacity=".4" d="M17 28.7L31.5 20.4V27.6L17 36Z"/>
            ${word}</svg>`;
        return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    }

    // The native palette is only used by the settings page and its thumbnail.
    const choices = [
        {
            id: 'default', name: '原生', cube: ['#a5f3fc', '#f472b6', '#c084fc', '#4f46e5'], colors: {
                nav: '#6875f5', end: '#5865e8', logo: '#5d69ea', menu: '#eef0ff', active: '#ffffff24', marker: '#ffffff',
                accent: '#5462dc', strong: '#424fc4', wash: '#eef0ff', canvas: '#f5f7fb', head: '#f0f3f9',
                ink: '#1e2438', muted: '#646e84', line: '#e1e6f0', radius: '8px', control: '6px'
            }
        },
        {
            id: 'ocean', name: '深海蓝', cube: ['#bae6fd', '#60a5fa', '#2563eb', '#1e40af'], colors: {
                nav: '#111d32', end: '#0a1220', logo: '#0e182a', menu: '#c8d4e9', active: '#1d3b6e', marker: '#93c5fd',
                accent: '#2563eb', strong: '#1d4ed8', wash: '#eff6ff', canvas: '#f4f7fb', head: '#ecf1f8',
                ink: '#0f172a', muted: '#55657e', line: '#dbe3ef', radius: '10px', control: '6px'
            }
        },
        {
            id: 'celadon', name: '青瓷绿', cube: ['#a7f3d0', '#2dd4bf', '#0d7664', '#0f5449'],
            styles: { 'logo-ink': '#123831', 'logo-tag': '#0d7664', 'logo-tag-ink': '#ffffff' },
            colors: {
                nav: '#dfefe9', end: '#ecf5f1', logo: '#d4eae2', menu: '#234e46', active: '#ffffffeb', marker: '#0b6e5c',
                accent: '#0d7664', strong: '#095c4e', wash: '#e5f5ef', canvas: '#f3f8f6', head: '#eaf3ef',
                ink: '#13322c', muted: '#4d6b64', line: '#d4e5df', radius: '10px', control: '7px'
            }
        },
        {
            id: 'clay', name: '赤陶橙', cube: ['#fed7aa', '#fb923c', '#c25127', '#7c2d12'],
            styles: { 'logo-ink': '#fff7f0' },
            colors: {
                nav: '#2d1f1c', end: '#1b1210', logo: '#241816', menu: '#eadbd3', active: '#5e2f23', marker: '#fdba8c',
                accent: '#c25127', strong: '#9e3e1b', wash: '#fff1ea', canvas: '#f8f5f0', head: '#f2ece4',
                ink: '#281c18', muted: '#6e5a50', line: '#e5dcd2', radius: '8px', control: '6px'
            }
        }
    ].map(({ cube, styles, ...theme }) => {
        const ink = styles?.['logo-ink'] || '#ffffff';
        return {
            ...theme,
            group: '基础主题',
            styles: { ...styles, 'brand-all': baseLogo(cube, ink, true), 'brand-icon': baseLogo(cube, ink, false) }
        };
    }).concat(skins);
    const groups = [...new Set(choices.map(theme => theme.group))];

    function normalize(id) {
        return choices.some((theme) => theme.id === id) ? id : 'default';
    }

    function variables(theme) {
        return Object.entries({ ...theme.colors, ...theme.styles }).map(([key, value]) => `--apic-${key}:${value};`).join('');
    }

    // Only theme presentation. Leave box geometry, overflow, positioning,
    // status colors and individual business data cell backgrounds untouched.
    const css = `
        /* D2Admin shell: unified architectural navigation rail, themed logo & header */
        html[data-apicmob-theme] .d2-layout-header-aside-group {
            background: linear-gradient(170deg, var(--apic-nav) 0%, var(--apic-end) 78%) !important;
        }
        html[data-apicmob-theme] .d2-layout-header-aside-mask { background: none !important; }
        html[data-apicmob-theme] .d2-theme-header .logo-group {
            color: var(--apic-logo-ink, #ffffff) !important;
            background: var(--apic-logo) !important;
            box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--apic-logo-ink, #ffffff) 10%, transparent);
        }
        html[data-apicmob-theme] .d2-theme-header .logo-group img {
            width: 156px;
            height: 38px;
            object-fit: contain;
            content: var(--apic-brand-all);
            background: var(--apic-brand-bg, none);
        }
        html[data-apicmob-theme] :is(.d2-theme-header .logo-group img[src*="icon-only"], .d2-theme-header .logo-group .asideCollapse img) {
            width: 34px;
            height: 38px;
            content: var(--apic-brand-icon);
        }
        html[data-apicmob-theme] .d2-theme-header .logo-group .suffix-bage {
            background: var(--apic-logo-tag, var(--apic-active)) !important;
            color: var(--apic-logo-tag-ink, var(--apic-marker)) !important;
            border-radius: 4px;
            box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 22%, transparent);
        }
        html[data-apicmob-theme] .d2-theme-header .logo-group > div > div:last-child {
            color: color-mix(in srgb, var(--apic-logo-ink, #ffffff) 68%, transparent);
            font-variant-numeric: tabular-nums;
        }
        html[data-apicmob-theme] .appic-header-right {
            background-color: #ffffff !important;
            box-shadow: inset 0 -1px 0 var(--apic-line), 0 1px 2px rgba(15, 23, 42, .03);
        }
        html[data-apicmob-theme] .appic-header-right .toggle-aside-btn__icon {
            background-color: var(--apic-wash) !important;
            color: var(--apic-accent) !important;
            border-radius: var(--apic-control);
        }
        html[data-apicmob-theme] .app-breadcrumb :is(.el-breadcrumb__inner, .no-redirect) { color: var(--apic-muted); }
        html[data-apicmob-theme] .app-breadcrumb .el-breadcrumb__inner a:hover { color: var(--apic-accent); }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .d2-layout-header-aside-menu-side, .d2-theme-container-aside .el-menu) {
            background: transparent !important;
            border-color: transparent !important;
        }
        html[data-apicmob-theme] .d2-theme-container-aside {
            box-shadow: inset -1px 0 0 rgba(255, 255, 255, .06);
        }
        html[data-apicmob-theme] .el-menu--vertical .el-menu--popup {
            background: var(--apic-nav) !important;
            border-radius: var(--apic-radius);
            box-shadow: 0 12px 32px rgba(15, 23, 42, .24), 0 0 0 1px rgba(255, 255, 255, .08);
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title) {
            background: transparent !important;
            color: var(--apic-menu) !important;
            transition: background-color .16s ease, color .16s ease;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title) i {
            color: inherit !important;
            opacity: .86;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title):hover {
            background: color-mix(in srgb, var(--apic-menu) 10%, transparent) !important;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item.is-active, .el-submenu.is-active:not(.is-opened) > .el-submenu__title) {
            background: var(--apic-active) !important;
            box-shadow: inset 3px 0 0 var(--apic-marker), inset 0 1px 0 rgba(255, 255, 255, .08);
            color: var(--apic-marker) !important;
            font-weight: 600;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item.is-active, .el-submenu.is-active:not(.is-opened) > .el-submenu__title) i {
            opacity: 1;
        }

        /* Calm, elevated workspace surfaces and open page tabs */
        html[data-apicmob-theme] :is(.d2-theme-container-main-layer, .d2-container-full, .d2-container-full__body, .d2-container-card, .d2-container-card__body) {
            background-color: var(--apic-canvas) !important;
            color: var(--apic-ink);
        }
        html[data-apicmob-theme] .d2-theme-container-main-body { box-shadow: none !important; }
        html[data-apicmob-theme] .appic-tags-view-container {
            background-color: color-mix(in srgb, var(--apic-canvas) 68%, #ffffff) !important;
            box-shadow: inset 0 -1px 0 var(--apic-line) !important;
        }
        html[data-apicmob-theme] .appic-tags-view-container :is(.tags-view-item, .no-tags-view-item) {
            background: transparent !important;
            color: var(--apic-muted) !important;
            border-radius: var(--apic-control) !important;
            transition: background-color .15s ease, color .15s ease, box-shadow .15s ease;
        }
        html[data-apicmob-theme] .appic-tags-view-container :is(.tags-view-item, .no-tags-view-item):hover {
            background-color: rgba(255, 255, 255, .72) !important;
            color: var(--apic-ink) !important;
        }
        html[data-apicmob-theme] .appic-tags-view-container :is(.tags-view-item, .no-tags-view-item).active {
            background-color: #ffffff !important;
            color: var(--apic-accent) !important;
            font-weight: 600;
            box-shadow: 0 1px 2px rgba(15, 23, 42, .06), inset 0 0 0 1px var(--apic-line);
        }
        html[data-apicmob-theme] .appic-tags-view-container .active::before { background: var(--apic-accent) !important; }
        html[data-apicmob-theme] :is(.appic-table-form-header, .appic-content, .apicmob-gt-panel, .el-card) {
            background-color: #ffffff;
            border-color: color-mix(in srgb, var(--apic-line) 82%, transparent);
            border-radius: var(--apic-radius) !important;
            box-shadow: 0 1px 2px rgba(15, 23, 42, .03), 0 6px 20px -4px rgba(15, 23, 42, .05), 0 0 0 1px color-mix(in srgb, var(--apic-line) 85%, transparent) !important;
        }
        html[data-apicmob-theme] :is(.el-dialog, .el-message-box, .apicmob-dialog, .aat-modal, .adb-modal, .adb-prompt, .apu-modal) {
            border-radius: var(--apic-radius);
            box-shadow: 0 24px 64px -12px rgba(15, 23, 42, .26), 0 4px 16px -2px rgba(15, 23, 42, .08), 0 0 0 1px color-mix(in srgb, var(--apic-line) 90%, transparent);
        }
        html[data-apicmob-theme] :is(.el-dialog__title, .el-message-box__title, .apicmob-gt-head__title, .apicmob-gt-name, .dlg-head, .apu-head, .aat-hd, .adb-head) {
            color: var(--apic-ink);
        }

        /* Primary actions. Element UI also uses --default as a size class. */
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary, :where(#dynamic-report-back-btn)) {
            background-color: var(--apic-accent) !important;
            border-color: var(--apic-accent) !important;
            color: #ffffff !important;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, .22), 0 1px 2px rgba(15, 23, 42, .08);
        }
        html[data-apicmob-theme] .el-button--primary.is-plain {
            background-color: var(--apic-wash) !important;
            border-color: color-mix(in srgb, var(--apic-accent) 34%, #ffffff) !important;
            color: var(--apic-accent) !important;
            box-shadow: none;
        }
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary, :where(#dynamic-report-back-btn)):not(.is-disabled, :disabled, .is-loading):is(:hover, :active) {
            background-color: var(--apic-strong) !important;
            border-color: var(--apic-strong) !important;
            color: #ffffff !important;
        }
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary):is(.is-disabled, :disabled) { opacity: .5; }
        html[data-apicmob-theme] :is(.el-button:not(.is-circle), .aat-btn, :where(#dynamic-report-back-btn)) {
            border-radius: var(--apic-control) !important;
        }
        html[data-apicmob-theme] :is(.el-button--text:not(.apicmob-gt-danger), .el-link--primary, .adb-link):not(.is-disabled, :disabled) {
            color: var(--apic-accent);
        }
        html[data-apicmob-theme] :is(.el-button--text:not(.apicmob-gt-danger), .el-link--primary, .adb-link):not(.is-disabled, :disabled):hover {
            color: var(--apic-strong);
        }
        html[data-apicmob-theme] :is(.el-button, .aat-btn, .apicmob-module-fold-control):focus-visible {
            outline: 2px solid var(--apic-accent);
            outline-offset: 2px;
        }

        /* Inputs, selection, tabs and dropdowns (including portals under body). */
        html[data-apicmob-theme] :is(.el-input__inner, .el-textarea__inner, .aat-input, .aat-select, .apu-input):not(:disabled, .is-error *, .is-success *) {
            border-color: var(--apic-line);
            border-radius: var(--apic-control);
            transition: border-color .15s ease, box-shadow .15s ease;
        }
        html[data-apicmob-theme] :is(.el-input__inner, .el-textarea__inner, .aat-input, .aat-select, .apu-input):not(:disabled, :focus, .is-error *, .is-success *, .is-focus *):hover {
            border-color: color-mix(in srgb, var(--apic-muted) 48%, var(--apic-line));
        }
        html[data-apicmob-theme] :is(.el-input__inner, .el-textarea__inner, .aat-input, .aat-select, .apu-input):not(.is-error *, .is-success *):focus,
        html[data-apicmob-theme] .el-select .el-input.is-focus .el-input__inner:not(.is-error *, .is-success *) {
            border-color: var(--apic-accent);
            box-shadow: 0 0 0 3px color-mix(in srgb, var(--apic-accent) 15%, transparent);
        }
        html[data-apicmob-theme] :is(.el-tabs__active-bar, .dlg-step-num, .adb-bar-fill) { background-color: var(--apic-accent); }
        html[data-apicmob-theme] :is(.el-tabs__item, .el-select-dropdown__item, .el-dropdown-menu__item):not(.is-disabled):is(.is-active, .selected, :hover),
        html[data-apicmob-theme] :is(.el-checkbox, .el-radio):not(.is-disabled) .is-checked + span,
        html[data-apicmob-theme] .el-switch__label.is-active { color: var(--apic-accent); }
        html[data-apicmob-theme] :is(.el-switch.is-checked:not(.is-disabled) .el-switch__core, .el-radio__input.is-checked:not(.is-disabled) .el-radio__inner,
            .el-checkbox__input:is(.is-checked, .is-indeterminate):not(.is-disabled) .el-checkbox__inner, .el-radio-button__orig-radio:checked:not(:disabled) + .el-radio-button__inner) {
            background-color: var(--apic-accent);
            border-color: var(--apic-accent);
        }
        html[data-apicmob-theme] .el-radio-button__orig-radio:checked:not(:disabled) + .el-radio-button__inner { box-shadow: -1px 0 var(--apic-accent); }
        html[data-apicmob-theme] :is(.el-select-dropdown__item, .el-dropdown-menu__item):not(.is-disabled):is(.hover, :hover, :focus),
        html[data-apicmob-theme] :is(.apicmob-module-fold-control, .apicmob-gt-select-all):hover {
            background-color: var(--apic-wash);
            color: var(--apic-accent);
        }

        /* Both table engines duplicate headers and rows for fixed columns. */
        html[data-apicmob-theme] :is(.vxe-table, .el-table) {
            color: var(--apic-ink);
            font-variant-numeric: tabular-nums;
        }
        html[data-apicmob-theme] :is(.vxe-table--header-wrapper, .el-table th.el-table__cell, .el-table th, .apicmob-gt-section__head, .apicmob-dialog .dlg-row-head, .adb-table th, .apu-table th) {
            background-color: var(--apic-head) !important;
            color: var(--apic-muted) !important;
            font-weight: 600;
        }
        html[data-apicmob-theme] :is(.vxe-body--row.row--stripe, .el-table--striped .el-table__body tr.el-table__row--striped > td.el-table__cell) {
            background-color: color-mix(in srgb, var(--apic-head) 34%, #ffffff);
        }
        html[data-apicmob-theme] :is(.vxe-body--row.row--hover, .vxe-body--row.row--current, .vxe-body--row:hover,
            .el-table .el-table__body tr:is(.hover-row, .current-row, :hover) > td.el-table__cell, .apicmob-dialog .dlg-row:not(.is-unavailable):has(input:checked)) {
            background-color: var(--apic-wash);
        }
        html[data-apicmob-theme] :is(.vxe-pager--num-btn, .el-pager li):not(.is--disabled, .disabled):is(:hover, .is--active, .active) {
            color: var(--apic-accent);
        }
        html[data-apicmob-theme] :is(.vxe-pager.is--background .vxe-pager--num-btn.is--active, .el-pagination.is-background .el-pager li.active) {
            background-color: var(--apic-accent);
            color: #ffffff;
            border-radius: var(--apic-control);
        }
        html[data-apicmob-theme] :is(.apicmob-dialog, .adb-modal, .apu-modal) input { accent-color: var(--apic-accent); }
        html[data-apicmob-theme] .apicmob-dialog .dlg-row:has(input:checked) { box-shadow: inset 3px 0 var(--apic-accent); }
        html[data-apicmob-theme] .apicmob-dialog .dlg-mode:has(input:checked) { color: var(--apic-accent); }
    `;

    // Art-directed collector's skins: rich atmospheric rail, bespoke collector's
    // logos and jewel-grade controls, while keeping data surfaces calm.
    const immersive = `
        html[data-apicmob-theme] {
            --apic-launch: linear-gradient(155deg, var(--apic-badge, var(--apic-logo)) 0%, color-mix(in srgb, var(--apic-badge, var(--apic-logo)) 76%, #000000) 100%);
            --apic-launch-ink: var(--apic-metal);
            --apic-sliders: none;
            --apic-gear: block;
            --apic-panorama: linear-gradient(90deg, #ffffff 0%, #ffffff 64%, color-mix(in srgb, var(--apic-wash) 46%, #ffffff) 100%);
            --apic-enamel: linear-gradient(180deg, color-mix(in srgb, var(--apic-light) 34%, var(--apic-accent)) 0%, var(--apic-accent) 52%, var(--apic-strong) 100%);
        }
        html[data-apicmob-theme] .d2-theme-header .logo-group {
            background:
                radial-gradient(130px 52px at 50% 42%, color-mix(in srgb, var(--apic-metal) 12%, transparent), transparent 76%),
                var(--apic-grain),
                linear-gradient(180deg, var(--apic-logo) 0%, color-mix(in srgb, var(--apic-logo) 72%, var(--apic-backdrop)) 100%) !important;
            box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--apic-metal) 28%, transparent), inset -1px 0 0 color-mix(in srgb, var(--apic-metal) 20%, rgba(255, 255, 255, .06));
        }
        html[data-apicmob-theme][data-apicmob-theme="ink"] .d2-theme-header .logo-group {
            background: linear-gradient(180deg, var(--apic-logo) 0%, var(--apic-backdrop) 100%) !important;
            box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--apic-line) 78%, transparent), inset -1px 0 0 var(--apic-line);
        }
        html[data-apicmob-theme] .d2-layout-header-aside-group .d2-theme-container-aside {
            background:
                var(--apic-scrim),
                var(--apic-portrait) var(--apic-crop) bottom / auto var(--apic-height) no-repeat,
                var(--apic-backdrop) !important;
            box-shadow: inset -1px 0 0 color-mix(in srgb, var(--apic-metal) 22%, rgba(255, 255, 255, .08));
        }
        html[data-apicmob-theme][data-apicmob-theme="ink"] .d2-layout-header-aside-group .d2-theme-container-aside {
            background-blend-mode: normal, normal, multiply, normal !important;
            box-shadow: inset -1px 0 0 var(--apic-line);
        }
        html[data-apicmob-theme] .d2-theme-container-aside :is(.el-menu-item, .el-submenu__title) {
            background: color-mix(in srgb, var(--apic-backdrop) 86%, transparent) !important;
            backdrop-filter: blur(5px);
            -webkit-backdrop-filter: blur(5px);
        }
        html[data-apicmob-theme][data-apicmob-theme="ink"] .d2-theme-container-aside :is(.el-menu-item, .el-submenu__title) {
            background: color-mix(in srgb, var(--apic-backdrop) 94%, transparent) !important;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title) {
            text-shadow: 0 1px 2px rgba(0, 0, 0, .28);
        }
        html[data-apicmob-theme][data-apicmob-theme="ink"] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title) {
            text-shadow: 0 1px 0 rgba(255, 255, 255, .65);
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title):hover {
            background: color-mix(in srgb, var(--apic-active) 76%, var(--apic-backdrop)) !important;
            color: var(--apic-marker) !important;
        }
        html[data-apicmob-theme][data-apicmob-theme="ink"] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title):hover {
            background: color-mix(in srgb, var(--apic-wash) 72%, var(--apic-backdrop)) !important;
            color: var(--apic-accent) !important;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item.is-active, .el-submenu.is-active:not(.is-opened) > .el-submenu__title) {
            background: linear-gradient(90deg, color-mix(in srgb, var(--apic-active) 94%, var(--apic-metal)) 0%, color-mix(in srgb, var(--apic-active) 62%, transparent) 100%) !important;
            box-shadow: inset 3px 0 0 var(--apic-metal), inset 0 1px 0 rgba(255, 255, 255, .14), inset 0 -1px 0 rgba(0, 0, 0, .18);
            color: var(--apic-marker) !important;
        }
        html[data-apicmob-theme][data-apicmob-theme="ink"] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item.is-active, .el-submenu.is-active:not(.is-opened) > .el-submenu__title) {
            background: linear-gradient(92deg, var(--apic-active) 0%, var(--apic-strong) 100%) !important;
            box-shadow: inset 3px 0 0 var(--apic-metal), 0 2px 6px rgba(112, 34, 23, .18);
            color: var(--apic-marker) !important;
        }
        html[data-apicmob-theme] .appic-header-right {
            background: var(--apic-panorama) !important;
            box-shadow: inset 0 -1px 0 var(--apic-line), 0 1px 3px rgba(15, 23, 42, .03);
        }
        html[data-apicmob-theme] .appic-tags-view-container {
            background: linear-gradient(180deg, color-mix(in srgb, var(--apic-face) 82%, var(--apic-canvas)) 0%, var(--apic-canvas) 100%) !important;
            box-shadow: inset 0 -1px 0 var(--apic-line) !important;
        }
        html[data-apicmob-theme] .appic-tags-view-container :is(.tags-view-item, .no-tags-view-item).active {
            background: #ffffff !important;
            color: var(--apic-accent) !important;
            box-shadow: 0 1px 3px rgba(15, 23, 42, .07), inset 0 0 0 1px color-mix(in srgb, var(--apic-accent) 28%, var(--apic-line)), inset 0 1.5px 0 var(--apic-accent);
        }
        html[data-apicmob-theme] .appic-tags-view-container .active::before { background: var(--apic-accent) !important; }

        /* Tactile layered cards, crisp inputs and jewel-finish primary buttons */
        html[data-apicmob-theme] :is(.appic-table-form-header, .appic-content, .apicmob-gt-panel, .el-card) {
            background: linear-gradient(180deg, #ffffff 0%, var(--apic-face) 100%);
            box-shadow: inset 0 1px 0 #ffffff, 0 1px 3px rgba(15, 23, 42, .04), 0 8px 24px -6px rgba(15, 23, 42, .06), 0 0 0 1px color-mix(in srgb, var(--apic-line) 88%, transparent) !important;
        }
        html[data-apicmob-theme] :is(.appic-table-form-header, .apicmob-gt-panel--form) {
            background: var(--apic-grain), linear-gradient(180deg, #ffffff 0%, var(--apic-face) 100%) !important;
        }
        html[data-apicmob-theme] :is(.el-input__inner, .el-textarea__inner, .aat-input, .aat-select, .apu-input):not(:disabled, :focus, .is-error *, .is-success *, .is-focus *) {
            background-color: #ffffff;
            border-color: var(--apic-line);
            box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
            color: var(--apic-ink);
        }
        html[data-apicmob-theme] :is(.el-button--default:not(.el-button--primary, .el-button--danger, .el-button--warning, .el-button--success, .el-button--info, .el-button--text), .aat-btn:not(.aat-btn-danger, .aat-btn-primary)):not(.is-disabled, :disabled, .is-loading, .is-circle) {
            border-color: var(--apic-line);
            color: var(--apic-ink);
            background: linear-gradient(180deg, #ffffff 0%, var(--apic-face) 100%);
            box-shadow: inset 0 1px 0 #ffffff, 0 1px 2px rgba(15, 23, 42, .04);
        }
        html[data-apicmob-theme] :is(.el-button--default:not(.el-button--primary, .el-button--danger, .el-button--warning, .el-button--success, .el-button--info, .el-button--text), .aat-btn:not(.aat-btn-danger, .aat-btn-primary)):not(.is-disabled, :disabled, .is-loading, .is-circle):hover {
            border-color: color-mix(in srgb, var(--apic-accent) 42%, var(--apic-line));
            color: var(--apic-accent);
            background: linear-gradient(180deg, #ffffff 0%, var(--apic-wash) 100%);
        }
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary, :where(#dynamic-report-back-btn)):not(.is-plain, .is-circle, .is-disabled, :disabled, .is-loading) {
            border-color: var(--apic-strong) !important;
            background-image: var(--apic-enamel) !important;
            box-shadow: var(--apic-rim), 0 1px 2px rgba(15, 23, 42, .14), 0 4px 10px -2px color-mix(in srgb, var(--apic-accent) 36%, transparent) !important;
            text-shadow: 0 1px 1px rgba(0, 0, 0, .24);
        }
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary, :where(#dynamic-report-back-btn)):not(.is-plain, .is-disabled, :disabled, .is-loading):hover {
            filter: brightness(1.07);
            box-shadow: var(--apic-rim), 0 2px 4px rgba(15, 23, 42, .16), 0 6px 14px -2px color-mix(in srgb, var(--apic-accent) 46%, transparent) !important;
        }
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary, :where(#dynamic-report-back-btn)):not(.is-plain, .is-disabled, :disabled, .is-loading):active {
            box-shadow: inset 0 2px 5px rgba(0, 0, 0, .28) !important;
            filter: brightness(.95);
        }
        html[data-apicmob-theme] :is(.el-select-dropdown, .el-dropdown-menu, .el-picker-panel, .el-popover, .el-cascader__dropdown) {
            border-color: var(--apic-line);
            background-color: #ffffff;
            border-radius: var(--apic-radius);
            box-shadow: 0 12px 32px -6px rgba(15, 23, 42, .14), 0 2px 6px rgba(15, 23, 42, .05), 0 0 0 1px color-mix(in srgb, var(--apic-line) 85%, transparent);
        }
        html[data-apicmob-theme] :is(.el-switch.is-checked:not(.is-disabled) .el-switch__core, .el-pagination.is-background .el-pager li.active, .vxe-pager.is--background .vxe-pager--num-btn.is--active) {
            background-image: var(--apic-enamel);
            border-color: var(--apic-strong);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, .28);
        }
        html[data-apicmob-theme] :is(.vxe-table--header-wrapper, .el-table th.el-table__cell, .el-table th, .apicmob-gt-section__head, .apicmob-dialog .dlg-row-head, .adb-table th, .apu-table th) {
            background-image: linear-gradient(180deg, var(--apic-face) 0%, var(--apic-head) 100%) !important;
            box-shadow: inset 0 1px 0 #ffffff, inset 0 -1px 0 var(--apic-line);
            color: var(--apic-ink) !important;
        }
        html[data-apicmob-theme] :is(.el-table, .vxe-table) { --vxe-table-border-color: var(--apic-line); }
        html[data-apicmob-theme] :is(.el-table, .vxe-table) :is(.el-table__cell, .vxe-body--column) {
            border-bottom-color: color-mix(in srgb, var(--apic-line) 62%, #ffffff);
        }

        /* Extension dialogs and body-mounted Element UI modals */
        html[data-apicmob-theme] :is(.el-dialog, .el-message-box, .el-drawer, .apicmob-dialog, .aat-modal, .adb-modal, .adb-prompt, .apu-modal) {
            border-radius: var(--apic-radius);
            box-shadow: 0 24px 64px -12px rgba(15, 23, 42, .32), 0 6px 20px -4px rgba(15, 23, 42, .12), 0 0 0 1px color-mix(in srgb, var(--apic-edge) 38%, var(--apic-line));
        }
        html[data-apicmob-theme] :is(.el-dialog__header, .el-drawer__header, .el-message-box__header, .dlg-head, .apu-head, .aat-hd, .adb-head) {
            border-radius: var(--apic-radius) var(--apic-radius) 0 0;
            background: var(--apic-frame), linear-gradient(180deg, #ffffff 0%, var(--apic-face) 100%);
            box-shadow: inset 0 2px 0 color-mix(in srgb, var(--apic-accent) 72%, var(--apic-metal)), inset 0 -1px 0 var(--apic-line);
        }
        html[data-apicmob-theme] :is(.el-dialog__footer, .el-message-box__btns, .dlg-foot, .apu-foot, .aat-ft, .adb-foot) {
            border-radius: 0 0 var(--apic-radius) var(--apic-radius);
            background: linear-gradient(180deg, var(--apic-face) 0%, color-mix(in srgb, var(--apic-head) 55%, #ffffff) 100%);
            box-shadow: inset 0 1px 0 var(--apic-line);
        }
        @media(prefers-reduced-motion: reduce) {
            html[data-apicmob-theme] * { transition: none !important; }
        }
        @media(max-width: 740px) {
            html[data-apicmob-theme] .appic-header-right { background: #ffffff !important; }
        }
    `;

    function sheet(theme, scope = 'html[data-apicmob-theme]') {
        const rules = theme.assets ? css + immersive : css;
        return `${scope} { ${variables(theme)} }\n` + rules.replaceAll('html[data-apicmob-theme]', scope);
    }

    function apply(document, id) {
        const root = document.documentElement;
        if (!root) return;
        const theme = normalize(id);
        const existing = document.getElementById(STYLE_ID);
        if (theme === 'default') {
            root.removeAttribute(ATTRIBUTE);
            existing?.remove();
            return;
        }
        if (!existing || root.getAttribute(ATTRIBUTE) !== theme) {
            const style = existing || document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = sheet(choices.find(item => item.id === theme));
            if (!existing) (document.head || root).appendChild(style);
            root.setAttribute(ATTRIBUTE, theme);
        }
    }

    return { choices, groups, normalize, variables, sheet, apply };
});
