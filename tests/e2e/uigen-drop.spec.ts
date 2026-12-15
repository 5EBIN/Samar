// Round 12 part 4 (Sebin, 2026-12-15): drag-and-drop pictures in the landing page generator, with the same shared code
// as the Website maker (tools/slots.ts, engines/sitegen/slots.ts). Mouse and keyboard at 390 and 1280 px; a wrong file
// type gets a message; after a replacement the exported page passes the layout checker and axe, and no export carries
// the preview's drop marks. That pages stay byte-identical with nothing dropped is a unit test (sitegen/slots.test.ts).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { contrastFaults, geometryFaults } from './helpers/page-checks';

const URL0 = '/featured/landing-page-generator';
const WRONG = 'That file is not a picture we can use. Drop a PNG, JPEG, WebP or GIF photo.';
const axeSrc = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const NO_MOTION = '*,*::before,*::after{animation:none!important;transition:none!important}';
test.use({ bypassCSP: true }); // for the axe injection only

const pv = (page: Page) => page.locator('.ugpv');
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
const drop = (page: Page, b64: string, name: string, type: string) => pv(page).evaluate((el, [b64, name, type]) => {
  const bin = atob(b64!), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const dt = new DataTransfer(); dt.items.add(new File([u], name!, { type: type! }));
  const t = el.shadowRoot!.querySelector('[data-slot="hero"]')!;
  t.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
  t.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
}, [b64, name, type]);
const axeBad = async (page: Page) => {
  await page.addScriptTag({ content: axeSrc });
  return page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } })
      .axe.run(document, { resultTypes: ['violations'] });
    return r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
  });
};
const offHost = (page: Page, base: string) => { const off: string[] = []; page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); }); return off; };

for (const w of [1280, 390]) {
  test(`landing generator, ${w} px: drop, keyboard pick, focus point, undo, wrong type; exports clean and checked`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const off = offHost(page, baseURL!);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(URL0);
    await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
    const tiles = page.locator('.ugt');
    await expect(tiles).toHaveCount(6);
    let at = -1;
    for (let i = 0; i < 6 && at < 0; i++) { await tiles.nth(i).click(); if (await heroSrc(page)) at = i; }
    expect(at, 'an option with a picture hero').toBeGreaterThanOrEqual(0);
    const art = (await heroSrc(page))!;
    const label = await pv(page).evaluate(el => el.shadowRoot!.querySelector('[data-slot="hero"]')!.getAttribute('aria-label'));
    expect(label).toMatch(/^Replace the main picture: drop a photo, or click or press Enter to choose one\. Saved at 1600 × \d+ px\.$/);

    // Wrong file type: a message, nothing changes.
    await drop(page, btoa('not a picture'), 'notes.txt', 'text/plain');
    await expect(page.getByText(WRONG)).toBeVisible();
    expect(await heroSrc(page)).toBe(art);

    // Mouse: a 3:1 photo dropped on the box, cropped to the box's shape.
    await drop(page, await png(page, 900, 300), 'shop.png', 'image/png');
    await expect.poll(() => heroSrc(page)).not.toBe(art);
    await expect(page.getByText(WRONG)).toHaveCount(0);
    const mine = (await heroSrc(page))!;
    expect(mine).toMatch(/^img:data:image\/(webp|jpeg);/);
    const [boxR, picR] = await pv(page).evaluate(async el => {
      const t = el.shadowRoot!.querySelector<HTMLImageElement>('[data-slot="hero"]')!, r = t.getBoundingClientRect();
      await t.decode(); return [r.width / r.height, t.naturalWidth / t.naturalHeight];
    });
    expect(Math.abs(picR - boxR) / boxR).toBeLessThan(0.02);
    const undo = page.getByRole('button', { name: 'Use artwork again' });
    await expect(undo).toBeVisible();

    // Hint: shown on focus, with the size it will be saved at; the box says it can be moved.
    await pv(page).evaluate(el => el.shadowRoot!.querySelector<HTMLElement>('[data-slot="hero"]')!.focus());
    await expect.poll(() => pv(page).evaluate(el => { const h = el.shadowRoot!.querySelector<HTMLElement>('.lk-slot-hint')!; return h.hidden ? '' : h.textContent; }))
      .toMatch(/^Drop a photo, or click · 1600 × \d+ px · drag to move$/);
    // Focus point: an arrow key moves the part shown (the photo is half blue, half red, so the crop changes).
    if (picR < 3) {
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => heroSrc(page)).not.toBe(mine);
    }
    const moved = (await heroSrc(page))!;

    // This option only: others keep their own picture; coming back shows the dropped one.
    await tiles.nth(at === 0 ? 1 : 0).click();
    expect(await heroSrc(page)).not.toBe(moved);
    await expect(undo).toHaveCount(0);
    await tiles.nth(at).click();
    expect(await heroSrc(page)).toBe(moved);

    // Exported HTML: the photo, no drop marks, and it passes the layout checker at this width and axe.
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export HTML' }).click();
    const doc = fs.readFileSync((await (await dl).path())!, 'utf8');
    expect(doc).not.toContain('data-slot');
    expect(doc).not.toContain('lk-slot-hint');
    expect(doc).toMatch(/<img[^>]+class="im[ "][^>]+src="data:image\/(webp|jpeg);/);
    // PNG export downloads too (drawn from the tree without marks).
    const dp = page.waitForEvent('download');
    await page.getByRole('button', { name: 'PNG', exact: true }).click();
    const pngFile = fs.readFileSync((await (await dp).path())!);
    expect(pngFile.subarray(1, 4).toString()).toBe('PNG');
    // axe on the tool page with the dropped photo in the preview.
    expect(await axeBad(page)).toEqual([]);
    const view = await page.context().newPage();
    await view.emulateMedia({ reducedMotion: 'reduce' });
    await view.setViewportSize({ width: w, height: 900 });
    await view.setContent(doc);
    await view.addStyleTag({ content: NO_MOTION });
    expect(await view.evaluate(geometryFaults)).toEqual([]);
    expect((await view.evaluate(contrastFaults)).faults).toEqual([]);
    expect(await axeBad(view)).toEqual([]);
    await view.close();

    // Undo brings the artwork back.
    await undo.click();
    await expect.poll(() => heroSrc(page)).toBe(art);

    // Keyboard: Tab from Import CSV reaches the box; Enter opens the file chooser. (The chooser wait starts first:
    // Playwright sets up chooser catching asynchronously.)
    let chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import CSV' }).focus();
    let found = false;
    for (let i = 0; i < 40 && !found; i++) {
      await page.keyboard.press('Tab');
      found = await pv(page).evaluate(el => el.shadowRoot!.activeElement?.getAttribute('data-slot') === 'hero');
    }
    expect(found, 'Tab reaches the main picture').toBe(true);
    await page.keyboard.press('Enter');
    await (await chooser).setFiles({ name: 'front.png', mimeType: 'image/png', buffer: Buffer.from(await png(page, 400, 400), 'base64') });
    await expect.poll(() => heroSrc(page)).toMatch(/^img:data:image\//);
    // Space works too.
    await undo.click();
    await expect.poll(() => heroSrc(page)).toBe(art);
    chooser = page.waitForEvent('filechooser');
    await pv(page).evaluate(el => el.shadowRoot!.querySelector<HTMLElement>('[data-slot="hero"]')!.focus());
    await page.keyboard.press(' ');
    await (await chooser).setFiles({ name: 'side.png', mimeType: 'image/png', buffer: Buffer.from(await png(page, 300, 500), 'base64') });
    await expect.poll(() => heroSrc(page)).toMatch(/^img:data:image\//);
    expect(off).toEqual([]);
  });
}
