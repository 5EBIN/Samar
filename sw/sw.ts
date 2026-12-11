/// <reference lib="webworker" />
// Service worker (Serwist): precaches the whole static site so every tool works offline after the first visit.
// Same-origin only. It never fetches anything from another origin and never caches a user's files.
import { CacheFirst, NetworkFirst, Serwist, type PrecacheEntry } from 'serwist';

declare const self: ServiceWorkerGlobalScope & { __SW_MANIFEST: (PrecacheEntry | string)[] | undefined };

const sameOrigin = (url: URL) => url.origin === self.location.origin;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: { cleanupOutdatedCaches: true, ignoreURLParametersMatching: [/.*/] },
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching: [
    { matcher: ({ request, url }) => sameOrigin(url) && request.mode === 'navigate', handler: new NetworkFirst({ cacheName: 'pages', networkTimeoutSeconds: 3 }) },
    { matcher: ({ url }) => sameOrigin(url) && /^\/(?:vendor|legacy|_next\/static|_inline|models)\//.test(url.pathname), handler: new CacheFirst({ cacheName: 'static' }) },
  ],
});
serwist.addEventListeners();
