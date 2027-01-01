import React from 'react';

// An admin page whose code is its own file, fetched when it's first opened (or quietly
// beforehand, below). After a publish the old files are gone, so a tab left open from before
// can't fetch a page it hasn't opened yet: it reloads itself once, on the same screen, to
// get the new version.

type Load = () => Promise<{ default: React.ComponentType<any> }>;
const pages: Load[] = [];
const RELOADED = 'mt:admin:reloaded';

const Failed: React.FC = () => (
    <div className="pt-20 lg:pt-8 p-4 md:px-8 text-sm text-text-subtle">
        This page didn’t load. Check your connection, then{' '}
        <button onClick={() => window.location.reload()} className="text-lilac hover:underline">reload</button>.
    </div>
);

export function lazyPage<P>(load: () => Promise<{ default: React.ComponentType<P> }>) {
    pages.push(load as Load);
    return React.lazy(() => load().catch(() => {
        let last = Date.now(); // (storage blocked: no reload, so it can't go round and round)
        try { last = Number(sessionStorage.getItem(RELOADED)) || 0; } catch { /* as above */ }
        if (navigator.onLine && Date.now() - last > 60_000) {
            try {
                sessionStorage.setItem(RELOADED, String(Date.now()));
                window.location.reload();
                return new Promise<never>(() => { /* the page is on its way out */ });
            } catch { /* say so instead */ }
        }
        return { default: Failed as React.ComponentType<P> };
    }));
}

/** the other pages' code, one at a time once the first screen has settled, so opening one is instant */
export function fetchPagesQuietly() {
    let stop = false;
    const t = window.setTimeout(async () => {
        for (const load of pages) {
            if (stop) return;
            try { await load(); } catch { return; /* asked for again when it's opened */ }
        }
    }, 4000);
    return () => { stop = true; clearTimeout(t); };
}
