#!/usr/bin/env node
// Renders the OCR evaluation set (pages.mjs) to images with the local Chromium: for each of the 50 source pages a
// clean scan (about 190 dpi, greyscale, a slight tilt, light noise, JPEG) and a simulated phone photo (smaller, tilted
// 2-5 degrees, sheared, blurred, uneven light, noise, stronger JPEG), plus the ground truth and the questions.
//   PLAYWRIGHT_BROWSERS_PATH=/tmp/pwb node scripts/ocr-eval/render.mjs [outDir]     (default /tmp/ocr-eval)
// Fonts: DejaVu Serif/Sans for English and Arabic, FreeSans for Hindi (system fonts, used only to draw test images).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { questions, rng, sourcePages } from './pages.mjs';

const OUT = path.resolve(process.argv[2] || '/tmp/ocr-eval');
fs.mkdirSync(OUT, { recursive: true });
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const FONT = { eng: i => (i % 2 ? '"DejaVu Serif"' : '"DejaVu Sans"'), ara: () => '"DejaVu Sans"', hin: () => '"FreeSans"' };

function html(p, i) {
  const size = p.type === 'small' ? 9.5 : 15;
  const body = p.blocks.map(b => b.kind === 'p' ? `<p>${esc(b.text)}</p>`
    : `<table><thead><tr>${b.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('');
  return `<!doctype html><html lang="${p.lang === 'eng' ? 'en' : p.lang === 'ara' ? 'ar' : 'hi'}" dir="${p.lang === 'ara' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
    body{margin:0;background:#fff}
    #page{width:794px;box-sizing:border-box;padding:64px 72px;font-family:${FONT[p.lang](i)},sans-serif;font-size:${size}px;line-height:1.45;color:#111}
    h1{font-size:${p.type === 'small' ? 16 : 24}px;margin:0 0 18px}
    p{margin:0 0 ${p.type === 'small' ? 7 : 12}px}
    .cols{columns:2;column-gap:36px}
    table{border-collapse:collapse;margin:12px 0 16px;width:100%}
    th,td{border:1px solid #444;padding:6px 10px;text-align:start}
  </style></head><body><div id="page"><h1>${esc(p.title)}</h1><div class="${p.type === 'multi' ? 'cols' : ''}">${body}</div></div></body></html>`;
}

/** Runs in the page: turns the rendered PNG into the scan and the photo JPEGs. */
async function degrade({ png, seed }) {
  let a = seed >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const img = await createImageBitmap(await (await fetch(png)).blob());
  const noise = (x, w, h, amt) => { const d = x.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (r() - 0.5) * 2 * amt; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0); };
  const toUrl = (c, q) => c.toDataURL('image/jpeg', q);
  // Scan: same size, greyscale, tilt up to 0.6 degrees, light noise.
  const s = document.createElement('canvas'); s.width = img.width; s.height = img.height;
  let x = s.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, s.width, s.height);
  x.translate(s.width / 2, s.height / 2); x.rotate((r() - 0.5) * 1.2 * Math.PI / 180); x.translate(-s.width / 2, -s.height / 2);
  x.filter = 'grayscale(1) contrast(1.05)'; x.drawImage(img, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
  noise(x, s.width, s.height, 8);
  const scan = toUrl(s, 0.85);
  // Photo: page at about 1100 px wide on a desk, tilted 2-5 degrees, sheared, blurred, lit from one side, noisy.
  const W = 1200, k = 1080 / img.width, H = Math.round(img.height * k + 160);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  x = c.getContext('2d');
  x.fillStyle = `rgb(${120 + r() * 40},${100 + r() * 30},${80 + r() * 20})`; x.fillRect(0, 0, W, H);
  x.translate(W / 2, H / 2); x.rotate((r() < 0.5 ? -1 : 1) * (2 + r() * 3) * Math.PI / 180); x.transform(1, 0, (r() - 0.5) * 0.08, 1, 0, 0);
  x.filter = `blur(${(0.6 + r() * 0.8).toFixed(2)}px)`;
  x.drawImage(img, -img.width * k / 2, -img.height * k / 2, img.width * k, img.height * k);
  x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
  const g = x.createLinearGradient(r() * W, 0, r() * W, H);
  g.addColorStop(0, 'rgba(255,255,240,0.10)'); g.addColorStop(1, `rgba(0,0,20,${(0.25 + r() * 0.2).toFixed(2)})`);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  noise(x, W, H, 14);
  return { scan, photo: toUrl(c, 0.7) };
}

const browser = await chromium.launch({ executablePath: fs.existsSync('/tmp/chromium') ? '/tmp/chromium' : undefined, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
const pages = sourcePages();
const manifest = [];
for (const [i, p] of pages.entries()) {
  await page.setContent(html(p, i), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const png = await page.locator('#page').screenshot({ type: 'png' });
  const { scan, photo } = await page.evaluate(degrade, { png: `data:image/png;base64,${png.toString('base64')}`, seed: rng(i + 7)() * 2 ** 31 });
  for (const [kind, url] of [['scan', scan], ['photo', photo]]) fs.writeFileSync(path.join(OUT, `${p.id}.${kind}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  fs.writeFileSync(path.join(OUT, `${p.id}.gt.txt`), p.gt + '\n');
  manifest.push({ id: p.id, lang: p.lang, type: p.type, words: p.gt.split(/\s+/).filter(Boolean).length, scan: `${p.id}.scan.jpg`, photo: `${p.id}.photo.jpg`, gt: `${p.id}.gt.txt` });
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ pages: manifest, questions: questions(pages) }, null, 1));
await browser.close();
console.log(`ocr-eval: ${manifest.length} source pages, ${manifest.length * 2} images in ${OUT}`);
