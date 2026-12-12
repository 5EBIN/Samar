// Pre-launch gate (laptop): the image converter offers AVIF. The sandbox's Chromium writes PNG when asked for AVIF, so
// the everyday browser test only expects the formats the browser really writes; this check makes sure a real Chrome
// writes AVIF and the converter lists and saves it. Sebin, 2026-12-12.
import { expect, test } from '@playwright/test';

test('AVIF: Chrome encodes it, and the image converter lists and saves it', async ({ page }) => {
  await page.goto('/image/image-converter');
  const type = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const b = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/avif', 0.8));
    return b?.type ?? null;
  });
  expect(type).toBe('image/avif');
  await expect(page.locator('tbody tr td:first-child b', { hasText: 'AVIF' })).toHaveCount(1);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save as AVIF' }).click();
  expect((await dl).suggestedFilename()).toBe('sample.avif');
});
