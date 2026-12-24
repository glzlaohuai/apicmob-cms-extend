(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory;
    } else if (typeof window !== 'undefined') {
        window.ApicmobThemeGallery = factory;
    }
})(function createThemeGallery(themes, root, icon, local, onApply) {
    'use strict';

    // A scaled-down CMS workspace using the exact palette tokens of each theme.
    function themePreview({ id }) {
        return `<svg class="preview" viewBox="0 0 216 124" aria-hidden="true">
            <defs>
                <linearGradient id="nav-${id}" x1="0" y1="0" x2="0" y2="1">
                    <stop stop-color="var(--apic-nav)"/><stop offset="1" stop-color="var(--apic-end)"/>
                </linearGradient>
            </defs>
            <rect width="216" height="124" fill="var(--apic-canvas)"/>
            <rect width="50" height="124" fill="url(#nav-${id})"/>
            <rect width="50" height="20" fill="var(--apic-logo)"/>
            <path fill="var(--apic-accent)" d="m8 11 4-5.5 4 5.5-4 2.8z"/><rect x="19" y="8" width="22" height="4" rx="2" fill="var(--apic-logo-ink, #ffffff)" opacity=".86"/>
            <rect y="37" width="50" height="15" fill="var(--apic-active)"/>
            <rect y="37" width="2.5" height="15" fill="var(--apic-marker)"/>
            ${[21, 26, 16, 22, 18].map((width, i) => `
                <g transform="translate(8 ${28 + 15 * i})" fill="var(--apic-${i === 1 ? 'marker' : 'menu'})" opacity="${i === 1 ? 1 : .7}">
                    <rect width="4" height="4" rx="1"/><rect x="8" y=".5" width="${width}" height="3" rx="1.5"/>
                </g>`).join('')}
            <rect x="50" width="166" height="20" fill="#ffffff"/>
            <rect x="50" y="19.5" width="166" height=".7" fill="var(--apic-line)"/>
            <g fill="var(--apic-muted)" opacity=".46">
                <rect x="59" y="8" width="7" height="4" rx="1"/><rect x="70" y="8" width="26" height="4" rx="2"/>
            </g>
            <circle cx="202" cy="10" r="4.5" fill="var(--apic-wash)"/><circle cx="202" cy="10" r="2" fill="var(--apic-accent)"/>
            <rect x="58" y="27" width="150" height="26" rx="4" fill="#ffffff" stroke="var(--apic-line)" stroke-width=".8"/>
            <g fill="#ffffff" stroke="var(--apic-line)" stroke-width=".8">
                <rect x="65" y="35" width="44" height="10" rx="2.5"/><rect x="114" y="35" width="34" height="10" rx="2.5"/>
            </g>
            <rect x="171" y="34.5" width="30" height="11" rx="3" fill="var(--apic-accent)"/>
            <rect x="58" y="59" width="150" height="57" rx="4" fill="#ffffff" stroke="var(--apic-line)" stroke-width=".8"/>
            <rect x="63" y="64" width="140" height="10" rx="2" fill="var(--apic-head)"/>
            ${[34, 48, 40].map((width, i) => `
                <g transform="translate(66 ${81 + i * 12})">
                    <circle cx="2.5" cy="1.5" r="2.2" fill="var(--apic-accent)" opacity=".82"/>
                    <g fill="var(--apic-muted)" opacity=".34">
                        <rect x="9" width="${width}" height="3" rx="1.5"/><rect x="67" width="18" height="3" rx="1.5"/>
                        <rect x="95" width="15" height="3" rx="1.5"/>
                    </g>
                    <rect x="119" y="-2" width="16" height="7" rx="3.5" fill="var(--apic-${i === 1 ? 'line' : 'accent'})"/>
                    <circle cx="${i === 1 ? 123 : 131}" cy="1.5" r="2.3" fill="#ffffff"/>
                </g>`).join('')}
        </svg>`;
    }

    const groupMeta = [
        { sub: '纯净现代工作台', icon: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>' },
        { sub: '阵营典藏与重甲', icon: '<path d="M12 2 3 6v6q1 6 9 10 8-4 9-10V6zM12 6v12M8 10h8"/>' },
        { sub: '星夜城堡与童话', icon: '<path d="M3 21V9l3-4 3 4v4h6V9l3-4 3 4v12zm7-8V6l2-4 2 4v7m-4 8v-3a2 2 0 0 1 4 0v3"/>' },
        { sub: '冷雨刀锋与水墨', icon: '<path d="m3 21 6-6m-4-3 7 7m-5-5L17 3l5-1-1 5-11 10M5 8l4-5M15 19l6-5"/>' }
    ];
    const find = id => themes.choices.find(theme => theme.id === id);
    const gallery = root.getElementById('gallery');
    const controls = `
        #gallery { margin-bottom: 36px; }
        :where(#gallery) button, :where(#gallery) input, :where(#gallery) select { font: inherit; color: inherit; }
        :where(#gallery) button { cursor: pointer; border: none; background: transparent; }
        #gallery button:disabled { cursor: default; opacity: .48; }
        #gallery button:focus-visible { outline: 2px solid var(--apic-accent); outline-offset: 2px; }
        #gallery [hidden] { display: none !important; }

        /* Series collection selector */
        .collection { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
        #gallery .series {
            position: relative; display: flex; align-items: center; gap: 12px; height: 70px;
            background: var(--apic-nav); color: #ffffff; border-radius: 12px; padding: 0 16px;
            text-align: left; overflow: hidden;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, .16), 0 2px 6px rgba(15, 23, 42, .08);
            transition: transform .16s ease, box-shadow .16s ease, filter .16s ease;
        }
        .series-badge {
            display: grid; place-items: center; width: 36px; height: 36px; flex: none;
            border-radius: 10px; background: rgba(255, 255, 255, .14);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, .24);
            backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
        }
        .series svg { width: 19px; height: 19px; }
        .series-text { display: grid; gap: 2px; min-width: 0; }
        .series-title { font-size: 15px; font-weight: 600; line-height: 1.25; text-shadow: 0 1px 2px rgba(0, 0, 0, .35); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .series-sub { font-size: 11.5px; color: rgba(255, 255, 255, .74); font-weight: 400; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        #gallery .series[data-group="基础主题"] {
            background:
                radial-gradient(130px 70px at 92% 18%, rgba(165, 180, 252, .32), transparent 70%),
                linear-gradient(125deg, #1e293b 0%, #2e3b55 54%, #43499c 100%);
        }
        #gallery .series:not(:first-child) {
            background:
                linear-gradient(96deg, var(--apic-nav) 30%, color-mix(in srgb, var(--apic-nav) 72%, transparent) 68%, rgba(10, 14, 24, .22) 100%),
                var(--apic-scene) right 38% / cover no-repeat;
        }
        #gallery .series[data-group="魔兽争霸"] { background-position: center, right 48%; }
        #gallery .series[data-group="影之刃零"] { background-position: center, right 50%; }
        #gallery .series:hover { filter: brightness(1.07); transform: translateY(-1px); }
        #gallery .series[aria-pressed="true"] {
            box-shadow: 0 0 0 2px var(--apic-canvas), 0 0 0 3.5px var(--apic-accent), 0 10px 22px -8px rgba(15, 23, 42, .32), inset 0 1px 0 rgba(255, 255, 255, .28);
        }

        /* Theme cards */
        .themes { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 14px; }
        .theme { position: relative; cursor: pointer; min-width: 0; }
        .theme input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; z-index: 1; cursor: pointer; }
        .card {
            display: flex; position: relative; align-items: center; overflow: hidden;
            border: 1px solid var(--apic-line); border-radius: 12px; background: #ffffff; color: var(--apic-ink);
            box-shadow: 0 1px 3px rgba(15, 23, 42, .04);
            transition: transform .16s ease, box-shadow .16s ease, border-color .16s ease;
        }
        .theme:hover .card { transform: translateY(-1px); box-shadow: 0 8px 20px -6px rgba(15, 23, 42, .12); }
        .theme input:checked + .card {
            border-color: var(--apic-accent);
            box-shadow: 0 0 0 1.5px var(--apic-accent), 0 10px 24px -8px color-mix(in srgb, var(--apic-accent) 32%, rgba(15, 23, 42, .16));
        }
        .preview { width: 100%; height: auto; display: block; }
        .mini { width: 45%; max-width: 132px; border-right: 1px solid var(--apic-line); flex: none; }
        .caption { display: grid; gap: 5px; font-weight: 600; margin-left: 14px; min-width: 0; }
        .swatches { display: flex; align-items: center; gap: 5px; margin-top: 2px; }
        .swatches i { width: 10px; height: 10px; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .14), 0 0 0 1px rgba(255, 255, 255, .28); }
        .mark {
            display: grid; place-items: center; margin: 0 14px 0 auto; height: 20px; width: 20px; flex: none;
            border: 1.5px solid #c4cbd8; border-radius: 50%; color: transparent; transition: background-color .15s ease, border-color .15s ease;
        }
        .mark svg { width: 12px; height: 12px; stroke-width: 3; }
        .theme input:checked + .card .mark { background: var(--apic-accent); border-color: transparent; color: #ffffff; }

        /* Collector's illustrated cover cards */
        .cover {
            height: 118px; color: #ffffff; border-color: rgba(15, 23, 42, .14);
            background:
                linear-gradient(96deg, var(--apic-backdrop) 34%, color-mix(in srgb, var(--apic-nav) 88%, transparent) 66%, color-mix(in srgb, var(--apic-end) 76%, transparent) 100%),
                var(--apic-scene) right 34% / 68% auto no-repeat var(--apic-backdrop);
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, .14), 0 4px 14px -4px rgba(15, 23, 42, .18);
        }
        .portrait {
            position: absolute; inset: 0 42% 0 0;
            background: var(--apic-portrait) var(--apic-focus) / var(--apic-zoom) no-repeat;
            mask-image: linear-gradient(90deg, #000000 50%, transparent 88%);
            -webkit-mask-image: linear-gradient(90deg, #000000 50%, transparent 88%);
        }
        .cover .caption { position: relative; margin-left: 44%; padding-right: 34px; font-size: 16px; letter-spacing: .2px; text-shadow: 0 1px 3px rgba(0, 0, 0, .55); }
        .caption small { font-size: 12px; font-weight: 400; color: var(--apic-menu); opacity: .88; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .cover .mark { position: absolute; right: 12px; top: 12px; margin: 0; background: rgba(0, 0, 0, .24); border-color: rgba(255, 255, 255, .45); }
        .theme input:checked + .cover .mark { color: var(--apic-logo); background: var(--apic-marker); border-color: transparent; }

        /* Per-skin cover art framing */
        .cover .portrait.preview-frost,
        .cover .portrait.preview-alliance,
        .cover .portrait.preview-horde { background-size: 80% auto; background-position: 18% 12%; }
        .cover .portrait.preview-magic { background-size: 156% auto; background-position: 82% 92%; }
        .cover .portrait.preview-princess { background-size: auto 144%; background-position: 50% 48%; }
        .cover .portrait.preview-frozen { background-size: 114% auto; background-position: 16% 18%; }
        .cover .portrait.preview-shadow { background-size: cover; background-position: 56% 18%; }
        .cover.preview-ink {
            color: #1f2624; border-color: #cfc7b6;
            background:
                linear-gradient(96deg, #ece6da 36%, rgba(236, 230, 218, .88) 66%, rgba(223, 216, 199, .74) 100%),
                var(--apic-scene) right 30% / 68% auto no-repeat #e5decE;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, .75), 0 3px 12px -4px rgba(33, 39, 36, .12);
        }
        .cover.preview-ink .caption { text-shadow: 0 1px 0 rgba(255, 255, 255, .65); }
        .cover.preview-ink .caption small { color: #565b53; }
        .cover.preview-ink .mark { background: rgba(31, 38, 36, .06); border-color: rgba(31, 38, 36, .32); }
        .theme input:checked + .cover.preview-ink .mark { background: var(--apic-accent); color: #ffffff; }
        .cover .portrait.preview-ink {
            inset: 0 50% 0 0;
            background:
                radial-gradient(125px 68px at 0% 0%, #ece6da 76%, transparent 100%),
                var(--apic-portrait) 78% 10% / 112% auto no-repeat #ece6da;
            background-blend-mode: normal, multiply;
            mask-image: linear-gradient(90deg, #000000 44%, transparent 84%);
            -webkit-mask-image: linear-gradient(90deg, #000000 44%, transparent 84%);
        }

        /* Studio preview window */
        .showcase {
            margin: 20px 0 0; border-radius: 16px; border: 1px solid var(--apic-line);
            box-shadow: 0 1px 3px rgba(15, 23, 42, .04), 0 14px 36px -10px rgba(15, 23, 42, .09);
            overflow: hidden; background: #ffffff;
        }
        .window-bar {
            display: flex; align-items: center; gap: 7px; height: 34px; padding: 0 16px;
            background: linear-gradient(180deg, #fafbfd 0%, #f2f4f8 100%);
            border-bottom: 1px solid var(--apic-line); color: var(--apic-muted); font-size: 12px;
        }
        .window-dot { width: 9px; height: 9px; border-radius: 50%; background: #d5dce6; box-shadow: inset 0 0 0 1px rgba(15, 23, 42, .08); }
        .window-dot:nth-child(1) { background: #f28b82; }
        .window-dot:nth-child(2) { background: #fbbc04; }
        .window-dot:nth-child(3) { background: #81c995; }
        .window-label { margin-left: 8px; font-weight: 500; letter-spacing: .1px; }
        .window-tip { margin-left: auto; opacity: .78; }

        .decision {
            display: flex; align-items: center; gap: 12px; padding: 14px 20px;
            border-top: 1px solid var(--apic-line);
            background: linear-gradient(180deg, #ffffff 0%, color-mix(in srgb, var(--apic-canvas) 35%, #ffffff) 100%);
        }
        .decision b { font-size: 15px; font-weight: 600; color: var(--apic-ink); }
        .decision small {
            display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px;
            font-size: 12px; font-weight: 500; background: var(--apic-head); color: var(--apic-muted);
        }
        .decision small::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
        .decision small[data-preview="true"] { background: var(--apic-wash); color: var(--apic-accent); }
        #gallery .decision button {
            padding: 8px 18px; border-radius: 8px; font-size: 13.5px; font-weight: 500;
            transition: filter .15s ease, box-shadow .15s ease, background-color .15s ease;
        }
        #gallery .decision .cancel { margin-left: auto; border: 1px solid var(--apic-line); background: #ffffff; color: var(--apic-ink); }
        #gallery .decision .apply {
            background: var(--apic-accent); color: #ffffff; font-weight: 600;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, .24), 0 2px 6px -1px color-mix(in srgb, var(--apic-accent) 38%, transparent);
        }
        #gallery .decision .apply:disabled { box-shadow: none; background: color-mix(in srgb, var(--apic-muted) 26%, var(--apic-line)); color: var(--apic-muted); opacity: .72; }
        #gallery .decision button:not(:disabled):hover { box-shadow: 0 3px 10px rgba(15, 23, 42, .12); filter: brightness(1.04); }
        #gallery .decision .cancel:not(:disabled):hover { background: var(--apic-canvas); filter: none; }

        @media(max-width: 960px) {
            .collection, .themes { gap: 10px; }
            .series-sub, .window-tip { display: none; }
            .cover .caption { font-size: 15px; margin-left: 43%; }
            .caption small { display: none; }
            .mark { margin-right: 10px; }
            .caption { margin-left: 10px; }
        }
        @media(max-width: 740px) {
            .collection { grid-template-columns: repeat(2, minmax(0, 1fr)); }
            #gallery .series { height: 50px; gap: 8px; padding: 0 12px; border-radius: 10px; }
            .series-badge { width: 28px; height: 28px; border-radius: 7px; }
            .series svg { width: 16px; height: 16px; }
            .series-title { font-size: 14px; }
            .themes.basic { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); }
            .card { min-height: 48px; }
            .swatches { display: none; }
            .cover { height: 108px; align-items: flex-end; justify-content: center; }
            .cover .portrait { inset: 0; mask-image: linear-gradient(#000000 50%, transparent 94%); -webkit-mask-image: linear-gradient(#000000 50%, transparent 94%); }
            .cover .caption { margin: 0 0 8px; padding: 0 6px; font-size: 13px; text-align: center; }
            .cover .mark { right: 6px; top: 6px; width: 18px; height: 18px; }
            .cover .portrait.preview-frost, .cover .portrait.preview-horde, .cover .portrait.preview-alliance { background-size: cover; background-position: center 18%; }
            .cover .portrait.preview-ink {
                inset: 0;
                background:
                    radial-gradient(88px 46px at 0% 0%, #ece6da 82%, transparent 100%),
                    var(--apic-portrait) 68% 6% / 104% auto no-repeat #ece6da;
                background-blend-mode: normal, multiply;
                mask-image: linear-gradient(#000000 54%, transparent 94%);
                -webkit-mask-image: linear-gradient(#000000 54%, transparent 94%);
            }
            .decision { padding: 12px 14px; gap: 10px 8px; flex-wrap: wrap; }
            .decision b { font-size: 13.5px; }
            .decision small { margin-right: auto; }
            #gallery .decision .cancel { margin-left: 0; }
            #gallery .decision button { flex: 1 1 calc(50% - 6px); padding: 7px 12px; font-size: 13px; text-align: center; }
        }
    `;

    // Real theme selectors are scoped to this sample inside the settings shadow
    // root. Everything below uses local example rows, never live CMS services.
    const layout = `
        .sample { font-size: 13px; line-height: 1.5; color: var(--apic-ink); }
        .sample .d2-layout-header-aside-group { display: grid; grid-template-columns: 19.5% minmax(0, 1fr); grid-template-rows: 48px 1fr; }
        .sample .d2-theme-header { grid-column: span 2; display: grid; grid-template-columns: 19.5% 1fr; }
        .sample .logo-group, .sample .appic-header-right, .sample .el-menu-item { display: flex; align-items: center; gap: 10px; padding: 0 18px; }
        .sample .logo-group { justify-content: center; padding: 0 10px; overflow: hidden; }
        .sample .logo-group img { display: block; flex: none; transform: scale(.88); transform-origin: center; }
        .sample .appic-header-right { color: var(--apic-ink); font-size: 13px; }
        .sample svg { width: 17px; height: 17px; }
        .sample .avatar {
            width: 28px; height: 28px; border-radius: 50%; background: var(--apic-wash);
            display: grid; place-items: center; color: var(--apic-strong); font-size: 12px; font-weight: 600;
            margin-left: auto; box-shadow: inset 0 0 0 1px rgba(15, 23, 42, .08);
        }
        .sample[data-art] .avatar {
            background: var(--apic-relic, var(--apic-crest)) center / var(--apic-crest-size, 68%) no-repeat, var(--apic-badge, var(--apic-logo));
            color: transparent; box-shadow: var(--apic-rim);
        }
        .sample .el-menu-item { height: 40px; font-size: 13.5px; }
        .sample .appic-tags-view-container { display: flex; gap: 6px; padding: 7px 16px; font-size: 12px; }
        .sample .tags-view-item { padding: 4px 13px; }
        .sample .d2-container-full__body { padding: 16px; }
        .sample .appic-table-form-header { display: flex; align-items: center; gap: 10px; padding: 15px 16px; background: #ffffff; margin-bottom: 14px; border: 1px solid var(--apic-line); }
        .sample .appic-content { background: #ffffff; padding: 14px 16px 12px; border: 1px solid var(--apic-line); }
        :where(#gallery) .sample .el-input__inner { min-width: 0; width: 25%; padding: 0 11px; border: 1px solid var(--apic-line); border-radius: 6px; height: 32px; background: #ffffff; }
        :where(#gallery) .sample .el-input__inner:focus { outline: none; }
        :where(#gallery) .sample .el-button:not(.el-button--text) { border: 1px solid var(--apic-line); height: 32px; padding: 0 18px; border-radius: 6px; font-weight: 500; }
        .sample table { width: 100%; border-collapse: collapse; text-align: left; white-space: nowrap; }
        .sample th, .sample td { padding: 0 12px; height: 38px; border-bottom: 1px solid var(--apic-line); }
        .sample .ok { color: #0f6a4b; background: #e3f7ee; box-shadow: inset 0 0 0 1px rgba(15, 106, 75, .14); }
        .sample .off { color: #855516; background: #fef3db; box-shadow: inset 0 0 0 1px rgba(133, 85, 22, .16); }
        .sample .ok, .sample .off { display: inline-block; font-size: 12px; font-weight: 500; padding: 1px 9px; border-radius: 999px; }
        .sample .el-pagination { color: var(--apic-muted); display: flex; justify-content: flex-end; align-items: center; gap: 12px; margin-top: 11px; font-size: 12px; }
        .sample .el-pager { list-style: none; margin: 0; padding: 0; }
        .sample .el-pager li { padding: 3px 10px; border-radius: 5px; font-weight: 600; }
        .sample dialog { border: none; padding: 0; width: min(390px, 90vw); color: var(--apic-ink); background: #ffffff; }
        .sample dialog::backdrop { background: rgba(15, 23, 42, .46); backdrop-filter: blur(2px); }
        .sample .el-dialog__header { padding: 15px 20px; font-size: 15.5px; font-weight: 600; }
        .sample .el-dialog__footer { padding: 12px 18px; text-align: right; }
        .sample .el-dialog__body { padding: 22px 20px; font-size: 13.5px; }
        @media(max-width: 960px) {
            .sample .logo-group img { transform: scale(.78); }
        }
        @media(max-width: 780px) {
            .sample .optional { display: none; }
            .sample .d2-layout-header-aside-group, .sample .d2-theme-header { grid-template-columns: 18% minmax(0, 1fr); }
            .sample .logo-group, .sample .el-menu-item { justify-content: center; padding: 0 5px; gap: 4px; }
            #gallery .sample .d2-theme-header .logo-group img { width: 34px; height: 38px; content: var(--apic-brand-icon); transform: scale(.76); }
            .sample .appic-table-form-header { flex-wrap: wrap; gap: 6px; padding: 10px; }
            .sample .appic-content, .sample .d2-container-full__body { padding: 9px; }
            :where(#gallery) .sample .el-input__inner { flex: auto; }
            :where(#gallery) .sample .el-button:not(.el-button--text) { padding: 0 12px; }
            .sample th, .sample td { padding: 0 6px; }
        }
        @media(max-width: 540px) {
            .sample .d2-layout-header-aside-group, .sample .d2-theme-header { grid-template-columns: 38px minmax(0, 1fr); }
            .sample .el-menu-item span, .sample .status, .sample .appic-header-right .avatar { display: none; }
            .sample .appic-header-right { padding: 0 7px; }
            .sample .appic-tags-view-container { padding: 4px; }
            .sample .tags-view-item { padding: 4px 7px; }
            .sample { font-size: 12px; }
            .sample .el-table .el-button { padding: 0; }
            :where(#gallery) .sample .el-input__inner { width: 42%; padding: 0 6px; }
        }
    `;

    const rows = [
        ['100031', '星河视频', 'Android', '已启用'],
        ['100032', '悦读时光', 'iOS', '已启用'],
        ['100033', '轻享音乐', 'Android', '已暂停']
    ];
    function swatches(theme) {
        const first = theme.styles?.badge || theme.colors.logo;
        const third = theme.styles?.metal || theme.colors.canvas;
        return `<span class="swatches" aria-hidden="true"><i style="background:${first}"></i><i style="background:${theme.colors.accent}"></i><i style="background:${third}"></i></span>`;
    }
    gallery.innerHTML = `
        <style>${controls}${layout}</style>
        <style data-sheet></style>
        <div class="heading">
            <h1 id="theme-title">界面主题</h1>
            <span class="hint">${local ? '仅在本地预览，不影响线上设置' : '选择款式实时预览，应用后同步至本站已打开的标签页'}</span>
        </div>
        <div class="collection" role="group" aria-label="主题系列">
            ${themes.groups.map((group, index) => `
                <button type="button" class="series preview-${themes.choices.find(t => t.group === group).id}" data-group="${group}">
                    <span class="series-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${groupMeta[index].icon}</svg></span>
                    <span class="series-text"><span class="series-title">${group}</span><span class="series-sub">${groupMeta[index].sub}</span></span>
                </button>`).join('')}
        </div>
        <div class="themes" role="radiogroup" aria-label="主题款式">
            ${themes.choices.map(theme => `
                <label class="theme" data-series="${theme.group}">
                    <input type="radio" name="theme" id="theme-${theme.id}" value="${theme.id}" aria-label="${theme.name}">
                    <span class="card preview-${theme.id}${theme.assets ? ' cover' : ''}">
                        ${theme.assets ? `<span class="portrait preview-${theme.id}"></span>` :
                            `<span class="mini">${themePreview(theme)}</span>`}
                        <span class="caption">${theme.name}${theme.subject ? `<small>${theme.subject}</small>` : ''}${swatches(theme)}</span>
                        <span class="mark">${icon('check')}</span>
                    </span>
                </label>`).join('')}
        </div>
        <section class="showcase" aria-label="主题效果预览">
            <div class="window-bar" aria-hidden="true">
                <span class="window-dot"></span><span class="window-dot"></span><span class="window-dot"></span>
                <span class="window-label">CMS 工作台实时预览</span>
                <span class="window-tip">可交互试用筛选、重置与详情弹窗</span>
            </div>
            <div class="sample">
                <div class="d2-layout-header-aside-group">
                    <div class="d2-theme-header">
                        <div class="logo-group"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="ApicMob CMS"></div>
                        <div class="appic-header-right">${icon('layers')} SDK　/　应用管理 <span class="avatar">A</span></div>
                    </div>
                    <div class="d2-theme-container-aside">
                        ${['数据统计', '应用管理', '配置管理', '系统管理'].map((name, i) => `<div class="el-menu-item ${i === 1 ? 'is-active' : ''}">${icon(['shield-check', 'layers', 'upload', 'settings'][i])}<span>${name}</span></div>`).join('')}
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
        const mode = query('[data-mode]');
        mode.textContent = draft === applied ? '当前使用' : '正在预览';
        mode.dataset.preview = String(draft !== applied);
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
