import { test, expect } from '@playwright/test';

test('Trusted Types blocks raw script text and foreign script URLs', async ({ page }) => {
  await page.goto('/pdf/merge-pdf');
  const r = await page.evaluate(() => {
    const out: Record<string, string> = {};
    try { (0, eval)('1'); out.eval = 'ran'; } catch (e) { out.eval = 'blocked'; }
    try { const s = document.createElement('script'); s.src = 'https://evil.example/x.js'; out.src = 'set'; } catch (e) { out.src = 'blocked'; }
    const d = document.createElement('div');
    d.innerHTML = '<img src=x onerror="window.__pwned=1"><form action="https://evil.example"></form>';
    out.html = d.innerHTML;
    return out;
  });
  expect(r.eval).toBe('blocked');
  expect(r.src).toBe('blocked');
  expect(r.html).not.toContain('onerror');
  expect(r.html).not.toContain('<form');
});

test('the asset map and the policy holder cannot be replaced', async ({ page }) => {
  await page.goto('/pdf/merge-pdf');
  const r = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const before = w.__LK_ASSETS;
    try { w.__LK_ASSETS = {}; } catch (e) { /* strict mode throws */ }
    try { w.__lkTT = {}; } catch (e) { /* same */ }
    return { same: w.__LK_ASSETS === before, frozen: Object.isFrozen(w.__LK_ASSETS), tt: Object.isFrozen(w.__lkTT) };
  });
  expect(r).toEqual({ same: true, frozen: true, tt: true });
});
