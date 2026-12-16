#!/usr/bin/env node
// Synthetic layout set for OCR reading order (round 13 part C, Sebin 12-16). All synthetic, written for this project:
// no real ID documents, no third-party text, no photos of people (the "photo" on a card is a drawn pattern and the
// "QR code" is random squares). Four kinds of page, four of each, plus a small low-resolution copy of every page:
//   card   - ID-card-style sheet of four bordered panels (2 x 2) with a dashed cut line, mixed Hindi and English labels
//   twocol - two columns, a full-width heading and a full-width figure with its caption between two runs of columns
//   form   - boxed form (ruled cells, label and value), a dashed cut line and a tear-off slip
//   mixed  - Hindi and English paragraphs side by side and one after another
// Ground truth: the page's blocks in reading order (blocks.json per page), joined with blank lines for CER.
//   PLAYWRIGHT_BROWSERS_PATH=/tmp/pwb node scripts/ocr-eval/layout-render.mjs [outDir]   (default /tmp/ocr-layout)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { rng, sourcePages } from './pages.mjs';

const OUT = path.resolve(process.argv[2] || '/tmp/ocr-layout');
fs.mkdirSync(OUT, { recursive: true });
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const src = sourcePages();
const EN = src.filter(p => p.lang === 'eng' && p.type !== 'table').flatMap(p => p.blocks.map(b => b.text));
const HI = src.filter(p => p.lang === 'hin' && p.type !== 'table').flatMap(p => p.blocks.map(b => b.text));
const pick = (r, a) => a[Math.floor(r() * a.length)];
/** k different items (blocks on one page must differ, or reading order can't be told from the text). */
const picks = (r, a, k) => {
  const s = [...new Set(a)].sort(() => r() - 0.5), out = [], heads = new Set();
  for (const t of s) { const h = t.split(/\s+/).slice(0, 6).join(' '); if (!heads.has(h)) { heads.add(h); out.push(t); } if (out.length === k) break; }
  return out;
};
const int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const NAMES = [['Asha Verma', 'आशा वर्मा'], ['Rohan Mehta', 'रोहन मेहता'], ['Kavya Iyer', 'काव्या अय्यर'], ['Imran Sheikh', 'इमरान शेख'], ['Neha Kapoor', 'नेहा कपूर'], ['Arjun Rao', 'अर्जुन राव']];
const STREETS = ['14 Lotus Lane', '7 Banyan Road', '22 Lake View Street', '3 Temple Square', '51 Garden Colony', '9 River Bank Road'];
const CITIES = ['Pune 411001', 'Jaipur 302001', 'Kochi 682001', 'Lucknow 226001', 'Indore 452001', 'Mysuru 570001'];

const qr = r => { // random squares with three finder squares, as an SVG (not a real code)
  const n = 21, s = 4; let cells = '';
  const finder = (x, y) => `<rect x="${x * s}" y="${y * s}" width="${7 * s}" height="${7 * s}"/><rect x="${(x + 1) * s}" y="${(y + 1) * s}" width="${5 * s}" height="${5 * s}" fill="#fff"/><rect x="${(x + 2) * s}" y="${(y + 2) * s}" width="${3 * s}" height="${3 * s}"/>`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const inF = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12); if (!inF && r() < 0.5) cells += `<rect x="${x * s}" y="${y * s}" width="${s}" height="${s}"/>`; }
  return `<svg width="${n * s}" height="${n * s}" viewBox="0 0 ${n * s} ${n * s}">${cells}${finder(0, 0)}${finder(14, 0)}${finder(0, 14)}</svg>`;
};
const art = r => { // a drawn pattern where a card's photo would be: shapes, no person
  let s = `<rect width="72" height="88" fill="#bbb"/>`;
  for (let i = 0; i < 9; i++) s += `<circle cx="${int(r, 0, 72)}" cy="${int(r, 0, 88)}" r="${int(r, 6, 20)}" fill="rgb(${int(r, 40, 200)},${int(r, 40, 200)},${int(r, 40, 200)})"/>`;
  return `<svg width="72" height="88" viewBox="0 0 72 88">${s}</svg>`;
};

function card(r, n) {
  const [name, hname] = NAMES[n % NAMES.length], dob = `${String(int(r, 1, 28)).padStart(2, '0')}/${String(int(r, 1, 12)).padStart(2, '0')}/${int(r, 1960, 2004)}`;
  const no = `${int(r, 2000, 9999)} ${int(r, 1000, 9999)} ${int(r, 1000, 9999)}`, gender = pick(r, [['Female', 'महिला'], ['Male', 'पुरुष']]);
  const street = STREETS[n % STREETS.length], city = CITIES[n % CITIES.length];
  const help = `Help line ${int(r, 1800, 1899)} ${int(r, 100, 999)} ${int(r, 1000, 9999)}`;
  const panels = [
    { html: `<div class="hd">Sample identity card / नमूना पहचान पत्र</div><div class="row">${art(r)}<div><p>नाम / Name: ${hname} / ${name}</p><p>जन्म तिथि / DOB: ${dob}</p><p>${gender[1]} / ${gender[0]}</p></div></div><div class="no">${no}</div>`,
      gt: ['Sample identity card / नमूना पहचान पत्र', `नाम / Name: ${hname} / ${name}\nजन्म तिथि / DOB: ${dob}\n${gender[1]} / ${gender[0]}`, no] },
    { html: `<div class="hd">Address / पता</div><div class="row"><div><p>${street}</p><p>Near the post office</p><p>${city}</p></div>${qr(r)}</div>`,
      gt: ['Address / पता', `${street}\nNear the post office\n${city}`] },
  ];
  const [h3] = picks(r, HI, 1), [e4] = picks(r, EN, 1);
  panels.push({ html: `<p>${esc(h3)}</p>`, gt: [h3] }, { html: `<p>${esc(e4)}</p><p>${help}</p>`, gt: [e4, help] });
  const html = `<h1>Sample card print / नमूना प्रिंट</h1><div class="cards"><div class="panel">${panels[0].html}</div><div class="panel">${panels[1].html}</div></div><div class="cut"></div><div class="cards"><div class="panel">${panels[2].html}</div><div class="panel">${panels[3].html}</div></div>`;
  return { lang: 'mixed', html, blocks: ['Sample card print / नमूना प्रिंट', ...panels.flatMap(p => p.gt)] };
}

function twocol(r) {
  const ps = picks(r, EN, 8), a = ps.slice(0, 4), b = ps.slice(4), title = pick(r, ['Visitor guide', 'Members newsletter', 'Notice board', 'Weekly update']);
  const head = pick(r, ['Changes from next month', 'Opening hours and booking', 'What members asked us']);
  const cap = `Figure ${int(r, 1, 9)}: ${pick(r, ['ground floor plan with the main entrance', 'the new reading room seen from the stairs', 'parking at the back of the building'])}`;
  const col = ps => `<div class="cols">${ps.map(p => `<p>${esc(p)}</p>`).join('')}</div>`;
  const html = `<h1>${title}</h1>${col(a)}<h2>${head}</h2><div class="fig"></div><p class="cap">${cap}</p>${col(b)}`;
  return { lang: 'eng', html, blocks: [title, ...a, head, cap, ...b] };
}

function form(r, n) {
  const [name] = NAMES[n % NAMES.length];
  const fields = [['Full name', name], ['Member no', String(int(r, 10000, 99999))], ['Phone', `9${int(r, 100000000, 999999999)}`], ['Date', `${int(r, 1, 28)} ${pick(r, ['March', 'June', 'October'])} 2026`], ['Street', STREETS[(n + 2) % STREETS.length]], ['City', CITIES[(n + 1) % CITIES.length]], ['Plan', pick(r, ['Monthly', 'Yearly'])], ['Fee', `Rs ${int(r, 2, 9)}00`]];
  const rows = [];
  for (let i = 0; i < fields.length; i += 2) rows.push(fields.slice(i, i + 2));
  const title = pick(r, ['Library membership form', 'Gym joining form', 'Club registration form']);
  const [note] = picks(r, EN, 1), slip = `Receipt for ${name}: fee paid, member number ${fields[1][1]}`;
  const html = `<h1>${title}</h1><table class="form">${rows.map(rw => `<tr>${rw.map(([k, v]) => `<td class="k">${k}</td><td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table><p>${esc(note)}</p><div class="cut"></div><div class="slip"><p>${esc(slip)}</p><p>Keep this part.</p></div>`;
  return { lang: 'eng', html, blocks: [title, ...rows.map(rw => rw.map(([k, v]) => `${k} ${v}`).join(' ')), note, slip, 'Keep this part.'] };
}

function mixed(r) {
  const hs = picks(r, HI, 3), es = picks(r, EN, 3), h = hs.slice(0, 2), e = es.slice(0, 2), h2 = hs[2], e2 = es[2];
  const title = 'सूचना / Notice';
  const html = `<h1>${title}</h1><div class="two"><div>${h.map(p => `<p>${esc(p)}</p>`).join('')}</div><div>${e.map(p => `<p>${esc(p)}</p>`).join('')}</div></div><p>${esc(h2)}</p><p>${esc(e2)}</p>`;
  return { lang: 'mixed', html, blocks: [title, ...h, ...e, h2, e2] };
}

const CSS = `body{margin:0;background:#fff}
#page{width:794px;box-sizing:border-box;padding:56px 64px;font-family:"DejaVu Sans","FreeSans",sans-serif;font-size:15px;line-height:1.45;color:#111}
h1{font-size:22px;margin:0 0 18px} h2{font-size:18px;margin:18px 0 12px} p{margin:0 0 10px}
.cols{columns:2;column-gap:40px}
.fig{height:120px;background:linear-gradient(135deg,#999,#ddd);margin:4px 0 6px}
.cap{font-style:italic;font-size:13px;margin-bottom:16px}
.cards{display:grid;grid-template-columns:1fr 1fr;gap:28px}
.panel{border:2px solid #222;border-radius:8px;padding:14px;min-height:190px}
.panel .hd{font-weight:bold;margin-bottom:10px}
.row{display:flex;gap:16px;align-items:flex-start;justify-content:space-between}
.no{margin-top:12px;font-size:18px;letter-spacing:1px}
.cut{border-top:2px dashed #222;margin:26px 0}
table.form{border-collapse:collapse;width:100%;margin-bottom:16px} table.form td{border:1.5px solid #222;padding:8px 10px} td.k{font-weight:bold;width:18%}
.slip{border:1.5px solid #222;padding:12px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-bottom:6px}`;

async function degrade({ png, seed, small }) {
  let a = seed >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const img = await createImageBitmap(await (await fetch(png)).blob());
  const k = small ? 0.3 : 1, W = Math.round(img.width * k), H = Math.round(img.height * k);
  const s = document.createElement('canvas'); s.width = W; s.height = H;
  const x = s.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.translate(W / 2, H / 2); x.rotate((r() - 0.5) * 0.8 * Math.PI / 180); x.translate(-W / 2, -H / 2);
  x.filter = `grayscale(1)${small ? ' blur(0.4px)' : ''}`; x.drawImage(img, 0, 0, W, H); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
  const d = x.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) { const n = (r() - 0.5) * 12; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0);
  return s.toDataURL('image/jpeg', small ? 0.6 : 0.85);
}

const r = rng(2026_12_16);
const pages = [];
for (let i = 0; i < 4; i++) { pages.push({ id: `card-${i + 1}`, type: 'card', ...card(r, i) }); pages.push({ id: `twocol-${i + 1}`, type: 'twocol', ...twocol(r) }); pages.push({ id: `form-${i + 1}`, type: 'form', ...form(r, i) }); pages.push({ id: `mixed-${i + 1}`, type: 'mixed', ...mixed(r) }); }
const browser = await chromium.launch({ executablePath: fs.existsSync('/tmp/chromium') ? '/tmp/chromium' : undefined, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
const manifest = [];
for (const [i, p] of pages.entries()) {
  await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="page">${p.html}</div></body></html>`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const png = `data:image/png;base64,${(await page.locator('#page').screenshot({ type: 'png' })).toString('base64')}`;
  fs.writeFileSync(path.join(OUT, `${p.id}.gt.txt`), p.blocks.join('\n\n') + '\n');
  fs.writeFileSync(path.join(OUT, `${p.id}.blocks.json`), JSON.stringify(p.blocks, null, 1));
  for (const small of [false, true]) {
    const url = await page.evaluate(degrade, { png, seed: 9000 + i * 31 + (small ? 7 : 0), small });
    const file = `${p.id}${small ? '.small' : ''}.jpg`;
    fs.writeFileSync(path.join(OUT, file), Buffer.from(url.split(',')[1], 'base64'));
    manifest.push({ id: `${p.id}${small ? '-small' : ''}`, page: p.id, type: p.type, lang: p.lang, small, image: file, gt: `${p.id}.gt.txt`, blocks: `${p.id}.blocks.json` });
  }
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ pages: manifest }, null, 1));
await browser.close();
console.log(`ocr-layout: ${pages.length} pages, ${manifest.length} images in ${OUT}`);
