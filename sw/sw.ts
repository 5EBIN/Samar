/// <reference lib="webworker" />
// Service worker (Serwist). Same-origin only; it never fetches from another origin and never caches a user's files.
// The rules are in sw/rules.ts: a small precache (app shell, home, /offline), pages stale-while-revalidate, engines and
// vendor files cache-first on first use. Model files are not touched here: core/model-store.ts keeps them.
import { CacheFirst, NetworkOnly, Serwist, StaleWhileRevalidate, type PrecacheEntry, type RouteHandlerCallbackOptions } from 'serwist';
import { CACHES, routeFor } from './rules';

declare const self: ServiceWorkerGlobalScope & { __SW_MANIFEST: (PrecacheEntry | string)[] | undefined };

const origin = self.location.origin;
const pages = new StaleWhileRevalidate({ cacheName: CACHES.pages });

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
    { matcher: ({ request }) => routeFor(request, origin) === 'static', handler: new CacheFirst({ cacheName: CACHES.static }) },
    { matcher: ({ request }) => routeFor(request, origin) === 'models', handler: new NetworkOnly() },
  ],
});
serwist.addEventListeners();
