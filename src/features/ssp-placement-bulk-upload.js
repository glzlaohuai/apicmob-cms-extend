(function (factory) {
    'use strict';

    const core = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = core;
    }
})(function createPlacementBulkUpload() {
    'use strict';

    const HEADERS = ['名称', '广告类型', '结算模式', '固定价格', '最低价格', '最高价格', '尺寸'];
    const TYPE_CONFIG = Object.freeze({
        banner: Object.freeze({ width: 320, height: 50 }),
        interstitial: Object.freeze({ width: 9, height: 16 }),
        incentivized: Object.freeze({ width: 9, height: 16 }),
        native: Object.freeze({ width: 9, height: 16 }),
        splash: Object.freeze({ width: 9, height: 16 })
    });
    const TYPE_CONFIG_KEY = 'apicmob-placement-bulk-upload-type-sizes';
    const AUTO_DSP_KEY = 'apicmob-placement-bulk-upload-auto-dsp';
    const RESULT_HEADERS = ['位置ID'];
    const LEGACY_RESULT_HEADERS = ['位置内部ID', '集成ID', 'DSP联盟位置ID', '创建状态', '处理结果'];
    const UNIT = Object.freeze({ cpm: 2, bidding: 4 });
    const STATUS_LABELS = Object.freeze({
        invalid: '校验失败',
        ready: '待创建',
        resume: '待续配',
        checking: '核对 DSP 中',
        skipped: '已跳过',
        complete: '已配置',
        conflict: '需核对',
        running: '处理中',
        success: '处理成功',
        partial: '部分完成',
        failed: '创建失败'
    });

    function cleanText(value) {
        return String(value == null ? '' : value).trim();
    }

    function isBlank(value) {
        return cleanText(value) === '';
    }

    function parseSize(value) {
        const match = /^(\d+)\s*[x×*]\s*(\d+)$/i.exec(cleanText(value));
        if (!match) {
            return null;
        }
        const width = Number(match[1]);
        const height = Number(match[2]);
        return Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0
            ? { width, height }
            : null;
    }

    function normalizeTypeConfig(value) {
        const config = {};
        Object.keys(TYPE_CONFIG).forEach((type) => {
            const size = value && value[type];
            config[type] = (size && parseSize(`${size.width}x${size.height}`)) || { ...TYPE_CONFIG[type] };
        });
        return config;
    }

    function readTypeConfig(win) {
        try {
            return normalizeTypeConfig(JSON.parse(win.localStorage.getItem(TYPE_CONFIG_KEY)));
        } catch (error) {
            return normalizeTypeConfig(null);
        }
    }

    function saveTypeConfig(win, value) {
        const config = {};
        Object.keys(TYPE_CONFIG).forEach((type) => {
            const size = value && value[type];
            const parsed = size && parseSize(`${size.width}x${size.height}`);
            if (!parsed) {
                throw new Error(`${type} 的宽和高必须是正整数`);
            }
            config[type] = parsed;
        });
        win.localStorage.setItem(TYPE_CONFIG_KEY, JSON.stringify(config));
        return config;
    }

    function normalizeType(value) {
        const type = cleanText(value).toLowerCase();
        return Object.prototype.hasOwnProperty.call(TYPE_CONFIG, type) ? type : '';
    }

    function normalizeMode(value) {
        const mode = cleanText(value).toLowerCase();
        return Object.prototype.hasOwnProperty.call(UNIT, mode) ? mode : '';
    }

    function parseNonNegativeNumber(value) {
        if (isBlank(value)) {
            return null;
        }
        const number = typeof value === 'number' ? value : Number(cleanText(value));
        return Number.isFinite(number) && number >= 0 ? number : NaN;
    }

    function formatNumber(value) {
        const number = Number(value);
        if (!Number.isFinite(number)) {
            return '';
        }
        return String(Object.is(number, -0) ? 0 : number);
    }

    function buildPlacementName(prefix, appName, rowName, mode, fixedPrice, type, includeType, includePrefix) {
        const base = cleanText(prefix) || cleanText(appName);
        const middle = cleanText(rowName);
        const suffix = mode === 'cpm' ? formatNumber(fixedPrice) : 'bidding';
        const parts = includePrefix === false ? [middle] : [base, middle];
        if (includeType && normalizeType(type)) {
            parts.push(normalizeType(type));
        }
        parts.push(suffix);
        return parts.join('-');
    }

    function placementNames(row, options) {
        const bare = [false, true].map(includeType => buildPlacementName('', '', row.sourceName,
            row.mode, row.fixedPrice, row.type, includeType, false));
        const names = new Set([row.name, ...bare]);
        for (const prefix of [options.prefix, options.appName].map(cleanText).filter(Boolean)) {
            for (const name of bare) names.add(prefix + '-' + name);
        }
        // Legacy uploads did not remember a custom prefix. Only infer it at a delimiter,
        // with the complete name, optional type and price suffix, never by substring.
        return { candidateNames: [...names], suffixes: isBlank(options.prefix) ? bare : [] };
    }

    function validateHeaders(headerRow) {
        const actual = (headerRow || []).map(cleanText);
        while (actual.length && !actual[actual.length - 1]) {
            actual.pop();
        }
        const inputCount = actual[HEADERS.length - 1] === '尺寸' ? HEADERS.length : HEADERS.length - 1;
        const expected = HEADERS.slice(0, inputCount);
        const extra = actual.slice(inputCount);
        if (actual.length < expected.length
            || expected.some((value, index) => actual[index] !== value)
            || extra.some((value) => !RESULT_HEADERS.includes(value) && !LEGACY_RESULT_HEADERS.includes(value))
            || new Set(extra).size !== extra.length) {
            throw new Error(`Excel 第一行必须严格为：${HEADERS.join('、')}（兼容不含尺寸列的旧模板）`);
        }
    }

    function normalizeRows(matrix, options) {
        const opts = options || {};
        if (!Array.isArray(matrix) || !matrix.length) {
            throw new Error('Excel 中没有可读取的数据。');
        }
        validateHeaders(matrix[0]);
        const typeConfig = normalizeTypeConfig(opts.typeConfig);
        const hasSizeColumn = cleanText(matrix[0][HEADERS.length - 1]) === '尺寸';
        const idColumn = matrix[0].findIndex(value => cleanText(value) === '位置ID');

        const rows = [];
        matrix.slice(1).forEach((cells, index) => {
            const values = (cells || []).slice(0, hasSizeColumn ? 7 : 6);
            const inputPlacementId = cleanText(cells?.[idColumn]);
            if (values.every(isBlank) && !inputPlacementId) {
                return;
            }

            const row = {
                rowNumber: index + 2,
                inputPlacementId,
                publicPlacementId: inputPlacementId,
                sourceName: cleanText(values[0]),
                type: normalizeType(values[1]),
                mode: normalizeMode(values[2]),
                fixedPrice: parseNonNegativeNumber(values[3]),
                minPrice: parseNonNegativeNumber(values[4]),
                maxPrice: parseNonNegativeNumber(values[5]),
                errors: [],
                status: 'ready',
                reason: '',
                phase: ''
            };

            if (!row.sourceName) {
                row.errors.push('名称不能为空');
            }
            if (!row.type) {
                const rawType = cleanText(values[1]);
                row.errors.push(rawType.toLowerCase() === 'reward'
                    ? 'reward 已停用，请使用 incentivized'
                    : `不支持的广告类型：${rawType || '(空)'}`);
            }
            if (!row.mode) {
                row.errors.push(`不支持的结算模式：${cleanText(values[2]) || '(空)'}`);
            }

            if (row.mode === 'cpm') {
                if (row.fixedPrice === null || Number.isNaN(row.fixedPrice)) {
                    row.errors.push('CPM 的固定价格必须是大于等于 0 的数字');
                }
                if (row.minPrice !== null || row.maxPrice !== null) {
                    row.errors.push('CPM 的最低价格和最高价格必须留空');
                }
            } else if (row.mode === 'bidding') {
                if (row.fixedPrice !== null) {
                    row.errors.push('Bidding 的固定价格必须留空');
                }
                if (row.minPrice === null || Number.isNaN(row.minPrice)
                    || row.maxPrice === null || Number.isNaN(row.maxPrice)) {
                    row.errors.push('Bidding 的最低价格和最高价格必须是大于等于 0 的数字');
                } else if (row.maxPrice < row.minPrice) {
                    row.errors.push('Bidding 的最高价格不能小于最低价格');
                }
            }

            const rawSize = hasSizeColumn ? values[6] : '';
            const size = isBlank(rawSize) ? typeConfig[row.type] : parseSize(rawSize);
            if (!isBlank(rawSize) && !size) {
                row.errors.push('尺寸格式必须为 宽x高（例如 320x50），宽高必须是正整数');
            }
            if (size) {
                row.width = size.width;
                row.height = size.height;
            }
            row.unit = UNIT[row.mode] || null;
            if (row.mode) {
                row.name = buildPlacementName(
                    opts.prefix,
                    opts.appName,
                    row.sourceName,
                    row.mode,
                    row.fixedPrice,
                    row.type,
                    opts.includeType,
                    opts.includePrefix
                );
            } else {
                row.name = '';
            }

            if (row.errors.length) {
                row.status = 'invalid';
                row.reason = row.errors.join('；');
            } else {
                row.requestedName = row.name;
                Object.assign(row, placementNames(row, opts));
            }
            rows.push(row);
        });

        if (!rows.length) {
            throw new Error('Excel 中没有数据行。');
        }

        if (!opts.deferNameCheck) rejectDuplicates(rows, 'name', '生成了重复广告位名称');
        rejectDuplicates(rows, 'inputPlacementId', '有重复位置ID');
        return rows;
    }

    function rejectDuplicates(rows, key, label) {
        const seen = new Map();
        rows.forEach(row => {
            const value = row[key];
            if (!value) return;
            if (seen.has(value)) {
                for (const duplicate of [seen.get(value), row]) {
                    duplicate.status = 'invalid';
                    duplicate.reason = `Excel 内${label}：${value}`;
                    duplicate.publicPlacementId = duplicate.inputPlacementId;
                }
            }
            seen.set(value, row);
        });
    }

    function candidateTypeValues(typeRow) {
        return [
            typeRow && typeRow.name,
            typeRow && typeRow.type,
            typeRow && typeRow.value,
            typeRow && typeRow.placement_type_type
        ].map((value) => cleanText(value).toLowerCase()).filter(Boolean);
    }

    function resolveTypeIds(rows, typeList) {
        const byType = new Map();
        Object.keys(TYPE_CONFIG).forEach((type) => {
            byType.set(type, (typeList || []).filter((item) => candidateTypeValues(item).includes(type)));
        });

        rows.forEach((row) => {
            if (row.status === 'invalid' || !row.type) {
                return;
            }
            const matches = byType.get(row.type) || [];
            if (matches.length !== 1 || matches[0].id == null || matches[0].id === '') {
                row.status = 'invalid';
                row.reason = matches.length > 1
                    ? `CMS 中存在多个 ${row.type} 类型，无法唯一匹配`
                    : `CMS 中找不到 ${row.type} 类型`;
                return;
            }
            row.placementTypeId = matches[0].id;
        });
        return rows;
    }

    function buildPlacementPayload(row, context) {
        return {
            publisher_id: context.publisherId,
            placement_id: '',
            publisher_app_id: context.appId,
            placement_type_id: row.placementTypeId,
            placement_type_type: '',
            name: row.name,
            unit: null,
            actions: '1,3,5',
            private: 0,
            settlement: [],
            width: row.width,
            height: row.height
        };
    }

    function buildSettlementPayload(row, placementId) {
        return {
            publisher_placement_id: placementId,
            unit: row.unit,
            settle: row.mode === 'cpm' ? row.fixedPrice : 0,
            settle_min: row.mode === 'cpm' ? 0 : row.minPrice,
            settle_max: row.mode === 'cpm' ? 0 : row.maxPrice,
            country: 'ALL',
            valid_from: '',
            valid_to: ''
        };
    }

    function normalizeActions(actions) {
        const list = Array.isArray(actions) ? actions : cleanText(actions).split(',');
        return list.map((value) => Number(value)).sort((a, b) => a - b).join(',');
    }

    function numbersEqual(left, right) {
        return Number(left) === Number(right);
    }

    function existingType(existing) {
        const values = [
            existing && existing.placement_type_type,
            existing && existing.placement_type_name,
            existing && existing.type
        ];
        for (let index = 0; index < values.length; index += 1) {
            const type = normalizeType(values[index]);
            if (type) {
                return type;
            }
        }
        return '';
    }

    function matchesSettlement(row, actual, placementId) {
        const desired = buildSettlementPayload(row, placementId);
        const unbounded = value => ['', '0', 0, null].includes(value);
        return actual && (actual.publisher_placement_id == null || String(actual.publisher_placement_id) === String(placementId))
            && (actual.status == null || actual.status === 'active')
            && cleanText(actual.country).toUpperCase() === 'ALL'
            && unbounded(actual.valid_from) && unbounded(actual.valid_to)
            && (actual.valid_date == null || (Array.isArray(actual.valid_date) && !actual.valid_date.length))
            && ['unit', 'settle', 'settle_min', 'settle_max'].every(key =>
                !isBlank(actual[key]) && numbersEqual(actual[key], desired[key]));
    }

    function matchesPlacement(row, existing, context) {
        return existing && cleanText(existing.name) === row.name
            && String(existing.publisher_app_id) === String(context.appId)
            && (context.publisherId == null || String(existing.publisher_id) === String(context.publisherId))
            && (existing.placement_type_id == null ? existingType(existing) === row.type
                : String(existing.placement_type_id) === String(row.placementTypeId))
            && (!existingType(existing) || existingType(existing) === row.type)
            && numbersEqual(existing.width, row.width) && numbersEqual(existing.height, row.height)
            && [0, '0'].includes(existing.private) && normalizeActions(existing.actions) === '1,3,5';
    }

    function matchesExisting(row, existing, context) {
        return matchesPlacement(row, existing, context) && numbersEqual(existing.unit, row.unit)
            && Array.isArray(existing.settlement) && existing.settlement.length === 1
            && matchesSettlement(row, existing.settlement[0], existing.id);
    }

    // Store the intent before POST. A refresh can lose the response after the server has committed.
    function uploadProgress(win, publisherId, appId) {
        const scope = 'apicmob-placement-bulk-v1:' + JSON.stringify([String(publisherId), String(appId)]);
        const key = name => scope + ':row:' + name;
        return {
            lock: scope,
            async namingKey(matrix) {
                const columns = cleanText(matrix[0]?.[6]) === '尺寸' ? 7 : 6;
                const input = matrix.slice(1).map(cells => Array.from({ length: columns }, (_, i) => cleanText(cells?.[i])));
                const digest = await win.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input)));
                return scope + ':file:' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
            },
            read(name) {
                const value = win.localStorage.getItem(key(name));
                if (!value) return null;
                const receipt = JSON.parse(value);
                if (!receipt?.stage) throw new Error('本地上传进度异常，请核对 CMS 记录');
                return receipt;
            },
            save(row, stage) {
                win.localStorage.setItem(key(row.name), JSON.stringify({
                    stage, id: cleanText(row.placementId), publicId: row.publicPlacementId,
                    target: rowTarget(row)
                }));
            },
            clear(name) {
                win.localStorage.removeItem(key(name));
            }
        };
    }

    function rowTarget(row) {
        return JSON.stringify([row.type, row.width, row.height, row.mode, row.fixedPrice, row.minPrice, row.maxPrice]);
    }

    const STEP_LABELS = { mode: '设置模式', settlement: '补结算规则', activation: '启用', sync: '提交同步', dsp: '补 DSP 绑定' };

    function planExisting(row, existing, context, receipt) {
        if (!matchesPlacement(row, existing, context) || isBlank(existing.id) || isBlank(existing.placement_id)) {
            return '归属、类型、尺寸、私有状态、动作或位置标识不符';
        }
        if (receipt && receipt.target !== rowTarget(row)) return '与上次上传的配置不同';
        if (!['active', 'suspend'].includes(existing.status) || !Array.isArray(existing.settlement)) {
            return '无法确认启用状态或结算规则';
        }
        const noMode = [null, '', 0, '0'].includes(existing.unit);
        if (!noMode && !numbersEqual(existing.unit, row.unit)) return '结算模式不符';
        const noRule = existing.settlement.length === 0;
        if (!noRule && !matchesExisting(row, existing, context)) return '已有结算规则与 Excel 不符或不唯一';
        if (existing.status === 'active' && noRule) return '已启用但缺少结算规则，请在 CMS 核对';
        row.settlementPending = noRule && receipt?.stage === 'settlement';
        if (noMode) row.steps.push('mode');
        if (noRule) row.steps.push('settlement');
        if (existing.status === 'suspend') row.steps.push('activation');
        // There is no readable sync flag. Never replay a sync whose response was lost.
        if (row.steps.length || ['activation', 'needsSync'].includes(receipt?.stage)) row.steps.push('sync');
        if (context.autoDsp) row.steps.push('dsp');
        return '';
    }

    function classifyRows(rows, existingList, context) {
        const byName = new Map();
        const bySuffix = new Map(rows.flatMap(row => row.suffixes || []).map(s => [s, []]));
        const publicIds = new Map();
        for (const item of existingList) {
            if (item.publisher_app_id != null && String(item.publisher_app_id) !== String(context.appId)) continue;
            const name = cleanText(item.name);
            const matches = byName.get(name) || [];
            matches.push(item);
            byName.set(name, matches);
            if (bySuffix.size) {
                for (let i = name.indexOf('-', 1); i >= 0; i = name.indexOf('-', i + 1)) {
                    bySuffix.get(name.slice(i + 1))?.push(item);
                }
            }
            const id = cleanText(item.placement_id);
            if (id) publicIds.set(id, (publicIds.get(id) || 0) + 1);
        }
        for (const row of rows) {
            if (row.status === 'invalid') continue;
            const names = row.candidateNames || [row.name];
            let matches = names.flatMap(name => byName.get(name) || []);
            row.inferredPrefix = !matches.length && !!row.suffixes?.length;
            if (row.inferredPrefix) matches = row.suffixes.flatMap(s => bySuffix.get(s));
            const history = new Map();
            for (const name of new Set([...names, ...matches.map(item => cleanText(item.name))])) {
                const record = context.progress?.read(name);
                if (record) history.set(name, record);
            }
            row.steps = [];
            row.selected = false;
            row.reason = '';
            row.status = 'conflict';
            if (!matches.length) {
                row.inferredPrefix = false;
                if (row.placementId || row.publicPlacementId || history.size) {
                    row.reason = 'Excel 或本地已有创建记录，CMS 未查到对应名称。请核对应用、命名选项或稍后重新拉取，未重复创建';
                } else {
                    row.status = 'ready';
                    row.selected = true;
                }
                continue;
            }
            if (matches.length > 1) {
                if (new Set(matches.map(item => cleanText(item.name))).size > 1) {
                    row.reason = '命名选项匹配到多个位置，未修改：' + matches.map(item =>
                        `${item.name}（${item.placement_id || item.id}）`).join('、');
                    continue;
                }
                row.status = 'skipped';
                row.reason = `CMS 中已存在 ${matches.length} 个同名广告位，跳过创建；广告位 ID：${matches.map(item => item.id).join('、')}`;
                continue;
            }
            const item = matches[0];
            const publicId = cleanText(item.placement_id);
            const receipt = history.get(cleanText(item.name));
            if ((context.publisherId != null && String(item.publisher_id) !== String(context.publisherId))
                || history.size > (receipt ? 1 : 0)
                || (row.placementId && row.name !== cleanText(item.name))
                || [row.placementId, receipt?.id].some(id => id && String(id) !== String(item.id))
                || [row.publicPlacementId, receipt?.publicId].some(id => id && id !== publicId)
                || publicIds.get(publicId) > 1) {
                row.reason = '媒体、位置ID 或历史记录与同名位置不符，请核对原表，未修改';
                continue;
            }
            row.name = cleanText(item.name);
            row.placementId = item.id;
            row.publicPlacementId = publicId;
            if (isBlank(context.publisherId)) {
                row.status = 'skipped';
                row.reason = matchesExisting(row, item, context) ? '同名广告位及结算配置已存在，保留当前启用状态' : '同名广告位已存在，跳过创建';
                continue;
            }
            const conflict = planExisting(row, item, context, receipt);
            if (conflict) {
                if (row.inferredPrefix) row.publicPlacementId = row.inputPlacementId;
                row.reason = conflict + '，未修改';
                continue;
            }
            row.syncUncertain = receipt?.stage === 'sync';
            row.dspPending = receipt?.stage === 'dsp';
            row.status = row.steps.length ? 'resume' : 'complete';
            row.selected = row.steps.length > 0 && !!receipt && !row.inferredPrefix && !row.settlementPending
                && !['done', 'sync', 'dsp'].includes(receipt.stage);
            row.reason = row.steps.map(step => STEP_LABELS[step]).join(' → ');
        }
        rejectDuplicates(rows, 'name', '匹配到重复广告位名称');
        return rows;
    }

    function extractCreatedId(body) {
        const candidates = [
            body && body.result && body.result.id,
            body && body.data && body.data.id,
            body && body.id,
            body && (typeof body.result === 'string' || typeof body.result === 'number')
                ? body.result
                : undefined
        ];
        return candidates.find((value) => value !== undefined && value !== null && value !== '') || '';
    }

    function markExecutionError(error, stage, placementId) {
        const err = error instanceof Error ? error : new Error(String(error));
        err.bulkStage = stage;
        err.placementId = placementId || '';
        return err;
    }

    async function executePlacementRow(row, context) {
        const { api, progress } = context;
        let stage = 'check';
        let placementId = row.placementId || '';
        const phase = text => context.onPhase?.(text);
        function checkpoint(step) {
            if (context.inScope && !context.inScope()) throw new Error('页面或应用已切换，已停止写入');
            progress?.save(row, step);
        }
        async function readRules() {
            const rules = await context.readSettlements(placementId);
            if (!Array.isArray(rules) || rules.some(rule => String(rule.publisher_placement_id) !== String(placementId))) {
                throw new Error('结算规则归属不符或列表格式异常');
            }
            return rules;
        }
        try {
            phase('正在检查同名广告位');
            const existing = await context.findExistingPlacements(row.name);
            if (!Array.isArray(existing)) throw new Error('同名广告位查询返回的数据格式异常');
            const [checked] = classifyRows([{ ...row }], existing, context);
            if (checked.status !== 'ready' && !(placementId && checked.status === 'resume')) {
                return { skipped: true, placementId: checked.placementId,
                    publicPlacementId: checked.publicPlacementId, reason: checked.reason || '已配置，未重复提交' };
            }

            let steps;
            if (placementId) {
                if (checked.steps.some(step => !row.steps.includes(step))
                    || (checked.dspPending && !row.dspPending) || (checked.settlementPending && !row.settlementPending)) {
                    throw new Error('待执行步骤已变化，请重新拉取');
                }
                steps = checked.steps;
                phase('正在核对已有结算规则');
                const rules = await readRules();
                if (steps.includes('settlement') ? rules.length !== 0
                    : rules.length !== 1 || !matchesSettlement(row, rules[0], placementId)) {
                    throw new Error('结算规则与预览不一致，请重新拉取');
                }
            } else {
                stage = 'add';
                phase('正在创建广告位');
                checkpoint('add');
                const addBody = await api.addPlacement(buildPlacementPayload(row, context));
                placementId = extractCreatedId(addBody);
                stage = 'resolve';
                if (context.verifyCreated || !placementId) {
                    phase('正在查询新广告位 ID');
                    placementId = await context.resolveCreatedId(row, context.knownIds, placementId);
                }
                if (!placementId || context.knownIds?.has(String(placementId))) {
                    throw new Error('广告位可能已创建，但无法确定新广告位 ID');
                }
                row.placementId = placementId;
                context.knownIds?.add(String(placementId));
                steps = ['mode', 'settlement', 'activation', 'sync'];
            }
            if (steps.includes('mode')) {
                stage = 'mode';
                phase('正在设置结算模式');
                checkpoint(stage);
                await api.setSettlementMode({ id: placementId, unit: row.unit });
            }
            if (steps.includes('settlement')) {
                stage = 'settlement';
                phase('正在创建结算规则');
                if (context.readSettlements && (!checked.placementId || steps.includes('mode') || row.settlementPending)
                    && (await readRules()).length) {
                    throw new Error('已有结算规则，停止重复添加，请重新拉取');
                }
                checkpoint(stage);
                await api.addSettlement(buildSettlementPayload(row, placementId));
                if (context.readSettlements) {
                    const saved = await readRules();
                    if (saved.length !== 1 || !matchesSettlement(row, saved[0], placementId)) {
                        throw new Error('结算规则未核实，已停止启用，请重新拉取');
                    }
                }
            }
            if (steps.includes('activation')) {
                stage = 'activation';
                phase('正在启用广告位');
                checkpoint(stage);
                await api.activatePlacement({ id: placementId, status: 'active' });
            }
            if (steps.includes('sync')) {
                stage = 'sync';
                phase('正在同步广告位');
                checkpoint(stage);
                await api.syncPlacement({ id: placementId });
                progress?.save(row, context.autoDsp ? 'synced' : 'done');
            }
            return { placementId, publicPlacementId: row.publicPlacementId };
        } catch (error) {
            // Only a definitive rejection permits resubmission. A timeout is not a rejection.
            if (error.rejected && progress) {
                if (stage === 'add') progress.clear(row.name);
                if (stage === 'settlement') progress.save(row, 'mode');
                if (stage === 'sync') progress.save(row, 'needsSync');
            }
            throw markExecutionError(error, stage, placementId);
        }
    }

    function listOf(body) {
        if (body && body.result && Array.isArray(body.result.list)) {
            return body.result.list;
        }
        if (body && Array.isArray(body.result)) {
            return body.result;
        }
        if (body && body.data && Array.isArray(body.data.list)) {
            return body.data.list;
        }
        return body && Array.isArray(body.data) ? body.data : [];
    }

    async function readSspPages(fetchPage, label) {
        const rows = [];
        const seen = new Set();
        let total;
        for (let page = 1; page <= 100; page += 1) {
            const body = await fetchPage({ page, size: 100 });
            const list = [body.result?.list, body.result, body.data?.list, body.data].find(Array.isArray);
            if (!list) throw new Error(`${label}列表格式异常`);
            const count = body.count ?? body.result?.count ?? body.data?.count;
            if (count != null) {
                if (isBlank(count) || !Number.isSafeInteger(Number(count)) || Number(count) < 0
                    || (total !== undefined && total !== Number(count))) {
                    throw new Error(`${label}列表总数异常或已变化，请重新读取`);
                }
                total = Number(count);
            }
            for (const row of list) {
                if (isBlank(row?.id) || seen.has(String(row.id))) {
                    throw new Error(`${label}列表存在空 ID 或重复分页，请重新读取`);
                }
                seen.add(String(row.id));
                rows.push(row);
            }
            if (total === undefined ? list.length < 100 : rows.length === total) return rows;
            if (!list.length || rows.length > total) throw new Error(`${label}列表未读取完整或总数不符`);
        }
        throw new Error(`${label}列表超过读取上限`);
    }

    function remedyTargets(rows, publisherId, appId, selected) {
        if (isBlank(publisherId) || isBlank(appId) || rows.some(row =>
            String(row.publisher_id) !== String(publisherId) || String(row.publisher_app_id) !== String(appId))) {
            throw new Error('广告位归属与当前媒体或应用不符，请重新读取');
        }
        const available = rows.filter(row => row.private === 0 || row.private === '0');
        if (!selected) return available;
        const byId = new Map(available.map(row => [String(row.id), row]));
        return selected.map(previous => {
            const row = byId.get(String(previous.id));
            if (!row || row.name !== previous.name || row.placement_id !== previous.placement_id) {
                throw new Error(`「${previous.name}」的广告位信息或私有状态已变化，请重新打开批量修正`);
            }
            return row;
        });
    }

    function buildRemedyPlan(percent, expiry, now = Date.now()) {
        const value = cleanText(percent);
        if (!/^-?(?:\d+(?:\.\d)?|\.\d)$/.test(value) || Number(value) < -100 || Number(value) > 500) {
            throw new Error('修正比例须在 -100% 到 500% 之间，最多一位小数');
        }
        const start = Math.floor(now / 1000);
        const end = new Date(expiry).getTime() / 1000;
        if (!Number.isSafeInteger(end) || end <= start) throw new Error('请选择晚于当前时间的到期时间');
        // The native drawer sends tenths of a percent and Unix seconds as strings for both dates.
        return { remedy: Math.round(Number(value) * 10), valid_from: String(start), valid_to: String(end) };
    }

    async function executeRemedyBatch(rows, plan, api, onStatus = () => {}, inScope = () => true) {
        const results = [];
        let stopped = '';
        for (const row of rows) {
            if (!stopped && !inScope()) stopped = '当前媒体或应用已切换';
            if (!stopped && Date.now() >= Number(plan.valid_to) * 1000) stopped = '已过到期时间';
            let result;
            if (stopped) {
                result = { status: 'skipped', text: '未提交，' + stopped };
            } else {
                onStatus(row, { status: 'running', text: '正在提交' });
                let submitted = false;
                try {
                    await api.addRemedy({ publisher_placement_id: row.id, ...plan });
                    submitted = true;
                    onStatus(row, { status: 'running', text: '正在核对' });
                    const records = await readSspPages(params => api.remedyIndex({
                        publisher_placement_id: row.id, ...params
                    }), '修正计划');
                    const match = records.find(item =>
                        String(item.publisher_placement_id) === String(row.id)
                        && String(item.remedy) === String(plan.remedy)
                        && String(item.valid_from) === plan.valid_from && String(item.valid_to) === plan.valid_to);
                    if (!match) throw new Error('未查到本次提交的修正计划');
                    result = match.is_valid === true
                        ? { status: 'active', text: '已生效' }
                        : { status: 'saved', text: match.is_valid === false ? '已保存，未生效' : '已保存，生效状态未知' };
                } catch (error) {
                    if (error.auth) stopped = '登录态已失效';
                    const reason = error.detail || error.message;
                    result = !submitted && error.rejected
                        ? { status: 'failed', text: '失败，' + reason }
                        : { status: 'unknown', text: '需核对，' + reason };
                }
            }
            results.push(result);
            onStatus(row, result);
        }
        return results;
    }

    function readAutoDsp(win) {
        try {
            return win.localStorage.getItem(AUTO_DSP_KEY) !== 'false';
        } catch (error) {
            return true;
        }
    }

    function writeWorkbookResults(xlsx, book, sheetName, rows) {
        const sheet = book && book.Sheets && book.Sheets[sheetName];
        if (!sheet) {
            throw new Error('找不到原 Excel 工作表，无法回填结果');
        }
        const header = xlsx.utils.sheet_to_json(sheet, { header: 1, range: 0, blankrows: true, defval: '' })[0] || [];
        while (header.length && isBlank(header[header.length - 1])) {
            header.pop();
        }
        const name = RESULT_HEADERS[0];
        let column = header.findIndex((value) => cleanText(value) === name);
        if (column < 0) {
            column = header.length;
        }
        xlsx.utils.sheet_add_aoa(sheet, [[name]], { origin: { r: 0, c: column } });
        rows.forEach((row) => {
            xlsx.utils.sheet_add_aoa(sheet, [[cleanText(row.publicPlacementId)]], {
                origin: { r: row.rowNumber - 1, c: column }
            });
        });
        return book;
    }

    function requireOne(rows, predicate, label) {
        const matches = rows.filter(predicate);
        if (matches.length !== 1 || isBlank(matches[0].id)) {
            throw new Error(`${label}匹配到 ${matches.length} 条记录，无法唯一确定`);
        }
        return matches[0];
    }

    function assertParent(record, expected, label) {
        Object.keys(expected).forEach((key) => {
            if (isBlank(record && record[key]) || String(record[key]) !== String(expected[key])) {
                throw new Error(`${label}的 ${key} 不匹配，停止添加 DSP 联盟位置`);
            }
        });
    }

    async function resolveDspScope(context) {
        const { sdkList, sdkRead, appId, publisherId } = context;
        const appBody = await context.readApp(appId);
        const app = appBody && appBody.result;
        assertParent(app, { id: appId, publisher_id: publisherId }, 'SSP 应用');
        if (!['android', 'ios'].includes(app.os) || isBlank(app.bundle_id)) {
            throw new Error('当前应用缺少可核对的系统或包名');
        }
        const supplies = await sdkRead('/cms2/sdk/supply/all');
        const supply = requireOne(listOf(supplies), (item) => String(item.publisher_id) === String(publisherId), 'SDK 供给流量');
        const apps = await sdkList('/cms2/sdk/supply/app/index', { supply_id: supply.id });
        const sdkApp = requireOne(apps, (item) => String(item.id) === String(appId), 'SDK 应用');
        assertParent(sdkApp, { supply_id: supply.id, os: app.os, bundle_id: app.bundle_id }, 'SDK 应用');
        const networks = await sdkRead('/cms2/sdk/network/all');
        const network = requireOne(listOf(networks), (item) => cleanText(item.network).toLowerCase() === 'appicdsp', 'appicdsp 联盟');
        return { supplyId: supply.id, appId, os: app.os, bundleId: app.bundle_id, networkId: network.id };
    }

    async function readDefaultChannel(sdkRead, integration, expectedId) {
        const body = await sdkRead('/cms2/sdk/integration/detail/list', { id: integration.id });
        if (!Array.isArray(body?.result)) throw new Error('集成渠道列表格式异常');
        const channel = requireOne(body.result, item =>
            Object.prototype.hasOwnProperty.call(item, 'cohort_id') && isBlank(item.cohort_id), '默认渠道');
        assertParent(channel, { integration_id: integration.id }, '默认渠道');
        if (expectedId != null && String(channel.id) !== String(expectedId)) throw new Error('默认渠道已变化，请重新拉取');
        if (!Array.isArray(channel.cohort_placement_list)) throw new Error('默认渠道的联盟位置列表格式异常');
        return channel;
    }

    function hasDspBinding(channel, networkPlacement) {
        const existing = channel.cohort_placement_list.filter(item =>
            String(item.network_placement_id) === String(networkPlacement.id));
        if (existing.length > 1) throw new Error('默认渠道存在重复的 DSP 联盟位置绑定');
        if (!existing.length) return false;
        assertParent(existing[0], { integration_id: channel.integration_id, integration_channel_id: channel.id }, '已有 DSP 绑定');
        return true;
    }

    async function inspectDspPlacement(row, scope, api) {
        const { sdkList, sdkRead } = api;
        const parent = { supply_id: scope.supplyId, supply_app_id: scope.appId };
        const placements = await sdkList('/cms2/sdk/supply/placement/index', parent);
        const placement = requireOne(placements, (item) => String(item.id) === String(row.placementId), 'SDK 供给位置');
        assertParent(placement, { ...parent, placement_id: row.publicPlacementId,
            type: row.type, supply_app_os: scope.os, supply_app_bundle_id: scope.bundleId }, 'SDK 供给位置');
        const integrations = await sdkList('/cms2/sdk/integration/index', { ...parent, supply_placement_id: placement.id });
        const integration = requireOne(integrations, (item) => String(item.supply_placement_id) === String(placement.id), 'SDK 集成');
        assertParent(integration, { ...parent, supply_placement_placement_id: row.publicPlacementId }, 'SDK 集成');
        row.integrationId = integration.id;
        const detailBody = await sdkRead('/cms2/sdk/integration/detail', { id: integration.id });
        const rawDetail = detailBody && detailBody.result;
        const detail = rawDetail && { ...rawDetail,
            supply_app_id: rawDetail.supply_app_id ?? rawDetail.publisher_app_id,
            supply_placement_id: rawDetail.supply_placement_id ?? rawDetail.publisher_placement_id };
        assertParent(detail, { id: integration.id, supply_app_id: scope.appId, supply_placement_id: placement.id }, '集成详情');
        const channel = await readDefaultChannel(sdkRead, integration);
        const networkApps = await sdkList('/cms2/sdk/network/app/index', { network_id: scope.networkId });
        const networkApp = requireOne(networkApps, (item) => String(item.supply_app_id) === String(scope.appId), 'DSP 联盟应用');
        assertParent(networkApp, { network_id: scope.networkId, os: scope.os, bundle_id: scope.bundleId }, 'DSP 联盟应用');
        const networkPlacements = await sdkList('/cms2/sdk/network/placement/index', {
            network_id: scope.networkId, network_app_id: networkApp.id
        });
        const networkPlacement = requireOne(networkPlacements, (item) => String(item.placement_id) === String(row.publicPlacementId), 'DSP 联盟位置');
        assertParent(networkPlacement, { network_id: scope.networkId, network_app_id: networkApp.id,
            placement_type_type: row.type }, 'DSP 联盟位置');
        row.dspPlacementId = networkPlacement.id;
        return { integration, channel, networkApp, networkPlacement, bound: hasDspBinding(channel, networkPlacement) };
    }

    async function addDspPlacement(row, scope, api) {
        const { sdkList, sdkRead, sdkAdd } = api;
        const { integration, channel, networkApp, networkPlacement, bound } = await inspectDspPlacement(row, scope, api);
        if (bound) {
            return { skipped: true, networkPlacementId: networkPlacement.id };
        }
        const candidates = await sdkList('/cms2/sdk/integration/placement/add/index', {
            integration_id: integration.id, integration_channel_id: channel.id, supply_app_id: scope.appId
        });
        const candidate = requireOne(candidates, (item) => String(item.id) === String(networkPlacement.id), 'DSP 联盟位置候选');
        assertParent(candidate, { network_id: scope.networkId, network_app_id: networkApp.id,
            placement_id: row.publicPlacementId, placement_type_type: row.type,
            network_app_os: scope.os, network_app_bundle_id: scope.bundleId }, 'DSP 联盟位置候选');
        const adapters = Array.isArray(candidate.integration) ? candidate.integration.filter((value) => typeof value === 'string' && value) : [];
        const adapter = adapters.includes('c2s') ? 'c2s' : adapters.length === 1 ? adapters[0] : '';
        if (!adapter) {
            throw new Error('DSP 联盟位置没有可唯一选择的集成方式');
        }
        const fresh = await readDefaultChannel(sdkRead, integration, channel.id);
        if (hasDspBinding(fresh, networkPlacement)) {
            return { skipped: true, networkPlacementId: networkPlacement.id };
        }
        if (api.inScope && !api.inScope()) throw new Error('页面或应用已切换，已停止写入');
        api.progress?.save(row, 'dsp');
        try {
            await sdkAdd('/cms2/sdk/integration/placement/add', {
                integration_id: integration.id,
                integration_channel_id: channel.id,
                network_placement_list: [{ network_placement_id: networkPlacement.id, integration: adapter }]
            });
        } catch (error) {
            if (error.rejected) api.progress?.save(row, 'synced');
            throw error;
        }
        const updated = await readDefaultChannel(sdkRead, integration, channel.id);
        const binding = requireOne(updated.cohort_placement_list, item => String(item.network_placement_id) === String(networkPlacement.id), '添加后的 DSP 绑定');
        assertParent(binding, { integration_id: integration.id, integration_channel_id: channel.id, integration: adapter }, '添加后的 DSP 绑定');
        return { skipped: false, networkPlacementId: networkPlacement.id };
    }

    function boot(win, runtime) {
        const API_HOSTS = {
            ssp: 'https://cms-ssp-api.apicmob.com/api',
            sdk: 'https://cms-sdk-api.apicmob.com/api'
        };
        const ROUTE_PATH = '/ssp/media-details';
        const BTN_ID = 'apicmob-placement-bulk-upload-btn';
        const REMEDY_BTN_ID = 'apicmob-placement-bulk-remedy-btn';
        const MODAL_ID = 'apicmob-placement-bulk-upload-modal';
        const STYLE_ID = 'apicmob-placement-bulk-upload-style';
        const INCLUDE_PREFIX_KEY = 'apicmob-placement-bulk-upload-include-prefix';
        const INCLUDE_TYPE_KEY = 'apicmob-placement-bulk-upload-include-type';
        let button = null;
        let remedyButton = null;
        let pendingPrompt = null;
        let running = false;
        let preserveResult = false;
        const featureEnabled = runtime && runtime.isEnabled ? runtime.isEnabled : () => true;

        const esc = (value) => cleanText(value).replace(/[&<>"']/g, (char) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
        ));

        function readCookie(name) {
            const hit = win.document.cookie.split('; ').find((item) => item.startsWith(name + '='));
            return hit ? decodeURIComponent(hit.slice(name.length + 1)) : '';
        }

        function getVersion() {
            const version = runtime?.getCmsVersion ? runtime.getCmsVersion() : readCookie('appic_cms_main_version');
            if (!version) throw new Error('未找到 CMS 版本，请刷新页面。');
            return version;
        }

        function routePath() {
            const hash = win.location.hash.replace(/^#/, '');
            const queryIndex = hash.indexOf('?');
            return queryIndex < 0 ? hash : hash.slice(0, queryIndex);
        }

        function routeQuery() {
            const hash = win.location.hash;
            const queryIndex = hash.indexOf('?');
            const output = {};
            if (queryIndex < 0) {
                return output;
            }
            new URLSearchParams(hash.slice(queryIndex + 1)).forEach((value, key) => {
                output[key] = value;
            });
            return output;
        }

        function isTargetPage() {
            const query = routeQuery();
            return routePath() === ROUTE_PATH && String(query.interface || '').toLowerCase() === 'sdk';
        }

        async function request(path, options, service) {
            const opts = options || {};
            const url = new URL(API_HOSTS[service || 'ssp'] + path);
            Object.keys(opts.params || {}).forEach((key) => {
                const value = opts.params[key];
                if (value !== undefined && value !== null) {
                    url.searchParams.set(key, value);
                }
            });

            const headers = {
                accept: 'application/json, text/plain, */*',
                'x-token': getVersion()
            };
            if (opts.data !== undefined) {
                headers['content-type'] = 'application/json;charset=UTF-8';
            }
            const signal = win.AbortSignal.timeout(30000);
            const response = await win.fetch(url.toString(), {
                method: opts.data === undefined ? 'GET' : 'POST',
                credentials: 'include',
                signal, cache: 'no-store',
                headers: headers,
                body: opts.data === undefined ? undefined : JSON.stringify(opts.data)
            }).catch(error => {
                if (signal.aborted) throw new Error('请求超时，请重新拉取进度后继续');
                throw error;
            });
            if (response.ok === false) {
                throw Object.assign(new Error(`${path} 请求失败（HTTP ${response.status}）`), {
                    auth: response.status === 401
                });
            }

            let body;
            try {
                body = await response.json();
            } catch (error) {
                throw new Error(`${path} 返回的不是合法 JSON（HTTP ${response.status}）`);
            }
            const code = body && body.code;
            if (code !== 200 && code !== 0) {
                const detail = body?.msg || body?.message;
                const message = code === 401 ? '登录态或 CMS 版本号失效（code 401），请重新登录 CMS 后重试。'
                    : `${path} 失败：${detail || `code=${code}`}`;
                throw Object.assign(new Error(message), { auth: code === 401, rejected: code != null, detail });
            }
            return body;
        }

        const api = {
            appAll: (publisherId) => request('/cms2/ssp/publisher/app/all', {
                params: { publisher_id: publisherId }
            }),
            appDetail: (id) => request('/cms2/ssp/publisher/app/detail', { params: { id } }),
            typeAll: (publisherId) => request('/cms2/ssp/publisher/placement/type/all', {
                params: { publisher_id: publisherId }
            }),
            placementIndex: (params) => request('/cms2/ssp/publisher/placement/index', { params }),
            settlementIndex: (params) => request('/cms2/ssp/publisher/placement/settlement/index', { params }),
            remedyIndex: (params) => request('/cms2/ssp/publisher/placement/remedy/index', { params }),
            addRemedy: (data) => request('/cms2/ssp/publisher/placement/remedy/add', { data }),
            addPlacement: (data) => request('/cms2/ssp/publisher/placement/add', { data }),
            setSettlementMode: (data) => request('/cms2/ssp/publisher/placement/setSettlementMode', { data }),
            addSettlement: (data) => request('/cms2/ssp/publisher/placement/settlement/add', { data }),
            activatePlacement: (data) => request('/cms2/ssp/publisher/placement/status/update', { data }),
            syncPlacement: (data) => request('/cms2/ssp/publisher/placement/sync', { data })
        };

        const sdkApi = {
            sdkRead: (path, params) => request(path, { params }, 'sdk'),
            sdkAdd: (path, data) => request(path, { data }, 'sdk'),
            sdkList: async (path, params) => {
                const output = [];
                const seen = new Set();
                for (let page = 1; page <= 100; page += 1) {
                    const body = await request(path, { params: { ...params, page, size: 100 } }, 'sdk');
                    const list = body && body.result && body.result.list;
                    const count = body && body.count != null ? Number(body.count) : NaN;
                    if (!Array.isArray(list) || list.some((item) => !item || isBlank(item.id) || seen.has(String(item.id)))
                        || new Set(list.map((item) => String(item.id))).size !== list.length) {
                        throw new Error(`${path} 列表格式异常或存在重复分页`);
                    }
                    if (body.count != null && (!Number.isInteger(count) || count < 0)) {
                        throw new Error(`${path} 列表总数异常`);
                    }
                    list.forEach((item) => { seen.add(String(item.id)); });
                    output.push(...list);
                    if (!list.length) {
                        if (Number.isFinite(count) && output.length < count) {
                            throw new Error(`${path} 列表未读取完整`);
                        }
                        return output;
                    }
                    if (Number.isFinite(count) ? output.length >= count : list.length < 100) {
                        return output;
                    }
                }
                throw new Error(`${path} 列表超过读取上限`);
            }
        };

        function isVisible(element) {
            return !!(element && element.getClientRects().length);
        }

        function exactText(element, text) {
            return cleanText(element && element.textContent) === text;
        }

        function isPlacementPanel(element) {
            const content = cleanText(element && element.textContent).toLowerCase();
            const chinese = content.includes('广告位名称')
                && (content.includes('结算模式') || content.includes('广告类型'));
            const english = content.includes('placement name')
                && (content.includes('settlement mode') || content.includes('placement type'));
            return !!element && isVisible(element) && (chinese || english);
        }

        function findPlacementTable() {
            const panelSelectors = ['.appic-sp-show-row', '.appic-table', '.vxe-grid', '.el-card'];
            const panels = [];
            const seen = new Set();
            panelSelectors.forEach((selector) => {
                Array.from(win.document.querySelectorAll(selector)).forEach((panel) => {
                    if (!seen.has(panel) && isPlacementPanel(panel)) {
                        seen.add(panel);
                        panels.push(panel);
                    }
                });
            });

            for (let index = 0; index < panels.length; index += 1) {
                const table = panels[index];
                const buttons = Array.from(table.querySelectorAll('button')).filter(isVisible);
                const addButton = buttons.find((item) => (
                    ['添加', '新增', '新建', 'add', 'create'].includes(cleanText(item.textContent).toLowerCase())
                ));
                const queryButton = buttons.find((item) => (
                    ['查询', '搜索', 'query', 'search'].includes(cleanText(item.textContent).toLowerCase())
                ));
                const toolbar = table.querySelector('.appic-table-toolbar, .vxe-toolbar');
                const actionHost = (addButton && addButton.parentElement)
                    || (queryButton && queryButton.parentElement)
                    || toolbar
                    || table;
                return { table, addButton: addButton || null, actionHost };
            }

            return null;
        }

        function findVueSelection(root) {
            if (!root) return null;
            const nodes = [root].concat(Array.from(root.querySelectorAll('*')));
            const seen = new Set();
            for (let index = 0; index < nodes.length; index += 1) {
                let vm = nodes[index].__vue__;
                while (vm && !seen.has(vm)) {
                    seen.add(vm);
                    const name = vm.$options && vm.$options.name;
                    if (name === 'AppicSelect'
                        || (Array.isArray(vm.selectOptions) && vm.selectVal === 'id')) {
                        return {
                            id: vm.value,
                            options: vm.selectOptions || []
                        };
                    }
                    vm = vm.$parent;
                }
            }
            return null;
        }

        function readSelectedApp(table) {
            const toolbar = table.querySelector('.appic-table-toolbar, .vxe-toolbar') || table;
            const label = Array.from(toolbar.querySelectorAll('span'))
                .find((item) => exactText(item, '应用'));
            const selectRoot = label && label.nextElementSibling;
            const vueSelection = findVueSelection(selectRoot);
            const input = selectRoot && selectRoot.querySelector('input');
            return {
                id: vueSelection && vueSelection.id,
                name: cleanText(input && input.value),
                options: (vueSelection && vueSelection.options) || []
            };
        }

        function resolveSelectedApp(selection, appList) {
            if (selection && selection.id !== undefined && selection.id !== null && selection.id !== '') {
                return (appList || []).find((app) => String(app.id) === String(selection.id)) || null;
            }
            const name = cleanText(selection && selection.name);
            if (!name) {
                return null;
            }
            const matches = (appList || []).filter((app) => cleanText(app.name) === name);
            return matches.length === 1 ? matches[0] : null;
        }

        async function listPlacements(publisherId, appId, keyword) {
            const rows = await readSspPages(params => api.placementIndex({
                publisher_id: publisherId, publisher_app_id: appId, keyword: keyword || '', ...params
            }), '广告位');
            if (rows.some(item => typeof item.name !== 'string')) {
                throw new Error('广告位列表数据格式异常，缺少广告位名称');
            }
            if (rows.some(item => String(item.publisher_id) !== String(publisherId)
                || String(item.publisher_app_id) !== String(appId))) {
                throw new Error('广告位归属与当前媒体或应用不符，请重新读取');
            }
            return rows;
        }

        function injectStyle() {
            if (win.document.getElementById(STYLE_ID)) {
                return;
            }
            const style = win.document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = `
                .apu-mask {
                    position: fixed; inset: 0; z-index: 2147483646;
                    display: flex; align-items: center; justify-content: center;
                    background: rgba(0, 0, 0, .45);
                }
                .apu-modal {
                    width: min(1120px, calc(100vw - 40px)); max-height: calc(100vh - 50px);
                    display: flex; flex-direction: column; overflow: hidden;
                    background: #fff; color: #303133; border-radius: 6px;
                    box-shadow: 0 10px 36px rgba(0, 0, 0, .25);
                    font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                }
                .apu-modal * { box-sizing: border-box; }
                .apu-head, .apu-foot {
                    display: flex; align-items: center; justify-content: space-between;
                    padding: 14px 20px; border-bottom: 1px solid #ebeef5;
                }
                .apu-head { font-size: 15px; font-weight: 600; }
                .apu-foot { justify-content: flex-end; flex-wrap: wrap; gap: 10px; border-top: 1px solid #ebeef5; border-bottom: 0; }
                .apu-body { padding: 18px 20px; overflow: auto; }
                .apu-close { border: 0; background: transparent; color: #909399; cursor: pointer; font-size: 22px; }
                .apu-close:hover { color: #1677ff; }
                .apu-prompt {
                    --prompt-color: var(--apic-accent, #2563cf);
                    --prompt-muted: var(--apic-muted, #657186);
                    --prompt-wash: var(--apic-wash, #eff5ff);
                    box-sizing: border-box; width: min(440px, calc(100vw - 32px)); max-height: calc(100vh - 32px);
                    margin: auto; padding: 0; border: 0; border-radius: var(--apic-radius, 16px);
                    background: #fff; color: var(--apic-ink, #18253a); overflow: auto;
                    box-shadow: 0 24px 80px -16px #0f172a52, 0 4px 14px #0f172a0f;
                    font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
                }
                .apu-prompt::backdrop { background: rgba(15, 23, 42, .32); backdrop-filter: blur(3px); }
                .apu-prompt-card { padding: 22px 24px; }
                .apu-prompt-title, .apu-prompt-actions { display: flex; align-items: center; gap: 10px; }
                .apu-prompt-title { font-size: 18px; font-weight: 600; }
                .apu-prompt-icon, .apu-prompt-close {
                    display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px;
                    background: var(--prompt-wash); color: var(--prompt-color);
                }
                .apu-prompt-close {
                    margin-left: auto; border: 0; background: transparent; color: var(--prompt-muted); cursor: pointer;
                }
                .apu-prompt-close:hover { background: #f1f5f9; color: #334155; }
                .apu-prompt-stats {
                    display: grid; grid-template-columns: 1fr 1fr; margin: 20px 0 16px; padding: 15px 0;
                    background: var(--prompt-wash); border-radius: 10px; font-size: 13px; text-align: center;
                }
                .apu-prompt-stats div + div { border-left: 1px solid var(--apic-line, #d3e2fa); }
                .apu-prompt-stats strong {
                    display: block; margin-top: 3px; color: var(--prompt-color); font-size: 23px; line-height: 1.3;
                    font-variant-numeric: tabular-nums;
                }
                .apu-prompt dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 18px; margin: 0; }
                .apu-prompt dt { color: var(--prompt-muted); }
                .apu-prompt dd { margin: 0; font-weight: 500; text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
                .apu-prompt-note { margin: 16px 0 0; color: var(--prompt-muted); overflow-wrap: anywhere; }
                .apu-prompt dl + .apu-prompt-note { font-size: 13px; }
                .apu-prompt-actions { justify-content: flex-end; margin-top: 22px; }
                .apu-prompt-actions .el-button { margin: 0; padding: 10px 18px; border-radius: 8px; font-size: 14px; }
                .apu-prompt-actions .el-button--primary { background: var(--prompt-color); border-color: var(--prompt-color); color: white; }
                .apu-prompt-actions .el-button--primary:hover { filter: brightness(.94); }
                .apu-prompt button:focus-visible { outline: 2px solid var(--prompt-color); outline-offset: 2px; }
                @media (prefers-reduced-motion: no-preference) {
                    .apu-prompt[open] { animation: apu-prompt-in .16s ease-out; }
                    @keyframes apu-prompt-in { from { opacity: 0; transform: translateY(6px); } }
                }
                .apu-grid { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(280px, 1.4fr); gap: 14px; }
                .apu-field label { display: block; margin-bottom: 6px; color: #606266; font-weight: 600; }
                .apu-input {
                    width: 100%; height: 36px; padding: 0 10px; border: 1px solid #dcdfe6;
                    border-radius: 4px; color: #303133; background: #fff;
                }
                .apu-input:focus { outline: 0; border-color: #1677ff; }
                .apu-naming-options { display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 10px; }
                .apu-field .apu-checkbox { display: flex; align-items: center; gap: 8px; margin: 0; cursor: pointer; }
                .apu-checkbox input { margin: 0; flex: none; accent-color: #1677ff; }
                .apu-size-settings { margin-top: 16px; padding: 12px 0; border-top: 1px solid #ebeef5; border-bottom: 1px solid #ebeef5; }
                .apu-size-settings summary { color: #606266; font-weight: 600; cursor: pointer; }
                .apu-size-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px 16px; margin: 14px 0; }
                .apu-size-pair { display: grid; grid-template-columns: minmax(0, 1fr) 14px minmax(0, 1fr); align-items: center; gap: 6px; }
                .apu-size-pair .apu-input { min-width: 0; }
                .apu-size-pair > span { text-align: center; color: #909399; }
                .apu-size-status { color: #606266; overflow-wrap: anywhere; }
                .apu-size-status[data-error="true"] { color: #f56c6c; }
                .apu-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
                .apu-file-name { color: #606266; overflow-wrap: anywhere; }
                .apu-tip, .apu-error, .apu-summary {
                    margin-top: 14px; padding: 10px 12px; border: 1px solid #d9ecff;
                    border-radius: 4px; background: #ecf5ff; color: #409eff;
                }
                .apu-error { border-color: #fbc4c4; background: #fef0f0; color: #f56c6c; white-space: pre-wrap; }
                .apu-summary { border-color: #e4e7ed; background: #f5f7fa; color: #606266; }
                .apu-table-wrap { margin-top: 14px; overflow: auto; border: 1px solid #ebeef5; border-radius: 4px; }
                .apu-table { width: 100%; min-width: 960px; border-collapse: collapse; table-layout: fixed; }
                .apu-table th, .apu-table td { padding: 8px 10px; border-bottom: 1px solid #ebeef5; text-align: left; vertical-align: top; }
                .apu-table th { position: sticky; top: 0; z-index: 1; background: #f5f7fa; color: #606266; }
                .apu-table tr:last-child td { border-bottom: 0; }
                .apu-table .apu-col-row { width: 58px; }
                .apu-table .apu-col-name { width: 220px; overflow-wrap: anywhere; }
                .apu-table .apu-col-type { width: 115px; }
                .apu-table .apu-col-mode { width: 160px; }
                .apu-table .apu-col-size { width: 100px; overflow-wrap: anywhere; }
                .apu-table .apu-col-id { width: 160px; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
                .apu-table .apu-select { width: 40px; text-align: center; }
                .apu-table .apu-select input { accent-color: var(--apic-accent, #1677ff); cursor: pointer; }
                .apu-status { font-weight: 600; }
                .apu-status-ready, .apu-status-running { color: #409eff; }
                .apu-status-resume { color: #b76800; }
                .apu-status-success, .apu-status-complete { color: #17875a; }
                .apu-status-skipped { color: #909399; }
                .apu-status-invalid, .apu-status-conflict, .apu-status-failed, .apu-status-partial { color: #f56c6c; }
                .apu-reason { margin-top: 2px; color: #909399; font-size: 12px; overflow-wrap: anywhere; }
                .apu-remedy-scope { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; margin-bottom: 16px; overflow-wrap: anywhere; }
                .apu-remedy-scope strong { font-size: 16px; }
                .apu-remedy-scope span, .apu-remedy-count { color: #606266; }
                .apu-remedy-count { margin-right: auto; }
                .apu-remedy-fields { display: grid; grid-template-columns: 1fr 1.45fr 1fr; gap: 16px; }
                .apu-remedy-fields .apu-input { min-width: 0; }
                .apu-remedy-start { display: block; line-height: 36px; }
                .apu-remedy-list { max-height: 46vh; }
                .apu-remedy-list .apu-table { min-width: 790px; }
                .apu-remedy-list td { vertical-align: middle; overflow-wrap: anywhere; }
                .apu-remedy-list th:first-child, .apu-remedy-list td:first-child { width: 46px; text-align: center; }
                .apu-remedy-list input { margin: 0; accent-color: #1677ff; cursor: pointer; }
                .apu-remedy-list tr:hover { background: #f5f7fa; }
                .apu-remedy-list .apu-status-active { color: #17875a; }
                .apu-remedy-list .apu-status-saved, .apu-remedy-list .apu-status-unknown { color: #b76800; }
                @media (max-width: 760px) {
                    .apu-grid, .apu-remedy-fields { grid-template-columns: 1fr; }
                }
            `;
            (win.document.head || win.document.documentElement).appendChild(style);
        }

        function closeModal(force) {
            if (running && !force) {
                return;
            }
            const modal = win.document.getElementById(MODAL_ID);
            if (modal) {
                modal.remove();
            }
            preserveResult = false;
        }

        function createModal(title) {
            closeModal(true);
            injectStyle();
            const mask = win.document.createElement('div');
            mask.id = MODAL_ID;
            mask.className = 'apu-mask';
            mask.innerHTML = `
                <div class="apu-modal">
                    <div class="apu-head"><span>${esc(title)}</span><button class="apu-close" type="button">&times;</button></div>
                    <div class="apu-body"></div>
                    <div class="apu-foot"></div>
                </div>`;
            mask.querySelector('.apu-close').addEventListener('click', () => closeModal(false));
            mask.addEventListener('click', (event) => {
                if (event.target === mask) {
                    closeModal(false);
                }
            });
            win.document.body.appendChild(mask);
            return {
                mask,
                body: mask.querySelector('.apu-body'),
                footer: mask.querySelector('.apu-foot'),
                close: mask.querySelector('.apu-close')
            };
        }

        function elementButton(label, className, onClick) {
            const buttonElement = win.document.createElement('button');
            buttonElement.type = 'button';
            buttonElement.className = `el-button ${className || 'el-button--default'} is-round`;
            buttonElement.innerHTML = `<span>${esc(label)}</span>`;
            buttonElement.addEventListener('click', onClick);
            return buttonElement;
        }

        function showPrompt({ title, note, stats, details, confirmText, icon = 'info' }) {
            injectStyle();
            const dialog = win.document.createElement('dialog');
            dialog.className = 'apu-prompt';
            dialog.setAttribute('role', 'alertdialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-labelledby', 'apu-prompt-title');
            dialog.setAttribute('aria-describedby', 'apu-prompt-body');
            const paths = {
                info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
                remedy: '<path d="M3 7h9m6 0h3M3 17h3m6 0h9"/><circle cx="15" cy="7" r="3"/><circle cx="9" cy="17" r="3"/>',
                upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'
            };
            const svg = path => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
            dialog.innerHTML = `<div class="apu-prompt-card">
                <div class="apu-prompt-title">
                    <span class="apu-prompt-icon">${svg(paths[icon])}</span>
                    <span id="apu-prompt-title">${esc(title)}</span>
                    <button class="apu-prompt-close" type="button" aria-label="关闭">${svg('<path d="m6 6 12 12M18 6 6 18"/>')}</button>
                </div>
                <div id="apu-prompt-body">
                    ${stats ? `<div class="apu-prompt-stats">${stats.map(([label, value]) =>
                        `<div>${esc(label)}<strong>${esc(value)}</strong></div>`).join('')}</div>` : ''}
                    ${details ? `<dl>${details.map(([label, value]) =>
                        `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>` : ''}
                    <p class="apu-prompt-note">${esc(note)}</p>
                </div>
                <div class="apu-prompt-actions"></div>
            </div>`;
            const actions = dialog.querySelector('.apu-prompt-actions');
            const cancel = () => dialog.close();
            dialog.querySelector('.apu-prompt-close').addEventListener('click', cancel);
            dialog.addEventListener('click', event => {
                if (event.target === dialog) cancel();
            });
            if (confirmText) actions.appendChild(elementButton('返回修改', 'el-button--default', cancel));
            actions.appendChild(elementButton(confirmText || '知道了', 'el-button--primary', () => dialog.close('ok')));
            actions.firstElementChild.autofocus = true;
            return new Promise(resolve => {
                dialog.addEventListener('close', () => {
                    pendingPrompt = null;
                    dialog.remove();
                    resolve(dialog.returnValue === 'ok');
                }, { once: true });
                pendingPrompt = { dialog, hash: win.location.hash };
                win.document.body.appendChild(dialog);
                dialog.showModal();
            });
        }

        function downloadTemplate() {
            if (!win.XLSX) {
                throw new Error('当前页面没有加载 XLSX，请刷新 CMS 后重试。');
            }
            const rows = [
                HEADERS,
                ['HomeBanner', 'banner', 'cpm', 2.5, '', '', ''],
                ['Interstitial', 'interstitial', 'bidding', '', 1, 8, ''],
                ['RewardVideo', 'incentivized', 'bidding', '', 2, 10, ''],
                ['NativeFeed', 'native', 'cpm', 1.5, '', '', ''],
                ['OpenScreen', 'splash', 'bidding', '', 1, 8, '']
            ];
            const sheet = win.XLSX.utils.aoa_to_sheet(rows);
            sheet['!cols'] = [
                { wch: 22 }, { wch: 18 }, { wch: 16 },
                { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 18 }
            ];
            sheet.G1.c = [{ a: 'CMS 扩展', t: '可选。填写宽x高，例如 320x50 或 1080×1920；留空时使用当前广告类型的默认尺寸。宽高必须是正整数。' }];
            const book = win.XLSX.utils.book_new();
            win.XLSX.utils.book_append_sheet(book, sheet, '广告位');
            win.XLSX.writeFile(book, 'SDK广告位批量上传模板.xlsx');
        }

        function readWorkbook(file) {
            return new Promise((resolve, reject) => {
                if (!win.XLSX) {
                    reject(new Error('当前页面没有加载 XLSX，请刷新 CMS 后重试。'));
                    return;
                }
                const reader = new win.FileReader();
                reader.onerror = () => reject(new Error('读取 Excel 文件失败。'));
                reader.onload = () => {
                    try {
                        const book = win.XLSX.read(reader.result, { type: 'array', cellStyles: true });
                        const firstName = book.SheetNames && book.SheetNames[0];
                        if (!firstName) {
                            throw new Error('Excel 中没有工作表。');
                        }
                        const matrix = win.XLSX.utils.sheet_to_json(book.Sheets[firstName], {
                            header: 1,
                            range: 0,
                            defval: '',
                            raw: true,
                            blankrows: true
                        });
                        resolve({ book, sheetName: firstName, matrix });
                    } catch (error) {
                        reject(error);
                    }
                };
                reader.readAsArrayBuffer(file);
            });
        }

        function priceText(row) {
            return row.mode === 'cpm'
                ? `CPM：${formatNumber(row.fixedPrice)}`
                : `Bidding：${formatNumber(row.minPrice)} ~ ${formatNumber(row.maxPrice)}`;
        }

        function actionable(row) {
            return row.status === 'ready' || row.status === 'resume';
        }

        function summarizeRows(rows) {
            const counts = {};
            rows.forEach((row) => { counts[row.status] = (counts[row.status] || 0) + 1; });
            return Object.keys(counts)
                .map((status) => `${STATUS_LABELS[status] || status} ${counts[status]} 条`)
                .join(' · ');
        }

        function statusCell(row) {
            return `<div class="apu-status apu-status-${esc(row.status)}">${esc(STATUS_LABELS[row.status] || row.status)}</div>
                ${(row.phase || row.reason) ? `<div class="apu-reason">${esc(row.phase || row.reason)}</div>` : ''}
                ${row.syncUncertain ? '<div class="apu-reason">上次同步响应丢失，请在 CMS 核对，未重发同步。</div>' : ''}
                ${row.status === 'resume' && (row.settlementPending || row.dspPending)
                    ? '<div class="apu-reason">上次提交结果不明，请核对后勾选。</div>' : ''}`;
        }

        function renderRows(container, rows) {
            if (!rows || !rows.length) {
                container.innerHTML = '';
                return;
            }
            const selectable = rows.filter(actionable);
            const select = !running && !preserveResult && selectable.length > 0;
            container.innerHTML = `
                <div class="apu-summary">${esc(summarizeRows(rows))}</div>
                <div class="apu-table-wrap">
                    <table class="apu-table">
                        <thead><tr>
                            ${select ? '<th class="apu-select"><input type="checkbox" data-all aria-label="全选可处理行"></th>' : ''}
                            <th class="apu-col-row">行</th>
                            <th class="apu-col-name">最终广告位名称</th>
                            <th class="apu-col-id">位置ID</th>
                            <th class="apu-col-type">类型</th>
                            <th class="apu-col-mode">结算</th>
                            <th class="apu-col-size">尺寸</th>
                            <th>状态</th>
                        </tr></thead>
                        <tbody>${rows.map((row, index) => `
                            <tr data-sheet-row="${row.rowNumber}">
                                ${select ? `<td class="apu-select">${actionable(row)
                                    ? `<input type="checkbox" data-index="${index}" aria-label="选择第 ${row.rowNumber} 行" ${row.selected ? 'checked' : ''}>` : ''}</td>` : ''}
                                <td>${row.rowNumber}</td>
                                <td class="apu-col-name">${esc(row.name || row.sourceName || '-')}
                                    ${row.requestedName && row.name !== row.requestedName
                                        ? `<div class="apu-reason">${row.inferredPrefix ? '推断出旧前缀，请核对' : '已匹配其他命名选项'}</div>` : ''}</td>
                                <td class="apu-col-id">${esc(row.publicPlacementId || '-')}</td>
                                <td>${esc(row.type || '-')}</td>
                                <td>${row.mode ? esc(priceText(row)) : '-'}</td>
                                <td class="apu-col-size">${row.width ? `${row.width}×${row.height}` : '-'}</td>
                                <td>${statusCell(row)}</td>
                            </tr>`).join('')}</tbody>
                    </table>
                </div>`;
            if (select) {
                const all = container.querySelector('[data-all]');
                all.checked = selectable.every(row => row.selected);
                all.indeterminate = !all.checked && selectable.some(row => row.selected);
            }
        }

        function triggerNativeQuery(table) {
            const queryButton = Array.from(table.querySelectorAll('button.el-button'))
                .find((item) => exactText(item, '查询') && isVisible(item));
            if (queryButton) {
                queryButton.click();
            }
        }

        async function findCreatedPlacement(context, row, knownIds, returnedId) {
            for (let attempt = 0; attempt < 5; attempt += 1) {
                const matches = (await listPlacements(context.publisherId, context.app.id, row.name))
                    .filter(item => cleanText(item.name) === row.name);
                if (matches.length === 1) {
                    const created = matches[0];
                    if (knownIds.has(String(created.id)) || (returnedId && String(returnedId) !== String(created.id))
                        || !matchesPlacement(row, created, { publisherId: context.publisherId, appId: context.app.id })
                        || created.status !== 'suspend' || ![null, '', 0, '0'].includes(created.unit)
                        || !Array.isArray(created.settlement) || created.settlement.length) {
                        throw new Error('新位置的标识或配置与预期不符，请重新拉取进度');
                    }
                    row.publicPlacementId = cleanText(created.placement_id);
                    return created.id;
                }
                if (matches.length > 1) {
                    throw new Error(`新增后查到 ${matches.length} 个同名广告位，无法确定新广告位 ID`);
                }
                await new Promise((resolve) => win.setTimeout(resolve, 500));
            }
            return '';
        }

        function openImportModal(context) {
            const ui = createModal('SDK 广告位批量上传');
            const { publisherId, app: { id: appId }, inScope } = context;
            const progress = uploadProgress(win, publisherId, appId);
            const state = {
                matrix: null,
                rows: [],
                existing: null,
                fileName: '',
                workbook: null,
                sheetName: '',
                parsing: false,
                reading: false,
                typeConfig: readTypeConfig(win)
            };

            ui.body.innerHTML = `
                <div class="apu-grid">
                    <div class="apu-field">
                        <label>当前应用</label>
                        <input class="apu-input" value="${esc(context.app.name)}" disabled>
                    </div>
                    <div class="apu-field">
                        <label>广告位名称前缀（留空时使用应用名称）</label>
                        <input class="apu-input" data-role="prefix" placeholder="${esc(context.app.name)}">
                        <div class="apu-naming-options">
                            <label class="apu-checkbox"><input type="checkbox" data-role="include-prefix">名称包含前缀</label>
                            <label class="apu-checkbox"><input type="checkbox" data-role="include-type">名称包含位置类型</label>
                        </div>
                    </div>
                </div>
                <details class="apu-size-settings">
                    <summary>默认尺寸（宽 × 高）</summary>
                    <div class="apu-size-grid">
                        ${Object.keys(TYPE_CONFIG).map((type) => `
                            <div class="apu-field">
                                <label>${esc(type)}</label>
                                <div class="apu-size-pair">
                                    <input class="apu-input" type="number" min="1" step="1" required aria-label="${esc(type)} 默认宽度" data-size-type="${esc(type)}" data-dimension="width" value="${state.typeConfig[type].width}">
                                    <span aria-hidden="true">×</span>
                                    <input class="apu-input" type="number" min="1" step="1" required aria-label="${esc(type)} 默认高度" data-size-type="${esc(type)}" data-dimension="height" value="${state.typeConfig[type].height}">
                                </div>
                            </div>`).join('')}
                    </div>
                    <div class="apu-actions">
                        <button type="button" class="el-button el-button--primary" data-role="save-sizes"><i class="el-icon-check" aria-hidden="true"></i><span>保存默认尺寸</span></button>
                        <button type="button" class="el-button el-button--default" data-role="reset-sizes"><i class="el-icon-refresh-left" aria-hidden="true"></i><span>恢复初始尺寸</span></button>
                        <span class="apu-size-status" data-role="size-status" role="status" aria-live="polite"></span>
                    </div>
                </details>
                <div class="apu-field" style="margin-top:14px">
                    <label>Excel 文件</label>
                    <div class="apu-actions">
                        <button type="button" class="el-button el-button--primary is-round" data-role="choose"><span>选择文件</span></button>
                        <button type="button" class="el-button el-button--default is-round" data-role="template"><span>下载模板</span></button>
                        <span class="apu-file-name" data-role="file-name">尚未选择文件</span>
                        <input type="file" data-role="file" accept=".xlsx,.xls" hidden>
                    </div>
                </div>
                <div class="apu-tip">
                    自动匹配有无前缀、位置类型的组合，回填位置ID后可直接下载。请核对推断的旧前缀，必要时在上方填写。勾选待续配行只补缺少的步骤，暂停的位置将启用。确认前不会修改 CMS。
                </div>
                <div class="apu-field apu-naming-options">
                    <label class="apu-checkbox"><input type="checkbox" data-role="auto-dsp">自动添加 DSP 联盟位置</label>
                </div>
                <div data-role="message"></div>
                <div data-role="export-message"></div>
                <div data-role="preview"></div>`;

            const prefixInput = ui.body.querySelector('[data-role="prefix"]');
            const includePrefixInput = ui.body.querySelector('[data-role="include-prefix"]');
            const includeTypeInput = ui.body.querySelector('[data-role="include-type"]');
            try {
                includePrefixInput.checked = win.localStorage.getItem(INCLUDE_PREFIX_KEY) !== 'false';
                includeTypeInput.checked = win.localStorage.getItem(INCLUDE_TYPE_KEY) === 'true';
            } catch (error) {
                includePrefixInput.checked = true;
                includeTypeInput.checked = false;
            }
            prefixInput.disabled = !includePrefixInput.checked;
            const fileInput = ui.body.querySelector('[data-role="file"]');
            const fileName = ui.body.querySelector('[data-role="file-name"]');
            const message = ui.body.querySelector('[data-role="message"]');
            const exportMessage = ui.body.querySelector('[data-role="export-message"]');
            const autoDspInput = ui.body.querySelector('[data-role="auto-dsp"]');
            autoDspInput.checked = readAutoDsp(win);
            const preview = ui.body.querySelector('[data-role="preview"]');
            const sizeInputs = Array.from(ui.body.querySelectorAll('[data-size-type]'));
            const saveSizesButton = ui.body.querySelector('[data-role="save-sizes"]');
            const resetSizesButton = ui.body.querySelector('[data-role="reset-sizes"]');
            const sizeStatus = ui.body.querySelector('[data-role="size-status"]');
            const chooseButton = ui.body.querySelector('[data-role="choose"]');
            const templateButton = ui.body.querySelector('[data-role="template"]');
            const closeButton = elementButton('关闭', 'el-button--default', () => closeModal(false));
            const reloadButton = elementButton('重新拉取进度', 'el-button--default', () => {
                preserveResult = false;
                rebuildPreview(true);
            });
            const exportButton = elementButton('下载结果 Excel', 'el-button--default', () => downloadResults());
            const executeButton = elementButton('确认创建', 'el-button--primary', () => executeReadyRows());
            executeButton.disabled = true;
            ui.footer.append(closeButton, reloadButton, exportButton, executeButton);

            function setMessage(text, isError) {
                message.innerHTML = text
                    ? `<div class="${isError ? 'apu-error' : 'apu-tip'}">${esc(text)}</div>`
                    : '';
            }

            function selectedRows() {
                return state.rows.filter(row => actionable(row) && row.selected);
            }

            function refreshExecuteButton() {
                const rows = selectedRows();
                const sizesDirty = sizeInputs.some(input =>
                    input.value !== String(state.typeConfig[input.dataset.sizeType][input.dataset.dimension]));
                const busy = running || state.parsing || state.reading;
                const locked = busy || preserveResult;
                executeButton.disabled = locked || state.readOnly || state.checking || state.editing || sizesDirty || !rows.length;
                let label = state.rows.some(actionable) ? '请选择待处理行' : '无待处理行';
                if (rows.length) label = rows.some(row => row.status === 'resume') ? `继续配置 ${rows.length} 条` : `确认创建 ${rows.length} 条`;
                if (running) label = '处理中…';
                else if (state.checking) label = '核对 DSP 中…';
                else if (state.readOnly) label = '仅可下载';
                else if (!state.rows.length) label = '确认创建';
                executeButton.querySelector('span').textContent = label;
                sizeInputs.forEach(input => { input.disabled = locked; });
                saveSizesButton.disabled = locked || !sizesDirty;
                resetSizesButton.disabled = locked;
                includePrefixInput.disabled = includeTypeInput.disabled = autoDspInput.disabled = locked;
                prefixInput.disabled = locked || !includePrefixInput.checked;
                exportButton.disabled = state.reading || state.editing || !state.workbook
                    || !state.rows.some(row => row.publicPlacementId || ['success', 'partial', 'failed'].includes(row.status));
                reloadButton.disabled = busy || !state.matrix;
                fileInput.disabled = chooseButton.disabled = busy;
                closeButton.disabled = ui.close.disabled = running;
            }

            preview.addEventListener('change', event => {
                if (running || preserveResult) return;
                const input = event.target;
                if (input.hasAttribute('data-all')) {
                    state.rows.filter(actionable).forEach(row => { row.selected = input.checked; });
                } else if (input.hasAttribute('data-index')) {
                    state.rows[input.dataset.index].selected = input.checked;
                }
                renderRows(preview, state.rows);
                refreshExecuteButton();
            });

            function downloadResults() {
                try {
                    const book = writeWorkbookResults(win.XLSX, state.workbook, state.sheetName, state.rows);
                    const fileName = state.fileName.replace(/(?:-创建结果)*\.(xlsx|xls)$/i, '') + '-创建结果.xlsx';
                    win.XLSX.writeFile(book, fileName);
                    exportMessage.innerHTML = '<div class="apu-tip">结果 Excel 已导出</div>';
                } catch (error) {
                    exportMessage.innerHTML = `<div class="apu-error">结果 Excel 导出失败：${esc(error.message)}。可点击“下载结果 Excel”重试。</div>`;
                }
            }

            autoDspInput.addEventListener('change', () => {
                rebuildPreview(false);
                try {
                    win.localStorage.setItem(AUTO_DSP_KEY, String(autoDspInput.checked));
                } catch (error) {
                    setMessage('自动添加 DSP 的开关保存失败，当前选择仅在本次窗口有效。', true);
                }
            });

            function setSizeStatus(text, isError) {
                sizeStatus.textContent = text;
                sizeStatus.dataset.error = String(Boolean(isError));
            }

            function persistSizes(config) {
                if (running || state.parsing || preserveResult) {
                    return;
                }
                try {
                    state.typeConfig = saveTypeConfig(win, config);
                    sizeInputs.forEach((input) => {
                        input.value = state.typeConfig[input.dataset.sizeType][input.dataset.dimension];
                    });
                    setSizeStatus('默认尺寸已保存到本地', false);
                    rebuildPreview(false);
                } catch (error) {
                    setSizeStatus(`保存失败：${error.message}`, true);
                }
                refreshExecuteButton();
            }

            sizeInputs.forEach((input) => input.addEventListener('input', () => {
                setSizeStatus('默认尺寸有未保存的修改', false);
                refreshExecuteButton();
            }));
            saveSizesButton.addEventListener('click', () => {
                const config = {};
                sizeInputs.forEach((input) => {
                    const type = input.dataset.sizeType;
                    if (!config[type]) {
                        config[type] = {};
                    }
                    config[type][input.dataset.dimension] = input.value;
                });
                persistSizes(config);
            });
            resetSizesButton.addEventListener('click', () => persistSizes(TYPE_CONFIG));
            refreshExecuteButton();

            function naming() {
                return { prefix: prefixInput.value, includePrefix: includePrefixInput.checked, includeType: includeTypeInput.checked };
            }

            const loadDspScope = () => resolveDspScope({ ...sdkApi, appId, publisherId, readApp: api.appDetail });

            async function previewDsp(rows) {
                const pending = rows.filter(row => row.status === 'resume' && row.steps.length === 1 && row.steps[0] === 'dsp');
                if (!pending.length) return;
                pending.forEach(row => { row.status = 'checking'; row.reason = ''; });
                state.checking = true;
                renderRows(preview, rows);
                refreshExecuteButton();
                // Cache shared inventories for this preview only. Writes always re-read live bindings.
                const lists = new Map();
                const previewApi = { sdkRead: sdkApi.sdkRead, sdkList(path, params) {
                    const key = JSON.stringify([path, params]);
                    if (!lists.has(key)) lists.set(key, sdkApi.sdkList(path, params));
                    return lists.get(key);
                } };
                const scope = loadDspScope();
                let next = 0;
                let finished = 0;
                const current = () => state.rows === rows && ui.mask.isConnected;
                const checkNext = async () => {
                    while (current() && next < pending.length) {
                        const row = pending[next++];
                        try {
                            const { bound } = await inspectDspPlacement(row, await scope, previewApi);
                            row.status = bound ? 'complete' : 'resume';
                            row.selected = !bound && !row.syncUncertain && !row.inferredPrefix && !row.dspPending;
                            row.reason = bound ? 'DSP 已绑定' : '补 DSP 绑定';
                        } catch (error) {
                            row.status = 'conflict';
                            row.reason = 'DSP 核对失败：' + error.message;
                        }
                        if (current()) setMessage(`核对 DSP 绑定 ${++finished} / ${pending.length}，可先下载位置ID。关闭自动添加 DSP 可只处理 SSP。`);
                    }
                };
                await Promise.all(Array.from({ length: Math.min(3, pending.length) }, checkNext));
                if (current()) {
                    state.checking = false;
                    setMessage('');
                    renderRows(preview, rows);
                    refreshExecuteButton();
                }
            }

            let prefixTimer = null;
            async function rebuildPreview(reloadExisting) {
                win.clearTimeout(prefixTimer);
                state.editing = false;
                if (!state.matrix || state.parsing || state.reading || running || preserveResult) return;
                state.parsing = true;
                state.checking = false;
                state.rows = [];
                preview.innerHTML = exportMessage.innerHTML = '';
                refreshExecuteButton();
                setMessage('正在校验 Excel 并加载已有广告位…');
                try {
                    const rows = normalizeRows(state.matrix, {
                        ...naming(), appName: context.app.name, typeConfig: state.typeConfig, deferNameCheck: true
                    });
                    resolveTypeIds(rows, context.typeList);
                    if (reloadExisting) state.existing = null;
                    if (!state.existing) state.existing = await listPlacements(publisherId, appId);
                    classifyRows(rows, state.existing, {
                        publisherId, appId, progress: state.readOnly ? null : progress, autoDsp: autoDspInput.checked
                    });
                    state.rows = rows;
                    setMessage('');
                    renderRows(preview, rows);
                } catch (error) {
                    setMessage(error.message, true);
                } finally {
                    state.parsing = false;
                    refreshExecuteButton();
                }
                if (autoDspInput.checked && ui.mask.isConnected) await previewDsp(state.rows);
            }

            prefixInput.addEventListener('input', () => {
                if (!state.matrix) return;
                state.editing = true;
                refreshExecuteButton();
                win.clearTimeout(prefixTimer);
                prefixTimer = win.setTimeout(() => rebuildPreview(false), 300);
            });
            [[includePrefixInput, INCLUDE_PREFIX_KEY], [includeTypeInput, INCLUDE_TYPE_KEY]].forEach(([input, key]) => {
                input.addEventListener('change', () => {
                    prefixInput.disabled = !includePrefixInput.checked;
                    try {
                        win.localStorage.setItem(key, String(input.checked));
                    } catch (error) {
                        // The current selection still works when browser storage is unavailable.
                    }
                    rebuildPreview(false);
                });
            });
            chooseButton.addEventListener('click', () => fileInput.click());
            templateButton.addEventListener('click', () => {
                try {
                    downloadTemplate();
                } catch (error) {
                    setMessage(error.message, true);
                }
            });
            fileInput.addEventListener('change', async () => {
                if (running || state.parsing || state.reading) {
                    return;
                }
                const file = fileInput.files && fileInput.files[0];
                if (!file) {
                    return;
                }
                fileInput.value = '';
                win.clearTimeout(prefixTimer);
                preserveResult = false;
                state.rows = [];
                preview.innerHTML = exportMessage.innerHTML = '';
                state.fileName = file.name;
                state.reading = true;
                refreshExecuteButton();
                fileName.textContent = file.name;
                setMessage('正在读取 Excel…', false);
                try {
                    const workbook = await readWorkbook(file);
                    let saved;
                    state.readOnly = false;
                    try {
                        state.namingKey = await progress.namingKey(workbook.matrix);
                        saved = JSON.parse(win.localStorage.getItem(state.namingKey));
                    } catch (error) {
                        state.readOnly = true;
                        fileName.textContent += ' · 无法读取浏览器进度，仅可下载结果';
                    }
                    if (saved) {
                        prefixInput.value = saved.prefix;
                        includePrefixInput.checked = saved.includePrefix;
                        includeTypeInput.checked = saved.includeType;
                        fileName.textContent += ' · 已恢复上次命名设置';
                    }
                    state.matrix = workbook.matrix;
                    state.workbook = workbook.book;
                    state.sheetName = workbook.sheetName;
                    state.reading = false;
                    exportMessage.innerHTML = '';
                    await rebuildPreview(true);
                } catch (error) {
                    state.matrix = null;
                    state.workbook = null;
                    state.rows = [];
                    preview.innerHTML = '';
                    setMessage(error.message, true);
                    refreshExecuteButton();
                } finally {
                    state.reading = false;
                    refreshExecuteButton();
                }
            });

            async function runBatch(selected, dspScope) {
                if (!featureEnabled() || !inScope()) throw new Error('页面或应用已切换，请重新打开批量上传');
                win.localStorage.setItem(state.namingKey, JSON.stringify(naming()));
                preserveResult = true;
                const knownIds = new Set(state.existing.map(item => String(item.id)));
                const findExistingPlacements = name => listPlacements(publisherId, appId, name);
                const readSettlements = id => readSspPages(params => api.settlementIndex({
                    publisher_placement_id: id, ...params
                }), '结算规则');
                let stopped = '';
                for (const [index, row] of selected.entries()) {
                    if (!inScope()) {
                        stopped = '页面或应用已切换';
                        break;
                    }
                    row.status = 'running';
                    const tr = preview.querySelector(`[data-sheet-row="${row.rowNumber}"]`);
                    const updateRow = () => {
                        tr.querySelector('.apu-col-id').textContent = row.publicPlacementId || '-';
                        tr.lastElementChild.innerHTML = statusCell(row);
                        if (row.publicPlacementId) exportButton.disabled = false;
                    };
                    const onPhase = phase => {
                        row.phase = phase;
                        setMessage(`正在处理 ${index + 1} / ${selected.length} · 第 ${row.rowNumber} 行 · ${phase}`);
                        updateRow();
                    };
                    try {
                        const result = await executePlacementRow(row, {
                            publisherId, appId, api, progress, knownIds, inScope, onPhase, readSettlements,
                            autoDsp: !!dspScope, findExistingPlacements: () => listPlacements(publisherId, appId), verifyCreated: true,
                            resolveCreatedId: (target, ids, returnedId) => findCreatedPlacement(context, target, ids, returnedId)
                        });
                        row.placementId = result.placementId;
                        row.publicPlacementId = result.publicPlacementId;
                        row.reason = result.reason || '';
                        if (!result.skipped && !row.publicPlacementId) {
                            onPhase('正在读取位置ID');
                            const item = requireOne(await findExistingPlacements(row.name),
                                item => item.name === row.name && String(item.id) === String(row.placementId), '新位置');
                            row.publicPlacementId = cleanText(item.placement_id);
                            if (!row.publicPlacementId) throw new Error('未取得展示位置ID');
                        }
                        if (!result.skipped && dspScope) {
                            onPhase('正在核对并补充 DSP 联盟位置');
                            const binding = await addDspPlacement(row, dspScope, { ...sdkApi, progress, inScope });
                            row.reason = binding.skipped ? 'DSP 已绑定，未重复添加' : 'DSP 绑定成功';
                            progress.save(row, 'done');
                        }
                        row.status = result.skipped ? 'skipped' : 'success';
                    } catch (error) {
                        row.status = row.placementId || error.placementId || error.bulkStage === 'resolve' ? 'partial' : 'failed';
                        row.reason = `${row.phase}：${error.message}`;
                        if (error.auth) stopped = '登录状态已失效';
                    }
                    row.phase = '';
                    updateRow();
                    preview.querySelector('.apu-summary').textContent = summarizeRows(state.rows);
                    if (stopped) break;
                }
                const success = selected.filter(row => row.status === 'success').length;
                const errors = selected.filter(row => ['partial', 'failed'].includes(row.status)).length;
                const skipped = selected.filter(row => row.status === 'skipped').length;
                const note = stopped ? `${stopped}，已停止。剩余 ${selected.length - success - errors - skipped} 条未处理。` : '处理完成。';
                setMessage(`${note}成功 ${success} 条，跳过 ${skipped} 条，未完成 ${errors} 条。${errors || stopped ? '可重新拉取进度后继续。' : ''}`, !!stopped || !!errors);
                downloadResults();
                if (inScope()) triggerNativeQuery(context.table);
            }

            async function executeReadyRows() {
                if (executeButton.disabled || running || !featureEnabled()) return;
                const selected = selectedRows();
                const autoDsp = autoDspInput.checked;
                running = true;
                refreshExecuteButton();
                renderRows(preview, state.rows);
                setMessage('正在重新检查已有广告位…');
                try {
                    state.existing = await listPlacements(publisherId, appId);
                    const fresh = classifyRows(selected.map(row => ({ ...row })), state.existing,
                        { publisherId, appId, progress, autoDsp });
                    if (fresh.some((row, i) => row.status !== selected[i].status
                        || row.steps.join() !== selected[i].steps.join())) {
                        fresh.forEach((row, i) => Object.assign(selected[i], row, { selected: false }));
                        setMessage('已有广告位或待执行步骤已变化，本次未写入。请重新拉取进度并核对。', true);
                        return;
                    }
                    const dspScope = autoDsp ? await loadDspScope() : null;
                    if (!featureEnabled() || !inScope()) throw new Error('页面或应用已切换，请重新打开批量上传');
                    const createCount = selected.filter(row => row.status === 'ready').length;
                    const activateCount = selected.filter(row => row.steps.includes('activation')).length;
                    setMessage('请核对本次选择的广告位。');
                    const confirmed = await showPrompt({
                        title: '确认批量上传', icon: 'upload', confirmText: '确认执行',
                        stats: [['新建', `${createCount} 个`], ['续配', `${selected.length - createCount} 个`]],
                        details: [['当前应用', context.app.name], ['上传文件', state.fileName],
                            ['启用已有暂停位置', `${activateCount} 个`], ['补充 DSP 绑定', autoDsp ? '是' : '否']],
                        note: '新位置将自动启用并提交同步。已有位置仅补充所选行缺少的步骤，不覆盖已有结算规则。'
                    });
                    if (!confirmed) {
                        setMessage('已取消，未修改广告位。');
                        return;
                    }
                    if (win.navigator.locks) {
                        await win.navigator.locks.request(progress.lock, { ifAvailable: true }, lock => {
                            if (!lock) throw new Error('另一个标签页正在处理当前应用，请稍后重新拉取进度');
                            return runBatch(selected, dspScope);
                        });
                    } else {
                        await runBatch(selected, dspScope);
                    }
                } catch (error) {
                    setMessage(error.message, true);
                } finally {
                    running = false;
                    renderRows(preview, state.rows);
                    refreshExecuteButton();
                    if (!preserveResult && !executeButton.disabled) executeButton.focus({ preventScroll: true });
                }
            }
        }

        function openRemedyModal(ui, context, rows) {
            const { app, publisherId, table, inScope } = context;
            const closeButton = elementButton('关闭', 'el-button--default', () => closeModal(false));
            const scope = `<div class="apu-remedy-scope"><strong>${esc(app.name)}</strong>
                <span>应用 ID ${esc(app.id)}</span><span>非内部私有位置 ${rows.length} 个</span></div>`;
            if (!rows.length) {
                ui.body.innerHTML = scope + '<div class="apu-summary">当前应用没有可修正的非内部私有位置。</div>';
                ui.footer.appendChild(closeButton);
                return;
            }
            ui.body.innerHTML = scope + `
                <div class="apu-remedy-fields">
                    <div class="apu-field">
                        <label for="apu-remedy-percent">修正比例（%）</label>
                        <input class="apu-input" id="apu-remedy-percent" type="number" min="-100" max="500"
                            step="0.1" placeholder="-100 至 500，最多一位小数" required>
                    </div>
                    <div class="apu-field">
                        <label for="apu-remedy-expiry">到期时间（本地时间）</label>
                        <input class="apu-input" id="apu-remedy-expiry" type="datetime-local" step="1" required>
                    </div>
                    <div class="apu-field">
                        <label>起始时间</label>
                        <span class="apu-remedy-start">确认提交时的当前时间</span>
                    </div>
                </div>
                <div role="status" class="apu-tip">为勾选的位置新增修正计划，保留已有计划。</div>
                <div class="apu-table-wrap apu-remedy-list">
                    <table class="apu-table">
                        <thead><tr>
                            <th><input type="checkbox" aria-label="全选位置" checked></th>
                            <th class="apu-col-name">广告位名称 / 位置 ID</th>
                            <th class="apu-col-type">广告类型</th>
                            <th style="width:90px">状态</th>
                            <th class="apu-col-type">原修正比例</th>
                            <th>处理结果</th>
                        </tr></thead>
                        <tbody>${rows.map(row => {
                            const percent = row.remedy?.[0]?.remedy;
                            const status = { active: '启用', suspend: '暂停' }[row.status] || row.status;
                            return `<tr>
                                <td><input type="checkbox" aria-label="${esc(row.name)}" checked></td>
                                <td>${esc(row.name)}<div class="apu-reason">${esc(row.placement_id)}</div></td>
                                <td>${esc(row.placement_type_name || row.placement_type_type || row.type || '—')}</td>
                                <td>${esc(status || '—')}</td>
                                <td>${!isBlank(percent) && Number.isFinite(Number(percent)) ? percent / 10 + '%' : '—'}</td>
                                <td class="apu-status-skipped">待提交</td>
                            </tr>`;
                        }).join('')}</tbody>
                    </table>
                </div>`;

            const percent = ui.body.querySelector('#apu-remedy-percent');
            const expiry = ui.body.querySelector('#apu-remedy-expiry');
            const start = ui.body.querySelector('.apu-remedy-start');
            const message = ui.body.querySelector('[role="status"]');
            const all = ui.body.querySelector('thead input');
            const checks = Array.from(ui.body.querySelectorAll('tbody input'));
            const statusCell = input => input.closest('tr').lastElementChild;
            const cells = new Map(rows.map((row, i) => [String(row.id), statusCell(checks[i])]));
            const count = win.document.createElement('span');
            count.className = 'apu-remedy-count';
            const submit = elementButton('批量设置生效', 'el-button--primary', execute);
            ui.footer.append(count, closeButton, submit);

            function setMessage(text, error) {
                message.className = error ? 'apu-error' : 'apu-tip';
                message.textContent = text;
            }

            function refreshSelection() {
                const selected = checks.filter(input => input.checked).length;
                all.checked = selected === rows.length;
                all.indeterminate = selected > 0 && !all.checked;
                count.textContent = `已选 ${selected} / ${rows.length} 个位置`;
                submit.disabled = running || preserveResult || !selected || !percent.value || !expiry.value;
            }

            function setLocked(locked) {
                for (const input of [percent, expiry, all, ...checks]) input.disabled = locked;
                closeButton.disabled = ui.close.disabled = running;
                refreshSelection();
            }

            ui.body.addEventListener('input', event => {
                if (event.target.type === 'checkbox') {
                    const changed = event.target === all ? checks : [event.target];
                    for (const input of changed) {
                        input.checked = event.target.checked;
                        statusCell(input).textContent = input.checked ? '待提交' : '未选择';
                    }
                }
                refreshSelection();
            });
            refreshSelection();
            percent.focus();

            async function execute() {
                if (running || submit.disabled || !featureEnabled() || preserveResult) return;
                const selected = rows.filter((row, i) => checks[i].checked);
                if (!selected.length) return;
                running = true;
                setLocked(true);
                try {
                    const preview = buildRemedyPlan(percent.value, expiry.value);
                    setMessage('正在重新核对广告位归属和私有状态…');
                    const fresh = await listPlacements(publisherId, app.id);
                    const targets = remedyTargets(fresh, publisherId, app.id, selected);
                    if (!featureEnabled() || !inScope()) throw new Error('页面或应用已切换，请重新打开批量修正');
                    setMessage('请确认本次修正的位置和生效时间。');
                    const confirmed = await showPrompt({
                        title: '确认批量修正', icon: 'remedy', confirmText: '确认生效',
                        stats: [['选中位置', `${targets.length} 个`], ['修正比例', `${preview.remedy / 10}%`]],
                        details: [['当前应用', app.name], ['起始时间', '确认后立即开始'],
                            ['到期时间', expiry.value.replace('T', ' ')]],
                        note: '本次将新增修正计划，保留已有计划。'
                    });
                    if (!confirmed) {
                        setMessage('已取消，未提交修正计划。');
                        return;
                    }
                    if (!featureEnabled() || !inScope()) throw new Error('页面或应用已切换，请重新打开批量修正');
                    const plan = buildRemedyPlan(percent.value, expiry.value);
                    preserveResult = true;
                    start.textContent = new Date(Number(plan.valid_from) * 1000).toLocaleString('zh-CN', { hour12: false });
                    let completed = 0;
                    const results = await executeRemedyBatch(targets, plan, api, (row, result) => {
                        const cell = cells.get(String(row.id));
                        cell.className = 'apu-status-' + result.status;
                        cell.textContent = result.text;
                        if (result.status !== 'running') completed += 1;
                        setMessage(`已处理 ${completed} / ${targets.length} 个位置，请勿关闭页面。`);
                    }, inScope);
                    const totals = { active: '已生效', saved: '已保存但未确认生效', failed: '失败', unknown: '需核对', skipped: '未提交' };
                    const summary = Object.entries(totals).map(([status, label]) => {
                        const n = results.filter(result => result.status === status).length;
                        return n ? `${label} ${n} 个` : '';
                    }).filter(Boolean).join('，');
                    setMessage(`处理完成，${summary}。`, results.some(result => result.status !== 'active'));
                    if (inScope()) triggerNativeQuery(table);
                } catch (error) {
                    setMessage(error.message, true);
                } finally {
                    running = false;
                    setLocked(preserveResult);
                    if (preserveResult) submit.remove();
                    else submit.focus({ preventScroll: true });
                }
            }
        }

        async function startFlow(remedy) {
            if (running || pendingPrompt || !featureEnabled()) {
                return;
            }
            const placement = findPlacementTable();
            const query = routeQuery();
            if (!placement || !query.id) {
                throw new Error('当前没有打开 SDK 广告位列表。');
            }
            const selection = readSelectedApp(placement.table);
            if ((!selection.id && selection.id !== 0) && !selection.name) {
                return showPrompt({
                    title: '请先选择应用',
                    note: `在列表上方选好「应用」，再点击「${remedy ? '批量修正' : '批量上传'}」。`
                });
            }

            const loading = createModal(remedy ? 'SDK 广告位批量修正' : 'SDK 广告位批量上传');
            loading.body.innerHTML = remedy ? '<div class="apu-tip">正在读取选中应用的全部广告位…</div>'
                : '<div class="apu-tip">正在读取选中应用和广告类型…</div>';
            try {
                const [appBody, typeBody] = await Promise.all([
                    api.appAll(query.id),
                    remedy ? null : api.typeAll(query.id)
                ]);
                if (!loading.mask.isConnected || !featureEnabled()) return;
                const apps = listOf(appBody);
                const app = resolveSelectedApp(selection, apps);
                if (!app || isBlank(app.id)) {
                    throw new Error('无法唯一确定当前选中的应用，请清空应用筛选后重新选择。');
                }
                const inScope = () => isTargetPage() && routeQuery().id === query.id && isVisible(placement.table)
                    && resolveSelectedApp(readSelectedApp(placement.table), apps) === app;
                const context = { publisherId: query.id, app, table: placement.table, inScope };
                if (remedy) {
                    const rows = await listPlacements(query.id, app.id);
                    if (!loading.mask.isConnected || !featureEnabled()) return;
                    if (!inScope()) throw new Error('页面或应用已切换，请重新打开批量修正');
                    openRemedyModal(loading, context, remedyTargets(rows, query.id, app.id));
                } else {
                    openImportModal({ ...context, typeList: listOf(typeBody) });
                }
            } catch (error) {
                if (!loading.mask.isConnected || !featureEnabled()) return;
                closeModal(false);
                throw error;
            }
        }

        function bulkButton(label, id, remedy) {
            const entry = elementButton(label, 'el-button--primary', () => {
                startFlow(remedy).catch(error => showPrompt({ title: '无法打开' + label, note: error.message }));
            });
            entry.id = id;
            return entry;
        }

        function ensureButton() {
            if (!featureEnabled() || !isTargetPage()) {
                button?.remove();
                remedyButton?.remove();
                return;
            }
            const placement = findPlacementTable();
            if (!placement) {
                return;
            }
            if (!button) {
                button = bulkButton('批量上传', BTN_ID, false);
                remedyButton = bulkButton('批量修正', REMEDY_BTN_ID, true);
            }
            if (placement.addButton && button.parentElement !== placement.addButton.parentElement) {
                placement.addButton.insertAdjacentElement('afterend', button);
            } else if (!placement.addButton && button.parentElement !== placement.actionHost) {
                placement.actionHost.appendChild(button);
            }
            if (button.nextElementSibling !== remedyButton) {
                button.insertAdjacentElement('afterend', remedyButton);
            }
        }

        function tick() {
            ensureButton();
            if (pendingPrompt && (!featureEnabled() || pendingPrompt.hash !== win.location.hash)) {
                pendingPrompt.dialog.close();
            }
            if (!featureEnabled() && !running && !preserveResult) {
                closeModal(false);
            }
        }

        function init() {
            if (win.location.hostname !== 'cms.apicmob.com') {
                return;
            }
            if (runtime && runtime.watch) {
                runtime.watch(tick);
                tick();
                return;
            }
            ['pushState', 'replaceState'].forEach((method) => {
                const raw = win.history[method];
                win.history[method] = function () {
                    const result = raw.apply(this, arguments);
                    win.setTimeout(tick, 0);
                    return result;
                };
            });
            win.addEventListener('hashchange', tick);
            win.addEventListener('popstate', tick);
            win.setInterval(tick, 500);
            tick();
        }

        if (win.document.readyState === 'loading') {
            win.document.addEventListener('DOMContentLoaded', init);
        } else {
            init();
        }
    }

    return {
        HEADERS,
        TYPE_CONFIG,
        TYPE_CONFIG_KEY,
        AUTO_DSP_KEY,
        RESULT_HEADERS,
        UNIT,
        cleanText,
        parseSize,
        normalizeTypeConfig,
        readTypeConfig,
        saveTypeConfig,
        readAutoDsp,
        writeWorkbookResults,
        resolveDspScope,
        inspectDspPlacement,
        addDspPlacement,
        uploadProgress,
        normalizeType,
        normalizeMode,
        parseNonNegativeNumber,
        formatNumber,
        buildPlacementName,
        validateHeaders,
        normalizeRows,
        resolveTypeIds,
        buildPlacementPayload,
        buildSettlementPayload,
        normalizeActions,
        matchesExisting,
        classifyRows,
        extractCreatedId,
        executePlacementRow,
        readSspPages,
        remedyTargets,
        buildRemedyPlan,
        executeRemedyBatch,
        listOf,
        boot
    };
});
