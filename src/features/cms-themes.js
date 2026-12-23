(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else if (typeof window !== 'undefined') {
        window.ApicmobCmsThemes = factory();
    }
})(function createCmsThemes() {
    'use strict';

    const STYLE_ID = 'apicmob-cms-theme-style';
    const ATTRIBUTE = 'data-apicmob-theme';

    // The native palette is only used by the settings page and its thumbnail.
    const choices = [
        {
            id: 'default', name: '原生', colors: {
                nav: '#727cf5', end: '#697ef0', logo: '#8079e6', menu: '#f0f2ff', active: '#ffffff24', marker: '#fff',
                accent: '#5563d6', strong: '#414eb9', wash: '#edf0ff', canvas: '#f6f7fb', head: '#f1f3fa',
                ink: '#22283d', muted: '#646d82', line: '#e1e5ef', radius: '4px', control: '20px'
            }
        },
        {
            id: 'ocean', name: '深海蓝', colors: {
                nav: '#192e50', end: '#0d1930', logo: '#192e50', menu: '#c6d5ee', active: '#29529a', marker: '#badeff',
                accent: '#235ed8', strong: '#1748af', wash: '#e8f1ff', canvas: '#eff4fb', head: '#eaf0fa',
                ink: '#152640', muted: '#526785', line: '#dae4f2', radius: '10px', control: '7px'
            }
        },
        {
            id: 'celadon', name: '青瓷绿', colors: {
                nav: '#d4ede4', end: '#eaf5ed', logo: '#10594e', menu: '#28584f', active: '#ffffffd9', marker: '#087760',
                accent: '#087763', strong: '#06584b', wash: '#def4ed', canvas: '#eff6f3', head: '#e8f3ef',
                ink: '#153b35', muted: '#4c6d65', line: '#d8e8e2', radius: '14px', control: '18px'
            }
        },
        {
            id: 'clay', name: '赤陶橙', colors: {
                nav: '#55332f', end: '#2e2026', logo: '#55332f', menu: '#f0dbd0', active: '#844939', marker: '#ffd3b5',
                accent: '#b44820', strong: '#923313', wash: '#ffebde', canvas: '#f8f3ec', head: '#f7eee4',
                ink: '#402b25', muted: '#796054', line: '#ebded2', radius: '6px', control: '5px'
            }
        }
    ];

    function normalize(id) {
        return choices.some((theme) => theme.id === id) ? id : 'default';
    }

    function variables(theme) {
        return Object.entries(theme.colors).map(([key, value]) => `--apic-${key}:${value};`).join('');
    }

    // Only theme presentation. In particular leave sizes, overflow, positioning,
    // status colors and the background of individual business data cells intact.
    const css = `
        ${choices.filter(({ id }) => id !== 'default').map((theme) =>
            `html[${ATTRIBUTE}="${theme.id}"] { ${variables(theme)} }`).join('\n')}

        /* D2Admin: the logo and menu sit on top of one shared background. */
        html[data-apicmob-theme] .d2-layout-header-aside-group {
            background: linear-gradient(165deg, var(--apic-nav), var(--apic-end) 72%) !important;
        }
        html[data-apicmob-theme] .d2-layout-header-aside-mask { background: none !important; }
        html[data-apicmob-theme] .d2-theme-header .logo-group {
            color: white !important;
            background: var(--apic-logo) !important;
        }
        html[data-apicmob-theme] .appic-header-right {
            background: #fff !important;
            box-shadow: inset 0 -1px var(--apic-line);
        }
        html[data-apicmob-theme] .appic-header-right .toggle-aside-btn__icon {
            background: var(--apic-accent) !important;
            color: #fff !important;
        }
        html[data-apicmob-theme] .app-breadcrumb :is(.el-breadcrumb__inner, .no-redirect) { color: var(--apic-muted); }
        html[data-apicmob-theme] .app-breadcrumb .el-breadcrumb__inner a:hover { color: var(--apic-accent); }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .d2-layout-header-aside-menu-side, .d2-theme-container-aside .el-menu) {
            background: transparent !important;
            border-color: transparent !important;
        }
        html[data-apicmob-theme] .el-menu--vertical .el-menu--popup { background: var(--apic-nav) !important; }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title) {
            background: transparent !important;
            color: var(--apic-menu) !important;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title) i {
            color: inherit !important;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item, .el-submenu__title):hover {
            background: color-mix(in srgb, var(--apic-menu) 12%, transparent) !important;
        }
        html[data-apicmob-theme] :is(.d2-theme-container-aside, .el-menu--vertical) :is(.el-menu-item.is-active, .el-submenu.is-active:not(.is-opened) > .el-submenu__title) {
            background: var(--apic-active) !important;
            box-shadow: inset 3px 0 var(--apic-marker);
            color: var(--apic-marker) !important;
            font-weight: 600;
        }

        /* Workspace, open pages and native panels */
        html[data-apicmob-theme] :is(.d2-theme-container-main-layer, .d2-container-full, .d2-container-full__body, .d2-container-card, .d2-container-card__body) {
            background-color: var(--apic-canvas) !important;
            color: var(--apic-ink);
        }
        html[data-apicmob-theme] .d2-theme-container-main-body { box-shadow: none !important; }
        html[data-apicmob-theme] .appic-tags-view-container {
            background: var(--apic-canvas) !important;
            box-shadow: inset 0 -1px var(--apic-line) !important;
        }
        html[data-apicmob-theme] .appic-tags-view-container :is(.tags-view-item, .no-tags-view-item) {
            background: transparent !important;
            color: var(--apic-muted) !important;
            border-radius: var(--apic-control) !important;
        }
        html[data-apicmob-theme] .appic-tags-view-container :is(.tags-view-item, .no-tags-view-item):is(.active, :hover) {
            background: #fff !important;
            color: var(--apic-accent) !important;
            box-shadow: 0 1px 3px #17223812, inset 0 0 0 1px var(--apic-line);
        }
        html[data-apicmob-theme] .appic-tags-view-container .active::before { background: var(--apic-accent) !important; }
        html[data-apicmob-theme] :is(.appic-table-form-header, .appic-content, .apicmob-gt-panel, .el-card) {
            border-color: var(--apic-line);
            border-radius: var(--apic-radius) !important;
            box-shadow: 0 2px 6px #1d253609, 0 6px 20px #1d253604, 0 0 0 1px var(--apic-line) !important;
        }
        html[data-apicmob-theme] :is(.el-dialog, .el-message-box, .apicmob-dialog, .aat-modal, .adb-modal, .adb-prompt, .apu-modal) {
            border-radius: var(--apic-radius);
            box-shadow: 0 16px 54px #10192a30, 0 2px 8px #10192a14;
        }
        html[data-apicmob-theme] :is(.el-dialog__title, .el-message-box__title, .apicmob-gt-head__title, .apicmob-gt-name, .dlg-head, .apu-head, .aat-hd, .adb-head) {
            color: var(--apic-ink);
        }

        /* Primary actions. Element UI also uses --default as a size class. */
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary, :where(#dynamic-report-back-btn)) {
            background-color: var(--apic-accent) !important;
            border-color: var(--apic-accent) !important;
            color: white !important;
        }
        html[data-apicmob-theme] .el-button--primary.is-plain {
            background-color: var(--apic-wash) !important;
            border-color: color-mix(in srgb, var(--apic-accent) 38%, white) !important;
            color: var(--apic-accent) !important;
        }
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary, :where(#dynamic-report-back-btn)):not(.is-disabled, :disabled, .is-loading):is(:hover, :active) {
            background-color: var(--apic-strong) !important;
            border-color: var(--apic-strong) !important;
            color: white !important;
        }
        html[data-apicmob-theme] :is(.el-button--primary, .aat-btn-primary):is(.is-disabled, :disabled) { opacity: .5; }
        html[data-apicmob-theme] :is(.el-button.is-round:not(.is-circle), .aat-btn, :where(#dynamic-report-back-btn)) {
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
            border-color: color-mix(in srgb, var(--apic-muted) 32%, white);
        }
        html[data-apicmob-theme] :is(.el-input__inner, .el-textarea__inner, .aat-input, .aat-select, .apu-input):not(.is-error *, .is-success *):focus,
        html[data-apicmob-theme] .el-select .el-input.is-focus .el-input__inner:not(.is-error *, .is-success *) {
            border-color: var(--apic-accent);
            box-shadow: 0 0 0 3px var(--apic-wash);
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

        /* Both table engines duplicate the headers and rows for fixed columns. */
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
            background-color: color-mix(in srgb, var(--apic-head) 36%, white);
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
            color: white;
        }
        html[data-apicmob-theme] :is(.apicmob-dialog, .adb-modal, .apu-modal) input { accent-color: var(--apic-accent); }
        html[data-apicmob-theme] .apicmob-dialog .dlg-row:has(input:checked) { box-shadow: inset 3px 0 var(--apic-accent); }
        html[data-apicmob-theme] .apicmob-dialog .dlg-mode:has(input:checked) { color: var(--apic-accent); }
    `;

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
        if (!existing) {
            const style = document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = css;
            (document.head || root).appendChild(style);
        }
        if (root.getAttribute(ATTRIBUTE) !== theme) root.setAttribute(ATTRIBUTE, theme);
    }

    return { choices, normalize, variables, apply };
});
