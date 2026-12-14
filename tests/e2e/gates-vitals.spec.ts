import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser } from '@playwright/test';

// Quality gate 3 (Sebin, 2026-12-14): LCP ≤ 2.5 s and CLS ≤ 0.1, measured in the browser with PerformanceObserver,
// 4x CPU slowdown and a throttled network, median of 3 cold loads, on a phone and a desktop profile.
// Network: 150 ms round trip, 1.6 Mbit/s down, 750 kbit/s up (the mobile profile Lighthouse simulates).
// Pages: home, every tool page, one guide and one blog post. VITALS_ROUTES=/a,/b runs only those.
const sitemap = [...readFileSync(path.resolve('out/sitemap.xml'), 'utf8').matchAll(/<loc>[a-z]+:\/\/[^/]+([^<]*)<\/loc>/g)].map(m => m[1] || '/');
const tools = sitemap.filter(r => /^\/(?!guides|blog|privacy|terms|licenses)[a-z-]+\/[a-z0-9-]+$/.test(r));
const ROUTES = process.env.VITALS_ROUTES?.split(',') ?? ['/', ...tools, sitemap.find(r => r.startsWith('/guides/'))!, sitemap.find(r => r.startsWith('/blog/'))!];
const PROFILES = {
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1350, height: 940 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
} as const;
const LCP_MAX = 2500, CLS_MAX = 0.1, RUNS = 3;

/** One cold load: a new context (empty cache), throttled; returns LCP (ms) and CLS (largest session window). */
async function measure(browser: Browser, baseURL: string, route: string, profile: keyof typeof PROFILES) {
  const ctx = await browser.newContext({ ...PROFILES[profile], baseURL });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6e6 / 8), uploadThroughput: (750e3 / 8) });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    const w = window as unknown as { __v: { lcp: number; shifts: [number, number][] } };
    w.__v = { lcp: 0, shifts: [] };
    new PerformanceObserver(l => { for (const e of l.getEntries()) w.__v.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries() as unknown as { startTime: number; value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__v.shifts.push([e.startTime, e.value]); }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(route, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForTimeout(1500);
  const v = await page.evaluate(() => (window as unknown as { __v: { lcp: number; shifts: [number, number][] } }).__v);
  await ctx.close();
  // CLS: the largest session window (shifts under 1 s apart, window at most 5 s), as web-vitals defines it.
  let cls = 0, cur = 0, first = -1, last = -1;
  for (const [t, s] of v.shifts) {
    if (first >= 0 && t - last < 1000 && t - first < 5000) cur += s; else { cur = s; first = t; }
    last = t; cls = Math.max(cls, cur);
  }
  return { lcp: Math.round(v.lcp), cls: +cls.toFixed(4) };
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

for (const profile of Object.keys(PROFILES) as (keyof typeof PROFILES)[]) {
  test(`Vitals, ${profile}: LCP ≤ 2.5 s and CLS ≤ 0.1 (median of ${RUNS}, 4x CPU, throttled network, ${ROUTES.length} pages)`, async ({ browser, baseURL }) => {
    test.setTimeout(ROUTES.length * RUNS * 30_000);
    const rows: { route: string; lcp: number; cls: number; runs: string }[] = [];
    for (const route of ROUTES) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) runs.push(await measure(browser, baseURL!, route, profile));
      rows.push({ route, lcp: median(runs.map(r => r.lcp)), cls: median(runs.map(r => r.cls)), runs: runs.map(r => `${r.lcp}/${r.cls}`).join(' ') });
    }
    const worstL = rows.reduce((a, b) => (b.lcp > a.lcp ? b : a)), worstC = rows.reduce((a, b) => (b.cls > a.cls ? b : a));
    console.log(`vitals ${profile}: median LCP ${median(rows.map(r => r.lcp))} ms, worst ${worstL.lcp} ms (${worstL.route}); worst CLS ${worstC.cls} (${worstC.route})`);
    console.log(JSON.stringify(rows));
    expect(rows.filter(r => r.lcp > LCP_MAX || r.cls > CLS_MAX)).toEqual([]);
  });
}
