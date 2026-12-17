// Slide maker tool page (docs/slide-maker.md §11). On since 2026-12-17; before that behind its flag (lib/flags.ts), tested on a
// build made with NEXT_PUBLIC_LK_PREVIEW_FLAGS=slides.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';

// On since 2026-12-17 (Sebin): the flag in manifest/flags.json, or a preview build's flag.
const ON = JSON.parse(fs.readFileSync('manifest/flags.json', 'utf8')).slides === true || (process.env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').split(',').includes('slides');
test.skip(!ON, 'Slide maker is behind its flag; build with NEXT_PUBLIC_LK_PREVIEW_FLAGS=slides to test it');
const URL0 = '/design/slide-maker';
const axeSrc = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const axeBad = async (page: Page) => {
  await page.addScriptTag({ content: axeSrc });
  return page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } })
      .axe.run(document, { resultTypes: ['violations'] });
    return r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
  });
};
const offHost = (page: Page, base: string) => { const off: string[] = []; page.on('request', r => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && !['blob:', 'data:'].includes(u.protocol)) off.push(r.url()); }); return off; };
const ready = async (page: Page) => {
  await page.goto(URL0);
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await expect(page.locator('svg.slide-svg').first()).toBeVisible();
};

test.describe('axe', () => {
  test.use({ bypassCSP: true }); // for the axe injection only, as in gates-axe.spec.ts
  for (const mode of ['day', 'night'] as const) for (const w of [1280, 390]) {
  test(`axe: 0 serious or critical, ${mode} mode, ${w} px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    if (mode === 'night') await page.addInitScript(() => localStorage.setItem('mode', '"night"'));
    await ready(page);
    expect(await axeBad(page)).toEqual([]);
  });
  }
});

test('exports: PowerPoint, PDF and HTML; same bytes twice; nothing off this origin; on-use bytes within budget; in the HTML deck the browser text widths match the engine (1%), axe finds nothing serious and printing gives one page per slide', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const off = offHost(page, baseURL!);
  const got: { url: string; bytes: number }[] = [], reading: Promise<void>[] = [];
  let clicked = false;
  page.on('response', r => {
    const u = new URL(r.url());
    if (!clicked || u.origin !== new URL(baseURL!).origin || !/\.(m?js|woff)$/.test(u.pathname)) return;
    reading.push(r.body().catch(() => Buffer.alloc(0)).then(b => { got.push({ url: u.pathname, bytes: b.length }); }));
  });
  await ready(page);
  // A slide with Latin Extended letters and punctuation, so the width check below covers both font files.
  const box = page.getByRole('textbox', { name: /outline/i });
  await box.fill((await box.inputValue()) + '\n\n## Zażółć gęślą jaźń — Łódź café\n- The quick brown fox, 4,200 a year\n- Ŝtrange “quotes” and ‘marks’\n');
  await expect(page.locator('svg.slide-svg')).toHaveCount(9);
  await page.waitForLoadState('networkidle');
  clicked = true;
  const save = async (label: string) => {
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: label, exact: true }).click();
    const d = await dl;
    return { name: d.suggestedFilename(), bytes: fs.readFileSync((await d.path())!) };
  };
  const files: Record<string, Buffer[]> = {};
  for (const label of ['PowerPoint', 'PDF', 'HTML deck']) for (let i = 0; i < 2; i++) (files[label] ??= []).push((await save(label)).bytes);
  for (const [label, [a, b]] of Object.entries(files)) expect(a!.equals(b!), `${label} differs between two exports`).toBe(true);
  const z = unzipSync(new Uint8Array(files['PowerPoint']![0]!));
  expect(Object.keys(z)).toEqual(expect.arrayContaining(['northside-clinic.pptx', 'LICENSE.txt', 'NOTICE.txt']));
  expect(Buffer.from(files.PDF![0]!).subarray(0, 5).toString()).toBe('%PDF-');
  await page.waitForLoadState('networkidle');
  let n = -1; while (n !== reading.length) { n = reading.length; await Promise.all(reading); }
  const onUse = got.reduce((a, x) => a + x.bytes, 0);
  const budget = JSON.parse(fs.readFileSync('budgets/bytes.json', 'utf8')).onUse['/design/slide-maker'].exports;
  console.log(`Slide maker exports loaded ${onUse} B (JavaScript and fonts; budget ${budget.bytes} B)`);
  expect(onUse).toBeGreaterThan(0);
  expect(onUse).toBeLessThanOrEqual(budget.bytes);
  expect(off).toEqual([]);

  // The HTML deck, opened on its own: fonts are inside, and every line of text fits the width the engine gave it.
  const deck = await page.context().newPage();
  const deckOff = offHost(deck, 'http://localhost');
  await deck.setContent(files['HTML deck']![0]!.toString('utf8'));
  // Load every face the deck declares before measuring; fonts.ready alone can settle before SVG text asks for them.
  await deck.evaluate(async () => { await Promise.all([...document.fonts].map(f => f.load().catch(() => null))); await document.fonts.ready; });
  const over = await deck.evaluate(() => {
    const bad: string[] = [];
    const svgs = [...document.querySelectorAll('section svg')];
    for (const t of document.querySelectorAll<SVGTextElement>('text[data-w]')) {
      const w = Number(t.dataset.w), real = t.getComputedTextLength();
      if (real > w * 1.01 + 1) bad.push(`slide ${svgs.indexOf(t.ownerSVGElement!) + 1}: "${t.textContent}" ${real.toFixed(1)} > ${w}`);
    }
    return { bad, n: document.querySelectorAll('text[data-w]').length, fonts: [...document.fonts].filter(f => f.status === 'loaded').length };
  });
  expect(over.n).toBeGreaterThan(10);
  expect(over.fonts).toBeGreaterThan(0);
  expect(over.bad).toEqual([]);
  // The HTML deck itself: 0 serious or critical axe findings, and printing gives one page per slide.
  // axe runs in a separate context that bypasses the deck's own CSP, only for the injection; the deck above ran with it.
  const axeCtx = await page.context().browser()!.newContext({ bypassCSP: true });
  const axePage = await axeCtx.newPage();
  await axePage.setContent(files['HTML deck']![0]!.toString('utf8'));
  expect(await axeBad(axePage)).toEqual([]);
  await axeCtx.close();
  const printed = (await deck.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(printed.match(/\/Type\s*\/Page[^s]/g)?.length).toBe(9);
  expect(deckOff).toEqual([]);
});

test('text, boxes and tables move by drag or arrow keys, the HTML deck keeps the new place, and Put everything back undoes it', async ({ page }) => {
  await ready(page);
  const html = async () => { const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'HTML deck' }).click()]); return fs.readFileSync((await d.path())!, 'utf8'); };
  const before = await html();
  const box = page.locator('svg.slide-svg [data-move="box"]').first();
  await box.scrollIntoViewIfNeeded();
  const b0 = (await box.boundingBox())!;
  await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
  await page.mouse.down();
  await page.mouse.move(b0.x + b0.width / 2 + 40, b0.y + b0.height / 2 + 10, { steps: 5 });
  await page.mouse.up();
  const b1 = (await box.boundingBox())!;
  expect(b1.x - b0.x).toBeGreaterThan(20);
  const text = page.locator('svg.slide-svg [data-move="text"]').first();
  const t0 = Number(await text.getAttribute('x'));
  await text.focus();
  await page.keyboard.press('Shift+ArrowRight');
  expect(Number(await text.getAttribute('x'))).toBe(t0 + 40);
  await page.screenshot({ path: 'test-results/slides-moved.png', fullPage: false });
  expect(await html()).not.toBe(before);
  await page.getByRole('button', { name: 'Put everything back' }).click();
  expect(Number(await text.getAttribute('x'))).toBe(t0);
  expect(await html()).toBe(before);
});

test('a pasted plain report switches to Plain text, reads its headings into slides, and Edit as outline gives the Markdown', async ({ page }) => {
  await ready(page);
  const box = page.locator('#slo');
  await box.focus();
  await page.keyboard.press('ControlOrMeta+a');
  const report = 'FIELD NOTES\n\nSUMMARY\n\n    Rain is uneven. A timer wastes water.\n\n1.  SETUP\n\n    Farms:      12\n    Sensors:    3\n    Radio:      LoRa\n';
  await page.evaluate(t => { const dt = new DataTransfer(); dt.setData('text/plain', t); document.querySelector('#slo')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, report);
  await box.fill(report); // the synthetic paste event only switches the format; fill puts the text in
  await expect(page.locator('#slf')).toHaveValue('text');
  await expect(page.locator('svg.slide-svg')).toHaveCount(3);
  await page.getByRole('button', { name: 'Edit as outline' }).click();
  await expect(page.locator('#slf')).toHaveValue('markdown');
  await expect(box).toHaveValue(/^# Field notes\n[\s\S]*## Summary\nRain is uneven\.[\s\S]*## Setup\n- Farms: 12/);
});

test('plain text with no headings: the rules\' slides show at once, then blink (loaded only now) joins paragraphs on the same subject', async ({ page }) => {
  const models: string[] = [];
  page.on('request', r => { if (r.url().includes('/models/')) models.push(r.url()); });
  await ready(page);
  expect(models).toEqual([]); // nothing loads with the page
  await page.locator('#slf').selectOption('text');
  await page.locator('#slo').fill(['Garden notes', '',
    'Tomatoes need six hours of sun and deep watering twice a week. Stake tomatoes early so the stems do not snap.', '',
    'Cherry tomatoes ripen faster than beefsteak tomatoes. Pick tomatoes when they are fully red.', '',
    'Compost adds nutrients to the soil. Turn the compost pile every two weeks so it heats up.', '',
    'Kitchen scraps and dry leaves make good compost. Keep meat out of the compost bin.'].join('\n'));
  await expect(page.locator('svg.slide-svg')).toHaveCount(3, { timeout: 60_000 });
  expect(models.some(u => u.includes('blink-8M'))).toBe(true);
});
