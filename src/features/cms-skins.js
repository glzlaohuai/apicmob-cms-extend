(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else if (typeof window !== 'undefined') {
        window.ApicmobCmsSkins = factory();
    }
})(function createCmsSkins(images) {
    'use strict';

    // The illustration is shared by the cover, scene and masked portrait. Local
    // previews use the source files, the installed script supplies data URLs.
    const skins = [
        {
            id: 'frost', name: '冰封王座', group: '魔兽争霸', subject: '阿尔萨斯 · 霜之哀伤',
            colors: {
                nav: '#122436', end: '#050f1b', logo: '#0c1d32', menu: '#d1e8f6', active: '#123c56', marker: '#92efff',
                accent: '#086484', strong: '#02425f', wash: '#d9f5ff', canvas: '#d5e2ea', head: '#c2d9e6',
                ink: '#122e43', muted: '#40596b', line: '#a2bbcc', radius: '3px', control: '3px'
            },
            styles: {
                metal: '#87d5f6', edge: '#42657f', face: '#eff8fd', light: '#37bfe7', shadow: '#021931',
                grain: 'repeating-linear-gradient(119deg, #b6fbff15 0 1px, transparent 2px 12px, #02132609 13px 14px, transparent 15px 27px)',
                cut: 'M6 0H94L100 5V27L94 32H6L0 27V5Z',
                rim: 'inset 0 0 0 1px #bbebff, inset 0 0 0 3px #325372, inset 0 0 11px 3px #64eaff80',
                glyph: '<path d="M16 1l3 13-3 10-3-10zM4 12l6 4 3 6-6-1zm24 0-6 4-3 6 6-1zM16 24v6M10 27l6-3 6 3"/>'
            }
        },
        {
            id: 'alliance', name: '人族荣耀', group: '魔兽争霸', subject: '乌瑟尔 · 洛丹伦',
            colors: {
                nav: '#1f3963', end: '#0b1632', logo: '#152c51', menu: '#f2ebd1', active: '#224e91', marker: '#ffe195',
                accent: '#244f90', strong: '#172f65', wash: '#fff0c9', canvas: '#e6dbc5', head: '#eddeb9',
                ink: '#292538', muted: '#57492d', line: '#c6ae78', radius: '5px', control: '4px'
            },
            styles: {
                metal: '#efc363', edge: '#8a642e', face: '#fffaf0', light: '#4777bd', shadow: '#0e1e46',
                grain: 'repeating-linear-gradient(90deg,#ffe7af10 0 1px,transparent 2px 5px), linear-gradient(115deg,transparent 22%,#fff2 44%,transparent 57%)',
                rim: 'inset 0 0 0 1px #ffedac, inset 0 0 0 3px #95622d, inset 0 0 0 4px #fff1be73',
                glyph: '<path d="M16 2 28 7l-2 13-10 10L6 20 4 7zM16 6v19M9 10l4 3h6l4-3-2 8H11z"/>'
            }
        },
        {
            id: 'horde', name: '部落战歌', group: '魔兽争霸', subject: '萨尔 · 毁灭之锤',
            colors: {
                nav: '#3c211b', end: '#1f1311', logo: '#351614', menu: '#f7dfbf', active: '#86271b', marker: '#ffd186',
                accent: '#a3321e', strong: '#732315', wash: '#ffe5cb', canvas: '#e2d2bc', head: '#e4c9a7',
                ink: '#3c211d', muted: '#664431', line: '#bc9974', radius: '2px', control: '2px'
            },
            styles: {
                metal: '#f5ba6b', edge: '#795036', face: '#fff8ee', light: '#cf5524', shadow: '#42150c',
                grain: 'repeating-linear-gradient(4deg,#15090110 0 1px,transparent 2px 5px,#ffc88913 6px 7px,transparent 8px 11px),repeating-linear-gradient(91deg,#1a07050b 0 2px,transparent 3px 43px)',
                rim: 'inset 0 2px #ffcc80, inset 0 -3px #3e1b0f, inset 2px 0 #c58045, inset -2px 0 #80411f',
                glyph: '<path d="M16 2 6 14l-4-2 7 14 2-5-1-6 6-5 6 5-1 6 2 5 7-14-4 2zM16 14l-3 6 3 10 3-10z"/>'
            }
        },
        {
            id: 'magic', name: '奇梦星空', group: '迪士尼', subject: '米奇和米妮 · 烟花城堡',
            colors: {
                nav: '#262054', end: '#121333', logo: '#241e52', menu: '#ebe7ff', active: '#553a95', marker: '#ffe7a3',
                accent: '#6644b9', strong: '#3b277b', wash: '#eee8ff', canvas: '#edeafa', head: '#e9e3fa',
                ink: '#282249', muted: '#554a79', line: '#c9beeb', radius: '20px', control: '22px'
            },
            styles: {
                metal: '#ffda87', edge: '#ac83c8', face: '#fffcff', light: '#9875e5', shadow: '#42247e',
                grain: 'radial-gradient(ellipse at 50% -35%,#fff6,transparent 63%),' + tile('<path fill="#ffdc95" opacity=".65" d="M8 3l.8 3.2L12 7l-3.2.8L8 11l-.8-3.2L4 7l3.2-.8z"/><circle cx="38" cy="22" r="1" fill="#fff" opacity=".6"/>'),
                rim: 'inset 0 0 0 1px #ffe8ac, inset 0 2px 3px #fff8, inset 0 -3px 4px #24104b66',
                glyph: '<circle cx="7.5" cy="9" r="5.5" fill="url(#m)"/><circle cx="24.5" cy="9" r="5.5" fill="url(#m)"/><circle cx="16" cy="19" r="10" fill="url(#m)"/>'
            }
        },
        {
            id: 'princess', name: '公主童话', group: '迪士尼', subject: '灰姑娘 · 水晶鞋',
            colors: {
                nav: '#673049', end: '#351b3a', logo: '#602948', menu: '#ffe7ed', active: '#9b4768', marker: '#fff2c3',
                accent: '#a03762', strong: '#81234e', wash: '#ffe9ed', canvas: '#f8e8e5', head: '#fae0e2',
                ink: '#482336', muted: '#76485a', line: '#e1b8b9', radius: '22px 6px', control: '15px 4px'
            },
            styles: {
                metal: '#ffdfa0', edge: '#bb825e', face: '#fffafa', light: '#d76b90', shadow: '#7e234e',
                grain: 'radial-gradient(ellipse at 45% 0%,#fff5,transparent 57%),repeating-linear-gradient(135deg,#ffdcab26 0 1px,transparent 1px 16px)',
                rim: 'inset 0 0 0 1px #ffe5bc, inset 0 0 0 3px #b35171, inset 0 0 0 4px #ffb9b761',
                glyph: '<path d="M4 9l7 6 5-10 5 10 7-6-4 13H8zM9 26h14M16 14l2 3-2 3-2-3z"/><circle cx="4" cy="7" r="1"/><circle cx="28" cy="7" r="1"/>'
            }
        },
        {
            id: 'frozen', name: '冰雪奇缘', group: '迪士尼', subject: '艾莎和雪宝 · 冰雪宫殿',
            colors: {
                nav: '#1c5277', end: '#203963', logo: '#1b496c', menu: '#edfeff', active: '#246b92', marker: '#d6ffff',
                accent: '#136e96', strong: '#135678', wash: '#d6f6ff', canvas: '#e2f2ff', head: '#d5edff',
                ink: '#163955', muted: '#385b7c', line: '#a1d1ea', radius: '12px 2px', control: '10px 2px'
            },
            styles: {
                metal: '#c1fbff', edge: '#699fcf', face: '#f8fdff', light: '#35b0d0', shadow: '#29539b',
                grain: tile('<path d="M0 36 19 0l8 21 16-8 21 23z" fill="#6bf6ff" opacity=".16"/><path d="M0 36 27 21 19 0zm27-15 37 15L54 0z" fill="#8c94fa" opacity=".13"/><path d="M27 21 43 13 54 0H19z" fill="white" opacity=".17"/>'),
                cut: 'M10 0H100V24L90 32H0V8Z',
                rim: 'inset 0 0 0 1px #c4fcff, inset 0 3px 3px #daffff99, inset 0 -3px #4daee5',
                glyph: [0,60,120].map(angle => `<path transform="rotate(${angle} 16 16)" d="M16 2v28M12 5l4 4 4-4m-8 22 4-4 4 4"/>`).join('')
            }
        },
        {
            id: 'shadow', name: '暗影杀境', group: '影之刃零', subject: '魂 · 冷雨夜行',
            colors: {
                nav: '#202329', end: '#101115', logo: '#17191e', menu: '#e7e4dc', active: '#691e20', marker: '#ffb8a9',
                accent: '#ac2526', strong: '#7a1515', wash: '#ffebe5', canvas: '#d6d5d3', head: '#d6d6d5',
                ink: '#241f21', muted: '#51474a', line: '#bbb3b0', radius: '1px', control: '1px'
            },
            styles: {
                metal: '#f2614a', edge: '#474345', face: '#f8f7f5', light: '#d63e33', shadow: '#570d12',
                grain: 'repeating-linear-gradient(123deg,transparent 0 14px,#ffffff24 15px,transparent 16px 21px,#0001 22px 23px,transparent 25px 41px)',
                cut: 'M11 0H100L89 32H0Z',
                rim: 'inset 0 1px #ffaf92, inset 0 -2px #4b0e0a, inset 0 4px #ff673638',
                glyph: '<path d="M3 28 22 4l7-2L10 24zM9 17l8 8M6 27l-3 3M4 20 14 5M16 27l12-17"/>'
            }
        },
        {
            id: 'ink', name: '水墨江湖', group: '影之刃零', subject: '魂 · 竹隐远山',
            colors: {
                nav: '#28302f', end: '#161d1e', logo: '#222925', menu: '#efecdf', active: '#6d3028', marker: '#ffe7c5',
                accent: '#963829', strong: '#692016', wash: '#f6e6d7', canvas: '#e9e5d9', head: '#e7e4d7',
                ink: '#242b28', muted: '#56564c', line: '#c9c3b1', radius: '2px 10px', control: '3px'
            },
            styles: {
                metal: '#e8b792', edge: '#756e60', face: '#fffdf5', light: '#af4736', shadow: '#792519',
                grain: 'repeating-linear-gradient(174deg,#ffebcc13 0 1px,transparent 2px 4px,#2417100a 5px 6px,transparent 7px 10px)',
                cut: 'M3 2L30 0 68 1 100 0 96 7 100 5 97 22 99 30 76 32 46 30 0 32 4 23 0 25Z',
                rim: 'inset 0 2px #ffcdad55, inset 0 -2px #471b18',
                glyph: '<path d="M4 3l24 1-1 24H3zM10 8v13l4-4M8 12h6m4-5v17m0-14h5v10h-5m-3 3H9"/>'
            }
        }
    ];

    // Use CSS cropping so the same official characters can appear at three
    // very different aspect ratios without altering the source artwork.
    const portraits = {
        frost:    ['50%  5%', 'cover', '50%', 'calc(50% - 54px) 38%'],
        alliance: ['50%  6%', 'cover', '50%', 'calc(50% - 54px) 40%'],
        horde:    ['50%  6%', 'cover', '50%', 'calc(50% - 54px) 49%'],
        magic:    ['82% 95%', 'auto 160%', '70%', '50% 42%'],
        princess: ['50% 35%', 'cover', '50%', 'calc(50% + 68px) 29%'],
        frozen:   ['28% 40%', 'cover', '13%', 'calc(50% + 26px) 32%'],
        shadow:   ['60% 28%', 'cover', '60%', 'calc(50% - 50px) 34%'],
        ink:      ['62%  0%', 'auto 145%', '60%', 'calc(50% + 32px) 36%']
    };

    function tile(mark) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36">${mark}</svg>`;
        return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    }

    function emblem(mark, metal) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
            <defs><linearGradient id="m" x2="0" y2="1"><stop stop-color="white"/><stop offset=".6" stop-color="${metal}"/><stop offset="1" stop-color="${metal}"/></linearGradient></defs>
            <g fill="none" stroke="url(#m)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${mark}</g></svg>`;
        return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
    }

    // Four mirrored corner pieces form a flexible frame without changing the
    // border width or placing any overlay over an input or a fixed table cell.
    const ornaments = {
        frost: '<path d="M0 30V0h68L39 5l-16-2-10 8L8 24l-3-8z"/><path fill="#70e6ff" d="M2 2l10 1-8 9zm12 6l9-4 7 2-9 1z"/>',
        alliance: '<path d="M1 32V1h67L55 4H23L13 9 8 17l-4-3z"/><path fill="#174992" d="M3 3h11l-3 7-6 4z"/><circle cx="19" cy="5" r="2"/>',
        horde: '<path d="M0 32V0h66L45 5H17l-7 7-4 8z"/><path d="M2 3h10L9 11 3 12z"/><circle cx="6" cy="7" r="2" fill="#412010"/><path d="M22 1l-3 8 7-8"/>',
        magic: '<path d="M2 30Q1 2 54 2Q12 5 2 30M12 3l2 5 5 2-5 1-2 6-1-5-6-2 6-2zm18-2 2 3 3 1-3 1-2 3-1-3-3-1 3-1z"/>',
        princess: '<path d="M3 30Q2 5 23 3T63 3Q10 4 3 30M10 8Q18-3 24 7Q15 13 10 8M9 10Q-2 12 7 23Q12 19 9 10"/><circle cx="12" cy="9" r="3.6" fill="#dc83a2"/>',
        frozen: '<path d="M0 30V0h65L28 4 8 14z"/><path d="M2 2l12 2L4 13zM9 4l-4 5m3 4L29 2" fill="#acfcff"/>',
        shadow: '<path fill="#1c2025" d="M0 26V0h65L16 4z"/><path fill="#db3b2a" d="M1 19 9 1h5zM22 5 53 2 17 7z"/>',
        ink: '<path fill="#4b5044" d="M1 29Q7 9 49 0Q13 6 1 29M8 15Q6 11 2 6Q11 9 8 15M20 8Q25 5 44 10Q25 9 20 8M14 10Q20 13 26 12Q23 7 14 10"/>'
    };
    function frame(skin) {
        const { metal, edge } = skin.styles;
        const corners = [
            ['left top', ''], ['right top', 'translate(68 0) scale(-1 1)'],
            ['left bottom', 'translate(0 32) scale(1 -1)'], ['right bottom', 'translate(68 32) scale(-1 -1)']
        ];
        return corners.map(([position, transform]) => {
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68 32"><defs>
                <linearGradient id="g" x2=".35" y2="1"><stop stop-color="${metal}"/><stop offset=".16" stop-color="${edge}"/>
                <stop offset=".36" stop-color="${metal}"/><stop offset=".57" stop-color="white"/><stop offset="1" stop-color="${edge}"/></linearGradient>
                </defs><g stroke="${edge}" stroke-width=".65" fill="url(#g)" transform="${transform}">${ornaments[skin.id]}</g></svg>`;
            return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${position}/60px 28px no-repeat`;
        }).join(',');
    }


    for (const skin of skins) {
        const { id, styles } = skin;
        const [focus, zoom, crop, vista] = portraits[id];
        const { glyph, cut, ...material } = styles;
        // A mask shapes the button paint while retaining its entire hit target.
        const mask = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 32" preserveAspectRatio="none"><path d="${cut}"/></svg>`;
        skin.assets = { portrait: id, scene: id + '-scene' };
        if (skin.group === '魔兽争霸') skin.assets.relic = id + '-relic';
        skin.styles = {
            cut: cut ? 'url("data:image/svg+xml,' + encodeURIComponent(mask) + '")' : 'none',
            relic: 'var(--apic-crest)', backdrop: skin.group === '魔兽争霸' ? '#09070f' : skin.colors.end,
            height: skin.group === '迪士尼' ? 'min(53%, 306px)' : '53%',
            ...material, focus, zoom, crop, vista,
            crest: emblem(glyph, styles.metal), frame: frame(skin)
        };
        for (const [slot, file] of Object.entries(skin.assets)) {
            skin.styles[slot] = `url("${images?.[file] || './src/themes/' + file + '.webp'}")`;
        }
    }
    return skins;
});
