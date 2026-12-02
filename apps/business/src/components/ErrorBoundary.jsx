import React from 'react';
import { reportError } from '../utils/errorReporter';

// After a deploy, a tab opened before it still asks for the old build's page
// files, which are gone: loading a page then fails ("Failed to fetch
// dynamically imported module" and friends). Reloading picks up the new build.
// Done once automatically; a second failure within a minute shows the screen.
const STALE_BUILD = /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk [\w-]+ failed/i;
const RELOADED_AT = 'bp_stale_build_reload';
export const isStaleBuildError = (error) => STALE_BUILD.test(String(error?.message || error || ''));
export const reloadOnceForNewBuild = (win = window) => {
    let last = 0;
    try { last = Number(win.sessionStorage.getItem(RELOADED_AT)) || 0; } catch { /* private mode */ }
    if (Date.now() - last < 60 * 1000) return false;
    try { win.sessionStorage.setItem(RELOADED_AT, String(Date.now())); } catch { /* private mode */ }
    win.location.reload();
    return true;
};

// Catches render-time crashes anywhere below it so a single broken component
// shows a friendly recovery screen instead of a blank white page — and reports
// the error so we find out it happened. (Event-handler / async errors are caught
// separately by the window handlers in errorReporter.)
class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error) {
        // A page of the previous build: reload into the new one instead of an error screen.
        if (isStaleBuildError(error) && reloadOnceForNewBuild()) return;
        reportError(error, 'render');
    }

    render() {
        if (!this.state.hasError) return this.props.children;

        return (
            <div style={{
                minHeight: '100dvh', display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center', textAlign: 'center',
                padding: '2rem', gap: '0.5rem', background: 'var(--off-white)', color: 'var(--charcoal)',
                fontFamily: 'var(--font-body)',
            }}>
                <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem', fontWeight: 600, margin: 0 }}>
                    Something went wrong
                </h1>
                <p style={{ color: 'var(--text-muted)', maxWidth: '32ch', margin: '0.25rem 0 1.25rem' }}>
                    Sorry — that page hit an unexpected error. Reloading usually fixes it.
                </p>
                <button className="btn-primary" onClick={() => window.location.reload()}>
                    Reload
                </button>
            </div>
        );
    }
}

export default ErrorBoundary;
