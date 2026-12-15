// Website maker tool page (group 11, part 6D, 6F, 6J). The tool is behind its flag (lib/flags.ts): these tests run
// against a test build made with NEXT_PUBLIC_LK_PREVIEW_FLAGS=sitemaker and skip otherwise.
import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';

const ON = (process.env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').split(',').includes('sitemaker');
test.skip(!ON, 'Website maker is behind its flag; build with NEXT_PUBLIC_LK_PREVIEW_FLAGS=sitemaker to test it');
const URL0 = '/design/website-maker';

const names = (page: Page) => page.locator('.smrow input[id^="smn-"]').evaluateAll(els => els.map(e => (e as HTMLInputElement).value));
const offHost = (page: Page, base: string) => { const off: string[] = []; page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); }); return off; };

test('product rows: add, duplicate, reorder by keyboard and by drag, remove; the preview follows', async ({ page }) => {
  await page.goto(URL0);
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Clear sample' }).click();
  await expect(page.locator('.smrow')).toHaveCount(0);
  for (const n of ['Tea', 'Cake', 'Toast']) {
    await page.getByRole('button', { name: 'Add product' }).click();
    // The new row's name box takes focus.
    await page.keyboard.type(n);
  }
  expect(await names(page)).toEqual(['Tea', 'Cake', 'Toast']);
  // Keyboard: focus Toast's Up button and press Enter twice; focus follows the row.
  await page.getByRole('button', { name: 'Move Toast up' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Move Toast up');
  await page.keyboard.press('Enter');
  expect(await names(page)).toEqual(['Toast', 'Tea', 'Cake']);
  await page.getByRole('button', { name: 'Duplicate Tea' }).click();
  expect(await names(page)).toEqual(['Toast', 'Tea', 'Tea', 'Cake']);
  await page.getByRole('button', { name: 'Remove Tea' }).first().click();
  expect(await names(page)).toEqual(['Toast', 'Tea', 'Cake']);
  // Mouse: drag Cake onto the first row.
  // A mouse drag needs both rows on screen (each row is tall in the narrow form column), as a person drags them.
  await page.setViewportSize({ width: 1280, height: 1600 });
  await page.locator('.smrow').nth(0).scrollIntoViewIfNeeded();
  await page.locator('.smrow').nth(2).locator('.smgrip').dragTo(page.locator('.smrow').nth(0));
  expect(await names(page)).toEqual(['Cake', 'Toast', 'Tea']);
  await page.locator('.smrow').nth(0).getByLabel('Price').fill('AED 12 (was 15)');
  await page.getByRole('tab', { name: 'Menu' }).click();
  const menu = await page.locator('.ugpv').evaluate(el => el.shadowRoot!.textContent ?? '');
  expect(menu.indexOf('Cake')).toBeLessThan(menu.indexOf('Toast'));
  expect(menu).toMatch(/AED 12.*was AED 15/);
});

test('extra text: suggested section and page shown in dropdowns; nothing placed until both are set', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const off = offHost(page, baseURL!);
  await page.goto(URL0);
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Add text' }).click();
  // Both the section and the page of this block come from cue words (numbered lines; WhatsApp). Whether the page head
  // is sure of a block is measured by the unit gate on the labelled sets, not here: on the earlier wording of this
  // block ("Book a table online…") the head was not sure of the page, which is allowed (Choose, not placed).
  await page.getByLabel('Text 1').fill('1. Message us on WhatsApp\n2. Tell us the time and how many\n3. We keep your table for 15 minutes');
  await page.getByRole('button', { name: 'Add text' }).click();
  await page.getByLabel('Text 2').fill('Lovely.');
  await expect(page.locator('.ug1 > p.note').first()).toContainText('0 of 2 text blocks placed');
  await page.getByRole('button', { name: 'Suggest sections and pages' }).click();
  await expect(page.locator('#smxs-' + (await page.getByLabel('Text 1').getAttribute('id'))!.slice(5))).toHaveValue('steps', { timeout: 90_000 });
  await expect(page.locator('#smxp-' + (await page.getByLabel('Text 1').getAttribute('id'))!.slice(5))).toHaveValue('visit');
  // The short block is not sure: it shows Choose, and is not on the site.
  const t2 = (await page.getByLabel('Text 2').getAttribute('id'))!.slice(5);
  const s2 = await page.locator('#smxs-' + t2).inputValue(), p2 = await page.locator('#smxp-' + t2).inputValue();
  expect(s2 === '' || p2 === '').toBe(true);
  await expect(page.locator('.ug1 > p.note').first()).toContainText('1 of 2 text blocks placed');
  // The user places it; it shows.
  await page.locator('#smxs-' + t2).selectOption('reasons');
  await page.locator('#smxp-' + t2).selectOption('home');
  await expect(page.locator('.ug1 > p.note').first()).toContainText('2 of 2 text blocks placed');
  await page.getByRole('tab', { name: 'Home' }).click();
  expect(await page.locator('.ugpv').evaluate(el => el.shadowRoot!.textContent ?? '')).toContain('Lovely.');
  expect(off).toEqual([]);
});

test('export: the site zip has every page and works offline; links in the preview switch pages', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const off = offHost(page, baseURL!);
  await page.goto(URL0);
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await expect(page.locator('.ugt')).toHaveCount(6);
  // A nav link inside the preview switches the page tab, and the tool page stays put.
  await page.locator('.ugpv').evaluate(el => (el.shadowRoot!.querySelector('nav a[href="visit.html"]') as HTMLElement | null)?.click());
  await expect(page.getByRole('tab', { name: 'Visit' })).toHaveAttribute('aria-selected', 'true');
  expect(new URL(page.url()).pathname).toBe(URL0);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export site' }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/-site\.zip$/);
  const z = unzipSync(fs.readFileSync((await d.path())!));
  const pages = Object.keys(z).filter(n => n.endsWith('.html')).sort();
  expect(pages).toEqual(['about.html', 'index.html', 'menu.html', 'visit.html']);
  expect(Object.keys(z)).toContain('LICENSE.txt');
  const view = await page.context().newPage();
  const viewOff = offHost(view, baseURL!);
  for (const n of pages) {
    const doc = new TextDecoder().decode(z[n]!);
    expect(doc, n).not.toMatch(/<script(?![^>]*application\/ld\+json)/i);
    expect(doc, n).not.toContain('data-slot');
    for (const w of [1280, 390]) {
      await view.setViewportSize({ width: w, height: 900 });
      await view.setContent(doc);
      expect(await view.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${n} at ${w}`).toBeLessThanOrEqual(0);
    }
  }
  await view.close();
  expect([...off, ...viewOff]).toEqual([]);
});
