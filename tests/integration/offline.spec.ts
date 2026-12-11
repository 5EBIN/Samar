import { test, expect } from '@playwright/test';

// Sebin's offline rules (2026-12-11). Browser gate: offline after one visit, the fallback page, a tool before and
// after first use, and persist() requested once a model is saved.
test.use({ serviceWorkers: 'allow' });

const swReady = (page: import('@playwright/test').Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; });

test('a tool page opens offline after the first visit', async ({ page, context }) => {
  await page.goto('/pdf/merge-pdf');
  await swReady(page);
  await page.reload();
  await context.setOffline(true);
  await page.goto('/pdf/merge-pdf');
  await expect(page.locator('h1')).toHaveText('Merge PDF');
  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
});

test('a page never opened shows the offline page, listing only the tools saved on this device', async ({ page, context }) => {
  await page.goto('/');
  await swReady(page);
  await page.goto('/pdf/merge-pdf');
  await page.reload();
  await expect(page.locator('[data-offline]')).toHaveAttribute('data-offline', /ready|needs-use/);
  await context.setOffline(true);
  await page.goto('/pdf/split-pdf');
  await expect(page.locator('h1')).toHaveText('You are offline');
  const list = page.locator('[data-offline-list]');
  await expect(list).toBeVisible();
  await expect(list.getByRole('link', { name: 'Split PDF' })).toHaveCount(0);
});

test('a tool shows "Needs one online use first" before its engine has run, and "Works offline" after', async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.goto('/pdf/ocr-image-or-scan-to-text');
  await swReady(page);
  await page.reload();
  await expect(page.locator('[data-offline]')).toHaveText('Needs one online use first');
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/ocr/english.png');
  await expect(page.locator('.out')).toContainText('INVOICE 1042', { timeout: 120_000 });
  await expect(page.locator('[data-offline]')).toHaveText('Works offline', { timeout: 15_000 });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-offline]')).toHaveText('Works offline');
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/ocr/english.png');
  await expect(page.locator('.out')).toContainText('INVOICE 1042', { timeout: 120_000 });
  await page.goto('/offline');
  await expect(page.locator('[data-offline-list]').getByRole('link', { name: 'OCR: image or scan to text' })).toBeVisible();
});

test('persist() is requested after the first model is saved, and settings shows and clears it', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __persist: number };
    w.__persist = 0;
    const s = navigator.storage;
    if (s) { const real = s.persist.bind(s); s.persist = () => { w.__persist++; return real(); }; }
  });
  await page.goto('/pdf/ocr-image-or-scan-to-text');
  await swReady(page);
  expect(await page.evaluate(() => (window as unknown as { __persist: number }).__persist)).toBe(0);
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/ocr/english.png');
  await expect(page.locator('.out')).toContainText('INVOICE 1042', { timeout: 120_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __persist: number }).__persist)).toBeGreaterThan(0);
  await page.goto('/settings');
  await expect(page.locator('[data-storage]')).toContainText('Downloaded models');
  await expect(page.getByText('tesseract/4.0.0_best_int/eng.traineddata')).toBeVisible();
  await page.getByRole('button', { name: 'Clear downloaded models' }).click();
  await expect(page.getByText('Downloaded models cleared.')).toBeVisible();
});
