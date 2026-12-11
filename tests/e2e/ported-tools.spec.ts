import fs from 'node:fs';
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

  test('Landing page generator: six previews in shadow roots, exports with embedded fonts, PNG, no CSP report', async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const off: string[] = [], csp: string[] = [];
    page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(baseURL!).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); });
    page.on('console', m => { if (/Content Security Policy|TrustedHTML|Trusted Type/i.test(m.text())) csp.push(m.text()); });
    await page.goto('/featured/landing-page-generator');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Landing page generator');
    await expect(page.locator('.ugt')).toHaveCount(6);
    await expect(page.getByText('Matched mood: trust (hue 250) · style: Clean · 6 distinct picks')).toBeVisible();
    // The preview is built with DOM calls in a shadow root with an adopted style sheet: no <style>, no style attribute.
    const pv = await page.locator('.ugpv').evaluate(el => ({ sheets: el.shadowRoot!.adoptedStyleSheets.length, styled: el.shadowRoot!.querySelectorAll('style,[style]').length, h1: el.shadowRoot!.querySelector('h1')!.textContent }));
    expect(pv).toEqual({ sheets: 2, styled: 0, h1: 'Bookkeeping that closes itself' });
    await page.getByRole('button', { name: 'Option 3' }).click();
    await page.getByRole('button', { name: 'Phone' }).click();
    await expect(page.locator('.ugpv.phone')).toBeVisible();

    const html = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export HTML' }).click();
    const doc = fs.readFileSync((await (await html).path())!, 'utf8');
    expect(doc).toMatch(/@font-face\{font-family:'DM Sans'[^}]*src:url\(data:font\/woff2;base64,/);
    expect(doc).not.toMatch(/https?:\/\//);

    const png = page.waitForEvent('download');
    await page.getByRole('button', { name: 'PNG' }).click();
    const img = fs.readFileSync((await (await png).path())!);
    expect([...img.subarray(1, 4)].map(c => String.fromCharCode(c)).join('')).toBe('PNG');
    expect(img.readUInt32BE(16)).toBe(1280);
    expect(off).toEqual([]);
    expect(csp).toEqual([]);
  });

  test('Images to PDF: the sample image becomes a one-page PDF', async ({ page }) => {
    await page.goto('/pdf/images-to-pdf');
    await page.getByRole('button', { name: 'Try with a sample image' }).click();
    await expect(page.getByText('1. sample.png')).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Create PDF' }).click();
    expect((await dl).suggestedFilename()).toBe('images.pdf');
    await expect(page.getByText(/^1 pages · /)).toBeVisible();
  });

  test('Sign PDF: typed signature shows in the preview and the signed file downloads', async ({ page }) => {
    await page.goto('/pdf/sign-pdf');
    await page.getByRole('button', { name: 'Try a sample PDF' }).click();
    await expect(page.getByText('2 pages · drop another to replace')).toBeVisible();
    await page.getByRole('button', { name: 'Type' }).click();
    await page.getByRole('textbox', { name: 'Your name' }).fill('Sam Lee');
    await page.getByLabel('Page').fill('2');
    await expect(page.locator('canvas.sigpv')).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Sign and save' }).click();
    expect((await dl).suggestedFilename()).toBe('Agreement-signed.pdf');
    await expect(page.getByText('Signed page 2.')).toBeVisible();
  });
});
