import { expect, test } from '@playwright/test';

// Ported tools in a real browser (runs in the pre-launch gate; the sandbox has no Chromium).
// Each flow also checks that no request leaves the site's origin.
test.describe('ported tools', () => {
  test('Search your files: keywords, then meaning search with the self-hosted blink-8M model', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const off: string[] = [], models: string[] = [];
    page.on('request', r => {
      const u = new URL(r.url());
      if (u.origin !== new URL(baseURL!).origin && u.protocol !== 'blob:' && u.protocol !== 'data:') off.push(r.url());
      if (u.pathname.startsWith('/models/')) models.push(u.pathname);
    });
    await page.goto('/featured/search-your-files');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Search your files (local RAG)');
    await expect(page.getByText('[1] help-centre.md · para 1–3')).toBeVisible();
    expect(models).toEqual([]); // the model loads only when asked for

    const q = page.getByRole('textbox', { name: 'Question' });
    await q.fill('can I get a reimbursement');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('No passage shares a word with that question.')).toBeVisible();

    await page.getByRole('checkbox', { name: /Meaning-based search/ }).check();
    await expect(page.getByText('[1] help-centre.md · para 1–3')).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.fl.hit .tag').first()).toHaveText('meaning');
    expect(models.sort()).toEqual(['/models/v1/blink-8M/model.safetensors', '/models/v1/blink-8M/tokenizer.json']);
    await expect(page.locator('.out')).toContainText('Question: can I get a reimbursement');
    expect(off).toEqual([]);
  });
});
