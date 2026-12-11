import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Security: the CVE-2024-4367 font-matrix proof of concept must not run script.
// Put the public PoC PDF at tests/fixtures/pdf/cve-2024-4367.pdf (not committed yet; see SKIPPED-CHECKS.md).
const POC = path.join('tests', 'fixtures', 'pdf', 'cve-2024-4367.pdf');

test('pdf.js does not run script from a crafted font matrix', async ({ page }) => {
  test.skip(!fs.existsSync(POC), 'PoC fixture not present');
  await page.goto('/pdf/pdf-to-text-or-markdown');
  await page.evaluate(() => { (window as unknown as { __pwned?: number }).__pwned = 0; });
  await page.locator('input[type=file]').first().setInputFiles(POC);
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(0);
});
