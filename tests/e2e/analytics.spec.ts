import { test, expect, type Page, type Request } from '@playwright/test';
import fs from 'node:fs';

// Vercel Web Analytics, page views only (Sebin, 2026-12-15). The test server stands in for Vercel on our origin
// (scripts/serve-with-headers.mjs with --test-pages serves tests/fixtures/pages/vercel-insights-stub.js at
// /_vercel/insights/script.js, and answers POSTs to /_vercel/insights/view and /event). These tests check, on built
// pages: the only analytics requests go to /_vercel/insights/* on our origin; no cookies are set; page views carry no
// query string or hash; custom events are dropped; and nothing typed or picked in a tool reaches any request or the URL.
// Switched-off tools (status "off") have no page, only the 404, so there is nothing to type into.
const tools = (JSON.parse(fs.readFileSync('manifest/tools.json', 'utf8')).tools as { route: string; status?: string }[]).filter(t => t.status !== 'off');
const MARK = 'LKSECRET7Q';

type Seen = { url: string; method: string; body: string };
function watch(page: Page) {
  const seen: Seen[] = [];
  const setCookies: string[] = [];
  // data: and blob: addresses are made inside the page and never go over the network, so they are not requests here.
  page.on('request', (r: Request) => { if (/^(?:data|blob):/.test(r.url())) return; seen.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }); });
  page.on('response', async r => { const h = await r.allHeaders().catch(() => ({} as Record<string, string>)); if (h['set-cookie']) setCookies.push(`${r.url()}: ${h['set-cookie']}`); });
  return { seen, setCookies };
}
const views = (seen: Seen[]) => seen.filter(s => s.method === 'POST' && new URL(s.url).pathname === '/_vercel/insights/view');
async function viewCount(page: Page, seen: Seen[], n: number) { await expect.poll(() => views(seen).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(n); }

for (const p of ['/', '/guides', '/privacy', '/pdf/merge-pdf', '/ai/token-counter', '/text/word-and-character-counter']) {
  test(`analytics on ${p}: one same-origin page view, no cookies`, async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const { seen, setCookies } = watch(page);
    await page.goto(p);
    await viewCount(page, seen, 1);
    await page.waitForLoadState('networkidle');
    const analytics = seen.filter(s => /insights|analytics|vercel/i.test(s.url));
    expect(analytics.length).toBeGreaterThan(0);
    for (const a of analytics) {
      expect(new URL(a.url).origin).toBe(origin);
      expect(new URL(a.url).pathname).toMatch(/^\/_vercel\/insights\/(?:script\.js|view)$/);
    }
    expect(seen.filter(s => !s.url.startsWith(origin) && !/^(?:blob|data):/.test(s.url))).toEqual([]);
    expect(views(seen).length).toBe(1);
    expect(JSON.parse(views(seen)[0]?.body ?? "{}").o).toBe(origin + p);
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect(setCookies).toEqual([]);
  });
}

test('page views drop the query string and hash, and custom events are dropped', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const { seen } = watch(page);
  await page.goto(`/dev/json-formatter?text=${MARK}&utm_source=x#${MARK}`);
  await viewCount(page, seen, 1);
  expect(JSON.parse(views(seen)[0]?.body ?? "{}").o).toBe(`${origin}/dev/json-formatter`);
  await page.evaluate(m => { (window as unknown as { va: (...a: unknown[]) => void }).va('event', { name: m, data: { m } }); }, MARK);
  await page.evaluate(m => { location.hash = m; }, MARK);
  await page.waitForTimeout(500);
  expect(seen.filter(s => new URL(s.url).pathname === '/_vercel/insights/event')).toEqual([]);
  for (const v of views(seen)) expect(v.url).not.toContain(MARK);
  expect(views(seen).every(v => !v.body.includes(MARK))).toBe(true);
});

test('client-side navigation sends a page view of the new path only', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const { seen } = watch(page);
  await page.goto('/');
  await viewCount(page, seen, 1);
  await page.locator('a[href="/guides"]').first().click();
  await page.waitForURL('**/guides');
  await viewCount(page, seen, 2);
  expect(views(seen).map(v => JSON.parse(v.body).o)).toEqual([`${origin}/`, `${origin}/guides`]);
});

// Every tool: type a marker into every text field, pick a small text file wherever a file input takes one, then move to
// another page in the app. The marker must never appear in the address, in any request's URL or in any request body.
for (const t of tools) {
  test(`nothing put into ${t.route} reaches the URL or any request`, async ({ page }, info) => {
    test.setTimeout(60_000);
    const { seen } = watch(page);
    const urls: string[] = [];
    page.on('framenavigated', f => { if (f === page.mainFrame()) urls.push(f.url()); });
    await page.goto(t.route);
    await viewCount(page, seen, 1);
    const fields = page.locator('textarea:visible, input:visible:not([type]), input:visible[type=text], input:visible[type=search], input:visible[type=url], input:visible[type=email], input:visible[type=password]');
    const n = await fields.count();
    for (let i = 0; i < n; i++) await fields.nth(i).fill(`${MARK} ${i}`, { timeout: 2_000 }).catch(() => {});
    const files = page.locator('input[type=file]');
    const fc = await files.count();
    for (let i = 0; i < fc; i++) {
      const accept = (await files.nth(i).getAttribute('accept')) ?? '';
      if (!accept || /text|\.txt|\.csv|\.json|\.md/.test(accept)) {
        const ext = /\.csv/.test(accept) ? 'csv' : /\.json/.test(accept) ? 'json' : /\.md/.test(accept) ? 'md' : 'txt';
        const body = ext === 'json' ? `{"k":"${MARK}"}` : ext === 'csv' ? `a,b\n${MARK},1\n` : `${MARK} file\n`;
        await files.nth(i).setInputFiles({ name: `${MARK}.${ext}`, mimeType: ext === 'json' ? 'application/json' : 'text/plain', buffer: Buffer.from(body) }).catch(() => {});
      }
    }
    await page.waitForTimeout(800);
    await page.locator('a[href="/privacy"]').first().click().catch(() => {});
    await page.waitForTimeout(800);
    info.annotations.push({ type: 'fields', description: `${n} text fields, ${fc} file inputs` });
    expect(urls.filter(u => u.includes(MARK))).toEqual([]);
    expect(page.url()).not.toContain(MARK);
    expect(seen.filter(s => s.url.includes(MARK) || s.body.includes(MARK)).map(s => `${s.method} ${s.url}`)).toEqual([]);
    for (const v of views(seen)) expect(JSON.parse(v.body).o).not.toMatch(/[?#]/);
  });
}

// Round 13 part B: Global Privacy Control across in-site navigation (Vercel's script also counts client-side moves),
// with a control in the same run so the test can tell "no views" from "the counter never ran".
test('with Global Privacy Control, moving between pages sends no page views; without it, the same moves do', async ({ browser }) => {
  const run = async (gpc: boolean) => {
    const ctx = await browser.newContext();
    if (gpc) await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    const page = await ctx.newPage();
    const { seen } = watch(page);
    await page.goto('/');
    await expect.poll(() => seen.some(s => s.url.endsWith('/_vercel/insights/script.js')), { timeout: 15_000 }).toBe(true);
    for (const href of ['/guides', '/privacy']) {
      await page.locator(`a[href="${href}"]`).first().click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await page.waitForLoadState('networkidle');
    }
    await page.waitForTimeout(500);
    const n = views(seen).length;
    await ctx.close();
    return n;
  };
  expect(await run(true)).toBe(0);
  expect(await run(false)).toBeGreaterThanOrEqual(1);
});

test('a browser that sends Global Privacy Control sends no page views', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
  const { seen } = watch(page);
  await page.goto('/');
  await expect.poll(() => seen.some(s => s.url.endsWith('/_vercel/insights/script.js')), { timeout: 15_000 }).toBe(true);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  expect(views(seen)).toEqual([]);
});
