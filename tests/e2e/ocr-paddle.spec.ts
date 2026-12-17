// OCR router on the real page (Sebin 12-17): a card goes straight to PaddleOCR, and PaddleOCR's files download in the
// background only after Tesseract's language data is in, so they never hold up the read the user is waiting for.
// The card is synthetic (scripts/ocr-eval/v2-render.mjs): no real person, a made-up number that passes Verhoeff.
import { expect, test } from '@playwright/test';

test('PaddleOCR files load after Tesseract\'s, in the background; then a card reads through PaddleOCR', async ({ page }) => {
  test.setTimeout(240_000);
  const order: string[] = [];
  page.context().on('request', r => { const u = new URL(r.url()).pathname; if (/\/models\/v1\/(tesseract|ppocr)\//.test(u)) order.push(u); });
  const cached = (u: string) => page.evaluate(async x => !!(await (await caches.open('lk-models-v1')).match(x)), u);
  await page.goto('/pdf/ocr-image-or-scan-to-text');
  await page.waitForTimeout(1500);
  expect(order).toEqual([]); // nothing at start
  // A plain page first: Tesseract reads it, and PaddleOCR's files follow in the background.
  await page.locator('input[type=file]').first().setInputFiles('tests/fixtures/ocr/english.png');
  await expect(page.locator('.out')).toContainText('INVOICE 1042', { timeout: 120_000 });
  await expect.poll(() => cached('/models/v1/ppocr/rec-latin.onnx'), { timeout: 120_000 }).toBe(true);
  const tess = order.findIndex(u => u.includes('/tesseract/')), pp = order.findIndex(u => u.includes('/ppocr/'));
  expect(tess).toBeGreaterThan(-1);
  expect(pp).toBeGreaterThan(tess);
  // Then a card: straight to PaddleOCR, from the cache.
  const before = order.length;
  await page.locator('input[type=file]').first().setInputFiles('tests/fixtures/ocr/synthetic-card-225.jpg');
  await expect(page.locator('.out')).toContainText('Rohan Mehta', { timeout: 120_000 });
  await expect(page.locator('.out')).toContainText('6302 0385 9180');
  await expect(page.locator('.out')).toContainText('[QR]');
  await expect(page.locator('.out')).not.toContainText('[unreadable]');
  expect(order.slice(before).filter(u => u.includes('/ppocr/') && !u.includes('dict'))).toEqual([]); // no second download
});
