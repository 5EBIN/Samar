// Which caching rule the service worker applies to a request (Sebin, 2026-12-11, after Workbox, web.dev and Chrome guidance).
//   precache  the app shell: global CSS and JS, fonts, the home page and /offline (decided at build time, scripts/sw-shell.mjs)
//   pages     tool pages, guides, blog and other pages, and their client-navigation payloads: stale-while-revalidate
//   static    engines, vendor libraries and other versioned files: cache-first on first use
//   models    model files: left to the page and worker code, which keep them in the Cache API after a sha256 check
//   none      everything else (other origins, the service worker itself, non-GET requests): not handled
export type SwRoute = 'pages' | 'static' | 'models' | 'none';

// Pages and static files are kept per build (Sebin 12-16): a new build's service worker deletes the older builds' caches
// when it takes over, so no tab is served an older build's pages or code after an update. Models stay in one cache that
// outlives builds (their URLs carry a version and their sha256 is checked before every use).
export const MODELS_CACHE = 'lk-models-v1';
export const cachesFor = (build: string) => ({ pages: `lk-pages-${build}`, static: `lk-static-${build}`, models: MODELS_CACHE });
/** The caches an older build left: pages and static caches of any other build, including the unversioned -v1 ones. */
export const staleCaches = (names: string[], build: string) => {
  const keep = cachesFor(build);
  return names.filter(n => /^lk-(?:pages|static)-/.test(n) && n !== keep.pages && n !== keep.static);
};
/** Files worth moving from an older build's static cache: /vendor/ files, whose paths carry a version or a content hash. */
export const carriesOver = (url: string) => { try { return new URL(url).pathname.startsWith('/vendor/'); } catch { return false; } };
/** Where an open tab asks which build is deployed (scripts/build-sw.mjs writes it; vercel.json serves it no-store). */
export const VERSION_URL = '/version.json';
const STATIC = /^\/(?:_next\/static|_inline|vendor)\//;

export function routeFor(req: { url: string; method?: string; mode?: string; headers?: { get(name: string): string | null } }, origin: string): SwRoute {
  const url = new URL(req.url);
  if (url.origin !== origin || (req.method ?? 'GET') !== 'GET') return 'none';
  const p = url.pathname;
  if (p === '/sw.js' || p === VERSION_URL) return 'none';
  if (p.startsWith('/models/')) return 'models';
  if (STATIC.test(p)) return 'static';
  if (req.mode === 'navigate') return 'pages';
  // Next's client navigation fetches a page's payload (a .txt file, sent with an RSC header).
  if (req.headers?.get('RSC') === '1' || (p.endsWith('.txt') && !p.startsWith('/licenses/') && p !== '/robots.txt' && p !== '/llms.txt')) return 'pages';
  return 'none';
}
