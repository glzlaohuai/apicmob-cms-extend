(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory;
    } else if (typeof window !== 'undefined') {
        window.ApicmobThemeGallery = factory;
    }
})(function createThemeGallery(themes, root, icon, local, onApply) {
    'use strict';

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

    const groupIcons = [
        '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
        '<path d="M12 2 3 6v6q1 6 9 10 8-4 9-10V6zM12 6v12M8 10h8"/>',
        '<path d="M3 21V9l3-4 3 4v4h6V9l3-4 3 4v12zm7-8V6l2-4 2 4v7m-4 8v-3a2 2 0 0 1 4 0v3"/>',
        '<path d="m3 21 6-6m-4-3 7 7m-5-5L17 3l5-1-1 5-11 10M5 8l4-5M15 19l6-5"/>'
    ];
    const find = id => themes.choices.find(theme => theme.id === id);
    const gallery = root.getElementById('gallery');
    const controls = `
        #gallery { margin-bottom: 34px; }
        :where(#gallery) button, :where(#gallery) input, :where(#gallery) select { font: inherit; color: inherit; }
        :where(#gallery) button { cursor: pointer; border: none; background: transparent; }
        #gallery button:disabled { cursor: default; opacity: .55; }
        #gallery button:focus-visible { outline: 2px solid var(--apic-accent); outline-offset: 2px; }
        #gallery [hidden] { display: none !important; }
        .collection { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 14px; margin-bottom: 16px; }
        #gallery .series { position: relative; display: flex; align-items: center; gap: 10px; height: 64px; background: var(--apic-nav); color: white; border-radius: 10px; padding: 0 18px; font-size: 16px; font-weight: 600; text-shadow: 0 1px 2px #0004; }
        .series svg { width: 22px; height: 22px; }
        #gallery .series[data-group="基础主题"] { background: linear-gradient(117deg,#384881,#7972c6); }
        .series[data-group="基础主题"]::after { content:""; width: 40px; height: 34px; position: absolute; right: 20px; transform: rotate(13deg); border-radius: 4px; background: #d2eee3; border: 2px solid #fffc; box-shadow: -7px 2px #6687ce,-14px 4px #e69d77; opacity: .8; }
        #gallery .series:not(:first-child) {
            background: linear-gradient(96deg,var(--apic-nav) 25%,transparent 78%),var(--apic-scene) right 40%/cover;
        }
        #gallery .series[data-group="魔兽争霸"] { background-position: center, right 52%; }
        #gallery .series[data-group="影之刃零"] { background-position: center, right 55%; }
        #gallery .series[aria-pressed="true"] { box-shadow: 0 0 0 2px var(--apic-canvas),0 0 0 4px var(--apic-strong); }
        #gallery .series:hover { filter: brightness(1.12); }
        .themes { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 14px; }
        .theme { position: relative; cursor: pointer; min-width: 0; }
        .theme input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; z-index: 1; cursor: pointer; }
        .card { display: flex; position: relative; align-items: center; overflow: hidden; border: 1px solid var(--apic-line); border-radius: 10px; background: white; color: var(--apic-ink); transition: box-shadow .15s; }
        .theme:hover .card { box-shadow: 0 3px 12px #181e3324; }
        .theme input:checked + .card { border-color: var(--apic-accent); box-shadow: 0 0 0 1.5px var(--apic-accent); }
        .preview { width: 100%; height: auto; }
        .mini { width: 42%; max-width: 126px; border-right: 1px solid var(--apic-line); }
        .caption { display: grid; gap: 4px; font-weight: 600; margin-left: 14px; }
        .mark { display: grid; place-items: center; margin: 0 14px 0 auto; height: 18px; width: 18px; border: 1.5px solid #b4bcca; border-radius: 50%; color: transparent; }
        .mark svg { width: 13px; height: 13px; stroke-width: 3; }
        .theme input:checked + .card .mark { background: var(--apic-accent); border-color: transparent; color: white; }
        .cover { height: 115px; background: var(--apic-backdrop); color: white; }
        .portrait { position: absolute; inset: 0 40% 0 0; background: var(--apic-portrait) var(--apic-focus) / var(--apic-zoom) no-repeat; mask-image: linear-gradient(90deg,black 48%,transparent 81%); }
        .cover .caption { position: relative; margin-left: 46%; font-size: 17px; text-shadow: 0 1px 3px #0008; }
        .caption small { font-size: 12px; font-weight: 400; color: var(--apic-menu); }
        .cover .mark { position: absolute; right: 10px; top: 10px; margin: 0; background: #0002; border-color: #ffffff80; }
        .theme input:checked + .cover .mark { color: var(--apic-nav); background: var(--apic-marker); }
        .cover .portrait.preview-ink { background-color: #ebe5d8; background-blend-mode: multiply; }
        .cover .portrait.preview-magic { background-size: 150% auto; background-position: 98% bottom; }
        .cover .portrait.preview-frost, .cover .portrait.preview-horde, .cover .portrait.preview-alliance { background-size: 78% auto; background-position: 15% 16%; }
        .cover .portrait.preview-shadow { background-size: cover; }
        .cover .portrait.preview-princess { background-size: auto 128%; }
        .showcase { margin: 20px 0 0; border-radius: 14px; border: 1px solid var(--apic-line); box-shadow: 0 4px 14px #21294708; overflow: hidden; background: white; }
        .decision { display: flex; align-items: center; gap: 12px; padding: 16px 20px; border-top: 1px solid var(--apic-line); }
        .decision b { font-size: 15px; }
        .decision small { font-size: 12px; color: var(--apic-muted); }
        #gallery .decision button { padding: 8px 20px; border-radius: 7px; }
        #gallery .decision .cancel { margin-left: auto; border: 1px solid var(--apic-line); }
        #gallery .decision .apply { background: var(--apic-accent); color: white; font-weight: 600; }
        #gallery .decision button:not(:disabled):hover { box-shadow: 0 2px 9px #1112; filter: brightness(.94); }
        @media(max-width:900px) {
            .collection,.themes { gap: 10px; }
            .series[data-group="基础主题"]::after { display:none; }
            .cover .caption { font-size: 15px; margin-left: 44%; }
            .caption small { display: none; }
            .mark { margin-right: 7px; }
            .caption { margin-left: 7px; }
        }
        @media(max-width:740px) {
            .collection { grid-template-columns: repeat(2,minmax(0,1fr)); }
            #gallery .series { height: 46px; font-size: 14px; gap: 6px; padding: 0 10px; }
            .themes.basic { grid-auto-flow: row; grid-template-columns: repeat(2,minmax(0,1fr)); }
            .card { min-height: 42px; }
            .cover { height: 105px; align-items: flex-end; justify-content: center; }
            .cover .portrait { inset: 0; mask-image: linear-gradient(black 52%,transparent 93%); }
            .cover .caption { margin: 0 0 6px; font-size: 13px; }
            .cover .mark { right: 5px; top: 5px; }
            .cover .portrait.preview-frost, .cover .portrait.preview-horde, .cover .portrait.preview-alliance { background-size: cover; background-position: center 22%; }
            .decision { padding: 12px; gap: 8px; flex-wrap: wrap; }
            .decision b { font-size: 13px; }
            .decision small { width: 100%; order: -1; }
            #gallery .decision button { padding: 6px 9px; font-size: 13px; }
        }
    `;

    // Real theme selectors are scoped to this sample inside the settings shadow
    // root. Everything below uses local example rows, never live CMS services.
    const layout = `
        .sample { font-size: 13px; line-height: 1.5; color: var(--apic-ink); }
        .sample .d2-layout-header-aside-group { display: grid; grid-template-columns: 19% minmax(0,1fr); grid-template-rows: 46px 1fr; }
        .sample .d2-theme-header { grid-column: span 2; display: grid; grid-template-columns: 19% 1fr; }
        .sample .logo-group,.sample .appic-header-right,.sample .el-menu-item { display: flex; align-items: center; gap: 10px; padding: 0 18px; }
        .sample .logo-group { font-size: 16px; letter-spacing: 1px; }
        .sample .appic-header-right { color: var(--apic-ink); }
        .sample svg { width: 17px; height: 17px; }
        .sample .logo-group svg { width: 23px; height: 23px; }
        .sample .avatar { width: 27px; height: 27px; border-radius: 50%; background: var(--apic-wash); display: grid; place-items:center; color: var(--apic-strong); margin-left: auto; }
        .sample[data-art] .avatar { background: var(--apic-relic,var(--apic-crest)) center/80% no-repeat,var(--apic-nav); color: transparent; }
        .sample .el-menu-item { height: 38px; }
        .sample .appic-tags-view-container { display:flex; gap:6px; padding: 6px 14px; font-size: 12px; }
        .sample .tags-view-item { padding: 4px 14px; }
        .sample .d2-container-full__body { padding: 14px; }
        .sample .appic-table-form-header { display:flex; align-items: center; gap:10px; padding: 16px; background: white; margin-bottom: 14px; }
        .sample .appic-content { background: white; padding: 14px 16px 12px; }
        :where(#gallery) .sample .el-input__inner { min-width: 0; width: 25%; padding: 0 10px; border: 1px solid var(--apic-line); border-radius: 4px; height: 32px; }
        :where(#gallery) .sample .el-input__inner:focus { outline: 2px solid var(--apic-accent); }
        :where(#gallery) .sample .el-button:not(.el-button--text) { border: 1px solid var(--apic-line); height: 32px; padding: 0 18px; border-radius: 4px; }
        .sample table { width: 100%; border-collapse: collapse; text-align: left; white-space: nowrap; }
        .sample th, .sample td { padding: 0 12px; height: 36px; border-bottom: 1px solid var(--apic-line); }
        .sample .ok { color: #187253; background:#e3f6ec; }
        .sample .off { color:#77531d; background:#fff1d6; }
        .sample .ok,.sample .off { display: inline-block; font-size: 12px; padding: 1px 8px; border-radius: 4px; }
        .sample .el-pagination { color: var(--apic-muted); display:flex; justify-content: end; align-items:center; gap: 12px; margin-top: 10px; font-size: 12px; }
        .sample .el-pager { list-style:none; margin:0; padding:0; }
        .sample .el-pager li { padding: 3px 10px; border-radius: 3px; }
        .sample dialog { border: none; padding: 0; width: min(380px,90vw); color: var(--apic-ink); }
        .sample dialog::backdrop { background: #12182c73; }
        .sample .el-dialog__header { padding: 14px 20px; font-size: 16px; font-weight: 600; }
        .sample .el-dialog__footer { padding: 12px 18px; text-align: right; }
        .sample .el-dialog__body { padding: 20px; }
        @media(max-width:780px) {
            .sample .optional, .sample .logo-group span { display: none; }
            .sample .d2-layout-header-aside-group,.sample .d2-theme-header { grid-template-columns: 18% minmax(0,1fr); }
            .sample .logo-group, .sample .el-menu-item { justify-content: center; padding:0 5px; gap:4px; }
            .sample .appic-table-form-header { flex-wrap:wrap; gap: 6px; padding:10px; }
            .sample .appic-content,.sample .d2-container-full__body { padding: 9px; }
            :where(#gallery) .sample .el-input__inner { flex:auto; }
            :where(#gallery) .sample .el-button:not(.el-button--text) { padding:0 12px; }
            .sample th,.sample td { padding: 0 4px; }
        }
        @media(max-width:540px) {
            .sample .d2-layout-header-aside-group,.sample .d2-theme-header { grid-template-columns: 38px minmax(0,1fr); }
            .sample .el-menu-item span,.sample .status,.sample .appic-header-right .avatar { display:none; }
            .sample .appic-header-right { padding: 0 7px; }
            .sample .appic-tags-view-container { padding: 4px; }
            .sample .tags-view-item { padding: 4px 7px; }
            .sample { font-size: 12px; }
            .sample .el-table .el-button { padding:0; }
            :where(#gallery) .sample .el-input__inner { width:42%; padding: 0 4px; }
        }
    `;

    const rows = [
        ['100031', '星河视频', 'Android', '已启用'],
        ['100032', '悦读时光', 'iOS', '已启用'],
        ['100033', '轻享音乐', 'Android', '已暂停']
    ];
    gallery.innerHTML = `
        <style>${controls}${layout}</style>
        <style data-sheet></style>
        <div class="heading">
            <h1 id="theme-title">界面主题</h1>
            <span class="hint">${local ? '仅在本地预览，不影响线上设置' : '选择款式预览，应用后同步到本站已打开的标签页'}</span>
        </div>
        <div class="collection" role="group" aria-label="主题系列">
            ${themes.groups.map((group, index) => `
                <button type="button" class="series preview-${themes.choices.find(t => t.group === group).id}" data-group="${group}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">${groupIcons[index]}</svg>${group}
                </button>`).join('')}
        </div>
        <div class="themes" role="radiogroup" aria-label="主题款式">
            ${themes.choices.map(theme => `
                <label class="theme" data-series="${theme.group}">
                    <input type="radio" name="theme" id="theme-${theme.id}" value="${theme.id}" aria-label="${theme.name}">
                    <span class="card ${theme.assets ? 'cover preview-' + theme.id : ''}">
                        ${theme.assets ? `<span class="portrait preview-${theme.id}"></span>` :
                            `<span class="mini preview-${theme.id}">${themePreview(theme)}</span>`}
                        <span class="caption">${theme.name}${theme.subject ? `<small>${theme.subject}</small>` : ''}</span>
                        <span class="mark">${icon('check')}</span>
                    </span>
                </label>`).join('')}
        </div>
        <section class="showcase" aria-label="主题效果预览">
            <div class="sample">
                <div class="d2-layout-header-aside-group">
                    <div class="d2-theme-header">
                        <strong class="logo-group">${icon('layers')}<span>ApicMob</span></strong>
                        <div class="appic-header-right">${icon('layers')} SDK　/　应用管理 <span class="avatar">A</span></div>
                    </div>
                    <div class="d2-theme-container-aside">
                        ${['数据统计','应用管理','配置管理','系统管理'].map((name, i) => `<div class="el-menu-item ${i === 1 ? 'is-active' : ''}">${icon(['shield-check','layers','upload','settings'][i])}<span>${name}</span></div>`).join('')}
                    </div>
                    <div class="d2-container-full">
                        <div class="appic-tags-view-container"><span class="tags-view-item">首页</span><span class="tags-view-item active">应用管理　×</span></div>
                        <div class="d2-container-full__body">
                            <form class="appic-table-form-header">
                                <input class="el-input__inner" aria-label="应用名称" placeholder="应用名称" type="search" maxlength="50">
                                <select aria-label="平台" class="el-input__inner"><option value="">全部平台</option><option>Android</option><option>iOS</option></select>
                                <button type="submit" class="el-button el-button--primary">查询</button>
                                <button type="reset" class="el-button el-button--default">重置</button>
                            </form>
                            <div class="appic-content">
                                <table class="el-table"><thead><tr><th class="optional">应用 ID</th><th>应用名称</th><th>平台</th><th class="status">状态</th><th>操作</th></tr></thead>
                                    <tbody class="el-table__body">
                                        ${rows.map(([id, name, platform, state], index) => `<tr data-row="${index}">
                                            <td class="el-table__cell optional">${id}</td><td class="el-table__cell">${name}</td>
                                            <td class="el-table__cell">${platform}</td><td class="el-table__cell status"><span class="${index === 2 ? 'off' : 'ok'}">${state}</span></td>
                                            <td class="el-table__cell"><button type="button" class="el-button el-button--text" data-detail="${index}">详情</button></td>
                                        </tr>`).join('')}
                                        <tr data-empty hidden><td colspan="5">没有匹配的应用</td></tr>
                                    </tbody>
                                </table>
                                <div class="el-pagination is-background"><span data-results>共 3 条</span><ul class="el-pager"><li class="active">1</li></ul></div>
                            </div>
                        </div>
                    </div>
                </div>
                <dialog class="el-dialog" aria-label="应用详情预览">
                    <div class="el-dialog__header">应用详情</div>
                    <div class="el-dialog__body"></div>
                    <div class="el-dialog__footer"><button type="button" class="el-button el-button--primary" data-close>关闭</button></div>
                </dialog>
            </div>
            <div class="decision">
                <b data-title></b><small data-mode aria-live="polite"></small>
                <button type="button" class="cancel">取消预览</button>
                <button type="button" class="apply">应用主题</button>
            </div>
        </section>`;

    const query = selector => gallery.querySelector(selector);
    const sample = query('.sample');
    const dialog = query('dialog');
    const form = query('form');
    function filter(name, platform) {
        let count = 0;
        gallery.querySelectorAll('[data-row]').forEach(tr => {
            const row = rows[tr.dataset.row];
            tr.hidden = !row[1].includes(name) || (!!platform && row[2] !== platform);
            if (!tr.hidden) count++;
        });
        query('[data-results]').textContent = `共 ${count} 条`;
        query('[data-empty]').hidden = !!count;
    }
    form.addEventListener('submit', event => {
        event.preventDefault();
        filter(query('input[type="search"]').value.trim(), query('select').value);
    });
    form.addEventListener('reset', () => filter('', ''));
    query('[data-close]').addEventListener('click', () => dialog.close());
    gallery.querySelectorAll('[data-detail]').forEach(button => button.addEventListener('click', () => {
        query('.el-dialog__body').textContent = rows[button.dataset.detail].join('　·　');
        dialog.showModal();
    }));

    let applied;
    let draft;
    function choose(id) {
        const theme = find(id);
        gallery.querySelectorAll('.series').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.group === theme.group));
        });
        gallery.querySelectorAll('.theme').forEach(label => {
            label.hidden = label.dataset.series !== theme.group;
        });
        query('.themes').classList.toggle('basic', !theme.assets);
        root.getElementById('theme-' + id).checked = true;
        if (draft !== id) {
            sample.dataset.apicmobTheme = id;
            sample.toggleAttribute('data-art', !!theme.assets);
            query('[data-sheet]').textContent = themes.sheet(theme, '.sample');
            draft = id;
        }
        query('[data-title]').textContent = theme.group + ' · ' + theme.name;
        query('[data-mode]').textContent = draft === applied ? '当前使用' : '正在预览';
        query('.apply').disabled = query('.cancel').disabled = draft === applied;
    }
    gallery.querySelectorAll('.series').forEach(button => button.addEventListener('click', () => {
        const group = button.dataset.group;
        if (find(draft).group !== group) {
            choose(find(applied).group === group ? applied : themes.choices.find(theme => theme.group === group).id);
        }
    }));
    query('.themes').addEventListener('change', ({ target }) => choose(themes.normalize(target.value)));
    query('.cancel').addEventListener('click', () => choose(applied));
    query('.apply').addEventListener('click', () => onApply(draft));

    return {
        sync(id) {
            // A separate tab may commit a new theme while we are previewing.
            // Keep that private draft, but always cancel back to the latest commit.
            const follow = applied === draft;
            applied = id;
            choose(follow ? id : draft);
        }
    };
});
