// Rendered pages near the current spread (PLAN.md section 4): an LRU cache of at most `size` entries,
// filled one render at a time in the order last asked for. Values come from `render(n, signal)` and go to
// `dispose(value)` when they fall out of the cache or it is cleared; `ready(n)` and `failed(n, error)` report
// each render. Free of WebGL and pdf.js, so it is unit-tested with fakes.
export function pageCache({ render, dispose, ready, failed, size = 40 }) {
  const cache = new Map(); // page → value, least recently used first
  const broken = new Set(); // pages whose render failed: not retried until clear()
  let wanted = [];
  let busy = null; // { n, controller } of the render in progress

  const touch = (n) => {
    const v = cache.get(n);
    cache.delete(n);
    cache.set(n, v);
  };

  // Keep at most `size`, dropping the least recently used page that isn't wanted now.
  function evict() {
    for (const n of cache.keys()) {
      if (cache.size <= size) return;
      if (wanted.includes(n)) continue;
      dispose(cache.get(n));
      cache.delete(n);
    }
  }

  async function next() {
    if (busy) return;
    const n = wanted.find((p) => !cache.has(p) && !broken.has(p));
    if (n === undefined) return;
    const me = (busy = { n, controller: new AbortController() });
    const { signal } = me.controller;
    try {
      const value = await render(n, signal);
      if (signal.aborted) dispose(value);
      else {
        cache.set(n, value);
        evict();
        ready(n);
      }
    } catch (e) {
      if (!signal.aborted) {
        broken.add(n);
        failed(n, e);
      }
    }
    if (busy === me) busy = null;
    next();
  }

  return {
    // The rendered page, or undefined while it isn't.
    get: (n) => cache.get(n),
    // Render these pages, most important first. A render in progress for a page no longer wanted is cancelled.
    want(pages) {
      wanted = pages;
      for (const n of [...pages].reverse()) if (cache.has(n)) touch(n);
      if (busy && !pages.includes(busy.n)) busy.controller.abort();
      next();
    },
    // Everything still to render among the wanted pages, failed ones excluded.
    pending: () => wanted.filter((n) => !cache.has(n) && !broken.has(n)),
    // Drop every page and cancel the render in progress, e.g. when the file or the bleed changes.
    clear() {
      busy?.controller.abort();
      busy = null;
      for (const v of cache.values()) dispose(v);
      cache.clear();
      broken.clear();
      wanted = [];
    },
  };
}
