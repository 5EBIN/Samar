import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const all = JSON.parse(fs.readFileSync('manifest/tools.json', 'utf8')).tools as { id: string; name: string; route: string; status: string }[];
// A flagged tool is public while its flag is on (lib/flags.ts, lib/registry.ts); the slide maker since 2026-12-17.
const flagOn = JSON.parse(fs.readFileSync('manifest/flags.json', 'utf8')) as Record<string, unknown>;
const isOff = (t: { id: string; status: string }) => t.status === 'off' && !(['sitemaker', 'slides'].includes(t.id) && flagOn[t.id] === true);
const tools = all.filter(t => !isOff(t));
const off = all.filter(isOff);
const routes = JSON.parse(fs.readFileSync('manifest/routes.json', 'utf8')) as Record<string, string>;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

// 52 since the Website maker was added behind its flag (7421976); 53 since the slide maker (bf5d3fd). The slide maker's
// flag went on 2026-12-17 (Sebin), so 51 shown; the Website maker's on 2026-12-18 ("turn them on"), so 52 shown. Each tool
// still off must 404 (test below).
test('the registry has 53 tools and shows 52', () => { expect(all.length).toBe(53); expect(tools.length).toBe(52); });

for (const t of off) {
  test(`switched-off tool ${t.route} has no page`, async ({ request }) => {
    expect((await request.get(t.route)).status()).toBe(404);
  });
}

for (const t of tools) {
  test(`tool page ${t.route} renders its name in an h1`, async ({ request }) => {
    const r = await request.get(t.route);
    expect(r.status()).toBe(200);
    const html = await r.text();
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '';
    expect([t.name, esc(t.name)]).toContain(h1.trim());
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/(?:ld\+)?json")[^>]*>[^<]+<\/script>/);
  });
}

test('every #hash route in routes.json resolves', async ({ request }) => {
  for (const [key, p] of Object.entries(routes)) {
    const r = await request.get(p);
    expect(r.status(), key).toBe(200);
  }
});

test('sitemap lists every tool and no legacy file', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  for (const t of tools) expect(xml).toContain(t.route);
  for (const t of off) expect(xml).not.toContain(t.route);
  expect(xml).not.toContain('/legacy/');
  expect(xml).not.toContain('/vendor/');
});

test('robots.txt and llms.txt are served, and the legacy bridge is gone', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toMatch(/Disallow: \/vendor\//);
  expect(robots).not.toContain('/legacy/');
  for (const p of ['/legacy/legacy-runtime.js', '/legacy/legacy.css', '/legacy/regex-worker.js']) expect((await request.get(p)).status(), p).toBe(404);
  const llms = await request.get('/llms.txt');
  expect(llms.status()).toBe(200);
  expect(await llms.text()).toContain(`${tools.length} free browser tools`);
});

test('unknown pages return 404', async ({ request }) => {
  expect((await request.get('/no-such-page-xyz')).status()).toBe(404);
});
