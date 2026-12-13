// Screenshots the dumped pages at 1280 and 390 and lays them out as contact sheets with each fingerprint under its
// page. Usage: PLAYWRIGHT_BROWSERS_PATH=… node scripts/sheet/shoot.mjs [/tmp/sheet]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const OUT = process.argv[2] || '/tmp/sheet';
const man = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
const browser = await chromium.launch();
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
for (const [name, pages] of Object.entries(man)) for (const w of [1280, 390]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  const shots = [];
  for (const [i, pg] of pages.entries()) {
    await p.goto('file://' + pg.file); await p.evaluate(() => document.fonts.ready);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const png = join(OUT, name, `${String(i + 1).padStart(2, '0')}-${w}.png`);
    await p.screenshot({ path: png, fullPage: true });
    shots.push({ png, fp: pg.fp, over, n: i + 1 });
  }
  await ctx.close();
  // The sheet: 4 across at 1280, 6 across at 390, each page cut at a fixed height so the sheet stays readable.
  const cols = w === 1280 ? 4 : 6, cell = w === 1280 ? 470 : 300, cut = w === 1280 ? 1500 : 2300;
  const html = `<!doctype html><meta charset=utf-8><style>body{margin:0;padding:24px;font:13px/1.4 system-ui;background:#eee;color:#111}h1{font-size:18px;margin:0 0 16px}
.g{display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:18px}.c{background:#fff;padding:8px;border-radius:8px}.f{height:${Math.round(cut * (cell - 16) / w)}px;overflow:hidden;border:1px solid #ccc}
.f img{width:100%;display:block}.t{margin-top:6px}.t b{display:block}.bad{color:#b00}</style>
<h1>${esc(name)} brief · ${w} px · 12 options (1–6 first set, 7–12 More options) · each cut at ${cut} px</h1><div class=g>${shots.map(s => `<div class=c><div class=f><img src="file://${s.png}"></div><div class=t><b>Option ${s.n}${s.over > 0 ? ` <span class=bad>overflow ${s.over}px</span>` : ''}</b>${esc(s.fp)}</div></div>`).join('')}</div>`;
  const sheet = join(OUT, `${name}-${w}.html`);
  writeFileSync(sheet, html);
  const sp = await (await browser.newContext({ viewport: { width: cols * cell + (cols - 1) * 18 + 48, height: 800 } })).newPage();
  await sp.goto('file://' + sheet); await sp.waitForLoadState('load');
  await sp.screenshot({ path: join(OUT, `${name}-${w}.png`), fullPage: true });
  console.log(name, w, shots.map(s => s.over).join(','));
}
await browser.close();
