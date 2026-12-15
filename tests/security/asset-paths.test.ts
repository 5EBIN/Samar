// Security test 4: only same-origin /vendor/... (and Next's chunks and /sw.js) can become script URLs, and every
// vendored file matches vendor.lock.json; a tampered file is refused.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { loadTrustedTypesPolicy, readJson, ROOT } from '../helpers';

const { rules } = loadTrustedTypesPolicy();
const assets = readJson<Record<string, string>>('lib/vendor-assets.json');

describe('script URL allow-list (Trusted Types default policy)', () => {
  it.each([...Object.values(assets).filter(p => /\.m?js$/.test(p)), '/vendor/tesseract.js/7.0.0/localkit-worker.js', '/_next/static/chunks/abc-123.js', '/sw.js'])('allows %s', u => {
    expect(rules.createScriptURL(u)).toBe(u);
  });
  it.each([
    'https://evil.example/x.js', '//evil.example/x.js', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    '/vendor/../x.js', '/vendor/%2e%2e/x.js', '/vendor/pdf-lib/1.17.1/../../../tt-policy.js', '/vendor/pdf-lib/1.17.1/pdf-lib.min.js?x=1',
    '/vendor/pdf-lib/1.17.1/pdf-lib.min.js#x', 'data:text/javascript,alert(1)', 'blob:https://localkit.test/123', 'javascript:alert(1)',
    '/legacy/legacy-runtime.js', '/legacy/regex-worker.js', '/legacy/other.js', '/tt-policy.js', '/vendor/pdf-lib/latest/x.js', '/_inline/abc.js',
  ])('refuses %s', u => expect(() => rules.createScriptURL(u)).toThrow(/Blocked/));
  it('every path in lib/vendor-assets.json points into /vendor', () => {
    for (const p of Object.values(assets)) expect(p).toMatch(/^\/vendor\/[a-z0-9.-]+\/\d+\.\d+\.\d+\/[\w./-]+$/);
  });
});

// The worker entry's own policy (scripts/vendor-shims/next-worker.js), run with a fake worker scope.
function loadWorkerBoot(href: string) {
  type Rules = { createScriptURL(s: string): string; createScript(s: string): string; createHTML(s: string): string };
  const st: { rules: Rules | null; imported: string[] } = { rules: null, imported: [] };
  const sandbox: Record<string, unknown> = {
    URL, location: { href, origin: 'https://localkit.test' },
    trustedTypes: { createPolicy: (name: string, r: Rules) => { if (name !== 'default') throw new Error(name); st.rules = r; return r; } },
    importScripts: (u: string) => { st.imported.push(st.rules ? st.rules.createScriptURL(u) : u); },
  };
  sandbox.self = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'scripts/vendor-shims/next-worker.js'), 'utf8'), sandbox);
  return st;
}
describe('Localkit worker entry (Turbopack bootstrap under Trusted Types)', () => {
  const base = 'https://localkit.test/vendor/localkit/1.0.0/worker-boot.js';
  it('creates the default policy first, then imports the named bootstrap through it', () => {
    const st = loadWorkerBoot(`${base}?boot=turbopack-worker-1hrsqshz0gfey#params=x`);
    expect(st.imported).toEqual(['https://localkit.test/_next/static/chunks/turbopack-worker-1hrsqshz0gfey.js']);
    expect(st.rules!.createScriptURL('/_next/static/chunks/a.js')).toBe('https://localkit.test/_next/static/chunks/a.js');
    expect(st.rules!.createScriptURL('/vendor/pdfjs-dist/6.5.438/pdf.min.mjs')).toBe('https://localkit.test/vendor/pdfjs-dist/6.5.438/pdf.min.mjs');
  });
  it.each(['https://evil.example/x.js', '//evil.example/x.js', '/_next/static/../x.js', '/tt-policy.js', '/_next/static/chunks/a.js?x', '/_next/static/chunks/a.js#x', 'data:text/javascript,1'])('refuses %s in the worker', u => {
    const st = loadWorkerBoot(`${base}?boot=turbopack-worker-1hrsqshz0gfey`);
    expect(() => st.rules!.createScriptURL(u)).toThrow(/Blocked/);
  });
  it('refuses script text and HTML in the worker', () => {
    const st = loadWorkerBoot(`${base}?boot=turbopack-worker-1hrsqshz0gfey`);
    expect(() => st.rules!.createScript('1')).toThrow(/Blocked/);
    expect(() => st.rules!.createHTML('<b>')).toThrow(/Blocked/);
  });
  it.each(['', 'evil', '../x', 'turbopack-worker-a/../../x', 'turbopack-worker-a.js'])('refuses boot=%s', b => {
    expect(() => loadWorkerBoot(`${base}?boot=${encodeURIComponent(b)}`)).toThrow(/Blocked worker bootstrap/);
  });
});

// Turbopack starts each worker with /_next/static/chunks/turbopack-worker-*.js#params=<JSON>. Found with a real Chromium
// on 2026-12-12: refusing every fragment blocked every tool's worker. Only that bootstrap, naming only our chunks, passes.
describe('Turbopack worker bootstrap URL', () => {
  const boot = (p: unknown, file = '/_next/static/chunks/turbopack-worker-1hrsqshz0gfey.js') => `${file}#params=${encodeURIComponent(JSON.stringify(p))}`;
  const ok = [['/_next/static/chunks/turbopack-2lihmh2pdnr2x.js', '/_next/static/chunks/00eqoi3dku89i.js'], '', '/_next/', null, null];
  const sent = `/vendor/localkit/1.0.0/worker-boot.js?boot=turbopack-worker-1hrsqshz0gfey#params=${encodeURIComponent(JSON.stringify(ok))}`;
  it('sends the bootstrap that lists only same-origin /_next/static chunks to Localkit\'s worker entry, with the same #params', () => {
    expect(rules.createScriptURL(boot(ok))).toBe(sent);
    expect(rules.createScriptURL('https://localkit.test' + boot(ok))).toBe(sent);
  });
  it('allows the worker entry itself', () => expect(rules.createScriptURL('/vendor/localkit/1.0.0/worker-boot.js')).toBe('/vendor/localkit/1.0.0/worker-boot.js'));
  it.each([
    ['a foreign chunk', [['https://evil.example/x.js'], '', '/_next/']],
    ['a protocol-relative chunk', [['//evil.example/x.js'], '', '/_next/']],
    ['a chunk outside /_next/static', [['/tt-policy.js'], '', '/_next/']],
    ['a ".." chunk', [['/_next/static/../x.js'], '', '/_next/']],
    ['a foreign base path', [['/_next/static/chunks/a.js'], '', '//evil.example/']],
    ['a scheme in a field', [['/_next/static/chunks/a.js'], 'javascript:x', '/_next/']],
    ['a non-string field', [['/_next/static/chunks/a.js'], {}, '/_next/']],
    ['no chunks', [[], '', '/_next/']],
    ['not an array', { 0: ['/_next/static/chunks/a.js'] }],
  ])('refuses a bootstrap with %s', (_, p) => expect(() => rules.createScriptURL(boot(p))).toThrow(/Blocked/));
  it('refuses a fragment on any other script, a bad fragment, and a query on the bootstrap', () => {
    expect(() => rules.createScriptURL(boot(ok, '/_next/static/chunks/abc-123.js'))).toThrow(/Blocked/);
    expect(() => rules.createScriptURL('/_next/static/chunks/turbopack-worker-1hrsqshz0gfey.js#x=1')).toThrow(/Blocked/);
    expect(() => rules.createScriptURL('/_next/static/chunks/turbopack-worker-1hrsqshz0gfey.js#params=%7Bbad')).toThrow(/Blocked/);
    expect(() => rules.createScriptURL('/_next/static/chunks/turbopack-worker-1hrsqshz0gfey.js?params=' + encodeURIComponent(JSON.stringify(ok)))).toThrow(/Blocked/);
  });
});

const lock = readJson<{ files: Record<string, string> }>('vendor.lock.json').files;
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
/** Checks every locked file under a public root: /vendor/... and, since group 10, the codec wasm under /models/v1/jsquash/. */
export function verify(publicRoot: string): string[] {
  const bad: string[] = [];
  for (const [p, h] of Object.entries(lock)) {
    const f = path.join(publicRoot, p);
    if (!fs.existsSync(f) || sha(f) !== h) bad.push(p);
  }
  return bad;
}

describe('vendor.lock.json', () => {
  it('lists every vendored file, and every hash matches', () => {
    expect(Object.keys(lock).length).toBeGreaterThan(100);
    expect(verify(path.join(ROOT, 'public'))).toEqual([]);
  });
  it('a tampered file is refused', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-vendor-'));
    fs.cpSync(path.join(ROOT, 'public/vendor'), path.join(tmp, 'vendor'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'public/models/v1/jsquash'), path.join(tmp, 'models/v1/jsquash'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'public/models/v1/onnxruntime'), path.join(tmp, 'models/v1/onnxruntime'), { recursive: true }); // group 11: the runtime's .wasm
    const target = Object.keys(lock).find(p => p.endsWith('purify.min.js'))!;
    fs.appendFileSync(path.join(tmp, target), '\n;window.x=1');
    const wasm = Object.keys(lock).find(p => p.endsWith('mozjpeg_enc.wasm'))!;
    fs.appendFileSync(path.join(tmp, wasm), '\0');
    expect(verify(tmp).sort()).toEqual([target, wasm].sort());
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
