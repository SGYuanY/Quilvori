import { createRuntime, isHostGenerating, isHostSaving, sharedHub } from './runtime.js';
import { mountModuleSettings, mountPackPanel } from './pack-panel.js';

async function loadHost() {
    const [legacy, user, extensions] = await Promise.all([
        import('../../../../script.js').catch(() => ({})),
        import('../../../user.js').catch(() => ({})),
        import('../../../extensions.js').catch(() => ({})),
    ]);
    return { legacy, getProfileId: () => user.getCurrentUserHandle?.(), getExtensionNames: () => extensions.extensionNames };
}

async function loadStory() {
    const [{ mountStory }, worldInfo, openai, chats, bookmarks, utils, regex] = await Promise.all([
        import('./story-module.js'), import('../../../world-info.js'), import('../../../openai.js'),
        import('../../../chats.js'), import('../../../bookmarks.js'), import('../../../utils.js'), import('../../regex/engine.js'),
    ]);
    return context => mountStory({ ...context, worldInfo, openai, chats, bookmarks, utils, regex });
}

async function loadPack() {
    const [{ createImporter }, worldInfo, openai] = await Promise.all([
        import('./importer.js'), import('../../../world-info.js'), import('../../../openai.js'),
    ]);
    return context => {
        const { getContext, host, activity, readOnly, active, canWrite } = context;
        if (readOnly) return;
        const busy = () => !canWrite() || !!activity.story || !!activity.presetDrawer || isHostGenerating(getContext(), host.legacy)
            || isHostSaving(getContext(), host.legacy);
        // A job can retain its original context across a POST. Check that
        // context again when a delayed response tries to refresh ST's UI.
        function requireActive() {
            if (!active()) throw Object.assign(Error('stale'), { code: 'stale' });
        }
        const lifetime = {
            get(target, key) {
                requireActive();
                return target[key];
            },
        };
        const cache = worldInfo.worldInfoCache;
        const importer = createImporter(() => {
            requireActive();
            return new Proxy(getContext(), lifetime);
        }, busy, {
            openai, saveSettings: host.legacy?.saveSettings,
            worldInfoCache: cache && {
                get: name => cache.get(name),
                has: name => cache.has(name),
                set(name, value) { requireActive(); cache.set(name, value); },
            },
        });
        // The importer checks busy() again inside each job. Keep its own lock
        // separate so the drawer also yields to an import already in progress.
        const release = () => {
            if (activity.packImport === context.scope) delete activity.packImport;
        };
        context.scope.trackCleanup(release);
        const exclusive = run => async (...args) => {
            if (activity.packImport || busy()) throw Object.assign(Error('busy'), { code: 'busy' });
            activity.packImport = context.scope;
            try { return await run(...args); }
            finally { release(); }
        };
        return mountPackPanel({ ...importer, apply: exclusive(importer.apply),
            activatePreset: exclusive(importer.activatePreset) }, busy, context);
    };
}

async function loadPresetDrawer() {
    const [{ mountPresetDrawer }, openai] = await Promise.all([import('./preset-drawer.js'), import('../../../openai.js')]);
    return context => mountPresetDrawer({ ...context, openai, reason: context.getModuleState('presetDrawer').reason });
}

async function loadClicheRadar() {
    const [{ mountClicheRadar }] = await Promise.all([import('./cliche-radar.js'), import('./text-analysis.js')]);
    return mountClicheRadar;
}

async function loadPresetDiagnostics() {
    const [{ mountPresetDiagnostics }, openai, regex] = await Promise.all([
        import('./preset-diagnostics.js'), import('../../../openai.js').catch(() => ({})),
        import('../../regex/engine.js').catch(() => null),
    ]);
    return context => mountPresetDiagnostics({ ...context, openai, regex });
}

// Runtime v1 asks for both rights. Read-only modules never contend for
// a write lease, read a revision or remount when a writer releases it.
const displayOnly = new Set(['cliche-radar', 'preset-diagnostics']);
function displayOnlyHub(hub) {
    const readOnly = Object.freeze({ status: 'read-only' });
    const skipWrite = claim => displayOnly.has(claim.featureId) && claim.right === 'write';
    return {
        __proto__: hub,
        acquire: claim => skipWrite(claim) ? readOnly : hub.acquire(claim),
        release: lease => lease !== readOnly && hub.release(lease),
        subscribe: listener => hub.subscribe(change => { if (!skipWrite(change)) listener(change); }),
    };
}

export function mountCompanion({ loaders = {}, modules = {}, ...options } = {}) {
    const activity = {};
    let currentHost, loadId = 0;
    const feature = (featureId, load) => ({
        featureId,
        async load(host) {
            const mount = await load(host);
            return context => mount({ ...context, activity, getModuleState: runtime.state });
        },
    });
    const runtime = createRuntime({
        mountSettings: mountModuleSettings,
        ...options,
        async loadHost() {
            const id = ++loadId;
            const host = await (options.loadHost ?? loaders.host ?? loadHost)();
            if (id === loadId) currentHost = host;
            return host;
        },
        get hub() {
            return displayOnlyHub(options.hub ?? sharedHub({ ...currentHost, getContext: options.getContext }));
        },
        modules: {
            story: { ...feature('story', loaders.story ?? loadStory), supports: work => work.workId.startsWith('character:') },
            packImport: feature('pack-import', loaders.packImport ?? loadPack),
            presetDrawer: feature('preset-drawer', loaders.presetDrawer ?? loadPresetDrawer),
            clicheRadar: feature('cliche-radar', loaders.clicheRadar ?? loadClicheRadar),
            presetDiagnostics: {
                ...feature('preset-diagnostics', loaders.presetDiagnostics ?? loadPresetDiagnostics),
                supports() {
                    const events = (options.getContext?.() ?? globalThis.SillyTavern?.getContext())?.eventTypes;
                    return !!(events?.GENERATION_STARTED && (events.CHAT_COMPLETION_PROMPT_READY ||
                        events.CHAT_COMPLETION_SETTINGS_READY || events.GENERATE_AFTER_DATA));
                },
            },
            ...modules,
        },
    });
    runtime.mount();
    return runtime;
}

export const companion = globalThis.document && globalThis.SillyTavern?.getContext ? mountCompanion() : null;
