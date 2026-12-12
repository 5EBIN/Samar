'use client';
// What a tool page needs offline, and whether it is all in the service worker's caches (Sebin's offline rules, 2026-12-11).
// After a tool's engine runs once, the page records the same-origin files it and its worker used (code, vendor
// libraries, model files). "Works offline" is shown only when the page and every recorded file are in the cache.
// Nothing here leaves the device: the record is in localStorage, the check is caches.match.
import { routeFor } from '@/sw/rules';

const KEY = 'lk-offline-v1';
type Store = Record<string, string[]>;

const origin = () => location.origin;
function load(): Store {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v as Store : {}; } catch { return {}; }
}

/** Same-origin URLs worth caching, as paths, in a stable order. Exported for tests. */
export function cacheablePaths(urls: Iterable<string>, base: string): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    let url: URL;
    try { url = new URL(u, base); } catch { continue; }
    const kind = routeFor({ url: url.href, method: 'GET', mode: 'no-cors', headers: { get: () => null } }, base);
    if (kind === 'static' || kind === 'models') out.add(url.pathname);
  }
  return [...out].sort();
}

// Every page loads DOMPurify from /vendor, and workers start through Localkit's own boot file there. Neither is an engine
// run, so neither may mark a tool as used: the page would claim "Works offline" before its engine ever ran.
const PAGE_WIDE = ['/vendor/dompurify/', '/vendor/localkit/'];
/** Whether a loaded file belongs to a tool engine (pdf.js, OCR, ONNX), so that loading it counts as engine use. */
export function isEngineFile(url: string, base: string): boolean {
  let p: string;
  try { const u = new URL(url, base); if (u.origin !== new URL(base).origin) return false; p = u.pathname; } catch { return false; }
  return p.startsWith('/vendor/') && !PAGE_WIDE.some(w => p.startsWith(w));
}

const pageResources = () => (typeof performance === 'undefined' ? [] : performance.getEntriesByType('resource').map(e => e.name));

/** Called after an engine run succeeds: remembers what this page and the engine worker fetched. */
export function noteEngineUse(workerUrls: string[] = []) {
  try {
    const s = load(), path = location.pathname;
    s[path] = [...new Set([...(s[path] ?? []), ...cacheablePaths([...pageResources(), ...workerUrls], origin())])].sort();
    localStorage.setItem(KEY, JSON.stringify(s));
    // Ask the browser to keep the caches once the first model file is saved (persist() exists only in windows).
    if (s[path]!.some(p => p.startsWith('/models/'))) void requestPersist();
    window.dispatchEvent(new Event('lk-offline'));
  } catch { /* private mode or storage full: the status just stays "needs one online use" */ }
}
export const recordedFor = (path: string) => load()[path];
export const recordedPaths = () => Object.keys(load());

export type OfflineState = 'unknown' | 'ready' | 'needs-use' | 'unsupported';

/** Whether a page works offline now: its HTML, the files it loaded and, for engine tools, the recorded engine files. */
export async function offlineStatus(path: string, needsEngine: boolean, extra: string[] = []): Promise<OfflineState> {
  if (typeof caches === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported';
  const rec = recordedFor(path);
  if (needsEngine && !rec) return 'needs-use';
  const want = [path, ...(rec ?? []), ...cacheablePaths(extra, origin())];
  for (const p of want) if (!(await caches.match(p, { ignoreSearch: true }))) return 'needs-use'; // precache keys carry a revision query
  return 'ready';
}

/** Asks the browser to keep the caches when space runs low. Called after the first model is saved. */
export async function requestPersist(): Promise<boolean> {
  try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { return false; }
}
