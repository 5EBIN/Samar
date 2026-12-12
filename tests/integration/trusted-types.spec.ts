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

// Probes run from real page scripts (tests/fixtures/pages, served at /tests/ with the site's own headers by the test
// server only), not page.evaluate: DevTools evaluation is exempt from CSP's eval check, so it can't prove eval is blocked.
type Probe = { violations: { directive: string; blocked: string; sample: string; line: number }[]; sinks: Record<string, string>; empty?: string; trusted?: boolean };
async function probe(page: Page, path: string) {
  const res = await page.goto(path);
  expect(res!.status()).toBe(200);
  // The probe page gets exactly the CSP every site page gets.
  const site = await page.request.get('/pdf/merge-pdf');
  expect(res!.headers()['content-security-policy']).toBe(site.headers()['content-security-policy']);
  await page.waitForFunction(() => !!(window as unknown as { __probe?: unknown }).__probe);
  await page.waitForTimeout(300); // let setTimeout(…, 0) run if it was going to, and violation events arrive
  return page.evaluate(() => {
    const w = window as unknown as { __probe: Probe; __probeRan: Record<string, number> };
    return { ...w.__probe, ran: w.__probeRan };
  });
}

test('Trusted Types blocks raw script text, raw HTML and foreign script URLs', async ({ page }) => {
  // The site's real default policy (public/tt-policy.js) refuses each of these by throwing, so nothing ever runs.
  const r = await probe(page, '/tests/eval-probe');
  expect(r.sinks).toEqual({ eval: 'EvalError', function: 'EvalError', timeout: 'TypeError', src: 'TypeError', legacy: 'TypeError', html: 'TypeError', adjacent: 'TypeError' });
  expect(r.ran).toEqual({});
  expect(r.empty).toBe('');
});

test('CSP blocks eval, new Function and setTimeout(string) from a page script, with a violation event for each', async ({ page }) => {
  // The page hands each sink a TrustedScript, so Trusted Types lets the string through and only script-src (which has
  // no 'unsafe-eval') can stop it. Each attempt must be refused and reported as a script-src violation for "eval".
  const r = await probe(page, '/tests/eval-csp-probe');
  expect(r.trusted).toBe(true);
  expect(r.sinks).toEqual({ trusted: 'no error', eval: 'EvalError', function: 'EvalError', timeout: 'no error' });
  expect(r.ran).toEqual({});
  const evalViolations = r.violations.filter(v => v.directive === 'script-src' && v.blocked === 'eval');
  // One per sink: lines 14, 15 and 16 of tests/fixtures/pages/eval-csp-probe.js are the eval, Function and setTimeout calls.
  expect(evalViolations.map(v => v.line).sort()).toEqual([14, 15, 16]);
  expect(r.violations).toHaveLength(3);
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
