// Website maker tool page (group 11, part 6D, 6F, 6J). The tool is behind its flag (lib/flags.ts): these tests run
// against a test build made with NEXT_PUBLIC_LK_PREVIEW_FLAGS=sitemaker and skip otherwise.
import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { contrastFaults, geometryFaults } from './helpers/page-checks';

const ON = (process.env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').split(',').includes('sitemaker');
test.skip(!ON, 'Website maker is behind its flag; build with NEXT_PUBLIC_LK_PREVIEW_FLAGS=sitemaker to test it');
const URL0 = '/design/website-maker';
const axeSrc = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const axeBad = async (page: Page) => {
  await page.addScriptTag({ content: axeSrc });
  return page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } })
      .axe.run(document, { resultTypes: ['violations'] });
    return r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
  });
};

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

// Part 6E: drop-to-replace. A photo dropped on (or chosen for) the main picture replaces it in that design only, cropped
// to the box's shape; "Use artwork again" brings the artwork back; the keyboard reaches the box with Tab and Enter.
const pv = (page: Page) => page.locator('.ugpv');
// What fills the main picture box: the artwork (an SVG) or a picture (its src), so a change of either shows.
const heroSrc = (page: Page) => pv(page).evaluate(el => {
  const t = el.shadowRoot!.querySelector('[data-slot="hero"]');
  return t ? `${t.tagName.toLowerCase()}:${t.getAttribute('src') ?? t.outerHTML.length}` : null;
});
const png = (page: Page, w: number, h: number) => page.evaluate(async ([w, h]) => {
  const c = new OffscreenCanvas(w!, h!), g = c.getContext('2d')!;
  g.fillStyle = '#c0392b'; g.fillRect(0, 0, w!, h!); g.fillStyle = '#2980b9'; g.fillRect(0, 0, w! / 2, h!);
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
}, [w, h]);

test.describe('drop-to-replace', () => {
test.use({ bypassCSP: true }); // for the axe injection only
for (const w of [1280, 390]) test(`drop-to-replace, ${w} px: mouse drop and keyboard pick change the main picture in one design only, and can be undone`, async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const off = offHost(page, baseURL!);
  // Reduced motion as in the axe gate: mid-fade text would read as low contrast.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(URL0);
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  const tiles = page.locator('.ugt');
  await expect(tiles).toHaveCount(6);
  // Find a design whose hero has a picture box (only those get a target).
  let at = -1;
  for (let i = 0; i < 6 && at < 0; i++) { await tiles.nth(i).click(); if (await heroSrc(page)) at = i; }
  expect(at, 'a design with a picture hero').toBeGreaterThanOrEqual(0);
  const art = (await heroSrc(page))!;
  const label = await pv(page).evaluate(el => el.shadowRoot!.querySelector('[data-slot="hero"]')!.getAttribute('aria-label'));
  expect(label).toMatch(/^Replace the main picture: drop a photo, or click or press Enter to choose one\. Saved at 1600 × \d+ px\.$/);

  // Mouse: a file dropped on the box.
  const b64 = await png(page, 900, 300);
  await pv(page).evaluate((el, b64) => {
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([u], 'shop.png', { type: 'image/png' }));
    const t = el.shadowRoot!.querySelector('[data-slot="hero"]')!;
    t.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
    t.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
  }, b64);
  await expect.poll(() => heroSrc(page)).not.toBe(art);
  const mine = (await heroSrc(page))!;
  expect(mine).toMatch(/^img:data:image\/(webp|jpeg|png);/);
  // Cropped to the box's shape: the saved picture has the box's ratio, not the 3:1 file's.
  const [boxR, picR] = await pv(page).evaluate(async el => {
    const t = el.shadowRoot!.querySelector<HTMLImageElement>('[data-slot="hero"]')!, r = t.getBoundingClientRect();
    await t.decode(); return [r.width / r.height, t.naturalWidth / t.naturalHeight];
  });
  expect(Math.abs(picR - boxR) / boxR).toBeLessThan(0.02);
  const undo = page.getByRole('button', { name: /^Use (artwork|your first photo) again$/ });
  await expect(undo).toBeVisible();

  // Other designs keep their own picture; coming back shows the dropped one.
  const other = at === 0 ? 1 : 0;
  await tiles.nth(other).click();
  expect(await heroSrc(page)).not.toBe(mine);
  await expect(undo).toHaveCount(0);
  await tiles.nth(at).click();
  expect(await heroSrc(page)).toBe(mine);

  // Undo brings the artwork back.
  await undo.click();
  await expect.poll(() => heroSrc(page)).toBe(art);

  // Keyboard: Tab from the Export button reaches the box (after the preview's own nav links); Enter opens the file chooser.
  // Playwright starts catching file choosers only after an async setup, so the wait starts before the Tab presses
  // (started right before Enter, 3 runs in 15 missed a chooser that the page did open).
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Export site' }).focus();
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    await page.keyboard.press('Tab');
    found = await pv(page).evaluate(el => el.shadowRoot!.activeElement?.getAttribute('data-slot') === 'hero');
  }
  expect(found, 'Tab reaches the main picture').toBe(true);
  await page.keyboard.press('Enter');
  await (await chooser).setFiles({ name: 'front.png', mimeType: 'image/png', buffer: Buffer.from(await png(page, 400, 400), 'base64') });
  await expect.poll(() => heroSrc(page)).not.toBe(art);

  // The export carries the new picture and no drop marks.
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export site' }).click();
  const z = unzipSync(fs.readFileSync((await (await dl).path())!));
  const index = new TextDecoder().decode(z['index.html']!);
  expect(index).not.toContain('data-slot');
  expect(index).toMatch(/<img[^>]+class="im[ "]/);
  // Layout checker and axe after the replacement (round 12 part 4), on the exported home page and the tool page.
  expect(await axeBad(page)).toEqual([]);
  const view = await page.context().newPage();
  await view.emulateMedia({ reducedMotion: 'reduce' });
  await view.setViewportSize({ width: w, height: 900 });
  await view.setContent(index);
  await view.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  expect(await view.evaluate(geometryFaults)).toEqual([]);
  expect((await view.evaluate(contrastFaults)).faults).toEqual([]);
  expect(await axeBad(view)).toEqual([]);
  await view.close();
  expect(off).toEqual([]);
});
});

// Round 12 part 2: the React and Vue downloads. Their code, Prettier and the runtimes load only when one is asked for,
// and what they add is held to budgets/bytes.json "onUse" (Sebin, 12-15: Prettier counted in this route's budget).
test('React and Vue: four downloads; nothing loads for them until asked; their bytes stay within the on-use budget', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const off = offHost(page, baseURL!);
  const js: { url: string; bytes: number; after: boolean }[] = [];
  const reading: Promise<void>[] = [];
  let clicked = false;
  page.on('response', r => {
    const u = new URL(r.url());
    if (u.origin !== new URL(baseURL!).origin || !/\.(m?js)$/.test(u.pathname)) return;
    const after = clicked; // when it arrived, not when its body was read
    reading.push(r.body().catch(() => Buffer.alloc(0)).then(b => { js.push({ url: u.pathname, bytes: b.length, after }); }));
  });
  // Every response body read in full before anything is counted (counting while bodies were still being read gave
  // 441,174 B one run and 603,409 B the next for the same download).
  const settled = async () => { await page.waitForLoadState('networkidle'); let n = -1; while (n !== reading.length) { n = reading.length; await Promise.all(reading); } };
  await page.goto(URL0);
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await expect(page.locator('.ugt')).toHaveCount(6);
  await settled();
  expect(js.filter(x => /\/vendor\/(react|vue)\//.test(x.url))).toEqual([]);
  const before = new Set(js.map(x => x.url));
  const added = () => js.filter(x => x.after && !before.has(x.url));
  const get = async (fw: string, kind: string) => {
    const dl = page.waitForEvent('download');
    await page.getByRole('group', { name: 'Export as code' }).getByRole('button', { name: kind }).nth(fw === 'React' ? 0 : 1).click();
    const d = await dl;
    return { name: d.suggestedFilename(), z: unzipSync(fs.readFileSync((await d.path())!)) };
  };
  const budgets = JSON.parse(fs.readFileSync('budgets/bytes.json', 'utf8')).onUse['/design/website-maker'];
  clicked = true;
  const rs = await get('React', 'Source project');
  expect(rs.name).toMatch(/-react-source\.zip$/);
  expect(Object.keys(rs.z)).toEqual(expect.arrayContaining(['package.json', 'vite.config.js', 'src/content.json', 'README.md', 'NOTICE.txt', 'LICENSE.txt', 'content.csv', 'index.html']));
  expect(Object.keys(rs.z).some(k => /^public\/fonts\/.+\.woff2$/.test(k))).toBe(true);
  const jsx = new TextDecoder().decode(rs.z['src/components/Nav.jsx']!);
  expect(jsx).toMatch(/^export default function Nav\(\{ c \}\) \{\n  return \(/); // formatted by Prettier
  await settled();
  const reactOnUse = added().reduce((a, x) => a + x.bytes, 0);
  console.log(`React source export loaded ${reactOnUse} B of JavaScript (budget ${budgets['react-source'].js} B)`);
  expect(reactOnUse).toBeGreaterThan(0);
  expect(reactOnUse).toBeLessThanOrEqual(budgets['react-source'].js);
  const rr = await get('React', 'Ready to deploy');
  expect(rr.name).toMatch(/-react-ready\.zip$/);
  expect(Object.keys(rr.z)).toEqual(expect.arrayContaining(['app.js', 'content.js', 'index.html', 'vendor/react-runtime.min.js', 'vendor/react-runtime.min.LICENSE.txt']));
  const vs = await get('Vue', 'Source project'), vr = await get('Vue', 'Ready to deploy');
  expect(Object.keys(vs.z).some(k => k.startsWith('src/components/') && k.endsWith('.vue'))).toBe(true);
  expect(Object.keys(vr.z)).toContain('vendor/vue.runtime.global.prod.js');
  await settled();
  const allOnUse = added().reduce((a, x) => a + x.bytes, 0);
  console.log(`All four downloads fetched ${allOnUse} B of JavaScript (budget ${budgets['all-four'].js} B)`);
  expect(allOnUse).toBeLessThanOrEqual(budgets['all-four'].js);
  // The ready-to-deploy site runs from its own files: opened from the zip in a fresh page, it asks nothing of any address.
  for (const z of [rr.z, vr.z]) for (const n of Object.keys(z)) expect(new TextDecoder().decode(z[n]!).includes('data-slot'), n).toBe(false);
  expect(off).toEqual([]);
});

// Round 12 part 3: the HTML zip says how to put the site online, and content.csv goes back in to change it later
// (edit content.csv, Import content CSV, export again, replace the files).
test('update later: the zip has README, content.csv and NOTICE; an edited content.csv loads back and changes the site', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const off = offHost(page, baseURL!);
  await page.goto(URL0);
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await expect(page.locator('.ugt')).toHaveCount(6);
  const zipOf = async () => {
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export site' }).click();
    return unzipSync(fs.readFileSync((await (await dl).path())!));
  };
  const txt = (u: Uint8Array | undefined) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(u!);
  const z = await zipOf();
  expect(Object.keys(z)).toEqual(expect.arrayContaining(['README.md', 'content.csv', 'NOTICE.txt', 'LICENSE.txt']));
  const readme = txt(z['README.md']);
  for (const s of ['index.html', 'https://app.netlify.com/drop', 'Cloudflare Pages', 'GitHub Pages', 'Vercel', 'Use your own domain', 'Import content CSV', 'Localkit does not host your site'])
    expect(readme).toContain(s);
  expect(txt(z['NOTICE.txt'])).toMatch(/Font: .+\n\nCopyright .+\n[\s\S]*SIL OPEN FONT LICENSE/);
  const csv = txt(z['content.csv']);
  expect(csv.startsWith('﻿section,field,text\n')).toBe(true);
  // Edit the headline and the first product's price, as someone would in a spreadsheet, and load it back.
  const edited = csv.replace(/^hero,headline,.*$/m, 'hero,headline,Fresh bread every morning').replace(/^(item 1,price,).*$/m, '$1AED 99');
  expect(edited).not.toBe(csv);
  const fc = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import content CSV' }).click();
  await (await fc).setFiles({ name: 'content.csv', mimeType: 'text/csv', buffer: Buffer.from(edited) });
  await expect(page.getByText(/Content read from content\.csv/)).toBeVisible();
  await expect.poll(() => page.locator('.ugpv').evaluate(el => el.shadowRoot!.textContent ?? '')).toContain('Fresh bread every morning');
  const z2 = await zipOf();
  expect(txt(z2['index.html'])).toContain('Fresh bread every morning');
  expect(txt(z2['content.csv'])).toMatch(/^item 1,price,AED 99$/m);
  expect(off).toEqual([]);
});
