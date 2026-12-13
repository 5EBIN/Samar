// Regressions for app bugs found by the real-world test pass (Sebin, 2026-12-13). Each has its own commit.
import { expect, test } from '@playwright/test';

test.describe('regressions', () => {
  // Bug 1: the image tools load a sample on open. A photo dropped before the sample arrived was replaced by the sample
  // when the sample came in (seen in the real-world chain on Remove EXIF). The engine worker is held back here so the
  // sample is still on its way when the photo is dropped.
  for (const route of ['/image/remove-exif-and-location', '/image/compress-image-to-kb', '/image/blur-and-redact-an-image', '/image/image-compressor', '/image/image-converter', '/image/resize-and-crop']) {
    test(`A photo dropped while the sample is still loading stays on ${route}`, async ({ page }) => {
      // The sample is drawn on a canvas and encoded with toBlob; hold every encode until released, so the sample is
      // still on its way when the photo is dropped (reading the photo's size needs no encode).
      await page.addInitScript(() => {
        const w = window as unknown as { __hold: boolean; __held: (() => void)[]; __release(): void };
        w.__hold = true; w.__held = [];
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, ...a: Parameters<HTMLCanvasElement['toBlob']>) {
          if (w.__hold) { w.__held.push(() => toBlob.apply(this, a)); return; }
          toBlob.apply(this, a);
        };
        w.__release = () => { w.__hold = false; for (const f of w.__held.splice(0)) f(); };
      });
      await page.goto(route);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __held: unknown[] }).__held.length)).toBeGreaterThanOrEqual(1);
      await page.locator('input[type=file]').first().setInputFiles('tests/fixtures/real-world/made/coffee-with-gps.jpg');
      await expect(page.getByText('coffee-with-gps.jpg').first()).toBeVisible({ timeout: 30_000 });
      await page.evaluate(() => (window as unknown as { __release(): void }).__release()); // now the sample arrives
      await page.waitForTimeout(1500); // time for a late sample to land
      await expect(page.getByText('coffee-with-gps.jpg').first()).toBeVisible();
      await expect(page.getByText('Sample image. Drop your own to replace it.')).toHaveCount(0);
      await expect(page.getByText(/^(sample|screenshot-sample)\.png/)).toHaveCount(0);
    });
  }
});
