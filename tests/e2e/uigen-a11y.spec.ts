import { expect, test } from '@playwright/test';
import { exportDoc } from '../../engines/sitegen/gen';
import { FAMILY_IDS } from '../../engines/sitegen/recipes';
import { DEFAULTS, generate, sampleFields } from '../../tools/uigen/tool';
import { TYPE_IDS } from '../../engines/sitegen/types';

// Group 8 (Sebin, 2026-12-13): every generated page meets WCAG AA text contrast and has no sideways overflow at
// 390, 720 and 1280 px. Measured in the browser on exported pages, with the colours the browser actually paints.
type Doc = { label: string; doc: string };
const docs: Doc[] = [];
for (const t of TYPE_IDS) for (const dark of [false, true]) {
  const g = generate({ ...DEFAULTS, ...sampleFields(t), dark });
  g.results.forEach((r, i) => docs.push({ label: `${t} ${dark ? 'dark' : 'light'} #${i + 1} ${r.fp.family}/${r.fp.macro}/${r.fp.scheme}`, doc: exportDoc(g.content, r.page) }));
}
// Every family, fixed, light and dark, and with a brand colour, so no family is left out of the sample.
for (const f of FAMILY_IDS) for (const dark of [false, true]) for (const colour of [null, '#e11d48', '#facc15'] as const) {
  const g = generate({ ...DEFAULTS, ...sampleFields('salon'), style: f, dark, colour });
  g.results.slice(0, 2).forEach((r, i) => docs.push({ label: `salon ${f} ${dark ? 'dark' : 'light'} ${colour ?? 'auto'} #${i + 1} ${r.fp.macro}/${r.fp.scheme}`, doc: exportDoc(g.content, r.page) }));
}

/** In the page: every text run against what is painted behind it; returns the ones under AA and how many were skipped. */
const contrastFaults = () => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const rgba = (c: string): [number, number, number, number] => {
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
  };
  const over = (top: number[], bot: number[]) => [0, 1, 2].map(k => top[k]! * top[3]! + bot[k]! * (1 - top[3]!)).concat(1);
  const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!); };
  const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const faults: string[] = []; let checked = 0, skipped = 0;
  for (const el of document.querySelectorAll<HTMLElement>('.pg *')) {
    if (el.closest('svg')) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
    if (!own) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const s = getComputedStyle(el); if (s.visibility === 'hidden' || +s.opacity === 0) continue;
    // What is behind: background colours up the tree until one is opaque. A picture or gradient behind is skipped.
    const layers: number[][] = []; let complex = false;
    for (let a: HTMLElement | null = el; a; a = a.parentElement) {
      const as = getComputedStyle(a);
      if (as.backgroundImage !== 'none') { complex = true; break; }
      const b = rgba(as.backgroundColor); if (b[3] > 0) layers.push(b);
      if (b[3] >= 1) break;
    }
    if (complex) { skipped++; continue; }
    let bg = [255, 255, 255, 1];
    for (const l of layers.reverse()) bg = over(l, bg);
    const fg = over(rgba(s.color), bg);
    const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const got = ratio(fg, bg); checked++;
    if (got < need - 0.005) faults.push(`${el.tagName.toLowerCase()}.${el.className} "${el.textContent!.trim().slice(0, 30)}" ${got.toFixed(2)} < ${need} (${s.color} on ${s.backgroundColor})`);
  }
  return { faults, checked, skipped };
};

test(`Generated pages: WCAG AA text contrast, light and dark, every type and family (${docs.length} pages)`, async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  const all: string[] = []; let checked = 0, skipped = 0;
  for (const d of docs) {
    await page.setContent(d.doc);
    const r = await page.evaluate(contrastFaults);
    all.push(...r.faults.map(f => `${d.label}: ${f}`)); checked += r.checked; skipped += r.skipped;
  }
  console.log(`contrast: ${docs.length} pages, ${checked} text runs checked, ${skipped} over a picture or gradient skipped`);
  expect(all).toEqual([]);
  expect(checked).toBeGreaterThan(docs.length * 10);
  expect(skipped).toBeLessThan(checked / 10);
});

for (const w of [390, 720, 1280]) {
  test(`Generated pages: nothing wider than the page at ${w} px (${docs.length} pages)`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: w, height: 900 });
    const bad: string[] = [];
    for (const d of docs) {
      await page.setContent(d.doc);
      const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o > 0) bad.push(`${d.label}: ${o}px`);
    }
    expect(bad).toEqual([]);
  });
}
