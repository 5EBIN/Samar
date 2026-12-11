import { test } from '@playwright/test';

// M1 checkpoint screenshots: home, a PDF tool, the generator and the RAG tool at 390 and 1280 wide.
const PAGES = [['home', '/'], ['pdf-merge', '/pdf/merge-pdf'], ['generator', '/featured/landing-page-generator'], ['rag', '/featured/search-your-files']] as const;

for (const width of [390, 1280]) {
  for (const [name, p] of PAGES) {
    test(`screenshot ${name} at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(p);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `test-results/screenshots/${name}-${width}.png`, fullPage: true });
    });
  }
}
