// Which caching rule the service worker applies to a request (Sebin, 2026-12-11, after Workbox, web.dev and Chrome guidance).
//   precache  the app shell: global CSS and JS, fonts, the home page and /offline (decided at build time, scripts/sw-shell.mjs)
//   pages     tool pages, guides, blog and other pages, and their client-navigation payloads: stale-while-revalidate
//   static    engines, vendor libraries and other versioned files: cache-first on first use
//   models    model files: left to the page and worker code, which keep them in the Cache API after a sha256 check
//   none      everything else (other origins, the service worker itself, non-GET requests): not handled
export type SwRoute = 'pages' | 'static' | 'models' | 'none';

export const CACHES = { pages: 'lk-pages-v1', static: 'lk-static-v1', models: 'lk-models-v1' } as const;
const STATIC = /^\/(?:_next\/static|_inline|vendor|legacy)\//;

export function routeFor(req: { url: string; method?: string; mode?: string; headers?: { get(name: string): string | null } }, origin: string): SwRoute {
  const url = new URL(req.url);
  if (url.origin !== origin || (req.method ?? 'GET') !== 'GET') return 'none';
  const p = url.pathname;
  if (p === '/sw.js') return 'none';
  if (p.startsWith('/models/')) return 'models';
  if (STATIC.test(p)) return 'static';
  if (req.mode === 'navigate') return 'pages';
  // Next's client navigation fetches a page's payload (a .txt file, sent with an RSC header).
  if (req.headers?.get('RSC') === '1' || (p.endsWith('.txt') && !p.startsWith('/licenses/') && p !== '/robots.txt' && p !== '/llms.txt')) return 'pages';
  return 'none';
}
