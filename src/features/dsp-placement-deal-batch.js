(function (factory) {
    'use strict';

    const core = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = core;
    }
})(function createDspPlacementDealBatch() {
    'use strict';

    const HOST = 'cms-dsp.apicmob.com';
    const ROUTE = /^#\/dsp\/supply\/manage\/?(?:\?|$)/;
    const UNIT = Object.freeze({ cpm: 2, bidding: 4 });
    const CURRENCY = 'USD';
    // Seven days of half-hour slots, the same default the CMS uses for a new deal.
    const ALL_HOURS = '1'.repeat(336);
    const PAGE_SIZE = 100;
    const MAX_PAGES = 100;
    const CONCURRENCY = 4;
    const MAX_PRICE = 999999.99;
    const PATHS = Object.freeze({
        supply: '/cms2/dsp/supply/detail',
        apps: '/cms2/dsp/supply/app/all',
        placements: '/cms2/dsp/supply/placement/index',
        deals: '/cms2/dsp/supply/placement/deal/index',
        addDeal: '/cms2/dsp/supply/placement/deal/add',
        sspPlacements: '/cms2/ssp/publisher/placement/index'
    });
    const STATE_LABELS = Object.freeze({
        ready: '可设置',
        blocked: '需填写价格',
        error: '读取失败',
        running: '设置中',
        success: '已设置',
        skipped: '已存在，跳过',
        failed: '设置失败',
        partial: '需核对',
        unrun: '未执行'
    });

    function cleanText(value) {
        return String(value == null ? '' : value).trim();
    }

    function isBlank(value) {
        return cleanText(value) === '';
    }

    function toNumber(value) {
        if (typeof value === 'number') return value;
        return isBlank(value) ? NaN : Number(cleanText(value));
    }

    function formatPrice(value) {
        const number = Number(value);
        return Number.isFinite(number) ? String(Object.is(number, -0) ? 0 : number) : '';
    }

    // toPrecision removes binary noise first, so 2.675 rounds to 2.68 instead of 2.67.
    function roundPrice(value) {
        return Math.round(Number((value * 100).toPrecision(12))) / 100;
    }

    // A typed price is taken literally: more than two decimals is rejected instead of rounded.
    function parsePrice(value) {
        const text = cleanText(value)
            .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
            .replace(/[．。]/g, '.');
        if (text === '') return { error: '请填写交易价格' };
        if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) return { error: '交易价格必须是大于 0 的数字' };
        if ((text.split('.')[1] || '').length > 2) return { error: '交易价格最多保留两位小数' };
        const price = roundPrice(Number(text));
        if (!(price > 0)) return { error: '交易价格必须大于 0' };
        if (price > MAX_PRICE) return { error: `交易价格不能超过 ${MAX_PRICE}` };
        return { price };
    }

    // Applies what the user typed to a row that has not been submitted yet.
    function editPrice(row, value) {
        if (!row || (row.state !== 'ready' && row.state !== 'blocked')) return row;
        const hadPrice = row.state === 'ready';
        const hasAuto = row.autoPrice !== undefined;
        const text = cleanText(value);
        const parsed = parsePrice(text);
        row.priceText = text;
        if (parsed.error) {
            row.state = 'blocked';
            row.price = undefined;
            row.manual = false;
            row.priceError = text === '' ? '' : parsed.error;
            row.reason = row.priceError || (hasAuto ? `SSP 取价为 ${formatPrice(row.autoPrice)}` : row.sspNote || '');
            return row;
        }
        row.state = 'ready';
        row.price = parsed.price;
        row.priceError = '';
        row.manual = parsed.price !== row.autoPrice;
        row.reason = !row.manual ? row.sspNote || ''
            : hasAuto ? `已手动修改，SSP 取价为 ${formatPrice(row.autoPrice)}`
                : `手动填写价格${row.sspNote ? `；${row.sspNote}` : ''}`;
        // A price typed into a row that had none is a decision to include that row.
        if (!hadPrice && !hasAuto) row.checked = true;
        return row;
    }

    function isBaseSettlement(rule) {
        const unset = (value) => isBlank(value) || Number(value) === 0;
        return unset(rule.valid_from) && unset(rule.valid_to)
            && ['', 'ALL'].includes(cleanText(rule.country).toUpperCase());
    }

    function sspPrice(placement) {
        const rules = Array.isArray(placement && placement.settlement) ? placement.settlement.filter(Boolean) : [];
        if (!rules.length) return { error: 'SSP 位置尚未配置结算规则' };
        let rule = rules[0];
        if (rules.length > 1) {
            const base = rules.filter(isBaseSettlement);
            if (base.length !== 1) return { error: `SSP 位置有 ${rules.length} 条结算规则，无法唯一确定基础价格` };
            rule = base[0];
        }
        const units = [...new Set([placement.unit, rule.unit].filter((value) => !isBlank(value)).map(Number))];
        if (units.length !== 1) {
            return { error: units.length ? 'SSP 位置与结算规则的结算模式不一致' : 'SSP 位置缺少结算模式' };
        }
        let raw;
        let mode;
        let detail;
        if (units[0] === UNIT.cpm) {
            raw = toNumber(rule.settle);
            mode = 'cpm';
            detail = `CPM ${formatPrice(raw)}`;
            if (!Number.isFinite(raw)) return { error: 'SSP 的 CPM 价格无效' };
        } else if (units[0] === UNIT.bidding) {
            const min = toNumber(rule.settle_min);
            const max = toNumber(rule.settle_max);
            if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
                return { error: 'SSP 的 Bidding 价格区间无效' };
            }
            raw = (min + max) / 2;
            mode = 'bidding';
            detail = `Bidding ${formatPrice(min)} ~ ${formatPrice(max)}`;
        } else {
            return { error: `SSP 结算模式（unit=${units[0]}）不是 CPM 或 Bidding` };
        }
        const price = roundPrice(raw);
        if (!(price > 0)) return { error: `${detail}，交易价格必须大于 0` };
        return { mode, price, raw, detail };
    }

    // Local time matches what the CMS date picker would submit for the same dates.
    function dealPeriod(now) {
        const today = new Date(now == null ? Date.now() : now);
        const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 0, 0, 0, 0);
        const to = new Date(2099, 11, 31, 23, 59, 59, 0);
        return { validFrom: Math.floor(from.getTime() / 1000), validTo: Math.floor(to.getTime() / 1000) };
    }

    function buildDealPayload(placementId, price, now) {
        const period = dealPeriod(now);
        const label = formatPrice(price);
        return {
            supply_placement_id: placementId,
            deal: label,
            name: label,
            price,
            currency: CURRENCY,
            valid_from: String(period.validFrom),
            valid_to: String(period.validTo),
            valid_hour: ALL_HOURS
        };
    }

    function pageOf(body) {
        const list = [body && body.result && body.result.list, body && body.result, body && body.data && body.data.list, body && body.data]
            .find(Array.isArray);
        const rawCount = [body && body.count, body && body.result && body.result.count, body && body.data && body.data.count]
            .find((value) => value != null && value !== '' && Number.isFinite(Number(value)));
        return { list, count: rawCount === undefined ? NaN : Number(rawCount) };
    }

    async function listAll(request, service, path, params, label, onPage) {
        const output = [];
        const seen = new Set();
        for (let page = 1; page <= MAX_PAGES; page += 1) {
            const { list, count } = pageOf(await request(service, path, { params: { ...params, page, size: PAGE_SIZE } }));
            if (!Array.isArray(list) || list.some((item) => !item || isBlank(item.id))) {
                throw new Error(`${label}列表格式异常`);
            }
            if (!Number.isNaN(count) && (!Number.isInteger(count) || count < 0)) {
                throw new Error(`${label}列表总数异常`);
            }
            list.forEach((item) => {
                if (seen.has(String(item.id))) throw new Error(`${label}列表存在重复分页`);
                seen.add(String(item.id));
            });
            output.push(...list);
            if (onPage) onPage(output.length);
            if (!list.length) {
                if (output.length < count) throw new Error(`${label}列表未读取完整`);
                return output;
            }
            if (Number.isNaN(count) ? list.length < PAGE_SIZE : output.length >= count) return output;
        }
        throw new Error(`${label}列表超过读取上限`);
    }

    async function readDeals(request, placementId) {
        const { list, count } = pageOf(await request('dsp', PATHS.deals, {
            params: { supply_placement_id: placementId, page: 1, size: 999, keyword: '' }
        }));
        if (!Array.isArray(list) || list.some((item) => !item)) throw new Error('优选交易列表格式异常');
        if (list.some((item) => !isBlank(item.supply_placement_id) && String(item.supply_placement_id) !== String(placementId))) {
            throw new Error('优选交易列表包含其他广告位的记录');
        }
        // A count without rows still means deals exist; never treat that as "not configured".
        if (!list.length && count > 0) throw new Error('优选交易列表与总数不一致');
        return list;
    }

    async function mapLimit(items, limit, worker) {
        let index = 0;
        let failure = null;
        await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (index < items.length && !failure) {
                const item = items[index];
                index += 1;
                try {
                    await worker(item);
                } catch (error) {
                    failure = failure || error;
                }
            }
        }));
        if (failure) throw failure;
    }

    async function readApps(request, supplyId) {
        const { list } = pageOf(await request('dsp', PATHS.apps, { params: { supply_id: supplyId } }));
        if (!Array.isArray(list) || list.some((item) => !item || isBlank(item.id))) throw new Error('应用列表格式异常');
        return list;
    }

    async function loadCandidates(options) {
        const { request, supplyId } = options;
        const canContinue = options.canContinue || (() => true);
        const onProgress = options.onProgress || (() => {});
        const guard = () => {
            if (!canContinue()) throw new Error('读取已取消。');
        };
        // No app filter reads every app of the supply, like the page's own empty "应用" filter.
        const appIds = [...new Set((options.appIds || []).map((id) => cleanText(id)).filter(Boolean))];
        if (isBlank(supplyId)) throw new Error('缺少流量 ID，请从流量管理进入该页面。');

        onProgress({ stage: 'supply' });
        const supply = (await request('dsp', PATHS.supply, { params: { id: supplyId } })).result;
        if (!supply || String(supply.id) !== String(supplyId)) throw new Error('流量详情与当前页面不一致。');
        if (isBlank(supply.publisher_id)) throw new Error('当前流量没有关联 SSP 媒体，无法读取 SSP 价格。');
        guard();

        onProgress({ stage: 'placements', loaded: 0 });
        const placements = await listAll(request, 'dsp', PATHS.placements,
            { supply_id: supplyId, supply_app_id: appIds.join(','), keyword: '' }, 'DSP 广告位',
            (loaded) => onProgress({ stage: 'placements', loaded }));
        placements.forEach((item) => {
            if ((!isBlank(item.supply_id) && String(item.supply_id) !== String(supplyId))
                || (appIds.length && !isBlank(item.supply_app_id) && !appIds.includes(String(item.supply_app_id)))) {
                throw new Error('DSP 广告位列表包含其他流量或筛选范围以外应用的记录，已停止。');
            }
        });
        const rows = placements.map((item) => ({
            id: item.id,
            placementId: cleanText(item.placement_id),
            name: cleanText(item.name),
            appName: cleanText(item.supply_app_name),
            bundleId: cleanText(item.supply_app_bundle_id),
            type: cleanText(item.type),
            state: '',
            reason: '',
            priceText: ''
        }));
        let existing = 0;
        let checked = 0;
        // One request per placement makes this the slow step, so it reports every placement.
        onProgress({ stage: 'deals', done: 0, total: rows.length });
        await mapLimit(rows, CONCURRENCY, async (row) => {
            guard();
            try {
                if ((await readDeals(request, row.id)).length) {
                    row.state = 'configured';
                    existing += 1;
                }
            } catch (error) {
                if (error && error.auth) throw error;
                row.state = 'error';
                row.reason = `读取优选交易失败：${error.message}`;
            }
            checked += 1;
            onProgress({ stage: 'deals', done: checked, total: rows.length });
        });
        guard();

        const pending = rows.filter((row) => !row.state);
        if (pending.length) {
            onProgress({ stage: 'ssp', loaded: 0 });
            const sspPlacements = await listAll(request, 'ssp', PATHS.sspPlacements,
                { publisher_id: supply.publisher_id, keyword: '' }, 'SSP 广告位',
                (loaded) => onProgress({ stage: 'ssp', loaded }));
            const byPlacementId = new Map();
            sspPlacements.forEach((item) => {
                if (!isBlank(item.publisher_id) && String(item.publisher_id) !== String(supply.publisher_id)) {
                    throw new Error('SSP 广告位列表包含其他媒体的记录，已停止。');
                }
                const key = cleanText(item.placement_id);
                if (key) byPlacementId.set(key, (byPlacementId.get(key) || []).concat(item));
            });
            pending.forEach((row) => {
                const matches = byPlacementId.get(row.placementId) || [];
                const priced = matches.length === 1 ? sspPrice(matches[0]) : {
                    error: isBlank(row.placementId) ? 'DSP 广告位标识为空'
                        : matches.length ? `SSP 媒体下有 ${matches.length} 个相同标识的位置` : 'SSP 媒体下找不到相同标识的位置'
                };
                if (priced.error) {
                    // Still listed: the user may type a price for it.
                    row.state = 'blocked';
                    row.sspNote = priced.error;
                    row.reason = priced.error;
                    return;
                }
                row.state = 'ready';
                row.mode = priced.mode;
                row.price = priced.price;
                row.autoPrice = priced.price;
                row.priceText = formatPrice(priced.price);
                row.sspDetail = priced.detail;
                row.sspNote = priced.raw !== priced.price ? `中间值 ${formatPrice(priced.raw)} 按两位小数取整` : '';
                row.reason = row.sspNote;
            });
        }
        guard();
        return {
            supply: { id: supply.id, name: cleanText(supply.name), publisherId: supply.publisher_id },
            total: rows.length,
            existing,
            rows: rows.filter((row) => row.state !== 'configured')
        };
    }

    async function applyDeals(options) {
        const { request, rows } = options;
        const canContinue = options.canContinue || (() => true);
        const onUpdate = options.onUpdate || (() => {});
        const now = options.now == null ? Date.now() : options.now;
        let halted = '';
        for (const row of rows) {
            if (!halted && !canContinue()) halted = '页面已切换或功能已关闭';
            if (halted) {
                row.state = 'unrun';
                row.reason = `${halted}，未执行`;
                onUpdate(row);
                continue;
            }
            row.state = 'running';
            row.reason = '';
            onUpdate(row);
            let stage = 'check';
            try {
                if (!(Number.isFinite(row.price) && row.price > 0 && row.price <= MAX_PRICE)) throw new Error('交易价格无效');
                if ((await readDeals(request, row.id)).length) {
                    row.state = 'skipped';
                    row.reason = '该广告位已有优选交易，未重复创建';
                    onUpdate(row);
                    continue;
                }
                const payload = buildDealPayload(row.id, row.price, now);
                stage = 'add';
                await request('dsp', PATHS.addDeal, { data: payload });
                stage = 'verify';
                const created = (await readDeals(request, row.id)).filter((deal) => cleanText(deal.deal) === payload.deal);
                if (created.length !== 1) throw new Error(`回读到 ${created.length} 条相同标识的交易`);
                const deal = created[0];
                const mismatched = [
                    ['名称', cleanText(deal.name) === payload.name],
                    ['价格', Number(deal.price) === payload.price],
                    ['币种', cleanText(deal.currency) === payload.currency],
                    ['开始时间', Number(deal.valid_from) === Number(payload.valid_from)],
                    ['结束时间', Number(deal.valid_to) === Number(payload.valid_to)]
                ].filter(([, same]) => !same).map(([label]) => label);
                if (mismatched.length) throw new Error(`回读的${mismatched.join('、')}与提交值不一致`);
                row.state = 'success';
                row.dealId = deal.id;
                row.reason = !isBlank(deal.status) && deal.status !== 'active' ? '已创建，但当前状态不是开启，请手动开启' : '';
            } catch (error) {
                row.state = stage === 'verify' ? 'partial' : 'failed';
                row.reason = `${{ check: '写入前复查失败', add: '创建失败', verify: '已提交创建，但无法确认结果' }[stage]}：${error.message}`;
                if (error && error.auth) halted = '登录态或 CMS 版本失效';
            }
            onUpdate(row);
        }
        return rows;
    }

    function createRequest(win, getVersion, hosts) {
        return async function request(service, path, options) {
            const opts = options || {};
            const url = new URL(hosts[service] + path);
            Object.keys(opts.params || {}).forEach((key) => {
                const value = opts.params[key];
                if (value !== undefined && value !== null) url.searchParams.set(key, value);
            });
            const version = getVersion();
            if (!version) throw new Error('未找到 CMS 版本，请刷新页面。');
            const headers = { accept: 'application/json, text/plain, */*', 'x-token': version };
            if (opts.data !== undefined) headers['content-type'] = 'application/json;charset=UTF-8';
            const response = await win.fetch(url.toString(), {
                method: opts.data === undefined ? 'GET' : 'POST',
                credentials: 'include',
                headers,
                body: opts.data === undefined ? undefined : JSON.stringify(opts.data)
            });
            const label = service === 'ssp' ? 'SSP 接口' : 'DSP 接口';
            let body = null;
            if (response.ok !== false) {
                try {
                    body = await response.json();
                } catch (error) {
                    throw new Error(`${label} ${path} 返回的不是合法 JSON（HTTP ${response.status}）`);
                }
            }
            if (response.status === 401 || (body && body.code === 401)) {
                const error = new Error(`${label}提示登录态或 CMS 版本号失效（401），请刷新或重新登录后重试。`);
                error.auth = true;
                throw error;
            }
            if (response.ok === false) throw new Error(`${label} ${path} 请求失败（HTTP ${response.status}）`);
            const code = body && body.code;
            if (code !== 200 && code !== 0) {
                throw new Error(`${label} ${path} 失败：${(body && (body.msg || body.message)) || `code=${code}`}`);
            }
            return body;
        };
    }

    function boot(win, runtime) {
        const API_HOSTS = {
            dsp: 'https://cms-dsp-api.apicmob.com/api',
            ssp: 'https://cms-ssp-api.apicmob.com/api'
        };
        const BTN_ID = 'apicmob-dsp-deal-batch-btn';
        const MODAL_ID = 'apicmob-dsp-deal-batch-modal';
        const STYLE_ID = 'apicmob-dsp-deal-batch-style';
        const doc = win.document;
        const enabled = runtime && runtime.isEnabled ? runtime.isEnabled : () => true;
        let button = null;
        let dialog = null;

        const esc = (value) => cleanText(value).replace(/[&<>"']/g, (char) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
        ));

        function getVersion() {
            if (runtime && runtime.getCmsVersion) return runtime.getCmsVersion();
            const hit = doc.cookie.split('; ').find((item) => item.startsWith('appic_cms_main_version='));
            return hit ? decodeURIComponent(hit.slice('appic_cms_main_version='.length)) : '';
        }

        const request = createRequest(win, getVersion, API_HOSTS);

        function isTargetPage() {
            return ROUTE.test(win.location.hash);
        }

        function supplyId() {
            const index = win.location.hash.indexOf('?');
            return index < 0 ? '' : cleanText(new URLSearchParams(win.location.hash.slice(index + 1)).get('id'));
        }

        function formatTime(seconds) {
            const date = new Date(seconds * 1000);
            const pad = (value) => String(value).padStart(2, '0');
            return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
                + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
        }

        function periodText(now) {
            const period = dealPeriod(now);
            return `${formatTime(period.validFrom)} ~ ${formatTime(period.validTo)}`;
        }

        function injectStyle() {
            if (doc.getElementById(STYLE_ID)) return;
            const style = doc.createElement('style');
            style.id = STYLE_ID;
            style.textContent = `
                .adb-mask { position: fixed; inset: 0; z-index: 2147483646; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, .45); }
                .adb-modal { width: min(1180px, calc(100vw - 40px)); max-height: calc(100vh - 50px); display: flex; flex-direction: column; overflow: hidden; background: #fff; color: #303133; border-radius: 6px; box-shadow: 0 10px 36px rgba(0, 0, 0, .25); font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
                .adb-modal:focus, .adb-prompt:focus { outline: 0; }
                .adb-modal *, .adb-prompt, .adb-prompt * { box-sizing: border-box; }
                .adb-mask .el-button:focus-visible, .adb-close:focus-visible, .adb-link:focus-visible, .adb-filter summary:focus-visible { outline: 2px solid #1677ff; outline-offset: 2px; }
                .adb-head, .adb-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; border-bottom: 1px solid #ebeef5; }
                .adb-head { font-size: 15px; font-weight: 600; }
                .adb-foot { flex-wrap: wrap; border-top: 1px solid #ebeef5; border-bottom: 0; }
                .adb-foot-info { color: #606266; font-variant-numeric: tabular-nums; }
                .adb-foot-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-left: auto; }
                .adb-mask .adb-foot-actions .el-button, .adb-mask .adb-prompt-foot .el-button { margin: 0; }
                .adb-close { border: 0; background: transparent; color: #6b7280; cursor: pointer; font-size: 22px; line-height: 1; }
                .adb-close:hover { color: #1677ff; }
                .adb-close:disabled { color: #c0c4cc; cursor: not-allowed; }
                .adb-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding: 0 20px 16px; overflow: auto; }
                .adb-top { flex: none; padding-top: 14px; }
                .adb-meta { display: flex; flex-wrap: wrap; gap: 4px 24px; color: #606266; }
                .adb-meta strong { color: #303133; font-weight: 600; }
                .adb-filter { margin-top: 12px; }
                .adb-filter summary { color: #606266; font-weight: 600; cursor: pointer; }
                .adb-filter summary .adb-sub { margin-left: 10px; font-weight: 400; }
                .adb-filter-actions { margin: 8px 0; }
                .adb-link { border: 0; padding: 0; background: none; color: #0958d9; cursor: pointer; font: inherit; }
                .adb-link:disabled { color: #c0c4cc; cursor: not-allowed; }
                .adb-apps { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 6px 16px; max-height: 148px; padding: 10px 12px; overflow: auto; border: 1px solid #ebeef5; border-radius: 4px; }
                .adb-check { display: flex; align-items: flex-start; gap: 8px; margin: 0; cursor: pointer; overflow-wrap: anywhere; }
                .adb-check input { flex: none; margin: 3px 0 0; accent-color: #1677ff; }
                .adb-sub { color: #6b7280; font-size: 12px; overflow-wrap: anywhere; }
                /* Progress and results stay in view while the table below scrolls. */
                .adb-status { flex: none; position: sticky; top: 0; z-index: 3; padding-bottom: 12px; background: #fff; }
                .adb-progress, .adb-message { margin-top: 12px; }
                .adb-progress { padding: 10px 12px; border: 1px solid #cfe2ff; border-radius: 4px; background: #f3f8ff; }
                .adb-progress[hidden] { display: none; }
                .adb-progress-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
                .adb-progress-label { color: #303133; font-weight: 600; }
                .adb-progress-detail { color: #606266; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
                .adb-bar { height: 8px; overflow: hidden; border-radius: 4px; background: #dbe6f5; }
                .adb-bar-fill { display: block; width: 0; height: 100%; border-radius: 4px; background: #1677ff; transition: width .12s linear; }
                .adb-bar[data-indeterminate="true"] .adb-bar-fill { width: 35%; transition: none; animation: adb-bar-slide 1.3s ease-in-out infinite; }
                @keyframes adb-bar-slide { from { transform: translateX(-100%); } to { transform: translateX(286%); } }
                .adb-message { padding: 9px 12px; border: 1px solid #e4e7ed; border-radius: 4px; background: #f5f7fa; color: #606266; white-space: pre-wrap; overflow-wrap: anywhere; }
                .adb-message[data-tone="error"] { border-color: #f5c2c0; background: #fef0f0; color: #b42318; }
                .adb-message[data-tone="success"] { border-color: #bfe5d0; background: #f0f9f4; color: #1b7a4b; }
                .adb-message:empty { display: none; }
                .adb-table-area { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
                .adb-table-wrap { flex: 1 1 auto; min-height: 0; overflow: auto; border: 1px solid #ebeef5; border-radius: 4px; }
                .adb-table-wrap[data-tall="true"] { min-height: 220px; }
                .adb-empty { padding: 40px 16px; border: 1px dashed #dcdfe6; border-radius: 4px; color: #6b7280; text-align: center; }
                .adb-table { width: 100%; min-width: 1040px; border-collapse: collapse; table-layout: fixed; }
                .adb-table th, .adb-table td { padding: 8px 10px; border-bottom: 1px solid #ebeef5; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
                .adb-table th { position: sticky; top: 0; z-index: 1; border-bottom: 0; box-shadow: inset 0 -1px 0 #e4e7ed; background: #f5f7fa; color: #606266; }
                .adb-table tbody tr { scroll-margin-top: 40px; }
                .adb-table tbody tr:last-child td { border-bottom: 0; }
                .adb-table tbody tr[data-state="running"] td { background: #eef5ff; }
                .adb-col-check { width: 44px; }
                .adb-col-type { width: 110px; }
                .adb-col-ssp { width: 150px; }
                .adb-col-price { width: 150px; }
                .adb-col-state { width: 250px; }
                .adb-price { width: 100%; height: 28px; padding: 0 8px; border: 1px solid #dcdfe6; border-radius: 4px; background: #fff; color: #303133; font: inherit; }
                .adb-price:focus { outline: 0; border-color: #1677ff; box-shadow: 0 0 0 2px rgba(22, 119, 255, .2); }
                .adb-price:disabled { background: #f5f7fa; color: #6b7280; cursor: not-allowed; }
                .adb-price[aria-invalid="true"] { border-color: #d92d20; }
                .adb-state { font-weight: 600; }
                .adb-state-ready, .adb-state-running { color: #0958d9; }
                .adb-state-success { color: #1b7a4b; }
                .adb-state-skipped, .adb-state-unrun, .adb-state-waiting { color: #6b7280; }
                .adb-state-blocked, .adb-state-error, .adb-state-failed, .adb-state-partial { color: #b42318; }
                .adb-prompt-layer { position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(0, 0, 0, .35); }
                .adb-prompt { width: min(460px, 100%); max-height: calc(100vh - 40px); overflow: auto; padding: 20px 22px 18px; border-radius: 6px; background: #fff; color: #303133; box-shadow: 0 12px 40px rgba(0, 0, 0, .3); font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
                .adb-prompt-title { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 14px; font-size: 16px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
                .adb-prompt-icon { flex: none; width: 22px; height: 22px; margin-top: 1px; border-radius: 50%; background: #1677ff; color: #fff; font-size: 14px; font-weight: 700; line-height: 22px; text-align: center; }
                .adb-prompt-icon[data-tone="success"] { background: #25a46f; }
                .adb-prompt-icon[data-tone="warning"] { background: #d48806; }
                .adb-prompt-list { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 16px; margin: 0; }
                .adb-prompt-list dt { color: #6b7280; }
                .adb-prompt-list dd { margin: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
                .adb-prompt-note { margin: 14px 0 0; color: #606266; font-size: 13px; }
                .adb-prompt-foot { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
                @media (prefers-reduced-motion: reduce) {
                    .adb-bar-fill { transition: none; }
                    .adb-bar[data-indeterminate="true"] .adb-bar-fill { width: 100%; opacity: .45; animation: none; }
                }
            `;
            (doc.head || doc.documentElement).appendChild(style);
        }

        function elementButton(text, typeClass, onClick) {
            const node = doc.createElement('button');
            node.type = 'button';
            node.className = `el-button el-button--small ${typeClass}`;
            node.innerHTML = `<span>${esc(text)}</span>`;
            node.addEventListener('click', onClick);
            return node;
        }

        function closeDialog() {
            if (!dialog || dialog.running) return;
            const closing = dialog;
            closing.closed = true;
            if (closing.prompt) closing.prompt.finish(false);
            closing.mask.remove();
            dialog = null;
            if (button && button.isConnected) button.focus({ preventScroll: true });
        }

        function openDialog() {
            if (dialog) return;
            injectStyle();
            const state = {
                supplyId: supplyId(), closed: false, running: false, loading: false, finished: false,
                apps: [], appsError: '', selected: new Set(), result: null, load: 0, prompt: null, nodes: new Map()
            };
            const mask = doc.createElement('div');
            mask.id = MODAL_ID;
            mask.className = 'adb-mask';
            mask.innerHTML = `
                <div class="adb-modal" role="dialog" aria-modal="true" aria-labelledby="adb-title" tabindex="-1">
                    <div class="adb-head"><span id="adb-title">批量设置优选交易</span><button type="button" class="adb-close" aria-label="关闭">×</button></div>
                    <div class="adb-body">
                        <div class="adb-top">
                            <div class="adb-meta" data-role="meta"></div>
                            <details class="adb-filter">
                                <summary>按应用筛选（可选）<span class="adb-sub" data-role="app-count"></span></summary>
                                <div class="adb-filter-actions"><button type="button" class="adb-link" data-role="clear">清空筛选</button></div>
                                <div class="adb-apps" data-role="apps"></div>
                            </details>
                        </div>
                        <div class="adb-status">
                            <div class="adb-progress" data-role="progress" hidden>
                                <div class="adb-progress-row">
                                    <span class="adb-progress-label" role="status" aria-live="polite" data-role="progress-label"></span>
                                    <span class="adb-progress-detail" data-role="progress-detail"></span>
                                </div>
                                <div class="adb-bar" role="progressbar" aria-label="处理进度" aria-valuemin="0" aria-valuemax="100" data-role="bar"><span class="adb-bar-fill" data-role="bar-fill"></span></div>
                            </div>
                            <div class="adb-message" role="status" aria-live="polite" data-role="message"></div>
                        </div>
                        <div class="adb-table-area" data-role="table"></div>
                    </div>
                    <div class="adb-foot"><span class="adb-foot-info" data-role="foot-info"></span><span class="adb-foot-actions" data-role="foot"></span></div>
                </div>`;
            const panel = mask.firstElementChild;
            const find = (role) => mask.querySelector(`[data-role="${role}"]`);
            const loadButton = elementButton('读取未设置位置', 'el-button--default', () => { load(); });
            const runButton = elementButton('开始设置', 'el-button--primary', () => { run(); });
            const closeButton = elementButton('关闭', 'el-button--default', closeDialog);
            find('foot').append(loadButton, runButton, closeButton);
            mask.querySelector('.adb-close').addEventListener('click', closeDialog);
            state.mask = mask;
            dialog = state;

            const alive = () => !state.closed && enabled() && isTargetPage() && supplyId() === state.supplyId;
            const readyRows = () => (state.result ? state.result.rows.filter((row) => row.state === 'ready') : []);
            const checkedRows = () => readyRows().filter((row) => row.checked);
            const scopeText = (count) => (count ? `所选 ${count} 个应用` : '全部应用');
            const listHtml = (items) => `<dl class="adb-prompt-list">${items.filter(Boolean)
                .map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`;

            function setMessage(text, tone) {
                find('message').textContent = text || '';
                find('message').dataset.tone = tone || 'info';
            }

            // A missing value shows a bar that moves without claiming how far along the work is.
            function setProgress(info) {
                const box = find('progress');
                box.hidden = !info;
                if (!info) return;
                const label = find('progress-label');
                const bar = find('bar');
                // The label is announced to screen readers, so it is only rewritten when the step changes.
                if (label.textContent !== info.label) label.textContent = info.label;
                find('progress-detail').textContent = info.detail || '';
                if (info.detail) bar.setAttribute('aria-valuetext', info.detail);
                else bar.removeAttribute('aria-valuetext');
                if (info.value == null) {
                    bar.dataset.indeterminate = 'true';
                    bar.removeAttribute('aria-valuenow');
                    find('bar-fill').style.width = '';
                    return;
                }
                const percent = Math.round(Math.min(1, Math.max(0, info.value)) * 100);
                bar.dataset.indeterminate = 'false';
                bar.setAttribute('aria-valuenow', String(percent));
                find('bar-fill').style.width = `${percent}%`;
            }

            const LOAD_STEPS = {
                supply: () => ({ label: '步骤 1/3：读取广告位…' }),
                placements: ({ loaded }) => ({ label: '步骤 1/3：读取广告位…', detail: loaded ? `已读取 ${loaded} 个` : '' }),
                deals: ({ done, total }) => ({ label: '步骤 2/3：检查已有优选交易…', detail: `${done} / ${total}`, value: total ? done / total : 1 }),
                ssp: ({ loaded }) => ({ label: '步骤 3/3：读取 SSP 价格…', detail: loaded ? `已读取 ${loaded} 个位置` : '' })
            };

            // In-page replacement for confirm() and alert(): true when confirmed, false when cancelled or dismissed.
            function ask(options) {
                return new Promise((resolve) => {
                    const previous = doc.activeElement;
                    const layer = doc.createElement('div');
                    layer.className = 'adb-prompt-layer';
                    layer.innerHTML = `
                        <div class="adb-prompt" role="alertdialog" aria-modal="true" aria-labelledby="adb-prompt-title" aria-describedby="adb-prompt-body" tabindex="-1">
                            <div class="adb-prompt-title" id="adb-prompt-title"><span class="adb-prompt-icon" data-tone="${options.tone}" aria-hidden="true">${{ success: '✓', warning: '!' }[options.tone] || '?'}</span><span>${esc(options.title)}</span></div>
                            <div id="adb-prompt-body">${options.body}</div>
                            <div class="adb-prompt-foot"></div>
                        </div>`;
                    const entry = { box: layer.firstElementChild };
                    entry.finish = (value) => {
                        if (state.prompt !== entry) return;
                        state.prompt = null;
                        layer.remove();
                        panel.inert = false;
                        if (previous && previous.isConnected && !previous.disabled && mask.contains(previous)) previous.focus({ preventScroll: true });
                        else panel.focus({ preventScroll: true });
                        resolve(value);
                    };
                    const foot = entry.box.querySelector('.adb-prompt-foot');
                    if (options.cancelText) foot.appendChild(elementButton(options.cancelText, 'el-button--default', () => entry.finish(false)));
                    const confirm = elementButton(options.confirmText, 'el-button--primary', () => entry.finish(true));
                    foot.appendChild(confirm);
                    state.prompt = entry;
                    // The dialog underneath must not take clicks or keys while the question is open.
                    panel.inert = true;
                    mask.appendChild(layer);
                    confirm.focus({ preventScroll: true });
                });
            }

            function trapFocus(container, event) {
                const items = Array.from(container.querySelectorAll('button, input, summary'))
                    .filter((node) => !node.disabled && node.getClientRects().length);
                const active = doc.activeElement;
                if (!items.length) {
                    event.preventDefault();
                    container.focus({ preventScroll: true });
                } else if (event.shiftKey ? (active === items[0] || active === container || !container.contains(active))
                    : (active === items[items.length - 1] || !container.contains(active))) {
                    event.preventDefault();
                    items[event.shiftKey ? items.length - 1 : 0].focus();
                }
            }

            function renderMeta() {
                const supply = state.result && state.result.supply;
                find('meta').innerHTML = `<span>流量：<strong>${esc((supply && supply.name) || state.supplyId)}</strong></span>`
                    + `<span>币种：<strong>${CURRENCY}</strong></span><span>期限：<strong>${esc(periodText())}</strong></span>`
                    + '<span>时段：<strong>全时段</strong></span><span>标识与名称：<strong>同交易价格</strong></span>';
            }

            function renderApps() {
                find('apps').innerHTML = state.apps.length ? state.apps.map((app) => `
                    <label class="adb-check"><input type="checkbox" data-app="${esc(app.id)}"${state.selected.has(String(app.id)) ? ' checked' : ''}>
                        <span>${esc(app.name || app.id)}${app.bundle_id ? `<br><span class="adb-sub">${esc(app.bundle_id)}</span>` : ''}</span></label>`).join('')
                    : `<span class="adb-sub">${state.appsError ? `应用列表读取失败：${esc(state.appsError)}，仍按全部应用读取。` : '暂无应用'}</span>`;
            }

            const checkCell = (row) => (row.state === 'ready'
                ? `<input type="checkbox" data-row="${esc(row.id)}" aria-label="选择 ${esc(row.name)}"${row.checked ? ' checked' : ''}>` : '');
            // While a batch runs, the rows it has not reached yet are shown as queued.
            const stateCell = (row) => (state.running && row.state === 'ready' && row.checked
                ? '<span class="adb-state adb-state-waiting">等待中</span>'
                : `<span class="adb-state adb-state-${row.state}">${STATE_LABELS[row.state] || ''}</span>`)
                + (row.reason ? `<div class="adb-sub">${esc(row.reason)}</div>` : '');
            // Only rows that have not been submitted keep an input; afterwards the price is a record.
            const priceCell = (row) => (row.state === 'ready' || row.state === 'blocked'
                ? `<input type="text" inputmode="decimal" autocomplete="off" class="adb-price" data-price="${esc(row.id)}" value="${esc(row.priceText)}"`
                    + ` placeholder="填写价格" aria-label="${esc(row.name)} 的交易价格"${row.priceError ? ' aria-invalid="true"' : ''}>`
                : `${row.price == null ? '-' : esc(formatPrice(row.price))}${row.manual ? '<div class="adb-sub">手动价格</div>' : ''}`);

            function renderTable() {
                const result = state.result;
                const area = find('table');
                state.nodes = new Map();
                if (!result || !result.rows.length) {
                    const text = state.loading ? '读取完成后，在这里列出未设置优选交易的广告位。'
                        : !result ? '点击“读取未设置位置”，列出未设置优选交易的广告位。'
                            : result.total ? `所选范围内的 ${result.total} 个广告位都已设置优选交易，无需处理。` : '所选范围内没有广告位。';
                    area.innerHTML = `<div class="adb-empty">${esc(text)}</div>`;
                    return;
                }
                const selectable = readyRows();
                const body = result.rows.map((row) => `
                    <tr data-state="${row.state}">
                        <td data-cell="check">${checkCell(row)}</td>
                        <td>${esc(row.appName)}${row.bundleId ? `<div class="adb-sub">${esc(row.bundleId)}</div>` : ''}</td>
                        <td>${esc(row.name)}</td>
                        <td>${esc(row.placementId)}</td>
                        <td>${esc(row.type)}</td>
                        <td>${row.sspDetail ? esc(row.sspDetail) : '-'}</td>
                        <td data-cell="price">${priceCell(row)}</td>
                        <td data-cell="state">${stateCell(row)}</td>
                    </tr>`).join('');
                // A long list scrolls inside the dialog under a fixed header instead of pushing the buttons away.
                area.innerHTML = `
                    <div class="adb-table-wrap" data-tall="${result.rows.length > 4}"><table class="adb-table">
                        <thead><tr>
                            <th class="adb-col-check"><input type="checkbox" data-role="check-all" aria-label="全选可设置的位置"${selectable.length && selectable.every((row) => row.checked) ? ' checked' : ''}${selectable.length ? '' : ' disabled'}></th>
                            <th>应用</th><th>广告位名称</th><th>广告位标识</th><th class="adb-col-type">类型</th>
                            <th class="adb-col-ssp">SSP 结算</th><th class="adb-col-price">交易价格（可修改）</th><th class="adb-col-state">状态</th>
                        </tr></thead><tbody>${body}</tbody></table></div>`;
                Array.from(area.querySelectorAll('tbody tr')).forEach((node, index) => state.nodes.set(result.rows[index], node));
            }

            // Rewrites one row while a batch runs, so the list keeps its scroll position.
            function updateRow(row) {
                const node = state.nodes.get(row);
                if (!node) return;
                node.dataset.state = row.state;
                node.querySelector('[data-cell="check"]').innerHTML = checkCell(row);
                node.querySelector('[data-cell="price"]').innerHTML = priceCell(row);
                node.querySelector('[data-cell="state"]').innerHTML = stateCell(row);
                if (row.state === 'running' && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
            }

            function syncCheckAll() {
                const all = find('check-all');
                const selectable = readyRows();
                if (all) all.checked = selectable.length > 0 && selectable.every((row) => row.checked);
            }

            function sync() {
                const locked = state.running || state.loading;
                const ready = readyRows();
                const count = ready.filter((row) => row.checked).length;
                find('app-count').textContent = state.selected.size ? `已选 ${state.selected.size} / ${state.apps.length} 个应用` : '全部应用';
                // The filter stays editable during a read, so a long read of every app can be narrowed.
                mask.querySelectorAll('[data-app]').forEach((node) => { node.disabled = state.running; });
                find('clear').disabled = state.running || !state.selected.size;
                mask.querySelectorAll('[data-row], [data-price], [data-role="check-all"]').forEach((node) => {
                    node.disabled = locked || state.finished || (node.dataset.role === 'check-all' && !ready.length);
                });
                // Element UI draws a disabled button from this class, not from the attribute.
                const lock = (node, value) => {
                    node.disabled = value;
                    node.classList.toggle('is-disabled', value);
                };
                lock(loadButton, locked);
                loadButton.firstChild.textContent = state.loading ? '读取中…' : state.result ? '重新读取' : '读取未设置位置';
                lock(runButton, locked || state.finished || !count);
                runButton.firstChild.textContent = state.running ? '设置中…' : `开始设置（${count}）`;
                lock(closeButton, state.running);
                mask.querySelector('.adb-close').disabled = state.running;
                find('foot-info').textContent = ready.length && !locked && !state.finished ? `已选 ${count} / ${ready.length} 个可设置的位置` : '';
                // A control that was just disabled cannot keep the keyboard focus, and the page behind must not get it.
                const active = doc.activeElement;
                if (!state.prompt && (!mask.contains(active) || active.disabled)) panel.focus({ preventScroll: true });
            }

            function render() {
                renderMeta();
                renderApps();
                renderTable();
                sync();
            }

            // A different filter makes the listed placements stale and abandons a read still in flight.
            function resetResult() {
                state.load += 1;
                state.loading = false;
                state.result = null;
                state.finished = false;
                setProgress(null);
                setMessage(`应用筛选已更改，点击“读取未设置位置”读取${scopeText(state.selected.size)}。`, 'info');
                renderTable();
                sync();
            }

            async function load() {
                if (state.loading || state.running || state.prompt) return;
                const ticket = state.load += 1;
                const current = () => !state.closed && ticket === state.load;
                const appIds = [...state.selected];
                state.loading = true;
                state.result = null;
                state.finished = false;
                setMessage('', 'info');
                setProgress(LOAD_STEPS.supply());
                renderTable();
                sync();
                try {
                    const result = await loadCandidates({ request, supplyId: state.supplyId, appIds,
                        canContinue: () => alive() && current(),
                        onProgress: (info) => { if (current()) setProgress(LOAD_STEPS[info.stage](info)); } });
                    if (!current()) return;
                    result.rows.forEach((row) => { row.checked = row.state === 'ready'; });
                    state.result = result;
                    const count = (name) => result.rows.filter((row) => row.state === name).length;
                    const parts = [[result.existing, '已有优选交易（已排除）'], [count('ready'), '按 SSP 取价'],
                        [count('blocked'), '需填写价格'], [count('error'), '读取失败']]
                        .filter(([number]) => number > 0).map(([number, label]) => `${number} 个${label}`);
                    setMessage(`${scopeText(appIds.length)}共 ${result.total} 个广告位${parts.length ? `：${parts.join('，')}` : ''}。`, 'info');
                } catch (error) {
                    if (current()) setMessage(error.message, 'error');
                } finally {
                    // An abandoned read must not release the lock of the read that replaced it.
                    if (current()) {
                        state.loading = false;
                        setProgress(null);
                        render();
                    }
                }
            }

            async function run() {
                const rows = checkedRows();
                if (state.running || state.loading || state.finished || state.prompt || !rows.length) return;
                const now = Date.now();
                const low = rows.reduce((value, row) => Math.min(value, row.price), Infinity);
                const high = rows.reduce((value, row) => Math.max(value, row.price), 0);
                const manual = rows.filter((row) => row.manual).length;
                // The price range makes a slipped decimal point visible before anything is written.
                const confirmed = await ask({
                    tone: 'question',
                    title: `为 ${rows.length} 个广告位创建优选交易？`,
                    body: listHtml([
                        ['交易价格', `${low === high ? formatPrice(low) : `${formatPrice(low)} ~ ${formatPrice(high)}`} ${CURRENCY}`],
                        manual ? ['手动价格', `${manual} 个`] : null,
                        ['标识与名称', '同交易价格'],
                        ['期限', periodText(now)],
                        ['时段', '全时段']
                    ]) + '<p class="adb-prompt-note">创建后不会自动撤销，如需调整请到对应广告位的优选交易中修改。</p>',
                    confirmText: '开始设置',
                    cancelText: '取消'
                });
                if (!confirmed || state.closed || state.running || state.loading || state.finished) return;
                state.running = true;
                let done = 0;
                let troubled = 0;
                const report = () => setProgress({ label: '正在创建优选交易…', value: done / rows.length,
                    detail: `${done} / ${rows.length}${troubled ? `，${troubled} 个未成功` : ''}` });
                setMessage('', 'info');
                report();
                renderTable();
                sync();
                try {
                    await applyDeals({ request, rows, now, canContinue: alive, onUpdate: (row) => {
                        if (row.state !== 'running') {
                            done += 1;
                            if (['failed', 'partial', 'unrun'].includes(row.state)) troubled += 1;
                        }
                        updateRow(row);
                        report();
                    } });
                } catch (error) {
                    win.console.error('[批量优选交易]', error);
                }
                state.running = false;
                state.finished = true;
                const tally = [['已设置', 'success'], ['已存在，跳过', 'skipped'], ['设置失败', 'failed'], ['需核对', 'partial'], ['未执行', 'unrun']]
                    .map(([label, name]) => [label, `${rows.filter((row) => row.state === name).length} 个`])
                    .filter(([, text], index) => index === 0 || text !== '0 个');
                const note = troubled ? '未成功的位置已在列表中标出原因，请到对应广告位的优选交易中确认后再处理。' : '';
                setProgress(null);
                setMessage(`${tally.map((item) => item.join(' ')).join('，')}。${note}`, troubled ? 'error' : 'success');
                syncCheckAll();
                sync();
                await ask({
                    tone: troubled ? 'warning' : 'success',
                    title: troubled ? '设置完成，部分位置需要处理' : '设置完成',
                    body: listHtml(tally) + `<p class="adb-prompt-note">${esc(note || '点击“重新读取”可查看仍未设置的位置。')}</p>`,
                    confirmText: '知道了'
                });
            }

            mask.addEventListener('keydown', (event) => {
                // A held Enter that opened a question must not also answer it.
                if (event.key === 'Enter' && event.repeat) {
                    event.preventDefault();
                } else if (event.key === 'Escape' && state.prompt) {
                    event.preventDefault();
                    event.stopPropagation();
                    state.prompt.finish(false);
                } else if (event.key === 'Tab') {
                    trapFocus(state.prompt ? state.prompt.box : panel, event);
                }
            });
            mask.addEventListener('change', (event) => {
                const target = event.target;
                if (target.dataset.app !== undefined) {
                    if (target.checked) state.selected.add(target.dataset.app);
                    else state.selected.delete(target.dataset.app);
                    resetResult();
                } else if (target.dataset.row !== undefined) {
                    const row = readyRows().find((item) => String(item.id) === target.dataset.row);
                    if (row) row.checked = target.checked;
                    syncCheckAll();
                    sync();
                } else if (target.dataset.role === 'check-all') {
                    readyRows().forEach((row) => { row.checked = target.checked; });
                    mask.querySelectorAll('[data-row]').forEach((node) => { node.checked = target.checked; });
                    sync();
                } else if (target.dataset.price !== undefined) {
                    // Leaving the field shows the price exactly as it will be submitted.
                    const row = readyRows().find((item) => String(item.id) === target.dataset.price);
                    if (row) {
                        row.priceText = formatPrice(row.price);
                        target.value = row.priceText;
                    }
                }
            });
            // Typing updates the row in place; re-rendering the table would drop the focus.
            mask.addEventListener('input', (event) => {
                const target = event.target;
                if (target.dataset.price === undefined || state.running || state.loading || state.finished || !state.result) return;
                const row = state.result.rows.find((item) => String(item.id) === target.dataset.price);
                const cells = target.closest('tr');
                if (!row || !cells) return;
                editPrice(row, target.value);
                cells.dataset.state = row.state;
                cells.querySelector('[data-cell="check"]').innerHTML = checkCell(row);
                cells.querySelector('[data-cell="state"]').innerHTML = stateCell(row);
                if (row.priceError) target.setAttribute('aria-invalid', 'true');
                else target.removeAttribute('aria-invalid');
                syncCheckAll();
                sync();
            });
            find('clear').addEventListener('click', () => {
                state.selected = new Set();
                renderApps();
                resetResult();
            });

            doc.body.appendChild(mask);
            if (!state.supplyId) {
                render();
                setMessage('缺少流量 ID，请从流量管理进入该页面。', 'error');
                return;
            }
            state.loading = true;
            setProgress({ label: '正在读取应用列表…' });
            render();
            // The app list only feeds the optional filter, so the read goes ahead without it.
            readApps(request, state.supplyId).then((apps) => {
                state.apps = apps;
            }, (error) => {
                state.appsError = error.message;
            }).then(() => {
                if (state.closed) return;
                state.loading = false;
                renderApps();
                load();
            });
        }

        function ensureButton() {
            const pane = enabled() && isTargetPage() ? doc.getElementById('pane-placement') : null;
            const query = pane && Array.from(pane.querySelectorAll('form button')).find((node) => cleanText(node.textContent) === '查询');
            if (!query) {
                if (button && button.parentElement) button.remove();
                return;
            }
            if (!button) {
                button = doc.createElement('button');
                button.type = 'button';
                button.id = BTN_ID;
                button.className = 'el-button d2-mt-20 el-button--primary el-button--medium is-plain is-round';
                button.innerHTML = '<span>批量设置优选交易</span>';
                button.addEventListener('click', openDialog);
            }
            if (query.nextElementSibling !== button) query.insertAdjacentElement('afterend', button);
        }

        function tick() {
            ensureButton();
            // A running batch stops before its next row by itself, and its results stay until closed by hand.
            if (dialog && !dialog.running && !dialog.finished
                && (!enabled() || !isTargetPage() || supplyId() !== dialog.supplyId)) closeDialog();
        }

        function init() {
            if (win.location.hostname !== HOST) return;
            if (runtime && runtime.watch) {
                runtime.watch(tick);
            } else {
                win.addEventListener('hashchange', tick);
                win.setInterval(tick, 500);
            }
            tick();
        }

        if (doc.readyState === 'loading') {
            doc.addEventListener('DOMContentLoaded', init, { once: true });
        } else {
            init();
        }
    }

    return {
        UNIT,
        CURRENCY,
        ALL_HOURS,
        PATHS,
        MAX_PRICE,
        formatPrice,
        roundPrice,
        parsePrice,
        editPrice,
        sspPrice,
        dealPeriod,
        buildDealPayload,
        listAll,
        readDeals,
        readApps,
        loadCandidates,
        applyDeals,
        createRequest,
        boot
    };
});
