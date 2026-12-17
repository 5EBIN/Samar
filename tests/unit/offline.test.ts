// Sebin's offline rules (2026-12-11): routing, the small precache, and the model store (Cache API, sha256, ranges).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { cachesFor, routeFor } from '@/sw/rules';

const CACHES = cachesFor('t1');
import { shellFiles } from '../../scripts/sw-shell.mjs';
import { CHUNK_THRESHOLD, checkModelUrl, clearModels, download, fetchModel, ModelError, modelsCached, usedModelUrls } from '@/core/model-store';
import { cacheablePaths } from '@/core/offline';
import { INTEGRITY_FAILED, IntegrityError } from '@/engines/types';

const O = 'https://localkit.test';
const req = (p: string, extra: { method?: string; mode?: string; rsc?: boolean } = {}) =>
  ({ url: p.startsWith('http') ? p : O + p, method: extra.method, mode: extra.mode, headers: { get: (h: string) => (h === 'RSC' && extra.rsc ? '1' : null) } });

describe('service worker routing rules', () => {
  it('sends tool pages, guides and blog navigations to the stale-while-revalidate page cache', () => {
    for (const p of ['/pdf/merge-pdf', '/guides/compress-a-pdf', '/blog/introducing-localkit', '/settings']) expect(routeFor(req(p, { mode: 'navigate' }), O)).toBe('pages');
  });
  it('caches client-navigation payloads with the pages, but not licence texts, robots or llms.txt', () => {
    expect(routeFor(req('/pdf/merge-pdf.txt'), O)).toBe('pages');
    expect(routeFor(req('/pdf/merge-pdf', { rsc: true }), O)).toBe('pages');
    for (const p of ['/licenses/zlib-LICENSE.txt', '/robots.txt', '/llms.txt']) expect(routeFor(req(p), O)).toBe('none');
  });
  it('sends engines and vendor libraries (versioned URLs) to the cache-first static cache', () => {
    for (const p of ['/_next/static/chunks/a1b2.js', '/_inline/x.js', '/vendor/pdfjs-dist/4.0/pdf.min.mjs']) expect(routeFor(req(p), O)).toBe('static');
  });
  it('leaves model files to the model store', () => {
    expect(routeFor(req('/models/v1/blink-8M/model.safetensors'), O)).toBe('models');
  });
  it('does not touch other origins, non-GET requests or the service worker itself', () => {
    expect(routeFor(req('https://example.com/vendor/x.js'), O)).toBe('none');
    expect(routeFor(req('/vendor/x.js', { method: 'POST' }), O)).toBe('none');
    expect(routeFor(req('/sw.js'), O)).toBe('none');
    expect(routeFor(req('/manifest.webmanifest'), O)).toBe('none');
  });
  it('uses versioned cache names: pages and code per build, models with a fixed version that outlives builds', () => {
    expect(CACHES.pages).toBe('lk-pages-t1');
    expect(CACHES.static).toBe('lk-static-t1');
    expect(CACHES.models).toMatch(/-v\d+$/);
    expect(cachesFor('t2').models).toBe(CACHES.models);
  });
  it('the page helper keeps only same-origin static and model paths', () => {
    expect(cacheablePaths([O + '/_next/static/a.js', O + '/models/v1/x.bin', O + '/pdf/merge-pdf', 'https://cdn.example/x.js', O + '/vendor/v.js?x=1'], O))
      .toEqual(['/_next/static/a.js', '/models/v1/x.bin', '/vendor/v.js']);
  });
});

describe('precache: only the app shell', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-shell-'));
    const w = (f: string, s = '') => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
    w('index.html', '<link rel="stylesheet" href="/_next/static/chunks/g.css"><script src="/_next/static/chunks/app.js"></script><script src="/_inline/i1.js"></script><script src="/tt-policy.js"></script><script src="/sw.js"></script><a href="/pdf/merge-pdf">x</a><script src="/vendor/pdf.min.js"></script>');
    w('offline.html', '<script src="/_next/static/chunks/off.js"></script><script src="/_next/static/chunks/missing.js"></script>');
    w('_next/static/chunks/g.css', '@font-face{src:url(../media/f.woff2) format("woff2"),url(../media/f.woff)}');
    for (const f of ['_next/static/chunks/app.js', '_inline/i1.js', 'tt-policy.js', 'sw.js', '_next/static/chunks/off.js', '_next/static/media/f.woff2', '_next/static/media/f.woff', 'pdf/merge-pdf.html', 'vendor/pdf.min.js']) w(f);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  it('takes the home page, the offline page, their CSS, JS and woff2 fonts, and nothing else', () => {
    expect(shellFiles(dir)).toEqual(['_inline/i1.js', '_next/static/chunks/app.js', '_next/static/chunks/g.css', '_next/static/chunks/off.js', '_next/static/media/f.woff2', 'index.html', 'offline.html', 'tt-policy.js']);
  });
  it('on the real build stays small and leaves out tool pages, vendor libraries and models', () => {
    if (!fs.existsSync('out/offline.html')) return; // runs after `npm run build`
    const f = shellFiles('out');
    const bytes = f.reduce((n, x) => n + fs.statSync(path.join('out', x)).size, 0);
    expect(bytes).toBeLessThan(2 * 1024 * 1024);
    expect(f.filter(x => /^(vendor|models|legacy)\//.test(x) || (x.endsWith('.html') && x !== 'index.html' && x !== 'offline.html'))).toEqual([]);
  });
});

// A tiny Cache API for Node.
class MemCache { m = new Map<string, Response>();
  async match(k: string) { const r = this.m.get(new URL(k, O).pathname); return r?.clone(); }
  async put(k: string, r: Response) { this.m.set(new URL(k, O).pathname, r.clone()); }
  async delete(k: string) { return this.m.delete(new URL(k, O).pathname); }
  async keys() { return [...this.m.keys()].map(k => new Request(O + k)); } }
const stores = new Map<string, MemCache>();
const fakeCaches = { open: async (n: string) => { if (!stores.has(n)) stores.set(n, new MemCache()); return stores.get(n)!; }, delete: async (n: string) => stores.delete(n) };

describe('model store', () => {
  const real = globalThis.fetch;
  const bytes = crypto.randomBytes(CHUNK_THRESHOLD + 12345);
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  const URL1 = '/models/v1/test/big.bin';
  let calls: { range: string | null; cache?: RequestCache }[] = [];
  let ranges = true;
  beforeEach(() => {
    calls = []; ranges = true; stores.clear();
    (globalThis as { caches?: unknown }).caches = fakeCaches;
    (globalThis as { location?: unknown }).location = { origin: O };
    globalThis.fetch = (async (_u: string, init?: RequestInit) => {
      const range = new Headers(init?.headers).get('Range');
      calls.push({ range, cache: init?.cache });
      const m = range && ranges ? /bytes=(\d+)-(\d+)/.exec(range) : null;
      if (m) return new Response(bytes.subarray(+m[1]!, +m[2]! + 1), { status: 206 });
      return new Response(bytes, { status: 200 });
    }) as typeof fetch;
  });
  afterEach(() => { globalThis.fetch = real; delete (globalThis as { caches?: unknown }).caches; delete (globalThis as { location?: unknown }).location; });

  it('refuses URLs that are not this site\'s model files', () => {
    expect(() => checkModelUrl('https://huggingface.co/x/model.onnx')).toThrow(ModelError);
    expect(() => checkModelUrl('/vendor/x.wasm')).toThrow(ModelError);
    expect(checkModelUrl('/models/v1/a/b.bin')).toBe('/models/v1/a/b.bin');
  });
  it('downloads a large file in parallel byte ranges with progress, then serves it from the cache', async () => {
    let last = 0;
    const got = await fetchModel({ url: URL1, sha256: sha, size: bytes.length }, { onProgress: d => { last = d; } });
    expect(Buffer.from(got).equals(bytes)).toBe(true);
    expect(calls.length).toBe(4);
    expect(calls.every(c => c.range)).toBe(true);
    expect(last).toBe(bytes.length);
    expect(usedModelUrls.has(URL1)).toBe(true);
    calls = [];
    await fetchModel({ url: URL1, sha256: sha, size: bytes.length });
    expect(calls.length).toBe(0);
    expect(await modelsCached([{ url: URL1 }])).toBe(true);
  });
  it('falls back to one request when the server ignores ranges', async () => {
    ranges = false;
    const got = await download(URL1, bytes.length);
    expect(Buffer.from(got).equals(bytes)).toBe(true);
    expect(calls.at(-1)!.range).toBeNull();
  });
  it('never keeps or returns a downloaded file that fails its sha256 check, and says so in the fingerprint message', async () => {
    const e = await fetchModel({ url: URL1, sha256: '0'.repeat(64), size: bytes.length }).catch(x => x);
    expect(e).toBeInstanceOf(IntegrityError);
    expect(e.message).toBe(INTEGRITY_FAILED);
    expect(await modelsCached([{ url: URL1 }])).toBe(false);
  });
  it('refuses a damaged cached copy, deletes it and does not download it again by itself; the next call (a reload) does', async () => {
    await (await fakeCaches.open(CACHES.models)).put(URL1, new Response(new Uint8Array([1, 2, 3])));
    calls = [];
    await expect(fetchModel({ url: URL1, sha256: sha, size: bytes.length })).rejects.toThrow(INTEGRITY_FAILED);
    expect(calls.length).toBe(0);
    expect(await modelsCached([{ url: URL1 }])).toBe(false);
    const got = await fetchModel({ url: URL1, sha256: sha, size: bytes.length });
    expect(Buffer.from(got).equals(bytes)).toBe(true);
    expect(calls.length).toBeGreaterThan(0);
  });
  it('downloads with cache: no-store, so a reload never gets a bad copy back from the HTTP cache', async () => {
    calls = [];
    await fetchModel({ url: URL1, sha256: sha, size: bytes.length });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(c => c.cache === 'no-store')).toBe(true);
  });
  it('a network failure is not an integrity failure', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as never;
    try {
      const e = await fetchModel({ url: URL1, sha256: sha, size: bytes.length }).catch(x => x);
      expect(e).toBeInstanceOf(TypeError);
      expect(e).not.toBeInstanceOf(IntegrityError);
    } finally { globalThis.fetch = real; }
  });
  it('can be cancelled, and keeps nothing', async () => {
    const c = new AbortController(); c.abort();
    await expect(fetchModel({ url: URL1, sha256: sha, size: bytes.length }, { signal: c.signal })).rejects.toBeTruthy();
    expect(await modelsCached([{ url: URL1 }])).toBe(false);
  });
  it('"Clear downloaded models" empties the model cache only', async () => {
    await fetchModel({ url: URL1, sha256: sha, size: bytes.length });
    await (await fakeCaches.open(CACHES.pages)).put('/pdf/merge-pdf', new Response('x'));
    await clearModels();
    expect(await modelsCached([{ url: URL1 }])).toBe(false);
    expect(stores.has(CACHES.pages)).toBe(true);
  });
});

describe('isEngineFile (what counts as an engine run for "Works offline")', () => {
  const base = 'https://localkit.test/pdf/ocr-image-or-scan-to-text';
  it('counts engine libraries loaded from /vendor', async () => {
    const { isEngineFile } = await import('@/core/offline');
    expect(isEngineFile('/vendor/pdfjs-dist/6.5.438/pdf.min.mjs', base)).toBe(true);
    expect(isEngineFile('https://localkit.test/vendor/tesseract.js/7.0.0/worker.min.js', base)).toBe(true);
  });
  it('does not count files every page loads, other origins or non-vendor files', async () => {
    const { isEngineFile } = await import('@/core/offline');
    expect(isEngineFile('/vendor/dompurify/3.5.1/purify.min.js', base)).toBe(false);
    expect(isEngineFile('/vendor/localkit/1.0.0/worker-boot.js?boot=turbopack-worker-abc', base)).toBe(false);
    expect(isEngineFile('https://evil.test/vendor/pdfjs-dist/x.js', base)).toBe(false);
    expect(isEngineFile('/_next/static/chunks/a.js', base)).toBe(false);
  });
});
