// Vercel Web Analytics, page views only (Sebin, 2026-12-15). Unit checks for public/va-init.js (beforeSend), the
// service worker leaving /_vercel/* alone, the byte budget counting the analytics script, and the test server's stand-in.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { routeFor } from '@/sw/rules';
import { ROOT } from '../helpers';

type Ev = { type: string; url: string; name?: string };
function loadInit(origin = 'https://localkit.orchideai.com', gpc?: boolean) {
  const win: { va?: (...a: unknown[]) => void; vaq?: unknown[][] } = {};
  const ctx = vm.createContext({ window: win, location: { origin, href: origin + '/' }, navigator: gpc === undefined ? {} : { globalPrivacyControl: gpc }, URL });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/va-init.js'), 'utf8'), ctx);
  const q = win.vaq ?? [];
  const bs = q.find(a => a[0] === 'beforeSend')?.[1] as (e: Ev) => Ev | null;
  return { win, q, bs };
}

describe('va-init.js', () => {
  it('queues exactly one beforeSend and nothing else', () => {
    const { q, bs } = loadInit();
    expect(q.length).toBe(1);
    expect(typeof bs).toBe('function');
  });
  it('cuts query strings and hashes from page views', () => {
    const { bs } = loadInit();
    const o = 'https://localkit.orchideai.com';
    expect(bs({ type: 'pageview', url: `${o}/pdf/merge-pdf?file=secret.pdf&q=hello#page=3` })).toEqual({ type: 'pageview', url: `${o}/pdf/merge-pdf` });
    expect(bs({ type: 'pageview', url: `${o}/#x` })).toEqual({ type: 'pageview', url: `${o}/` });
    expect(bs({ type: 'pageview', url: `${o}/guides?utm_source=x` })).toEqual({ type: 'pageview', url: `${o}/guides` });
  });
  it('drops custom events, other origins, bad addresses and junk', () => {
    const { bs } = loadInit();
    expect(bs({ type: 'event', url: 'https://localkit.orchideai.com/', name: 'x' })).toBeNull();
    expect(bs({ type: 'pageview', url: 'https://evil.example/pdf' })).toBeNull();
    expect(bs({ type: 'pageview', url: 'http://[bad' })).toBeNull();
    expect(bs(null as unknown as Ev)).toBeNull();
    expect(bs({ type: 'pageview' } as unknown as Ev)).toBeNull();
  });
  it('sends nothing when the browser sends Global Privacy Control', () => {
    const o = 'https://localkit.orchideai.com';
    expect(loadInit(o, true).bs({ type: 'pageview', url: `${o}/` })).toBeNull();
    expect(loadInit(o, false).bs({ type: 'pageview', url: `${o}/` })).toEqual({ type: 'pageview', url: `${o}/` });
  });
  it('keeps only type and url, whatever else the event carries', () => {
    const { bs } = loadInit();
    expect(Object.keys(bs({ type: 'pageview', url: 'https://localkit.orchideai.com/a', name: 'n', data: { t: 1 } } as Ev) ?? {})).toEqual(['type', 'url']);
  });
  it('is plain same-origin script: no network, storage, cookies or DOM writes of its own', () => {
    const src = fs.readFileSync(path.join(ROOT, 'public/va-init.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(src).not.toMatch(/fetch|XMLHttpRequest|sendBeacon|cookie|localStorage|sessionStorage|indexedDB|innerHTML|document\.write|createElement|https?:/);
  });
});

describe('root layout', () => {
  it('loads va-init.js then the analytics script, both deferred, both same-origin', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/layout.tsx'), 'utf8');
    const a = src.indexOf('<script defer src="/va-init.js" />'), b = src.indexOf('<script defer src="/_vercel/insights/script.js" />');
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
  });
});

describe('service worker and analytics', () => {
  it('never caches or answers /_vercel/* requests', () => {
    const O = 'https://localkit.orchideai.com';
    const req = (p: string, method = 'GET') => ({ url: O + p, method, headers: { get: () => null } });
    expect(routeFor(req('/_vercel/insights/script.js'), O)).toBe('none');
    expect(routeFor(req('/_vercel/insights/view', 'POST'), O)).toBe('none');
  });
});

describe('byte budget counts the analytics script', () => {
  it('has a recorded size for /_vercel/insights/script.js', () => {
    const b = JSON.parse(fs.readFileSync(path.join(ROOT, 'budgets/bytes.json'), 'utf8'));
    expect(b.external['/_vercel/insights/script.js'].bytes).toBeGreaterThan(2000);
  });
});

describe('test server stand-in for Vercel Web Analytics', () => {
  it('serves the stub and takes page views only with --test-pages; otherwise 404 like Vercel with Analytics off', async () => {
    const { createServer } = await import('../../scripts/serve-with-headers.mjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-va-'));
    fs.writeFileSync(path.join(dir, '404.html'), 'nf');
    const run = async (testPages: string | null, f: (base: string) => Promise<void>) => {
      const srv = createServer(dir, { headers: [] }, testPages);
      await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
      try { await f(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { srv.close(); }
    };
    await run(path.join(ROOT, 'tests/fixtures/pages'), async base => {
      const s = await fetch(base + '/_vercel/insights/script.js');
      expect(s.status).toBe(200);
      expect(await s.text()).toContain('TEST-ONLY');
      expect((await fetch(base + '/_vercel/insights/view', { method: 'POST', body: '{}' })).status).toBe(204);
    });
    await run(null, async base => {
      expect((await fetch(base + '/_vercel/insights/script.js')).status).toBe(404);
    });
  });
});

describe('no tool puts user content in the address', () => {
  // Page views report the path (query and hash are cut in va-init.js anyway). This makes sure the path itself only
  // ever comes from the route table: every call that changes the address must be one of the allowed shapes.
  const DIRS = ['app', 'components', 'tools', 'engines', 'core', 'lib', 'sw', 'public'];
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return ['vendor', 'models', 'licenses'].includes(e.name) ? [] : walk(p);
    return /\.(tsx?|m?js)$/.test(e.name) ? [p] : [];
  });
  const CHANGES = /router\.(?:push|replace|prefetch)\(|location\.(?:hash|search|href|pathname)\s*=(?!=)|location\.(?:assign|replace)\(|history\.(?:pushState|replaceState)\(|window\.open\(/g;
  const ALLOWED = [/^router\.push\(routes\.[a-zA-Z]+\)/, /^router\.push\(hits\[active\]\.route\)/];
  it('changes the address only to a route from the route table', () => {
    const bad: string[] = [];
    for (const f of DIRS.flatMap(d => walk(path.join(ROOT, d)))) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(CHANGES)) {
        const at = src.slice(m.index, m.index + 80);
        if (!ALLOWED.some(a => a.test(at))) bad.push(`${path.relative(ROOT, f)}: ${at.split('\n')[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('the search box only navigates to a registry route', () => {
    const shell = fs.readFileSync(path.join(ROOT, 'components/Shell.tsx'), 'utf8');
    expect(shell).toMatch(/router\.push\(hits\[active\]\.route\)/);
  });
});
