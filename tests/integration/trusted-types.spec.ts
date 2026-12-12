import { test, expect, type Page } from '@playwright/test';

// Collects CSP and Trusted Types violations the page reports, before any of its own scripts run.
async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __lkViolations: string[] };
    w.__lkViolations = [];
    document.addEventListener('securitypolicyviolation', e => w.__lkViolations.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample}`));
  });
}
const violations = (page: Page) => page.evaluate(() => (window as unknown as { __lkViolations: string[] }).__lkViolations);

test('Trusted Types blocks raw script text, raw HTML and foreign script URLs', async ({ page }) => {
  await page.goto('/pdf/merge-pdf');
  const r = await page.evaluate(() => {
    const out: Record<string, string> = {};
    try { (0, eval)('1'); out.eval = 'ran'; } catch (e) { out.eval = 'blocked'; }
    try { const s = document.createElement('script'); s.src = 'https://evil.example/x.js'; out.src = 'set'; } catch (e) { out.src = 'blocked'; }
    try { const s = document.createElement('script'); s.src = '/legacy/legacy-runtime.js'; out.legacy = 'set'; } catch (e) { out.legacy = 'blocked'; }
    const d = document.createElement('div');
    try { d.innerHTML = '<img src=x onerror="window.__pwned=1">'; out.html = 'written'; } catch (e) { out.html = 'blocked'; }
    try { d.insertAdjacentHTML('beforeend', '<b>x</b>'); out.adjacent = 'written'; } catch (e) { out.adjacent = 'blocked'; }
    out.empty = d.innerHTML;
    return out;
  });
  expect(r).toEqual({ eval: 'blocked', src: 'blocked', legacy: 'blocked', html: 'blocked', adjacent: 'blocked', empty: '' });
});

test('the legacy globals are gone and the policy holder cannot be replaced', async ({ page }) => {
  await page.goto('/pdf/merge-pdf');
  const r = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    try { w.__lkTT = {}; } catch (e) { /* strict mode throws */ }
    return { legacy: typeof w.LocalkitLegacy, assets: typeof w.__LK_ASSETS, tt: Object.isFrozen(w.__lkTT) && !!(w.__lkTT as { policy?: unknown }).policy };
  });
  expect(r).toEqual({ legacy: 'undefined', assets: 'undefined', tt: true });
});

// The two places HTML enters the page (components/SafeHtml.tsx) work under the policy, on a full load and after a
// client-side navigation, and no page reports a CSP or Trusted Types violation (no inline style, no raw HTML).
test('guide bodies and the Markdown preview render as TrustedHTML with no policy violation', async ({ page }) => {
  await watchViolations(page);
  await page.goto('/guides');
  await page.locator('a[href^="/guides/"]').first().click();
  await expect(page.locator('article.prose h2').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.goto('/guides/anonymise-csv-before-sharing');
  await expect(page.locator('article.prose h2').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.goto('/dev/markdown-to-html');
  await page.locator('#mi').fill('# Title\n\n<img src=x onerror="window.__pwned=1"> [ok](https://example.com)');
  await expect(page.locator('.mdp h1')).toHaveText('Title');
  await expect(page.locator('.mdp a')).toHaveAttribute('target', '_blank');
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await violations(page)).toEqual([]);
  for (const p of ['/', '/licenses', '/privacy', '/blog', '/image/compress-image-to-kb', '/design/sun-path-and-climate', '/pdf/pdf-to-text-or-markdown']) {
    await page.goto(p, { waitUntil: 'networkidle' });
    expect(await violations(page), p).toEqual([]);
  }
});
