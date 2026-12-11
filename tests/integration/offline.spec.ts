import { test, expect } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('a tool page opens offline after the first visit', async ({ page, context }) => {
  await page.goto('/pdf/merge-pdf');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await context.setOffline(true);
  await page.goto('/pdf/merge-pdf');
  await expect(page.locator('h1')).toHaveText('Merge PDF');
  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
});
