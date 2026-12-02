import { describe, it, expect, vi } from 'vitest';
import { isStaleBuildError, reloadOnceForNewBuild } from './ErrorBoundary';

/** After a deploy, an open tab's page files are gone: reload into the new build, once. */
describe('stale build after a deploy', () => {
    it('recognises the browsers\' "page file missing" errors, and nothing else', () => {
        for (const m of [
            'Failed to fetch dynamically imported module: https://business.bookplus.pro/assets/ProviderAccount-abc123.js',
            'Importing a module script failed.',
            'error loading dynamically imported module',
            'Unable to preload CSS for /assets/x.css',
        ]) expect(isStaleBuildError(new Error(m))).toBe(true);
        expect(isStaleBuildError(new Error("Cannot read properties of undefined (reading 'map')"))).toBe(false);
        expect(isStaleBuildError(null)).toBe(false);
    });

    it('reloads once, and not again within a minute (then the error screen shows)', () => {
        const store = new Map();
        const win = { sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, location: { reload: vi.fn() } };
        expect(reloadOnceForNewBuild(win)).toBe(true);
        expect(reloadOnceForNewBuild(win)).toBe(false);
        expect(win.location.reload).toHaveBeenCalledTimes(1);
        store.set('bp_stale_build_reload', String(Date.now() - 61 * 1000));
        expect(reloadOnceForNewBuild(win)).toBe(true);
    });
});
