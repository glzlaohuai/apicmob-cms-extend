(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else if (typeof window !== 'undefined') {
        window.ApicmobCmsSkins = factory();
    }
})(function createCmsSkins(images) {
    'use strict';

    const WORDMARK = 'M2.5 0H15V3H3.5V6H13.2C14.3 6 15 6.7 15 7.8V12.5C15 13.9 13.9 15 12.5 15H0V12H11.5V9H1.8C.7 9 0 8.3 0 7.2V2.5C0 1.1 1.1 0 2.5 0ZM18 0H22L26.5 6.2L31 0H35L28.3 9V15H24.7V9ZM39.5 0H52V3H40.5V6H50.2C51.3 6 52 6.7 52 7.8V12.5C52 13.9 50.9 15 49.5 15H37V12H48.5V9H38.8C37.7 9 37 8.3 37 7.2V2.5C37 1.1 38.1 0 39.5 0ZM55 0H70V3H64.3V15H60.7V3H55ZM73 0H87V3H76.5V6H85.5V9H76.5V12H87V15H73ZM90 0H94.2L100 8.2L105.8 0H110V15H106.5V5.4L101.2 12.8H98.8L93.5 5.4V15H90Z';

    // Eight art-directed collector's skins. Official character and scene files
    // stay unaltered on disk; CSS framing, tonal scrims and hairline filigree
    // integrate them into an editorial-grade workspace without visual clutter.
    const skins = [
        {
            id: 'frost', name: '冰封王座', group: '魔兽争霸', subject: '阿尔萨斯 · 霜之哀伤',
            colors: {
                nav: '#101f30', end: '#070f1a', logo: '#0c1827', menu: '#c9dfef', active: '#153a54', marker: '#8be9fd',
                accent: '#0c6a8a', strong: '#084f69', wash: '#e4f4fa', canvas: '#eff4f8', head: '#e6eef5',
                ink: '#102638', muted: '#4e677a', line: '#d0dde8', radius: '8px', control: '6px'
            },
            styles: {
                metal: '#7dd8f7', edge: '#2d4d66', face: '#f8fbfd', light: '#2ca9cf', shadow: '#072a3d',
                backdrop: '#070d16',
                grain: 'linear-gradient(135deg, rgba(146,239,255,.06) 0%, transparent 45%, rgba(7,15,26,.04) 100%)',
                rim: 'inset 0 1px 0 rgba(190,242,255,.38), inset 0 0 0 1px rgba(125,216,247,.26)',
                glyph: '<path d="M16 3l2.6 10.5L16 21l-2.6-7.5zM7 12.5l5 3 2 5-5-.8zm18 0-5 3-2 5 5-.8zM16 22v7M11.5 26l4.5-2.5 4.5 2.5"/>'
            }
        },
        {
            id: 'alliance', name: '人族荣耀', group: '魔兽争霸', subject: '乌瑟尔 · 洛丹伦',
            colors: {
                nav: '#172b4d', end: '#0b1529', logo: '#122340', menu: '#eae3ce', active: '#21457d', marker: '#f6d889',
                accent: '#234e94', strong: '#18386e', wash: '#eef3fc', canvas: '#f6f4ee', head: '#efeae0',
                ink: '#1c2436', muted: '#5c6070', line: '#ddd5c5', radius: '8px', control: '6px'
            },
            styles: {
                metal: '#e8c167', edge: '#7c6134', face: '#fcfbf8', light: '#3f6fb8', shadow: '#12264f',
                backdrop: '#090e1c',
                grain: 'linear-gradient(135deg, rgba(246,216,137,.07) 0%, transparent 48%, rgba(18,35,64,.03) 100%)',
                rim: 'inset 0 1px 0 rgba(255,241,196,.42), inset 0 0 0 1px rgba(232,193,103,.28)',
                glyph: '<path d="M16 3 27 7.5l-1.8 11.8L16 28.5 6.8 19.3 5 7.5zM16 7.5v16.5M10.5 11.5l3.5 2.2h4l3.5-2.2-1.6 6.5h-7.8z"/>'
            }
        },
        {
            id: 'horde', name: '部落战歌', group: '魔兽争霸', subject: '萨尔 · 毁灭之锤',
            colors: {
                nav: '#281714', end: '#140b0a', logo: '#201210', menu: '#ebd8c3', active: '#632219', marker: '#f7c87e',
                accent: '#a33320', strong: '#7d2415', wash: '#fcedea', canvas: '#f6f2ed', head: '#efe7de',
                ink: '#2b1b18', muted: '#69534a', line: '#dfd3c5', radius: '6px', control: '5px'
            },
            styles: {
                metal: '#eba95c', edge: '#6e4933', face: '#fcfaf7', light: '#c94c2e', shadow: '#4d170e',
                backdrop: '#0f0807',
                grain: 'linear-gradient(135deg, rgba(247,200,126,.07) 0%, transparent 46%, rgba(40,23,20,.04) 100%)',
                rim: 'inset 0 1px 0 rgba(255,222,173,.36), inset 0 0 0 1px rgba(235,169,92,.26)',
                glyph: '<path d="M16 3.5 7.5 14l-3.5-1.6 6 12.2 1.8-4.4-.8-5.2 5-4.2 5 4.2-.8 5.2 1.8 4.4 6-12.2-3.5 1.6zM16 14.5l-2.6 5.2L16 28.5l2.6-8.8z"/>'
            }
        },
        {
            id: 'magic', name: '奇梦星空', group: '迪士尼', subject: '米奇和米妮 · 烟花城堡',
            colors: {
                nav: '#1f1a48', end: '#100f29', logo: '#19153c', menu: '#e4e0fa', active: '#42307d', marker: '#fce39c',
                accent: '#5c43b8', strong: '#452f94', wash: '#f0ecfc', canvas: '#f4f3fa', head: '#ece9f7',
                ink: '#211c3d', muted: '#5d557d', line: '#d9d3ec', radius: '12px', control: '8px'
            },
            styles: {
                metal: '#f6d68b', edge: '#7562ad', face: '#fcfbff', light: '#8367dc', shadow: '#2f1d6b',
                backdrop: '#110f2b',
                grain: 'radial-gradient(ellipse at 75% 0%, rgba(252,227,156,.09), transparent 60%)',
                rim: 'inset 0 1px 0 rgba(255,244,212,.42), inset 0 0 0 1px rgba(246,214,139,.25)',
                glyph: '<circle cx="8.5" cy="9.5" r="4.3"/><circle cx="23.5" cy="9.5" r="4.3"/><circle cx="16" cy="18.6" r="8"/>'
            }
        },
        {
            id: 'princess', name: '公主童话', group: '迪士尼', subject: '灰姑娘 · 水晶鞋',
            colors: {
                nav: '#4a2238', end: '#261222', logo: '#3f1c30', menu: '#f7e4ea', active: '#7d3656', marker: '#fceabe',
                accent: '#9c3a62', strong: '#7a284a', wash: '#fbedf2', canvas: '#faf4f6', head: '#f4e9ed',
                ink: '#361c2a', muted: '#735161', line: '#e6d3da', radius: '12px', control: '8px'
            },
            styles: {
                metal: '#f2d29b', edge: '#966176', face: '#fffcfd', light: '#c45c84', shadow: '#591b37',
                backdrop: '#241120',
                grain: 'radial-gradient(ellipse at 70% 0%, rgba(255,233,204,.10), transparent 58%)',
                rim: 'inset 0 1px 0 rgba(255,241,219,.45), inset 0 0 0 1px rgba(242,210,155,.28)',
                glyph: '<path d="M5 11l6 5 5-9.5 5 9.5 6-5-3.4 11.5H8.4zM9 25.5h14M16 14.5l1.8 2.6-1.8 2.6-1.8-2.6z"/>'
            }
        },
        {
            id: 'frozen', name: '冰雪奇缘', group: '迪士尼', subject: '艾莎和雪宝 · 冰雪宫殿',
            colors: {
                nav: '#163d5c', end: '#0d243b', logo: '#12334f', menu: '#e3f6fc', active: '#1e5880', marker: '#bff6ff',
                accent: '#126e96', strong: '#0d5373', wash: '#e4f5fc', canvas: '#eff6fb', head: '#e4f0f8',
                ink: '#13314a', muted: '#4b6b85', line: '#cbe0ef', radius: '10px', control: '7px'
            },
            styles: {
                metal: '#b0f3ff', edge: '#4d82a8', face: '#f9fdff', light: '#2fa7cf', shadow: '#103e5c',
                backdrop: '#0d243b',
                grain: 'linear-gradient(135deg, rgba(191,246,255,.09) 0%, transparent 50%, rgba(18,110,150,.03) 100%)',
                rim: 'inset 0 1px 0 rgba(224,252,255,.48), inset 0 0 0 1px rgba(176,243,255,.3)',
                glyph: [0, 60, 120].map(angle => `<path transform="rotate(${angle} 16 16)" d="M16 4v24M12.8 6.8 16 10l3.2-3.2m-6.4 18.4L16 22l3.2 3.2"/>`).join('')
            }
        },
        {
            id: 'shadow', name: '暗影杀境', group: '影之刃零', subject: '魂 · 冷雨夜行',
            colors: {
                nav: '#191b20', end: '#0d0e12', logo: '#14161a', menu: '#dedcd6', active: '#571b1d', marker: '#f7a899',
                accent: '#a62425', strong: '#7d1718', wash: '#fbeceb', canvas: '#f2f3f5', head: '#e9ebee',
                ink: '#1b1d22', muted: '#5a5e68', line: '#d7dbe2', radius: '5px', control: '4px'
            },
            styles: {
                metal: '#e55c48', edge: '#434650', face: '#fafafa', light: '#cc392f', shadow: '#4a1012',
                backdrop: '#0c0d11',
                grain: 'linear-gradient(128deg, rgba(229,92,72,.06) 0%, transparent 42%, rgba(0,0,0,.03) 100%)',
                rim: 'inset 0 1px 0 rgba(255,184,168,.32), inset 0 0 0 1px rgba(229,92,72,.26)',
                glyph: '<path d="M5 26.5 23 5.5l4-1.5-15.5 19.5zM27 26.5 9 5.5 5 4l15.5 19.5zM7.5 24l-2.5 3M24.5 24l2.5 3"/>'
            }
        },
        {
            id: 'ink', name: '水墨江湖', group: '影之刃零', subject: '魂 · 竹隐远山',
            colors: {
                nav: '#eae4d7', end: '#e2dbcc', logo: '#e5ded0', menu: '#252c28', active: '#8f2f22', marker: '#fff7ed',
                accent: '#943325', strong: '#702217', wash: '#f8ece8', canvas: '#f5f2eb', head: '#ece7dc',
                ink: '#212724', muted: '#5e6158', line: '#d8d1c1', radius: '8px', control: '6px'
            },
            styles: {
                metal: '#d9a679', edge: '#8c8372', face: '#fcfaf5', light: '#b34635', shadow: '#541912',
                backdrop: '#eae4d7', badge: '#1f2624', 'logo-ink': '#212724', 'logo-tag': '#943325', 'logo-tag-ink': '#fff7ed',
                grain: 'linear-gradient(180deg, rgba(255,252,245,.18) 0%, transparent 60%, rgba(40,48,44,.03) 100%)',
                rim: 'inset 0 1px 0 rgba(255,244,230,.38), inset 0 0 0 1px rgba(217,166,121,.28)',
                glyph: '<rect x="5.5" y="5.5" width="21" height="21" rx="3"/><path d="M10.5 10h10.5v7c0 3.6-2.3 6-6 7M14.5 10v5.5c0 3.8-1.8 6.2-5 7.8M11 15.2l4 2.3m4.2 1.5 2.6 3.5"/>'
            }
        }
    ];

    // Art-directed framing: [cardFocus, cardZoom, sidebarCrop, headerVista, sidebarHeight]
    const portraits = {
        frost:    ['50% 10%', '74% auto',   '50%',              'right 0 top 18% / 340px auto',    'min(42%, 245px)'],
        alliance: ['50% 10%', '74% auto',   '50%',              'right 0 top 10% / 360px auto',    'min(42%, 245px)'],
        horde:    ['50% 10%', '74% auto',   '50%',              'right 0 top 14% / 340px auto',    'min(42%, 245px)'],
        magic:    ['65% 88%', '132% auto',  '66%',              'right 12px top 24% / 340px auto', 'min(40%, 230px)'],
        princess: ['48% 34%', 'auto 134%',  '50%',              'right -8px top 42% / 440px auto', 'min(42%, 245px)'],
        frozen:   ['22% 24%', '112% auto',  '12%',              'right -8px top 24% / 540px auto', 'min(44%, 245px)'],
        shadow:   ['58% 22%', 'cover',      '58%',              'right 0 top 26% / 340px auto',    'min(42%, 245px)'],
        ink:      ['66% 12%', '96% auto',   'calc(50% + 14px)', 'right 0 top 28% / 340px auto',    'min(40%, 235px)']
    };

    // Per-skin vertical/edge scrims seamlessly blend each portrait into the rail
    // and mask source-image borders or studio watermarks at every viewport height.
    const scrims = {
        frost: 'linear-gradient(to bottom, color-mix(in srgb, var(--apic-nav) 55%, var(--apic-backdrop)) 0%, var(--apic-backdrop) 96px, var(--apic-backdrop) calc(100% - var(--apic-height)), rgba(7,13,22,.46) calc(100% - var(--apic-height) * .74), rgba(7,13,22,.14) calc(100% - var(--apic-height) * .25), rgba(7,13,22,.74) 100%)',
        alliance: 'linear-gradient(to bottom, color-mix(in srgb, var(--apic-nav) 55%, var(--apic-backdrop)) 0%, var(--apic-backdrop) 96px, var(--apic-backdrop) calc(100% - var(--apic-height)), rgba(9,14,28,.46) calc(100% - var(--apic-height) * .74), rgba(9,14,28,.14) calc(100% - var(--apic-height) * .25), rgba(9,14,28,.74) 100%)',
        horde: 'linear-gradient(to bottom, color-mix(in srgb, var(--apic-nav) 55%, var(--apic-backdrop)) 0%, var(--apic-backdrop) 96px, var(--apic-backdrop) calc(100% - var(--apic-height)), rgba(15,8,7,.48) calc(100% - var(--apic-height) * .74), rgba(15,8,7,.14) calc(100% - var(--apic-height) * .25), rgba(15,8,7,.74) 100%)',
        magic: 'linear-gradient(to bottom, color-mix(in srgb, var(--apic-nav) 55%, var(--apic-backdrop)) 0%, var(--apic-backdrop) 96px, var(--apic-backdrop) calc(100% - var(--apic-height) * .60), rgba(17,15,43,.32) calc(100% - var(--apic-height) * .45), rgba(17,15,43,.08) calc(100% - var(--apic-height) * .14), rgba(17,15,43,.48) 100%)',
        princess: 'linear-gradient(to bottom, color-mix(in srgb, var(--apic-nav) 55%, var(--apic-backdrop)) 0%, var(--apic-backdrop) 96px, var(--apic-backdrop) calc(100% - var(--apic-height) * .82), rgba(36,17,32,.40) calc(100% - var(--apic-height) * .68), rgba(36,17,32,.14) calc(100% - var(--apic-height) * .24), var(--apic-backdrop) calc(100% - var(--apic-height) * .155), var(--apic-backdrop) 100%)',
        frozen: 'linear-gradient(90deg, transparent 58%, var(--apic-backdrop) 99%), linear-gradient(to bottom, color-mix(in srgb, var(--apic-nav) 55%, var(--apic-backdrop)) 0%, var(--apic-backdrop) 96px, var(--apic-backdrop) calc(100% - var(--apic-height)), rgba(13,36,59,.48) calc(100% - var(--apic-height) * .76), rgba(13,36,59,.14) calc(100% - var(--apic-height) * .22), rgba(13,36,59,.70) 100%)',
        shadow: 'linear-gradient(to bottom, color-mix(in srgb, var(--apic-nav) 55%, var(--apic-backdrop)) 0%, var(--apic-backdrop) 96px, var(--apic-backdrop) calc(100% - var(--apic-height)), rgba(12,13,17,.48) calc(100% - var(--apic-height) * .74), rgba(12,13,17,.14) calc(100% - var(--apic-height) * .22), rgba(12,13,17,.76) 100%)',
        ink: 'radial-gradient(98px 42px at 0% calc(100% - var(--apic-height)), var(--apic-backdrop) 88%, transparent 100%), linear-gradient(to bottom, var(--apic-backdrop) 0%, var(--apic-backdrop) calc(100% - var(--apic-height)), rgba(234,228,215,.36) calc(100% - var(--apic-height) * .90), rgba(234,228,215,.34) calc(100% - var(--apic-height) * .14), var(--apic-backdrop) calc(100% - var(--apic-height) * .06), var(--apic-backdrop) 100%)'
    };

    function emblem(mark, metal) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
            <defs><linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffffff"/><stop offset=".55" stop-color="${metal}"/><stop offset="1" stop-color="${metal}"/></linearGradient></defs>
            <g fill="none" stroke="url(#m)" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round">${mark}</g></svg>`;
        return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    }

    // Builds the expanded (156x38) and collapsed (34x38) navigation bar logos
    // matching the exact live CMS logo-group geometry while theming every emblem.
    function brandLogo(skin, glyph, open) {
        const width = open ? 156 : 34;
        const { id, colors, styles, assets } = skin;
        const { metal, edge } = styles;
        const { accent, strong } = colors;
        const badgeTop = id === 'shadow' ? '#262932' : accent;
        const badgeBot = id === 'shadow' ? '#101217' : strong;
        const sealMark = '<path d="M10 9.5h11.5v7.5c0 4-2.5 6.5-6.5 7.5M14.5 9.5v6c0 4-2 6.8-5.5 8.5M10.5 15.5l4.5 2.5m4.5 1.5 3 4"/>';
        let badge;
        if (assets.relic) {
            badge = `<polygon points="17,2.2 31.5,10.5 31.5,27.5 17,35.8 2.5,27.5 2.5,10.5" fill="none" stroke="url(#mg)" stroke-width="1.8"/><polygon points="17,4.3 29.6,11.5 29.6,26.5 17,33.7 4.4,26.5 4.4,11.5" fill="none" stroke="#ffffff" stroke-opacity=".28" stroke-width=".65"/>`;
        } else if (id === 'ink') {
            badge = `<rect x="2" y="4" width="30" height="30" rx="5.5" fill="url(#sg)"/><rect x="4.5" y="6.5" width="25" height="25" rx="3.2" fill="none" stroke="#fff7ed" stroke-opacity=".76" stroke-width="1.1"/><g transform="translate(1 3)" fill="none" stroke="#fff7ed" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${sealMark}</g>`;
        } else if (id === 'shadow') {
            badge = `<polygon points="9,3 25,3 32,10 32,28 25,35 9,35 2,28 2,10" fill="url(#bg)" stroke="#e55c48" stroke-width="1.45"/><polygon points="10.2,5.2 23.8,5.2 29.8,11.2 29.8,26.8 23.8,32.8 10.2,32.8 4.2,26.8 4.2,11.2" fill="none" stroke="#ffffff" stroke-opacity=".18" stroke-width=".7"/><g transform="translate(1 3)" fill="none" stroke="url(#mg)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>`;
        } else if (id === 'frozen') {
            badge = `<polygon points="17,1.8 31.2,10 31.2,28 17,36.2 2.8,28 2.8,10" fill="url(#bg)" stroke="url(#mg)" stroke-width="1.5"/><polygon points="17,4 29,11.2 29,26.8 17,34 5,26.8 5,11.2" fill="none" stroke="#ffffff" stroke-opacity=".35" stroke-width=".7"/><g transform="translate(1 3)" fill="none" stroke="url(#mg)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>`;
        } else {
            badge = `<rect x="2" y="4" width="30" height="30" rx="9" fill="url(#bg)" stroke="url(#mg)" stroke-width="1.5"/><rect x="4.5" y="6.5" width="25" height="25" rx="6.8" fill="none" stroke="#ffffff" stroke-opacity=".28" stroke-width=".7"/><g transform="translate(1 3)" fill="none" stroke="url(#mg)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>`;
        }
        const ruleColor = id === 'ink' ? accent : metal;
        const wordTop = id === 'ink' ? '#1c2320' : '#ffffff';
        const wordBot = id === 'ink' ? '#3a443f' : metal;
        const word = open ? `<g transform="translate(44 10) skewX(-10)" fill="url(#wg)"><path d="${WORDMARK}"/></g><polygon points="44,29.5 46,27.8 48,29.5 46,31.2" fill="${ruleColor}"/><rect x="50.5" y="28.9" width="84" height="1.25" rx=".6" fill="url(#rg)"/>` : '';
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="38" viewBox="0 0 ${width} 38"><defs>
            <linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffffff"/><stop offset=".5" stop-color="${metal}"/><stop offset="1" stop-color="${id === 'shadow' ? '#b92b27' : edge}"/></linearGradient>
            <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${badgeTop}"/><stop offset="1" stop-color="${badgeBot}"/></linearGradient>
            <linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#a83929"/><stop offset="1" stop-color="#742015"/></linearGradient>
            <linearGradient id="wg" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${wordTop}"/><stop offset=".65" stop-color="${wordTop}"/><stop offset="1" stop-color="${wordBot}"/></linearGradient>
            <linearGradient id="rg" x1="0" y1="0" x2="1" y2="0"><stop stop-color="${ruleColor}" stop-opacity=".82"/><stop offset="1" stop-color="${ruleColor}" stop-opacity="0"/></linearGradient>
            </defs>${badge}${word}</svg>`;
        return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    }

    // Whisper-subtle hairline corner filigree reserved for modal headers so data
    // tables and cards stay crisp, calm and architectural.
    const ornaments = {
        frost: '<path d="M1 21V3l2-2h18M4 11V4h7M4 4l4 4"/>',
        alliance: '<path d="M1 21V1h20M4 15V4h11"/><circle cx="5.5" cy="5.5" r="1.2"/>',
        horde: '<path d="M1 21V1h20M1 6h5V1"/><circle cx="3.5" cy="3.5" r="1"/>',
        magic: '<path d="M1 21Q1 1 21 1"/><path d="M7 4.5l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1z"/>',
        princess: '<path d="M1.5 21C1.5 6 6 1.5 21 1.5M5 9.5C5 5.5 5.5 5 9.5 5"/>',
        frozen: '<path d="M1 21V4.5L4.5 1H21M3.5 12l8.5-8.5"/>',
        shadow: '<path d="M1 21V1h20M1 9 9 1"/>',
        ink: '<path d="M1.5 20V2.5h17.5M5 9.5V5h4.5"/>'
    };

    function frame(skin) {
        const { edge } = skin.styles;
        const corners = [
            ['left 8px top 8px', ''],
            ['right 8px top 8px', 'translate(24 0) scale(-1 1)']
        ];
        return corners.map(([position, transform]) => {
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="none" stroke="${edge}" stroke-opacity=".32" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" transform="${transform}">${ornaments[skin.id]}</g></svg>`;
            return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${position}/18px 18px no-repeat`;
        }).join(',');
    }

    for (const skin of skins) {
        const { id, styles } = skin;
        const [focus, zoom, crop, vista, height] = portraits[id];
        const { glyph, ...material } = styles;
        skin.assets = { portrait: id, scene: id + '-scene' };
        if (skin.group === '魔兽争霸') skin.assets.relic = id + '-relic';
        skin.styles = {
            relic: 'var(--apic-crest)',
            ...material,
            focus, zoom, crop, vista, height,
            scrim: scrims[id],
            crest: emblem(glyph, styles.metal),
            'crest-size': skin.assets.relic ? '105%' : '68%',
            'brand-all': brandLogo(skin, glyph, true),
            'brand-icon': brandLogo(skin, glyph, false),
            'brand-bg': skin.assets.relic ? 'var(--apic-relic) -5px -6px / 44px 50px no-repeat' : 'none',
            frame: frame(skin)
        };
        for (const [slot, file] of Object.entries(skin.assets)) {
            skin.styles[slot] = `url("${images?.[file] || './src/themes/' + file + '.webp'}")`;
        }
    }
    return skins;
});
