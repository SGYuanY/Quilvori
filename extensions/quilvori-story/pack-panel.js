import { label } from './strings.js';
import { createScope } from './runtime.js';

function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
}
function authored(text) {
    const el = node('bdi', text);
    el.dataset.noTranslate = '';
    return el;
}
function describe(item) {
    const detail = node('span', label(item.scoped ? 'packScoped' : item.type) + ' · ');
    if (item.replaceCard) {
        detail.append(authored(item.avatar));
        const warning = node('div', item.outcome ? '' : label('packReplace'), 'qs-pack-note');
        for (const [key, name] of [['packExisting', item.oldName], ['packIncoming', item.name]]) {
            const line = node('div', label(key) + ' · ');
            line.append(authored(name));
            warning.append(line);
        }
        detail.append(warning);
        return detail;
    }
    if (item.scoped) {
        detail.append(authored(item.identifier), ' · ', authored(item.name));
        if (item.manual) detail.append(node('div', label('packManual'), 'qs-pack-note'));
        for (const [key, names] of [['packMigrate', item.migrations], ['packConflict', item.conflicts]]) {
            if (!names.length) continue;
            const warning = node('div', label(key), 'qs-pack-note');
            for (const name of names) warning.append(' · ', authored(name));
            detail.append(warning);
        }
        return detail;
    }
    if (item.type === 'folderOverride' || item.type === 'quickReplySet') {
        detail.append(authored(item.identifier), ' → ');
    }
    if (item.type === 'filterAvailable' || item.type === 'enableExtension') {
        detail.append(label(item.name === 'true' ? 'packOn' : 'packOff'));
    } else detail.append(authored(item.name));
    if (item.type === 'chatPreset' && item.sizes) {
        if (!item.outcome) {
            const hint = item.mode === 'overwrite' ? 'packOverwriteHint' : 'packCopyOnly';
            detail.append(node('div', label(hint), 'qs-pack-note'));
        }
        const { compact, request, formatted } = item.sizes;
        detail.append(node('div', label('packSizes') + ' · ' + [compact, request, formatted].join(' / '), 'qs-pack-note'));
        if (item.globalRegexRefs.length) {
            const refs = node('div', label('packReferences'), 'qs-pack-note');
            for (const key of item.globalRegexRefs) refs.append(' · ', authored(key));
            detail.append(refs);
        }
        if (item.hasScripts || item.globalRegexRefs.length) detail.append(node('div', label('packHooks'), 'qs-pack-note'));
    }
    return detail;
}
function button(key, handler) {
    const el = node('button', label(key), 'menu_button');
    el.type = 'button';
    el.onclick = handler;
    return el;
}
function downloadOriginal({ filename, bytes }, scope) {
    const file = node('a');
    file.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    file.download = filename;
    file.click();
    const revoke = scope.trackCleanup(() => URL.revokeObjectURL(file.href));
    scope.setTimeout(revoke, 1000);
}

function issue(error) {
    const code = error?.code === 'busy' ? 'packBusy' : error?.code;
    const line = node('div', label(code) || label('request-failed'), 'qs-pack-issue');
    if (error.name && !(error instanceof Error)) line.prepend(authored(error.name), ' · ');
    if (error.message && error.message !== error.code) line.append(' · ', authored(error.message));
    return line;
}

// A loaded but inactive Quick Reply extension can still save sets. An absent
// extension cannot import them. Keep this distinction in the final summary.
function warning(item) {
    return item.warning === 'quick-unavailable' ? 'quick-disabled' : item.warning;
}

async function showPack(file, importer, isBusy, { scope, canWrite, commitWrite }) {
    const existing = document.getElementById('quilvori-pack');
    if (existing?.open) return;
    existing?.remove();
    const dialog = node('dialog');
    dialog.id = 'quilvori-pack';
    const title = node('h3', label('packImport'));
    title.id = 'quilvori-pack-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const body = node('div', undefined, 'qs-pack-body');
    const status = node('div', label('packReading'));
    const backups = node('div', undefined, 'qs-pack-backups');
    status.setAttribute('role', 'status');
    const footer = node('footer');
    const lifetime = new AbortController();
    let ticket;
    function release() {
        if (ticket) importer.dispose(ticket);
        ticket = null;
    }
    const open = () => !lifetime.signal.aborted && dialog.open;
    const dismiss = scope.trackCleanup(() => {
        lifetime.abort();
        release();
        if (dialog.open) dialog.close();
        dialog.remove();
    });
    const close = button('packClose', dismiss);
    const apply = button('packApply', applySelected);
    apply.hidden = true;
    footer.append(close, apply);
    body.append(authored(file.name), status, backups);
    dialog.append(title, body, footer);
    dialog.onclose = dismiss;
    dialog.oncancel = event => { if (close.disabled) event.preventDefault(); };
    document.body.append(dialog);
    dialog.showModal();

    try {
        if (isBusy()) { status.textContent = label('packBusy'); return; }
        if (file.size > globalThis.TAStPack.maxBytes) { status.textContent = label('size'); return; }
        ticket = await importer.open(file, lifetime.signal);
        if (!open()) { release(); return; }
    } catch (error) {
        if (!open()) return;
        status.textContent = label(['size', 'duplicate', 'upgrade-required'].includes(error.code) ? error.code : 'packInvalid');
        return;
    }

    const controls = node('fieldset');
    const list = node('div', undefined, 'qs-pack-list');
    const mode = node('select'), target = node('select');
    const targetField = node('label', label('packTarget'));
    const hint = node('small');
    const skipped = new Set();
    const wanted = new Set(), selected = new Set(), states = new Map();
    let plan;
    if (ticket.summary.promptPresets?.length) {
        const modeField = node('label', label('packMode'));
        mode.append(new Option(label('packMerge'), 'inject'), new Option(label('packSave'), 'standalone'));
        let current, names = [];
        try { ({ current, names } = importer.targets()); }
        catch (error) { controls.append(issue(error)); }
        target.dataset.noTranslate = '';
        for (const name of names) target.add(new Option(name, name));
        if (names.includes(current)) target.value = current;
        else mode.value = 'standalone';
        mode.options[0].disabled = !names.length;
        modeField.append(mode);
        targetField.append(target);
        controls.append(modeField, targetField, hint);
        mode.onchange = target.onchange = preview;
    }
    controls.append(list);
    body.insertBefore(node('p', label('packTrust')), status);
    body.insertBefore(controls, status);
    await preview();

    function count() {
        // Preserve explicit exclusions while dependencies are unavailable.
        // Only effective selections reach the importer or the total.
        const unavailable = importer.blockedItems(plan, wanted);
        selected.clear();
        for (const [key, { check, locked, notice }] of states) {
            const reason = locked ? undefined : unavailable.get(key);
            check.disabled = locked || !!reason;
            check.checked = !check.disabled && wanted.has(key);
            if (check.checked) selected.add(key);
            notice.hidden = !reason;
            notice.textContent = reason ? label(reason) : '';
        }
        const conflicts = importer.conflicts(plan, selected);
        const blocked = new Set(conflicts.flatMap(item => item.keys));
        for (const [key, { state, action }] of states) {
            const value = blocked.has(key) ? 'conflict' : action;
            state.dataset.state = value;
            state.textContent = label(value);
        }
        status.replaceChildren(label('packSelected') + ' · ' + selected.size, ...conflicts.map(issue));
        apply.disabled = !selected.size || conflicts.length > 0;
    }

    function presetControls(item, check) {
        const detail = node('div'), description = node('label'), choice = node('select');
        check.id = 'quilvori-pack-' + item.key;
        description.htmlFor = check.id;
        description.append(describe(item));
        const field = node('label', label('packMode') + ' · ');
        choice.append(new Option(label('packCopy'), 'copy'), new Option(label('packOverwrite'), 'overwrite'));
        choice.disabled = choice.options[1].disabled = !item.canOverwrite;
        choice.value = item.mode;
        field.append(authored(item.originalName), choice);
        detail.append(description, field);
        if (item.overwriteReason) detail.append(node('div', label(item.overwriteReason), 'qs-pack-note'));
        choice.onchange = () => {
            try {
                const updated = importer.setChatPresetMode(plan, item.key, choice.value);
                description.replaceChildren(describe(updated));
                states.get(item.key).action = updated.state;
                count();
            } catch (error) {
                choice.value = item.mode;
                status.replaceChildren(issue(error));
            }
        };
        return detail;
    }

    async function preview() {
        if (!open()) return;
        apply.hidden = true;
        controls.disabled = true;
        mode.disabled = target.disabled = false;
        wanted.clear();
        selected.clear();
        states.clear();
        list.replaceChildren();
        targetField.hidden = mode.value !== 'inject';
        hint.textContent = label(targetField.hidden ? 'packSaveHint' : 'packMergeHint');
        status.textContent = label('packReading');
        try {
            // A retry always reopens the immutable File after the previous
            // worker was terminated. Never resume a partially consumed ticket.
            ticket ??= await importer.open(file, lifetime.signal);
            if (!open()) { release(); return; }
            plan = await importer.preview(ticket, { mode: mode.value || 'standalone', target: target.value });
            if (!open()) return;
            for (const item of plan.items) {
                const native = item.type === 'chatPreset' && !item.error;
                const row = node(native ? 'div' : 'label', undefined, 'qs-pack-row');
                row.dataset.kind = item.type;
                const check = node('input');
                check.type = 'checkbox';
                check.disabled = !!item.error || (item.state === 'unchanged' && !item.conditional);
                if (!check.disabled && !skipped.has(item.key) && !item.replaceCard && !item.requiresReplacement &&
                    !item.conflicts?.length && !item.manual) wanted.add(item.key);
                check.onchange = () => {
                    if (item.replaceCard) importer.confirmReplacement(plan, check.checked);
                    if (check.checked) { skipped.delete(item.key); wanted.add(item.key); }
                    else { skipped.add(item.key); wanted.delete(item.key); }
                    count();
                };
                const detail = native ? presetControls(item, check) : describe(item);
                row.append(check, detail);
                if (item.warning) detail.append(issue({ code: warning(item) }));
                if (item.error) detail.append(issue({ code: item.error, message: item.message }));
                else {
                    const state = node('strong');
                    const notice = node('div', undefined, 'qs-pack-note');
                    detail.append(notice);
                    states.set(item.key, { state, detail, check, locked: check.disabled, notice,
                        action: item.conditional ? 'packSuffix' : item.action ?? item.state });
                    row.append(state);
                }
                list.append(row);
            }
            apply.hidden = false;
            count();
        } catch (error) {
            release();
            if (open()) status.replaceChildren(issue(error));
        } finally {
            if (open()) controls.disabled = false;
        }
    }

    function activationButton(savedPlan, key, state, detail) {
        const feedback = node('div');
        feedback.setAttribute('aria-live', 'polite');
        const activate = button('packActivate', async () => {
            if (!open() || activate.disabled || controls.disabled || plan !== savedPlan || !canWrite()) return;
            const retry = status.querySelector('button');
            if (retry) retry.disabled = true;
            controls.disabled = close.disabled = activate.disabled = true;
            feedback.textContent = label('packActivating');
            try {
                await importer.activatePreset(savedPlan, key);
                if (!open() || !commitWrite()) return;
                state.dataset.state = 'packActivated';
                state.textContent = label('packActivated');
                feedback.textContent = '';
            } catch (error) {
                if (!open()) return;
                feedback.replaceChildren(issue({ code: error.code }));
                activate.disabled = ['stale', 'activate-unverified'].includes(error.code);
            } finally {
                if (open()) {
                    controls.disabled = close.disabled = false;
                    if (retry) retry.disabled = false;
                }
            }
        });
        detail.append(activate, feedback);
    }

    function showResults(results) {
        const saved = new Map(results.map(item => [item.key, item]));
        mode.disabled = target.disabled = true;
        for (const [key, { state, action, detail, check }] of states) {
            check.disabled = true;
            const item = saved.get(key);
            const outcome = item?.outcome || (action === 'unchanged' ? action : 'packSkipped');
            // A retry for a different item must not preselect another native
            // copy, especially when the first write may already have landed.
            if (['packApplied', 'refresh-failed', 'save-unconfirmed', 'payload-too-large', 'saved-as', 'preset-changed'].includes(outcome)) {
                skipped.add(key);
            }
            if (item) {
                const result = describe(item);
                if (item.type === 'chatPreset' && outcome === 'packApplied') activationButton(plan, key, state, result);
                detail.replaceWith(result);
            }
            state.dataset.state = outcome;
            state.textContent = outcome === 'packApplied' ? label('packRefreshed') : label(outcome);
        }
        // The review inputs stay locked. Only the new receipt buttons are live.
        controls.disabled = false;
    }

    async function applySelected() {
        if (!open() || apply.disabled || apply.hidden || !selected.size || !canWrite()) return;
        if (isBusy()) { status.textContent = label('busy-skipped') + ' · ' + selected.size; return; }
        close.disabled = controls.disabled = apply.disabled = true;
        status.textContent = label('packWriting');
        let refreshSprites, quickEnabled;
        try {
            const result = await importer.apply(plan, new Set(selected), ({ applied, pending, name }) => {
                if (!open()) return;
                status.replaceChildren(label('packApplied') + ' · ' + applied,
                    issue({ name, code: 'packPending', message: String(pending) }));
            }, (rows, flags) => {
                if (!open()) return;
                ({ refreshSprites, quickEnabled } = flags);
                showResults(rows);
            });
            if (!open() || (result.applied && !commitWrite())) return;
            status.replaceChildren(label('packApplied') + ' · ' + result.applied, ...result.errors.map(issue));
            for (const { backup, name } of result.errors) {
                if (!backup) continue;
                const save = button('packDownload', () => { if (open()) downloadOriginal(backup, scope); });
                save.append(' · ', authored(backup.filename));
                const recovery = node('div', undefined, 'qs-pack-issue');
                recovery.append(authored(name), save);
                backups.append(recovery);
            }
            if (result.errors.some(error => ['save-failed', 'busy-skipped', 'request-timeout'].includes(error.code))) {
                status.append(button('packRetry', preview));
            }
            const notices = new Set();
            if (refreshSprites) notices.add('packReopen');
            for (const item of plan.items) {
                if (item.error === 'quick-unavailable') notices.add(item.error);
                if (item.type === 'quick' && selected.has(item.key) && quickEnabled === false) notices.add('quick-disabled');
                if (item.warning && selected.has(item.key) && quickEnabled !== true) notices.add(warning(item));
            }
            for (const code of notices) status.append(issue({ code }));
        } catch (error) {
            if (open()) status.replaceChildren(issue(error));
        } finally {
            // A partial write invalidates the preview. Keep warnings in view and
            // never submit the old selection again, even on a delayed double tap.
            release();
            if (open()) {
                apply.hidden = true;
                close.disabled = false;
                status.scrollIntoView({ block: 'nearest' });
                close.focus();
            }
        }
    }
}

function drawer(scope, id, title) {
    const settings = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!settings || document.getElementById(id)) return;
    const container = scope.trackNode(node('div', undefined, 'inline-drawer'));
    container.id = id;
    const header = node('div', undefined, 'inline-drawer-toggle inline-drawer-header');
    const icon = node('div', undefined, 'inline-drawer-icon fa-solid fa-circle-chevron-down down');
    icon.setAttribute('aria-label', label(title));
    header.append(node('b', label(title)), icon);
    const content = node('div', undefined, 'inline-drawer-content');
    container.append(header, content);
    settings.append(container);
    return content;
}

// The shell keeps the switches available even when all features are off.
export function mountModuleSettings(runtime) {
    if (!globalThis.document) return;
    const scope = createScope();
    const content = drawer(scope, 'quilvori-module-settings', 'companionModules');
    if (!content) return;
    for (const [id, title] of [['story', 'choices'], ['packImport', 'packImport'], ['presetDrawer', 'presetDrawer'],
        ['clicheRadar', 'clicheRadar'], ['presetDiagnostics', 'presetDiagnostics']]) {
        const line = node('label'), check = node('input'), status = node('small');
        check.type = 'checkbox';
        check.dataset.qsModule = id;
        status.setAttribute('role', 'status');
        const update = () => {
            const { enabled, reason } = runtime.state(id);
            check.checked = enabled;
            status.textContent = reason ? label(reason) : '';
            status.hidden = !reason;
        };
        scope.onDom(check, 'change', () => runtime.toggleModule(id, check.checked));
        scope.trackCleanup(runtime.subscribe(update));
        line.append(check, label(title));
        content.append(line, status);
        update();
    }
    return scope.dispose;
}

export function mountPackPanel(importer, isBusy, { scope = createScope(), canWrite = () => true, commitWrite = () => true } = {}) {
    if (!scope.isActive() || document.getElementById('quilvori-pack-file')) return () => {};
    const picker = scope.trackNode(node('input'));
    picker.id = 'quilvori-pack-file';
    picker.hidden = true;
    picker.type = 'file';
    picker.accept = '.quilvori-st.json,application/json';
    document.body.append(picker);
    const show = file => showPack(file, importer, isBusy, { scope, canWrite, commitWrite });
    scope.onDom(picker, 'change', () => {
        const file = picker.files[0];
        picker.value = '';
        if (file && canWrite()) return show(file);
    });
    // ST normally treats dropped JSON files as characters. Intercept only a
    // single Quilvori pack and leave its other drop targets alone.
    scope.onDom(document, 'drop', event => {
        const files = event.dataTransfer?.files;
        if (files?.length !== 1 || !files[0].name.toLowerCase().endsWith('.quilvori-st.json')) return;
        event.preventDefault();
        event.stopPropagation();
        document.body.classList.remove('dragover');
        if (canWrite()) return show(files[0]);
    }, true);

    const content = drawer(scope, 'quilvori-pack-settings', 'packImport');
    const browse = scope.guard(() => { if (canWrite()) picker.click(); });
    content?.append(node('p', label('packDrop')), button('packBrowse', browse));
    const menu = document.getElementById('extensionsMenu');
    if (menu) {
        const entry = scope.trackNode(node('div', undefined, 'list-group-item flex-container flexGap5'));
        entry.id = 'quilvori-pack-wand';
        entry.setAttribute('role', 'button');
        entry.append(node('i', undefined, 'fa-solid fa-file-import extensionsMenuExtensionButton'), node('span', label('packImport')));
        scope.onDom(entry, 'click', browse);
        menu.append(entry);
    }
    return scope.dispose;
}
