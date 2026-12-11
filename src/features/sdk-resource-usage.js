(function (factory) {
    'use strict';

    if (typeof module === 'object' && module.exports) module.exports = factory();
})(function createSdkResourceUsage() {
    'use strict';

    const CHANNELS = [{ key: 'resource', label: '辅料' }, { key: 'resource2', label: '辅料2' }];
    const TYPES = { 1: '调试', 2: '离线', 3: '活跃', 4: '默认' };
    const STATES = { pending: '未执行', running: '执行中', success: '成功', failed: '失败', partial: '部分完成' };
    const MODES = {
        replace: { label: '替换为所选资源', target: '选择替换目标', submit: '一键替换', verb: '替换',
            results: '本次替换结果', done: '所选配置替换完成。',
            note: '辅料、辅料2 中引用当前资源的位置都替换为所选资源，保留原权重。' },
        move: { label: '辅料替换为占位，原文件移到辅料2', target: '选择占位文件', submit: '替换为占位并移到辅料2', verb: '处理',
            results: '本次占位替换结果', done: '所选配置已替换为占位，原文件已移到辅料2。',
            note: '只处理在辅料中引用当前资源的配置：先把当前资源添加到辅料2，再把辅料中的当前资源替换为所选占位文件，两处都沿用辅料中的原权重。辅料2 已引用当前资源的配置只替换辅料。' }
    };
    const DIRECTORY = '/sdk/resource/index';
    const id = (value) => String(value ?? '');
    const extra = (value) => value ?? '';
    const channelLabel = (key) => CHANNELS.find((channel) => channel.key === key).label;
    const isResourcePage = (location) => location.hash.split('?')[0] === '#/sdk/config/resources';

    function listOf(response) {
        const list = response.result?.list;
        if (!Array.isArray(list) || list.some((row) => !id(row?.id))
            || new Set(list.map((row) => id(row.id))).size !== list.length) throw new Error('列表包含无效或重复记录。');
        return list;
    }

    function configFields(config) {
        return [id(config.id), id(config.supply_app_id), config.name, config.type, config.status, config.product_mode];
    }

    async function bindings(request, core, configId, channel) {
        const rows = await core.allRows(request, '/sdk/config/' + channel + '/index', { config_id: configId });
        if (rows.some((row) => id(row.config_id) !== configId)) throw new Error('辅料不属于当前配置。');
        return rows;
    }

    async function readUsage(request, definition, core, canRead = () => true, onProgress = () => {}) {
        const entries = [];
        const issues = [];
        const read = async (path, options) => {
            if (!canRead()) throw new Error('读取已取消。');
            const response = await request(path, options);
            if (!canRead()) throw new Error('读取已取消。');
            return response;
        };
        const apps = listOf(await read('/sdk/resource/app_index', { params: { id: id(definition.id) } }));
        let next = 0;
        let finished = 0;
        async function worker() {
            while (next < apps.length && canRead()) {
                const app = apps[next++];
                try {
                    // config/all returns observed rows even when count=0; do not use counted pagination here.
                    const configs = listOf(await read('/sdk/config/all', {
                        params: { supply_app_id: id(app.id), page: 1, size: 100, keyword: '' }
                    }));
                    if (configs.some((config) => id(config.supply_app_id) !== id(app.id))) {
                        throw new Error('配置列表包含其他 App 的记录。');
                    }
                    for (const config of configs) {
                        const entry = { app, config, references: [], sameKey: { resource: [], resource2: [] },
                            versions: [], versionState: 'na', issues: [] };
                        for (const channel of CHANNELS) {
                            try {
                                for (const binding of await bindings(read, core, id(config.id), channel.key)) {
                                    if (id(binding.resource_id) === id(definition.id)) entry.references.push({ channel: channel.key, binding });
                                    else if (binding.resource_resource === definition.resource) entry.sameKey[channel.key].push(binding);
                                }
                            } catch (error) {
                                entry.issues.push(`${channel.label}：${error.message}`);
                            }
                        }
                        if (entry.references.length && [2, 3].includes(config.type)) {
                            try {
                                const versions = listOf(await read('/sdk/config/version/select', { params: { config_id: id(config.id) } }));
                                if (versions.some((row) => !Number.isFinite(Number(row.activity)) || row.activity === null
                                    || row.activity === '')) throw new Error('版本活跃度格式异常。');
                                entry.versions = versions.filter((row) => Number(row.activity) > 0);
                                entry.versionState = 'ok';
                            } catch (error) {
                                entry.versionState = 'error';
                                entry.issues.push(`活跃版本：${error.message}`);
                            }
                        }
                        if (entry.references.length) entries.push(entry);
                        for (const issue of entry.issues) issues.push(`${app.name} / ${config.name}：${issue}`);
                    }
                } catch (error) {
                    issues.push(`${app.name}（${id(app.id)}）：${error.message}`);
                }
                onProgress(++finished, apps.length);
            }
        }
        await Promise.all(Array.from({ length: Math.min(4, apps.length) }, worker));
        if (!canRead()) throw new Error('读取已取消。');
        entries.sort((a, b) => id(a.app.id).localeCompare(id(b.app.id)) || id(a.config.id).localeCompare(id(b.config.id)));
        return { entries, issues, appsRead: finished, inventoryComplete: false };
    }

    // Same-key bindings are refused like the replacement itself refuses them: another version in a channel is a 灰度.
    function moveBlocker(entry) {
        const primary = entry.references.filter((ref) => ref.channel === 'resource');
        if (!primary.length) return '辅料中未引用当前资源，无需移动';
        if (primary.length > 1) return '辅料中重复引用当前资源';
        if (entry.sameKey?.resource?.length) return '辅料中还有同标识的其他资源，请先处理';
        if (!entry.references.some((ref) => ref.channel === 'resource2') && entry.sameKey?.resource2?.length) {
            return '辅料2 已有同标识的其他资源，无法移入';
        }
        return '';
    }

    function unavailable(entry, definition, mode = 'replace') {
        if (entry.issues.length) return entry.issues.join('；');
        if (!TYPES[entry.config.type] || !['active', 'suspend'].includes(entry.config.status)) return '配置类型或状态异常';
        if (definition.status !== 'active') return '原资源未启用';
        if (entry.references.some(({ binding }) => binding.status !== 'active' || !Number.isInteger(binding.weight)
            || binding.weight < 0 || binding.weight > 100 || binding.resource_resource !== definition.resource
            || extra(binding.resource_remark) !== extra(definition.remark)
            || binding.resource_resource_ver !== definition.resource_ver)) return '原绑定状态或资源信息不符合替换条件';
        return mode === 'move' ? moveBlocker(entry) : '';
    }

    // Each step writes one channel. Moving adds to 辅料2 before replacing 辅料, so a failure in between never leaves
    // the config without the current resource; a 辅料2 that already binds it is left untouched.
    function stepsOf(entry, mode) {
        if (mode !== 'move') return entry.references.map(({ channel, binding }) => ({ action: 'replace', channel, binding }));
        const { binding } = entry.references.find((ref) => ref.channel === 'resource');
        const kept = entry.references.some((ref) => ref.channel === 'resource2');
        return [...(kept ? [] : [{ action: 'add', channel: 'resource2', weight: binding.weight }]),
            { action: 'replace', channel: 'resource', binding }];
    }

    async function verifyEntry(request, core, entry, definition, canSubmit, mode) {
        if (!canSubmit()) throw new Error('页面或功能开关已变化，未执行后续替换。');
        const reason = unavailable(entry, definition, mode);
        if (reason || !entry.references.length) throw new Error(reason || '配置没有已确认的资源引用。');
        const config = (await request('/sdk/config/detail', { params: { id: id(entry.config.id) } })).result;
        if (!config || id(config.supply_app_id) !== id(entry.app.id)
            || JSON.stringify(configFields(config)) !== JSON.stringify(configFields(entry.config))) {
            throw new Error('配置归属、类型或状态已变化，请重新读取引用。');
        }
        for (const channel of CHANNELS) {
            const actual = (await bindings(request, core, id(config.id), channel.key))
                .filter((row) => id(row.resource_id) === id(definition.id));
            const expected = entry.references.filter((ref) => ref.channel === channel.key).map((ref) => ref.binding);
            if (!core.sameBindings(actual, expected)) throw new Error('配置的资源引用已变化，请重新读取。');
        }
        if (!canSubmit()) throw new Error('页面或功能开关已变化，未执行后续替换。');
    }

    // mode 'replace' swaps every reference for the target; mode 'move' puts the target (a placeholder) into 辅料 and
    // keeps the current resource in 辅料2.
    async function replaceBatch(request, entries, definition, selected, core, canSubmit, onProgress = () => {}, mode = 'replace') {
        const results = entries.map((entry) => ({ entry, status: 'pending', message: '未执行', completed: [] }));
        let current;
        let step;
        let started = false;
        const publish = () => onProgress({ results, started });
        try {
            if (!MODES[mode]) throw new Error('未知的处理方式。');
            if (!results.length) throw new Error('请先勾选配置。');
            if (new Set(entries.map((entry) => id(entry.config.id))).size !== entries.length) throw new Error('配置重复。');
            const directory = await core.allRows(request, DIRECTORY);
            if (!core.matchingResources(directory, definition).some((row) => id(row.id) === id(selected.id)
                && row.status === 'active' && row.resource_ver === selected.resource_ver
                && row.resource === selected.resource && extra(row.remark) === extra(selected.remark))) {
                throw new Error('目标资源已变化。');
            }
            for (const result of results) {
                current = result;
                result.message = '预检中';
                publish();
                await verifyEntry(request, core, result.entry, definition, canSubmit, mode);
                const configId = id(result.entry.config.id);
                for (step of stepsOf(result.entry, mode)) {
                    if (step.action === 'add') await core.prepareAddition(request, step.channel, configId, definition, step.weight, directory);
                    else await core.prepareReplacement(request, step.channel, configId, step.binding, selected, directory);
                }
                step = null;
                result.message = '预检通过，未执行';
            }
            for (const result of results) {
                current = result;
                await verifyEntry(request, core, result.entry, definition, canSubmit, mode);
                const configId = id(result.entry.config.id);
                const guard = async () => {
                    if (!canSubmit()) throw new Error('页面或功能开关已变化，未执行后续替换。');
                    const config = (await request('/sdk/config/detail', { params: { id: configId } })).result;
                    if (!config || JSON.stringify(configFields(config)) !== JSON.stringify(configFields(result.entry.config))) {
                        throw new Error('配置归属、类型或状态已变化。');
                    }
                };
                const onStage = (stage) => {
                    started = true;
                    result.status = 'running';
                    result.message = `${channelLabel(step.channel)}：${stage}`;
                    publish();
                };
                const steps = stepsOf(result.entry, mode);
                for (step of steps) {
                    if (step.action === 'add') {
                        const added = await core.add(request, step.channel, configId, definition, step.weight, canSubmit, onStage, guard);
                        result.completed.push({ action: 'add', channel: step.channel, oldBindingId: '', newBindingId: id(added.id),
                            oldResourceId: '', newResourceId: id(definition.id), weight: added.weight });
                    } else {
                        const added = await core.replace(request, step.channel, configId, step.binding, selected, canSubmit, onStage, guard);
                        result.completed.push({ action: 'replace', channel: step.channel, oldBindingId: id(step.binding.id),
                            newBindingId: id(added.id), oldResourceId: id(definition.id), newResourceId: id(selected.id),
                            weight: added.weight });
                    }
                }
                step = null;
                await guard();
                result.status = 'success';
                result.message = mode === 'replace' ? '替换成功，原权重已保留'
                    : steps.some((item) => item.action === 'add') ? '辅料已替换为占位，原文件已移到辅料2，均保留原权重'
                        : '辅料已替换为占位，原权重已保留；辅料2 原已引用当前资源，未改动';
                publish();
            }
        } catch (error) {
            current ||= results[0];
            if (current) {
                current.status = current.completed.length || error.writeStarted ? 'partial' : 'failed';
                current.message = (step ? channelLabel(step.channel) + '：' : '')
                    + (error.stage ? `${error.stage}阶段：${error.message}` : error.message);
            }
            publish();
            return { results, started, stopped: true, error: error.message };
        }
        return { results, started, stopped: false };
    }

    function findTable(win) {
        for (const element of win.document.querySelectorAll('#app .vxe-table')) {
            const table = element.__vue__;
            if (!table || table._isDestroyed || !element.getClientRects().length) continue;
            const columns = table.getTableColumn?.().fullColumn;
            const column = columns?.find((item) => item.property === 'xbc_id' && typeof item.slots?.default === 'function');
            if (!column || !['resource', 'remark', 'resource_ver'].every((field) => columns.some((item) => item.property === field))) continue;
            for (let vm = table.$parent; vm; vm = vm.$parent) {
                if (vm.isActive && typeof vm.handleOpenLinkApplyDrawer === 'function') return { table, column, vm };
            }
        }
        return null;
    }

    function boot(win, runtime, core, dau) {
        let attached;
        let state;
        let request;
        let dauRequest;
        const active = () => runtime.isEnabled() && isResourcePage(win.location);

        function open(vm, displayed) {
            if (state || !active() || !vm.isActive || !id(displayed.id)) return;
            request ||= core.createRequest(win, 'sdk', runtime.getCmsVersion);
            const doc = win.document;
            const make = (tag, text, className) => {
                const element = doc.createElement(tag);
                if (text !== undefined) element.textContent = text;
                if (className) element.className = className;
                return element;
            };
            const versionLabel = (value) => value || '（空版本）';
            const panel = make('dialog', undefined, 'apicmob-dialog apicmob-dialog-wide');
            panel.setAttribute('aria-labelledby', 'apicmob-usage-title');
            const head = make('div', undefined, 'dlg-head');
            const heading = make('h3', '资源引用与批量替换');
            heading.id = 'apicmob-usage-title';
            const dismiss = make('button', '×', 'dlg-x');
            dismiss.type = 'button';
            dismiss.setAttribute('aria-label', '关闭');
            head.append(heading, dismiss);
            const source = make('div', undefined, 'dlg-source');
            function renderSource(definition) {
                source.replaceChildren(make('span', '当前资源', 'dlg-source-label'), make('span', definition.resource, 'dlg-key'),
                    make('span', extra(definition.remark) || '（空附加信息）', 'tag'),
                    make('span', definition.resource_ver ? '版本 ' + definition.resource_ver : '空版本', 'tag tag-primary'));
                if (definition.status !== 'active') source.append(make('span', '未启用', 'tag tag-danger'));
                source.append(make('span', '展示应用分布及配置接口已返回并核对的引用，配置总览完整性未确认。', 'dlg-note'));
            }
            renderSource(displayed);
            const resultArea = make('div', undefined, 'dlg-results');
            const modeBar = make('div', undefined, 'dlg-modes');
            modeBar.setAttribute('role', 'radiogroup');
            modeBar.setAttribute('aria-label', '处理方式');
            modeBar.append(make('span', '处理方式', 'dlg-modes-label'));
            const modeOptions = {};
            for (const [key, mode] of Object.entries(MODES)) {
                const option = make('label', undefined, 'dlg-mode');
                const input = make('input');
                input.type = 'radio';
                input.name = 'apicmob-usage-mode';
                input.checked = key === 'replace';
                input.onchange = () => { if (input.checked) setMode(key); };
                option.append(input, doc.createTextNode(mode.label));
                modeBar.append(option);
                modeOptions[key] = { option, input };
            }
            const modeNote = make('p', MODES.replace.note, 'dlg-mode-note');
            modeBar.append(modeNote);
            function step(number, text) {
                const bar = make('div', undefined, 'dlg-toolbar');
                const label = make('h4', undefined, 'dlg-step');
                const title = make('span', text);
                label.append(make('span', String(number), 'dlg-step-num'), title);
                const meta = make('span', '', 'dlg-meta');
                bar.append(label, meta);
                return { bar, meta, title };
            }
            function headRow(names) {
                const row = make('div', undefined, 'dlg-row dlg-row-head');
                row.setAttribute('aria-hidden', 'true');
                names.forEach((name) => row.append(make('span', name)));
                return row;
            }
            const configStep = step(1, '选择要替换的配置');
            const selectAllLabel = make('label', undefined, 'dlg-check dlg-push');
            const selectAll = make('input');
            selectAll.type = 'checkbox';
            selectAll.setAttribute('aria-label', '全选可替换配置');
            selectAllLabel.append(selectAll, doc.createTextNode('全选可替换'));
            const refresh = make('button', undefined, 'el-button el-button--text el-button--small');
            refresh.type = 'button';
            refresh.append(make('i', undefined, 'el-icon-refresh'), doc.createTextNode(' 刷新引用'));
            configStep.bar.append(selectAllLabel, refresh);
            const refs = make('div', undefined, 'dlg-list dlg-refs');
            refs.setAttribute('aria-label', '引用配置列表');
            const errors = make('div', undefined, 'dlg-alert');
            const configSection = make('section', undefined, 'dlg-section');
            configSection.append(configStep.bar, refs, errors);
            const targetStep = step(2, MODES.replace.target);
            function makeFilter(name) {
                const input = make('input', undefined, 'el-input__inner');
                input.type = 'search';
                input.placeholder = name;
                input.setAttribute('aria-label', name);
                targetStep.bar.append(input);
                return input;
            }
            const remarkFilter = makeFilter('筛选备注');
            remarkFilter.className += ' dlg-push';
            const versionFilter = makeFilter('筛选动态版本');
            const candidates = make('div', undefined, 'dlg-list dlg-targets');
            candidates.setAttribute('role', 'radiogroup');
            candidates.setAttribute('aria-label', '可选资源列表');
            const targetSection = make('section', undefined, 'dlg-section');
            targetSection.append(targetStep.bar, candidates);
            const body = make('div', undefined, 'dlg-body');
            body.append(source, resultArea, modeBar, configSection, targetSection);
            const status = make('p');
            status.setAttribute('role', 'status');
            const setStatus = (text, tone) => {
                status.textContent = text;
                status.className = tone ? 'dlg-status is-' + tone : 'dlg-status';
            };
            setStatus('正在读取资源…', 'loading');
            const actions = make('div', undefined, 'dlg-actions');
            const close = make('button', '关闭', 'el-button el-button--default el-button--small');
            const submit = make('button', '一键替换（0 个配置）', 'el-button el-button--primary el-button--small');
            actions.append(close, submit);
            const foot = make('div', undefined, 'dlg-foot');
            foot.append(status, actions);
            panel.append(make('style', core.DIALOG_STYLE), head, body, foot);
            const view = { panel, vm, loading: false, busy: false, executed: false, selected: new Set(), entries: [], target: null,
                candidates: [], visible: 0, generation: 0, dauEnabled: false, dauDate: '', dauResults: new Map(), dauGeneration: 0,
                mode: 'replace' };
            state = view;
            const current = () => state === view && panel.open && active() && vm.isActive && !vm._isDestroyed;
            const lock = () => view.loading || view.busy || !current();
            const blocker = (entry) => unavailable(entry, view.definition, view.mode);
            function controls() {
                const eligible = view.entries.filter((entry) => !blocker(entry));
                selectAll.checked = eligible.length > 0 && eligible.every((entry) => view.selected.has(id(entry.config.id)));
                selectAll.indeterminate = view.selected.size > 0 && !selectAll.checked;
                selectAll.disabled = lock() || !eligible.length || view.executed;
                refresh.disabled = lock();
                close.disabled = dismiss.disabled = view.busy;
                remarkFilter.disabled = versionFilter.disabled = lock() || view.executed || !view.candidates.length;
                // Moving needs a 辅料 reference; the option stays selectable while chosen so it never shows checked but dead.
                const movable = view.entries.some((entry) => entry.references.some((ref) => ref.channel === 'resource'));
                Object.entries(modeOptions).forEach(([key, { input }]) => {
                    input.checked = key === view.mode;
                    input.disabled = lock() || view.executed || (key === 'move' && !movable && view.mode !== 'move');
                });
                modeOptions.move.option.title = movable || view.loading ? '' : '没有在辅料中引用当前资源的配置';
                submit.textContent = `${MODES[view.mode].submit}（${view.selected.size} 个配置）`;
                submit.disabled = lock() || view.executed || !view.target || !view.selected.size;
                panel.querySelectorAll('input[data-choice]').forEach((input) => {
                    input.disabled = lock() || view.executed || input.dataset.unavailable === 'true';
                });
                const blocked = view.entries.length - eligible.length;
                configStep.meta.textContent = view.entries.length
                    ? `已选 ${view.selected.size} / ${eligible.length}${blocked ? ` · ${blocked} 个不可替换` : ''}` : '';
                targetStep.meta.textContent = [view.candidates.length && `${view.visible} / ${view.candidates.length} 条`,
                    view.target && `已选 ${versionLabel(view.target.resource_ver)}`].filter(Boolean).join(' · ');
            }
            view.updateControls = controls;
            function setMode(key) {
                if (!lock() && !view.executed && MODES[key] && view.mode !== key) {
                    view.mode = key;
                    // Keep the configs that the new mode can also process, drop the rest.
                    view.entries.filter((entry) => blocker(entry)).forEach((entry) => view.selected.delete(id(entry.config.id)));
                    targetStep.title.textContent = MODES[key].target;
                    modeNote.textContent = MODES[key].note;
                    renderRefs();
                }
                controls();
            }
            function syncDau(force = false) {
                const enabled = Boolean(dau && runtime.isFeatureEnabled?.('sdkResourceDau'));
                const date = enabled ? dau.yesterday() : '';
                if (!force && enabled === view.dauEnabled && date === view.dauDate) return;
                const generation = ++view.dauGeneration;
                view.dauEnabled = enabled;
                view.dauDate = date;
                view.dauResults.clear();
                renderRefs();
                if (!enabled || view.loading || !view.entries.length || !current()) return;
                dauRequest ||= core.createRequest(win, 'cms', runtime.getCmsVersion);
                const canRead = () => current() && generation === view.dauGeneration
                    && runtime.isFeatureEnabled('sdkResourceDau');
                dau.readDailyActives(dauRequest, view.entries.map((entry) => entry.app), date, core, canRead,
                    (appId, result) => {
                        if (!canRead()) return;
                        view.dauResults.set(appId, result);
                        renderRefs();
                        controls();
                    }).catch((error) => {
                    if (!canRead()) return;
                    view.entries.forEach((entry) => view.dauResults.set(id(entry.app.id), { status: 'error', message: error.message }));
                    renderRefs();
                    controls();
                });
            }
            view.syncDau = syncDau;
            function renderRefs() {
                refs.className = 'dlg-list dlg-refs' + (view.dauEnabled ? ' has-dau' : '');
                if (!view.entries.length) {
                    refs.replaceChildren(make('div', view.loading ? '正在读取引用配置…' : '尚未读取到已确认的引用配置', 'dlg-empty'));
                    return;
                }
                const headings = ['', 'App'];
                if (view.dauEnabled) headings.push('昨日包日活');
                headings.push('配置', '类型 / 状态', '引用位置 · 权重', '活跃版本（SDK · 应用 · 活跃度）');
                refs.replaceChildren(headRow(headings));
                for (const entry of view.entries) {
                    const reason = blocker(entry);
                    const row = make('label', undefined, reason ? 'dlg-row is-unavailable' : 'dlg-row');
                    const checkbox = make('input');
                    checkbox.type = 'checkbox';
                    checkbox.dataset.choice = 'config';
                    checkbox.dataset.unavailable = String(Boolean(reason));
                    checkbox.checked = view.selected.has(id(entry.config.id));
                    checkbox.setAttribute('aria-label', `选择配置 ${entry.app.name} / ${entry.config.name}`);
                    checkbox.title = reason;
                    checkbox.onchange = () => {
                        if (checkbox.checked) view.selected.add(id(entry.config.id));
                        else view.selected.delete(id(entry.config.id));
                        controls();
                    };
                    const app = make('span', entry.app.name);
                    app.title = 'App ID：' + id(entry.app.id);
                    const config = make('span', entry.config.name);
                    config.title = '配置 ID：' + id(entry.config.id);
                    const kind = make('span', undefined, 'dlg-tags');
                    kind.append(make('span', TYPES[entry.config.type] || '未知', 'tag'), entry.config.status === 'active'
                        ? make('span', '启用', 'tag tag-success') : make('span', '暂停', 'tag tag-warning'));
                    const locations = make('span', undefined, 'dlg-tags');
                    entry.references.forEach((ref) => locations.append(make('span',
                        `${channelLabel(ref.channel)} · ${ref.binding.weight}`, 'tag tag-primary')));
                    const versions = make('span', undefined, 'dlg-lines');
                    if (entry.versionState === 'na') versions.append(make('span', '不适用（无独立版本分配）', 'dlg-sub'));
                    else if (entry.versionState === 'error') versions.append(make('span', '版本读取失败', 'dlg-reason'));
                    else if (!entry.versions.length) versions.append(make('span', '没有活跃版本', 'dlg-sub'));
                    else entry.versions.forEach((version) => {
                        const line = make('span', `SDK ${version.release_version || '未知'} · 应用 ${version.version || '未知'} · 活跃 ${version.activity}`);
                        line.title = [version.bundle_id, version.hash, id(version.id)].filter(Boolean).join(' / ');
                        versions.append(line);
                    });
                    row.append(checkbox, app);
                    if (view.dauEnabled) {
                        const daily = view.dauResults.get(id(entry.app.id));
                        const text = daily?.status === 'ok' ? daily.value.toLocaleString('zh-CN')
                            : daily?.status === 'empty' ? '无数据' : daily?.status === 'error' ? '读取失败' : '读取中…';
                        const cell = make('span', text, 'dlg-dau' + (daily?.status === 'error' ? ' dlg-dau-error' : ''));
                        cell.setAttribute('aria-label', `昨日包日活：${text}`);
                        cell.title = `${view.dauDate}（上海时间） / SDK-应用日活日报-汇总版${daily?.message ? '：' + daily.message : ''}`;
                        row.append(cell);
                    }
                    row.append(config, kind, locations, versions);
                    if (reason) row.append(make('span', reason, 'dlg-reason'));
                    else if (view.mode === 'move' && entry.references.some((ref) => ref.channel === 'resource2')) {
                        row.append(make('span', '辅料2 已引用当前资源：只替换辅料，辅料2 的绑定和权重不变', 'dlg-hint'));
                    }
                    refs.append(row);
                }
            }
            function renderCandidates() {
                const rows = core.filterResources(view.candidates, remarkFilter.value, versionFilter.value);
                if (!rows.includes(view.target)) view.target = null;
                view.visible = rows.length;
                if (!rows.length) {
                    candidates.replaceChildren(make('div', view.loading && !view.definition ? '正在读取资源…'
                        : view.candidates.length ? '没有符合筛选条件的资源' : '没有资源标识与附加信息均相同的其他资源', 'dlg-empty'));
                    return;
                }
                candidates.replaceChildren(headRow(['', '动态版本', '原文件名', '备注']));
                for (const candidate of rows) {
                    const blocked = candidate.status !== 'active' ? '未启用'
                        : typeof candidate.resource_ver !== 'string' ? '版本异常' : '';
                    const row = make('label', undefined, blocked ? 'dlg-row is-unavailable' : 'dlg-row');
                    const radio = make('input');
                    radio.type = 'radio';
                    radio.name = 'apicmob-usage-target';
                    radio.dataset.choice = 'target';
                    radio.dataset.unavailable = String(Boolean(blocked));
                    radio.checked = candidate === view.target;
                    radio.setAttribute('aria-label', `选择目标资源 ${versionLabel(candidate.resource_ver)} ${candidate.filename || ''}`.trim());
                    radio.onchange = () => { view.target = candidate; controls(); };
                    const version = make('span');
                    version.append(make('span', versionLabel(candidate.resource_ver), 'dlg-mono'));
                    if (blocked) version.append(make('span', blocked, 'tag tag-danger'));
                    row.append(radio, version, make('span', candidate.filename || '—'),
                        make('span', candidate.description || '—', candidate.description ? undefined : 'dlg-sub'));
                    candidates.append(row);
                }
            }
            const TONES = { pending: 'tag', running: 'tag tag-primary', success: 'tag tag-success', failed: 'tag tag-danger', partial: 'tag tag-danger' };
            function renderResults(outcome, mode) {
                view.executed = true;
                resultArea.replaceChildren(make('h4', MODES[mode].results));
                for (const result of outcome.results) {
                    const block = make('div', undefined, 'dlg-result');
                    block.append(make('span', STATES[result.status], TONES[result.status]),
                        make('span', `${result.entry.app.name} / ${result.entry.config.name}`));
                    if (result.message !== STATES[result.status]) {
                        block.append(make('span', result.message, ['partial', 'failed'].includes(result.status) ? 'dlg-reason' : 'dlg-sub'));
                    }
                    if (result.completed.length) {
                        const details = make('details');
                        details.append(make('summary', `绑定明细（${result.completed.length}）`));
                        for (const ref of result.completed) details.append(make('div', ref.action === 'add'
                            ? `${channelLabel(ref.channel)}：新增 ${ref.newBindingId}，权重 ${ref.weight}`
                            : `${channelLabel(ref.channel)}：${ref.oldBindingId} → ${ref.newBindingId}，权重 ${ref.weight}`));
                        block.append(details);
                    }
                    resultArea.append(block);
                }
            }
            async function load() {
                if (view.loading || view.busy || !current()) return;
                const generation = ++view.generation;
                const canRead = () => current() && generation === view.generation;
                view.loading = true;
                view.dauGeneration++;
                view.dauResults.clear();
                view.executed = false;
                view.selected.clear();
                view.target = null;
                view.entries = [];
                view.candidates = [];
                view.definition = null;
                setStatus('正在读取资源…', 'loading');
                renderRefs();
                renderCandidates();
                errors.replaceChildren();
                controls();
                try {
                    const catalog = await core.allRows(request, DIRECTORY);
                    const definition = catalog.find((row) => id(row.id) === id(displayed.id));
                    if (!definition || definition.resource !== displayed.resource || extra(definition.remark) !== extra(displayed.remark)
                        || definition.resource_ver !== displayed.resource_ver) throw new Error('资源目录已变化，请刷新资源页后重新打开。');
                    if (!canRead()) return;
                    view.definition = definition;
                    renderSource(definition);
                    view.candidates = core.matchingResources(catalog, definition);
                    renderCandidates();
                    const data = await readUsage(request, definition, core, canRead, (done, total) => {
                        if (canRead()) setStatus(`正在读取引用配置：${done} / ${total} 个 App`, 'loading');
                    });
                    if (!canRead()) return;
                    view.entries = data.entries;
                    data.issues.forEach((issue) => errors.append(make('p', issue)));
                    renderRefs();
                    setStatus(`已确认 ${data.entries.length} 个配置引用${data.issues.length ? `；${data.issues.length} 项读取异常` : ''}。`,
                        data.issues.length ? 'error' : '');
                } catch (error) {
                    if (canRead()) setStatus(`读取失败：${error.message}`, 'error');
                } finally {
                    view.loading = false;
                    if (generation === view.generation) {
                        renderRefs();
                        renderCandidates();
                        syncDau(true);
                    }
                    controls();
                }
            }
            selectAll.onchange = () => {
                const checked = selectAll.checked;
                view.selected.clear();
                if (checked) view.entries.filter((entry) => !blocker(entry)).forEach((entry) => view.selected.add(id(entry.config.id)));
                renderRefs();
                controls();
            };
            remarkFilter.oninput = versionFilter.oninput = () => {
                renderCandidates();
                controls();
            };
            refresh.onclick = load;
            close.onclick = dismiss.onclick = () => { if (!view.busy) panel.close(); };
            panel.addEventListener('cancel', (event) => { if (view.busy) event.preventDefault(); });
            panel.addEventListener('close', () => {
                view.generation++;
                panel.remove();
                if (state === view) state = null;
            });
            submit.onclick = async () => {
                if (lock() || view.executed || !view.selected.size || !view.target) return;
                const { mode } = view;
                view.busy = true;
                controls();
                setStatus('正在预检全部勾选配置…', 'loading');
                body.scrollTop = 0;
                try {
                    const outcome = await replaceBatch(request, view.entries.filter((entry) => view.selected.has(id(entry.config.id))),
                        view.definition, view.target, core, current, (progress) => {
                            const running = progress.results.find((result) => result.status === 'running');
                            if (running) {
                                setStatus(`正在${MODES[mode].verb} ${running.entry.app.name} / ${running.entry.config.name}…`, 'loading');
                            }
                            renderResults(progress, mode);
                            controls();
                        }, mode);
                    renderResults(outcome, mode);
                    setStatus(outcome.stopped ? `批次已停止：${outcome.error}` : MODES[mode].done, outcome.stopped ? 'error' : 'success');
                    if (outcome.started) {
                        try {
                            const data = await readUsage(request, view.definition, core, () => panel.open);
                            view.entries = data.entries;
                            view.selected.clear();
                            errors.replaceChildren();
                            data.issues.forEach((issue) => errors.append(make('p', issue)));
                            renderRefs();
                            syncDau(true);
                        } catch (error) {
                            errors.append(make('p', `替换后刷新失败：${error.message}`));
                        }
                    }
                } finally {
                    view.busy = false;
                    controls();
                }
            };
            doc.body.append(panel);
            panel.showModal();
            load();
        }

        function sync() {
            const found = active() ? findTable(win) : null;
            if (attached && (attached.column !== found?.column || attached.column.slots.default !== attached.render)) {
                const { table, column, original, render, width } = attached;
                if (column.slots.default === render) column.slots.default = original;
                column.width = width;
                attached = null;
                if (!table._isDestroyed) table.refreshColumn();
            }
            if (state && !state.busy && !state.executed && (!active() || state.vm._isDestroyed || !state.vm.isActive)) state.panel.close();
            state?.syncDau();
            state?.updateControls();
            if (!found || attached) return;
            const { table, column, vm } = found;
            const original = column.slots.default;
            const width = column.width;
            function render(params, h) {
                const native = [].concat(original.call(this, params, h) || []);
                if (!id(params.row.id)) return native;
                return native.concat(h('button', {
                    class: 'el-button el-button--text el-button--small',
                    style: { marginLeft: '8px', fontSize: '13px', lineHeight: '20px', padding: '6px 4px' },
                    attrs: { type: 'button', title: '查看引用配置并批量替换' },
                    on: { click: (event) => { event.stopPropagation(); open(vm, { ...params.row }); } }
                }, ['引用配置']));
            }
            attached = { table, column, original, render, width };
            column.width = (Number(width) || 150) + 100;
            column.slots.default = render;
            Promise.resolve(table.refreshColumn()).catch((error) => win.console.error('[资源引用]', error));
        }
        runtime.watch(sync);
    }

    return { isResourcePage, readUsage, unavailable, replaceBatch, boot };
});
