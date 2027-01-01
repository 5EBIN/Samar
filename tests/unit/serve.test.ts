import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { headersFor, redirectFor, resolveFile, sourceToRegExp } from '../../scripts/serve-with-headers.mjs';
import { readJson, ROOT } from '../helpers';

const config = readJson<{ headers: { source: string; headers: { key: string; value: string }[] }[] }>('vercel.json');

describe('serve-with-headers', () => {
  it('turns vercel.json sources into anchored patterns', () => {
    expect(sourceToRegExp('/(.*)').test('/pdf/compress-pdf')).toBe(true);
    expect(sourceToRegExp('/sw.js').test('/swajs')).toBe(false);
  });
  it('redirects /index to / with a 308, so no copy of the home page is served (SEO check 2027-01-01)', () => {
    expect(redirectFor(config, '/index')).toEqual({ status: 308, location: '/' });
    expect(redirectFor(config, '/')).toBeNull();
    expect(redirectFor(config, '/indexes')).toBeNull();
    expect(redirectFor(config, '/guides/index')).toBeNull();
  });
  it('applies the security headers to every path', () => {
    for (const p of ['/', '/pdf/compress-pdf', '/vendor/fflate/0.8.3/index.js', '/sw.js'])
      expect(headersFor(config, p)['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  });
  it('never serves a file outside the folder', () => {
    const dir = path.join(ROOT, 'public');
    expect(resolveFile(dir, '/../package.json')).toBeNull();
    expect(resolveFile(dir, '/%2e%2e/package.json')).toBeNull();
    expect(resolveFile(dir, '/a%00b')).toBeNull();
    expect(resolveFile(dir, '/tt-policy.js')).toBe(path.join(dir, 'tt-policy.js'));
  });
});

describe('serve-with-headers byte ranges', () => {
  it('answers a Range request with 206 and the exact bytes, and a bad range with 416', async () => {
    const { createServer } = await import('../../scripts/serve-with-headers.mjs');
    const fsm = await import('node:fs'); const os = await import('node:os');
    const dir = fsm.mkdtempSync(path.join(os.tmpdir(), 'lk-range-'));
    fsm.mkdirSync(path.join(dir, 'models'), { recursive: true });
    fsm.writeFileSync(path.join(dir, 'models', 'm.bin'), Buffer.from('0123456789'));
    const srv = createServer(dir, { headers: [] });
    await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    try {
      const r = await fetch(base + '/models/m.bin', { headers: { Range: 'bytes=2-5' } });
      expect(r.status).toBe(206);
      expect(r.headers.get('content-range')).toBe('bytes 2-5/10');
      expect(await r.text()).toBe('2345');
      expect((await fetch(base + '/models/m.bin', { headers: { Range: 'bytes=20-30' } })).status).toBe(416);
      const whole = await fetch(base + '/models/m.bin');
      expect([whole.status, await whole.text()]).toEqual([200, '0123456789']);
    } finally { srv.close(); fsm.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('serve-with-headers test pages', () => {
  it('serves tests/fixtures/pages at /tests/ only when asked, with the site headers, and never outside that folder', async () => {
    const { createServer } = await import('../../scripts/serve-with-headers.mjs');
    const pages = path.join(ROOT, 'tests', 'fixtures', 'pages');
    const fsm = await import('node:fs'); const os = await import('node:os');
    const out = fsm.mkdtempSync(path.join(os.tmpdir(), 'lk-pages-'));
    fsm.writeFileSync(path.join(out, '404.html'), 'not found');
    fsm.writeFileSync(path.join(out, 'secret.txt'), 'site file');
    const withPages = createServer(out, config, pages), plain = createServer(out, config);
    const listen = async (s: typeof plain) => { await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok)); return `http://127.0.0.1:${(s.address() as { port: number }).port}`; };
    const a = await listen(withPages), b = await listen(plain);
    try {
      const r = await fetch(a + '/tests/eval-probe.js');
      expect(r.status).toBe(200);
      expect(r.headers.get('content-security-policy')).toBe(headersFor(config, '/pdf/merge-pdf')['Content-Security-Policy']);
      expect((await fetch(a + '/tests/%2e%2e/eval-probe.js')).status).toBe(404);
      expect((await fetch(a + '/tests/%2e%2e/%2e%2e/%2e%2e/package.json')).status).toBe(404);
      expect((await fetch(b + '/tests/eval-probe.js')).status).toBe(404);
      expect((await fetch(a + '/secret.txt')).status).toBe(200); // the site itself is unchanged
    } finally { withPages.close(); plain.close(); fsm.rmSync(out, { recursive: true, force: true }); }
  });
  it('the test pages are not in the source that the build copies', async () => {
    const fsm = await import('node:fs');
    expect(fsm.existsSync(path.join(ROOT, 'public', 'tests'))).toBe(false);
    expect(fsm.existsSync(path.join(ROOT, 'app', 'tests'))).toBe(false);
  });
});
