// Model files in the Cache API (Sebin, 2026-12-11): versioned, immutable URLs under /models/v1, a sha256 check before
// every use, large files fetched in parallel byte ranges with progress and cancel. Works in the page and in workers.
// Nothing here goes to another origin: a model URL must be same-origin and under /models/.
import { MODELS_CACHE } from '@/sw/rules';
import { IntegrityError } from '@/engines/types';

export const CHUNK_THRESHOLD = 8 * 1024 * 1024;
export const PARTS = 4;
export class ModelError extends Error {}
export type ModelFile = { url: string; sha256: string; size?: number };
type Opts = { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; parts?: number };

/** Model URLs read in this scope, so a page can tell which files a tool depends on (core/offline.ts). */
export const usedModelUrls = new Set<string>();

const here = () => (globalThis as { location?: { origin: string } }).location?.origin ?? 'http://localhost';
export function checkModelUrl(url: string): string {
  const u = new URL(url, here());
  if (u.origin !== here() || !u.pathname.startsWith('/models/')) throw new ModelError(`Not a model file of this site: ${url}`);
  return u.pathname;
}

export async function sha256Hex(b: Uint8Array | ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', b as BufferSource);
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function readAll(r: Response, onChunk: (n: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); onChunk(b.length); return b; }
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    if (signal?.aborted) { await reader.cancel(); throw signal.reason ?? new DOMException('Cancelled', 'AbortError'); }
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); n += value.length; onChunk(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Downloads one file: in parallel byte ranges when it is large and the server honours ranges, else in one stream. */
export async function download(path: string, size: number | undefined, o: Opts = {}): Promise<Uint8Array> {
  o.signal?.throwIfAborted();
  let done = 0;
  const tick = (n: number) => { done += n; o.onProgress?.(done, size ?? 0); };
  const parts = Math.max(1, o.parts ?? PARTS);
  if (size && size >= CHUNK_THRESHOLD && parts > 1) {
    const ctl = new AbortController();
    const stop = () => ctl.abort(o.signal?.reason);
    o.signal?.addEventListener('abort', stop, { once: true });
    if (o.signal?.aborted) stop();
    const step = Math.ceil(size / parts);
    try {
      const pieces = await Promise.all(Array.from({ length: parts }, async (_, i) => {
        const a = i * step, b = Math.min(size, a + step) - 1;
        const r = await fetch(path, { headers: { Range: `bytes=${a}-${b}` }, signal: ctl.signal, credentials: 'same-origin', cache: 'no-store' });
        if (r.status !== 206) { await r.body?.cancel(); throw new ModelError('no-ranges'); }
        const bytes = await readAll(r, tick, ctl.signal);
        if (bytes.length !== b - a + 1) throw new ModelError(`A part of ${path} came back the wrong size.`);
        return { a, bytes };
      }));
      const out = new Uint8Array(size);
      for (const p of pieces) out.set(p.bytes, p.a);
      return out;
    } catch (e) {
      ctl.abort();
      if (!(e instanceof ModelError && e.message === 'no-ranges')) throw e;
      done = 0; // the server sent whole files: start again with one request
    } finally { o.signal?.removeEventListener('abort', stop); }
  }
  // no-store: the Cache API is the only copy, so a reload after a failed check really downloads the file again.
  const r = await fetch(path, { signal: o.signal, credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) throw new ModelError(`Could not download ${path} (${r.status}).`);
  return readAll(r, tick, o.signal);
}

const hasCaches = () => typeof caches !== 'undefined';

/**
 * The bytes of a model file, from the cache when present and intact, else downloaded, checked and cached.
 * A file that fails its sha256 check, cached or downloaded, is deleted from the cache and refused with IntegrityError,
 * with no automatic retry (Sebin, 2026-12-13): the user reloads to download it again.
 */
export async function fetchModel(f: ModelFile, o: Opts = {}): Promise<Uint8Array> {
  const path = checkModelUrl(f.url);
  usedModelUrls.add(path);
  const cache = hasCaches() ? await caches.open(MODELS_CACHE) : null;
  const hit = await cache?.match(path);
  if (hit) {
    const b = new Uint8Array(await hit.arrayBuffer());
    if ((await sha256Hex(b)) === f.sha256) { o.onProgress?.(b.length, b.length); return b; }
    await cache!.delete(path);
    throw new IntegrityError();
  }
  const bytes = await download(path, f.size, o);
  if ((await sha256Hex(bytes)) !== f.sha256) { await cache?.delete(path); throw new IntegrityError(); }
  await cache?.put(path, new Response(bytes as BodyInit, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) } }));
  return bytes;
}

/** Whether every file is already in the cache (by URL; the sha256 check still runs when a file is used). */
export async function modelsCached(files: Pick<ModelFile, 'url'>[]): Promise<boolean> {
  if (!hasCaches()) return false;
  const cache = await caches.open(MODELS_CACHE);
  for (const f of files) if (!(await cache.match(checkModelUrl(f.url)))) return false;
  return true;
}

/** Bytes and paths of the downloaded models, for the settings page. */
export async function cachedModels(): Promise<{ path: string; bytes: number }[]> {
  if (!hasCaches()) return [];
  const cache = await caches.open(MODELS_CACHE);
  const out: { path: string; bytes: number }[] = [];
  for (const req of await cache.keys()) {
    const r = await cache.match(req);
    out.push({ path: new URL(req.url).pathname, bytes: Number(r?.headers.get('content-length')) || (await r?.arrayBuffer())?.byteLength || 0 });
  }
  return out;
}
export const clearModels = async () => (hasCaches() ? caches.delete(MODELS_CACHE) : false);
