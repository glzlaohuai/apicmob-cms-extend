(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) module.exports = factory();
})(function createSdkResourceDau() {
    'use strict';

    const REPORT_NAME = 'SDK-应用日活日报-汇总版';
    const BASE = '/data/report';
    const APP = 'app~id';
    const DAU = 'sdk~dau';

    function yesterday(now = Date.now()) {
        return new Date(now + 8 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    }

    async function readDailyActives(request, apps, date, core, canRead = () => true, onResult = () => {}) {
        const unique = [...new Set(apps.map((app) => String(app.id)))];
        const results = new Map();
        if (!unique.length || !canRead()) return results;
        const read = async (path, options) => {
            if (!canRead()) throw new Error('日活读取已取消。');
            const response = await request(BASE + path, options);
            if (!canRead()) throw new Error('日活读取已取消。');
            return response;
        };
        const publish = (appId, result) => {
            if (!canRead()) return;
            results.set(appId, { date, ...result });
            onResult(appId, results.get(appId));
        };
        let report, fields, filters, appFilter, metric;
        try {
            const reports = await core.allRows(read, '/index');
            const matches = reports.filter((row) => row.name === REPORT_NAME && row.status === 'active' && row.event_type === 'sdk');
            if (matches.length !== 1) throw new Error('未找到唯一的 SDK 应用日活汇总报表。');
            report = (await read('/detail', { params: { id: matches[0].id } })).result;
            if (!report || report.id !== matches[0].id || report.name !== REPORT_NAME || report.status !== 'active'
                || report.event_type !== 'sdk' || !String(report.granularity).split(',').includes('1440')) {
                throw new Error('日活报表不支持按天查询。');
            }
            fields = (await read('/table/field/all', { params: { report_id: report.id } })).result;
            filters = (await read('/data/searchable/all', { params: { report_id: report.id } })).result?.list;
            if (!Array.isArray(fields) || !Array.isArray(filters)
                || fields.some((field) => !field?.id || !field.name) || filters.some((filter) => !filter?.id)) {
                throw new Error('日活报表字段或筛选项异常。');
            }
            const appFields = fields.filter((field) => field.name === APP && field.type === 'pivot');
            const metrics = fields.filter((field) => field.name === DAU && field.type !== 'pivot');
            const appFilters = filters.filter((filter) => filter.report_field_name === APP);
            if (appFields.length !== 1 || metrics.length !== 1 || appFilters.length !== 1
                || !(Number(metrics[0].precision) > 0)) throw new Error('日活报表缺少有效的 App 筛选或日活指标。');
            [appFilter] = appFilters;
            [metric] = metrics;
        } catch (error) {
            unique.forEach((appId) => publish(appId, { status: 'error', message: error.message }));
            return results;
        }
        let next = 0;
        async function worker() {
            while (next < unique.length && canRead()) {
                const appId = unique[next++];
                try {
                    const response = await read('/data/index', { data: {
                        report_id: report.id, start_date: date, end_date: date, granularity: 1440,
                        keyword: '', page: 1, size: 100, country: 'CN', count: false, ignore_granula: false,
                        // Ask the report to aggregate other dimensions; DAU must not be summed locally.
                        ignore_field_id: fields.filter((field) => field.type === 'pivot' && field.name !== APP).map((field) => field.id),
                        list: filters.map((filter) => ({ id: filter.id, meta_key: filter.id === appFilter.id ? [appId] : [] }))
                    } });
                    const rows = response.result?.list;
                    if (!Array.isArray(rows) || rows.length > 1 || !Number.isSafeInteger(response.count)
                        || response.count !== rows.length || rows.some((row) => String(row[APP]) !== appId || row.date !== date)) {
                        throw new Error('日活报表返回的 App、日期或汇总行数异常。');
                    }
                    if (!rows.length) {
                        publish(appId, { status: 'empty' });
                        continue;
                    }
                    const raw = rows[0][DAU];
                    const value = Number(raw) / Number(metric.precision);
                    if (raw === null || raw === undefined || String(raw).trim() === '' || !Number.isSafeInteger(value) || value < 0) {
                        throw new Error('日活指标格式异常。');
                    }
                    publish(appId, { status: 'ok', value });
                } catch (error) {
                    publish(appId, { status: 'error', message: error.message });
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(4, unique.length) }, worker));
        return results;
    }

    return { yesterday, readDailyActives };
});
