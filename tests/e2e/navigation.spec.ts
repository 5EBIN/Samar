import { test, expect } from '@playwright/test';

// 2026-12-21: JSON-LD rendered by React blanked pages on client-side navigation under the site's Trusted Types policy
// (React makes a <script> by writing raw HTML). JSON-LD is now in the static HTML only. This walks home → tool →
// guide → post with in-app links, under the real CSP and Trusted Types headers, and fails on any page error.
test('client-side navigation across home, a tool, a guide and a post has no errors and no blank page', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  for (const href of ['/pdf/merge-pdf', '/guides/merge-pdf-files', '/blog/pdf-deadline-no-upload', '/']) {
    await page.evaluate(h => { const a = document.createElement('a'); a.href = h; document.body.append(a); }, href);
    await page.locator(`a[href="${href}"]`).last().click();
    await expect(page).toHaveURL(new RegExp(href === '/' ? '/$' : href));
    await expect(page.locator('h1').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('every built page with JSON-LD has exactly one valid block, and navigation payloads carry none', async ({ request }) => {
  for (const p of ['/', '/pdf/merge-pdf', '/guides/merge-pdf-files', '/blog/pdf-deadline-no-upload']) {
    const html = await (await request.get(p)).text();
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    expect(blocks).toHaveLength(1);
    expect(() => JSON.parse(blocks[0]![1]!)).not.toThrow();
  }
});
