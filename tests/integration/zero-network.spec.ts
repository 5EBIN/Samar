import { test, expect } from '@playwright/test';
import fs from 'node:fs';

// Integration I1 / security: no request ever leaves the site's own origin, on every route.
const tools = JSON.parse(fs.readFileSync('manifest/tools.json', 'utf8')).tools as { route: string }[];
const PAGES = ['/', '/guides', '/blog', '/privacy', '/licenses', ...tools.map((t) => t.route)];

for (const p of PAGES) {
  test(`no third-party request on ${p}`, async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const outside: string[] = [];
    page.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:')) outside.push(u);
    });
    const violations: string[] = [];
    page.on('console', (m) => { if (/Content.Security.Policy|Trusted Type/i.test(m.text())) violations.push(m.text()); });
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    expect(outside).toEqual([]);
    expect(violations).toEqual([]);
  });
}
