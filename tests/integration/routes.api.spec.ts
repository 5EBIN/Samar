import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const all = JSON.parse(fs.readFileSync('manifest/tools.json', 'utf8')).tools as { name: string; route: string; status: string }[];
const tools = all.filter(t => t.status !== 'off');
const off = all.filter(t => t.status === 'off');
const routes = JSON.parse(fs.readFileSync('manifest/routes.json', 'utf8')) as Record<string, string>;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

// 52 since the Website maker was added behind its flag (7421976); 53 since the slide maker (bf5d3fd). Both are off, so
// still 50 shown, and each off tool's route must 404 (test below).
test('the registry has 53 tools and shows 50', () => { expect(all.length).toBe(53); expect(tools.length).toBe(50); });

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
  expect(await llms.text()).toContain('50 free browser tools');
});

test('unknown pages return 404', async ({ request }) => {
  expect((await request.get('/no-such-page-xyz')).status()).toBe(404);
});
