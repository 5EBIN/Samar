/// <reference lib="webworker" />
// Service worker (Serwist). Same-origin only; it never fetches from another origin and never caches a user's files.
// The rules are in sw/rules.ts: a small precache (app shell, home, /offline), pages stale-while-revalidate, engines and
// vendor files cache-first on first use. Model files are not touched here: core/model-store.ts keeps them.
import { CacheFirst, NetworkOnly, Serwist, StaleWhileRevalidate, type PrecacheEntry, type RouteHandlerCallbackOptions } from 'serwist';
import { cachesFor, carriesOver, routeFor, staleCaches } from './rules';

declare const self: ServiceWorkerGlobalScope & { __SW_MANIFEST: (PrecacheEntry | string)[] | undefined };

// scripts/build-sw.mjs puts the build id here.
const BUILD = '__LK_BUILD__';
const CACHES = cachesFor(BUILD);
const origin = self.location.origin;
const pages = new StaleWhileRevalidate({ cacheName: CACHES.pages });
const statics = new CacheFirst({ cacheName: CACHES.static });

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: { cleanupOutdatedCaches: true, ignoreURLParametersMatching: [/.*/] },
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching: [
    {
      matcher: ({ request }) => routeFor(request, origin) === 'pages',
      // A page never visited, with no network: the offline page, which lists the tools that are ready offline.
      handler: async (o: RouteHandlerCallbackOptions) => {
        try { return await pages.handle(o); } catch (e) {
          if (o.request.mode === 'navigate') { const r = await serwist.matchPrecache('/offline.html'); if (r) return r; }
          throw e;
        }
      },
    },
    {
      matcher: ({ request }) => routeFor(request, origin) === 'static',
      // A worker's script is handed over as a new Response (Sebin 12-17, reload banner that came back after Reload).
      // A Response read from the cache keeps the URL it was first fetched with, fragment included, and a worker takes
      // its self.location from the response. Turbopack's worker bootstrap (/vendor/localkit/…/worker-boot.js#params=…)
      // reads its chunk list from that fragment, so a cached copy started the worker with an older build's chunks:
      // the build check failed and every tool asked for a reload again. A new Response has no URL of its own, so the
      // worker gets this request's URL, with this page's chunk list.
      handler: async (o: RouteHandlerCallbackOptions) => {
        const r = await statics.handle(o);
        const d = o.request.destination;
        return d === 'worker' || d === 'sharedworker' ? new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers }) : r;
      },
    },
    { matcher: ({ request }) => routeFor(request, origin) === 'models', handler: new NetworkOnly() },
  ],
});
serwist.addEventListeners();

// When this build takes over (Sebin 12-16): older builds' page and code caches are deleted, so no tab gets an older
// build's pages or engine code again. /vendor/ files (versioned paths) move to this build's cache first, so large
// libraries are not downloaded again. The model cache is not touched.
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const old = staleCaches(await caches.keys(), BUILD);
    const into = await caches.open(CACHES.static);
    for (const name of old) {
      if (name.includes('-static-')) {
        const from = await caches.open(name);
        for (const req of await from.keys()) {
          if (!carriesOver(req.url) || (await into.match(req))) continue;
          const res = await from.match(req);
          if (res) await into.put(req, res);
        }
      }
      await caches.delete(name);
    }
  })().catch(() => { /* a failed clean-up leaves old caches; it runs again with the next build */ }));
});
