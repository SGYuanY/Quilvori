import { createRuntime, isHostGenerating, isHostSaving } from './runtime.js';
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
        const busy = () => !canWrite() || !!activity.story || isHostGenerating(getContext(), host.legacy)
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
        return mountPackPanel(importer, busy, context);
    };
}

export function mountCompanion({ loaders = {}, modules = {}, ...options } = {}) {
    const activity = {};
    const feature = (featureId, load) => ({
        featureId,
        async load(host) {
            const mount = await load(host);
            return context => mount({ ...context, activity });
        },
    });
    const runtime = createRuntime({
        loadHost: loaders.host ?? loadHost,
        mountSettings: mountModuleSettings,
        ...options,
        modules: {
            story: { ...feature('story', loaders.story ?? loadStory), supports: work => work.workId.startsWith('character:') },
            packImport: feature('pack-import', loaders.packImport ?? loadPack),
            ...modules,
        },
    });
    runtime.mount();
    return runtime;
}

export const companion = globalThis.document && globalThis.SillyTavern?.getContext ? mountCompanion() : null;
