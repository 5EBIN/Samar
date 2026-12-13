#!/usr/bin/env node
// Fixtures for the real-world test pass (Sebin, 2026-12-13). Three groups, all listed in
// tests/fixtures/real-world/SOURCES.md with source, licence, author and sha256:
//   web/    openly licensed files fetched once from the web (`--check` verifies them against the pinned sha256;
//           `--fetch` downloads them again, only from the URLs below)
//   made/   files made here, deterministically, and dedicated to the public domain (CC0)
//   large/  files near the size limits, made on demand by the tests (git-ignored; same bytes every time)
// Usage: node scripts/real-world-fixtures.mjs --check | --fetch | --make [--chromium /path] | --large
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIR = path.join(ROOT, 'tests/fixtures/real-world');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

const SK = 'https://raw.githubusercontent.com/scikit-image/scikit-image/v0.19.3/skimage/data/';
const DS = 'https://raw.githubusercontent.com/datasets/';
/** Web fixtures: [file, url, sha256, licence, author or source]. airport-codes-20k.csv is the first 20,000 rows. */
export const WEB = [
  ['coffee.png', SK + 'coffee.png', 'cc02f8ca188b167c775a7101b5d767d1e71792cf762c33d6fa15a4599b5a8de7', 'CC0-1.0', 'Rachel Michetti (via scikit-image)'],
  ['chelsea.png', SK + 'chelsea.png', '596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb', 'CC0-1.0', 'Stefan van der Walt (via scikit-image)'],
  ['hubble_deep_field.jpg', SK + 'hubble_deep_field.jpg', '3a19c5dd8a927a9334bb1229a6d63711b1c0c767fb27e2286e7c84a3e2c2f5f4', 'Public domain (NASA)', 'NASA (via scikit-image)'],
  ['rocket.jpg', SK + 'rocket.jpg', 'c2dd0de7c538df8d111e479619b129464d0269d0ae5fd18ca91d33a7fdfea95c', 'Public domain (SpaceX)', 'SpaceX (via scikit-image)'],
  ['text.png', SK + 'text.png', 'bd84aa3a6e3c9887850d45d606c96b2e59433fbef50338570b63c319e668e6d1', 'Public domain', 'Wikipedia File:Corner.png (via scikit-image)'],
  ['golden.epw', 'https://raw.githubusercontent.com/NREL/EnergyPlus/develop/weather/USA_CO_Golden-NREL.724666_TMY3.epw', '65041e11615dac66cfac8b2e3f83ea0297f42f20fc90ef3723a8241153a62e0b', 'BSD-3-Clause-style (EnergyPlus licence); NREL TMY3 data', 'NREL / EnergyPlus'],
  ['ara-langdata.txt', 'https://raw.githubusercontent.com/tesseract-ocr/langdata/main/ara/ara.training_text', 'ceb0f8b3f6622436fe32c8b9a832b3bf35fbc006eac00e515d32335d7a95d92a', 'Apache-2.0', 'Google / tesseract-ocr langdata'],
  ['hin-langdata.txt', 'https://raw.githubusercontent.com/tesseract-ocr/langdata/main/hin/hin.training_text', '5d234e527461901b4781767413ab165d158f71acde85fc4da21e8024ce7c0be0', 'Apache-2.0', 'Google / tesseract-ocr langdata'],
  ['airport-codes-20k.csv', DS + 'airport-codes/main/data/airport-codes.csv', null, 'ODC-PDDL-1.0', 'OurAirports (via datasets/airport-codes)'],
  ['type-counts.csv', DS + 'airport-codes/main/data/type-counts.csv', 'ce170aa692e52574f884072866074185a6bc4bb10505e15e7e91398d5735217a', 'ODC-PDDL-1.0', 'OurAirports (via datasets/airport-codes)'],
  ['co2-mm-mlo.csv', DS + 'co2-ppm/main/data/co2-mm-mlo.csv', 'b70f81f663e593734d098dd6b50b03b5e1797262dd0758f409c35629d4a9b68d', 'US public domain (NOAA)', 'NOAA GML (via datasets/co2-ppm)'],
];
/** The whole airport-codes file, of which airport-codes-20k.csv keeps the header and the first 20,000 rows. */
export const AIRPORTS_FULL_SHA = '9c75eb3cc8d15412880aaef7ac73e66f7e5a9957b985a9aaa6bc507dcb27fcd2';

// A small seeded PRNG, so every made file is the same each time.
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5 >>> 0) / 4294967296); }

async function fetchWeb() {
  fs.mkdirSync(path.join(DIR, 'web'), { recursive: true });
  for (const [f, url, want] of WEB) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    let b = Buffer.from(await r.arrayBuffer());
    if (f === 'airport-codes-20k.csv') {
      if (sha(b) !== AIRPORTS_FULL_SHA) throw new Error(`${f}: the source changed`);
      const lines = b.toString('utf8').split('\n');
      b = Buffer.from(lines.slice(0, 20001).join('\n') + '\n');
    } else if (sha(b) !== want) throw new Error(`${f}: sha256 differs from the pinned value`);
    fs.writeFileSync(path.join(DIR, 'web', f), b);
  }
}

function check() {
  let bad = 0;
  for (const [f, , want] of WEB) {
    const p = path.join(DIR, 'web', f);
    if (!fs.existsSync(p)) { console.error('missing', f); bad++; continue; }
    if (want && sha(fs.readFileSync(p)) !== want) { console.error('sha256 differs', f); bad++; }
  }
  if (bad) process.exit(1);
  console.log(`web fixtures: ${WEB.length} files match`);
}

// ---- made here ----

const HANDBOOK = [
  'Travel and expenses policy',
  'This handbook explains how staff book travel, claim expenses and get reimbursed. It applies to every team.',
  'Book flights at least fourteen days ahead where you can. Economy class is the default for flights under six hours.',
  'Hotels are booked through the travel desk. The nightly cap is 900 dirhams in Dubai and 650 dirhams elsewhere in the UAE.',
  'Meals on travel days are covered up to 200 dirhams a day. Keep every receipt; a photo of the receipt is enough.',
  'Submit claims within 30 days of the trip. Late claims need a manager’s approval and a short reason.',
  'Reimbursements are paid with the next monthly payroll once finance approves the claim.',
  'Project Falcon budget questions go to the finance lead, Dana Fischer, at dana.fischer@example.com.',
  'Mileage is paid at 0.70 dirhams per kilometre for a private car used on company business.',
  'Corporate cards may not be used for personal spending. Report a lost card the same day.',
  'Training courses and conferences need approval before you book them, even when they are free.',
  'For anything this handbook does not cover, ask the travel desk before you spend.',
];

/** A multi-page text PDF made with pdf-lib, with a phrase to redact on page 3. */
async function textPdf(pages = 12) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle('Travel and expenses handbook'); doc.setAuthor('Localkit test fixture'); doc.setCreationDate(new Date('2026-01-01T00:00:00Z')); doc.setModificationDate(new Date('2026-01-01T00:00:00Z'));
  doc.setProducer('Localkit fixtures'); doc.setCreator('Localkit fixtures');
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Section ${p + 1}. ${HANDBOOK[0]}`, { x: 56, y: 780, size: 16, font: bold });
    let y = 740;
    for (let i = 1; i < HANDBOOK.length; i++) {
      const line = HANDBOOK[(i + p) % (HANDBOOK.length - 1) + 1];
      for (const part of wrap(line, 88)) { page.drawText(part, { x: 56, y, size: 11, font }); y -= 16; }
      y -= 8;
    }
    if (p === 2) page.drawText('Confidential: Project Falcon budget is 4.2 million dirhams for 2027.', { x: 56, y: y - 10, size: 11, font: bold });
    page.drawText(`Page ${p + 1} of ${pages}`, { x: 270, y: 30, size: 9, font });
  }
  return doc.save({ useObjectStreams: false });
}
const wrap = (s, n) => { const out = []; let cur = ''; for (const w of s.split(' ')) { if ((cur + ' ' + w).trim().length > n) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); } if (cur) out.push(cur); return out; };

/** A fillable form PDF (AcroForm) with two pages. */
async function formPdf() {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z')); doc.setModificationDate(new Date('2026-01-01T00:00:00Z'));
  doc.setProducer('Localkit fixtures'); doc.setCreator('Localkit fixtures');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  for (let p = 0; p < 2; p++) {
    const page = doc.addPage([595, 842]);
    page.drawText(p ? 'Expense claim form, page 2: declaration' : 'Expense claim form', { x: 56, y: 780, size: 16, font });
    const fields = p ? ['Approver name', 'Approval date'] : ['Employee name', 'Department', 'Trip purpose', 'Total amount (AED)'];
    fields.forEach((label, i) => {
      page.drawText(label, { x: 56, y: 720 - i * 60, size: 11, font });
      const tf = form.createTextField(`p${p + 1}.${label.replace(/\W+/g, '_')}`);
      tf.addToPage(page, { x: 220, y: 710 - i * 60, width: 300, height: 22 });
    });
    if (!p) { const cb = form.createCheckBox('p1.receipts_attached'); page.drawText('Receipts attached', { x: 56, y: 470, size: 11, font }); cb.addToPage(page, { x: 220, y: 466, width: 16, height: 16 }); }
  }
  return doc.save({ useObjectStreams: false });
}

/** Images (PNG or JPEG bytes) to a PDF, one image per page, at the image's size in points. */
async function imagesPdf(images) {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setCreationDate(new Date('2026-01-01T00:00:00Z')); doc.setModificationDate(new Date('2026-01-01T00:00:00Z'));
  doc.setProducer('Localkit fixtures'); doc.setCreator('Localkit fixtures');
  for (const b of images) {
    const img = b[0] === 0x89 ? await doc.embedPng(b) : await doc.embedJpg(b);
    const w = 595, h = Math.round(595 * img.height / img.width);
    doc.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  return doc.save({ useObjectStreams: false });
}

/** "Scans": text pages rendered by Chromium, then turned slightly, greyed and given noise with sharp. */
async function scans(chromium) {
  const { chromium: pw } = await import('@playwright/test');
  const sharp = (await import('sharp')).default;
  const browser = await pw.launch({ executablePath: chromium, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1240, height: 1754 } });
  const shot = async (html) => { await page.setContent(html); return page.screenshot({ fullPage: false }); };
  const css = 'body{margin:90px;font:28px/1.6 "FreeSerif",serif;color:#111;background:#fff}h1{font-size:40px}';
  const en = [
    `<style>${css}</style><h1>Invoice 2031</h1><p>Billed to: Harbour Supplies Trading LLC</p><p>Date: 3 March 2026</p><p>Contact: accounts@harbour.example, phone +971 4 555 0199</p><p>Item: Office chairs, quantity 12, total 5,400 dirhams.</p><p>Item: Standing desks, quantity 4, total 7,200 dirhams.</p><p>Payment is due within thirty days of the invoice date.</p>`,
    `<style>${css}</style><h1>Delivery note</h1><p>The delivery reached the warehouse on 5 March 2026 in good condition.</p><p>Received by Omar Haddad, card number on file 4111 1111 1111 1111.</p><p>Please keep this note with the invoice for your records.</p>`,
  ];
  const ar = [
    `<style>${css}body{direction:rtl}</style><h1>فاتورة رقم ٢٠٣١</h1><p>شكرا لتعاملكم معنا</p><p>تم تسليم الطلب إلى المستودع في الخامس من مارس</p><p>يرجى الدفع خلال ثلاثين يوما من تاريخ الفاتورة</p>`,
  ];
  const out = {};
  for (const [name, pages, seed] of [['scanned-en', en, 11], ['scanned-ar', ar, 12]]) {
    const r = rng(seed), imgs = [];
    for (const html of pages) {
      const png = await shot(html);
      const angle = (r() - 0.5) * 3;
      const { data, info } = await sharp(png).greyscale().rotate(angle, { background: '#fff' }).raw().toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, data[i] - 18 + Math.floor(r() * 36)));
      imgs.push(await sharp(data, { raw: info }).jpeg({ quality: 70 }).toBuffer());
    }
    out[name] = await imagesPdf(imgs);
  }
  // A screenshot with text (a settings page), for OCR and the image tools.
  await page.setViewportSize({ width: 1280, height: 800 });
  const ss = await shot(`<style>body{margin:40px;font:18px/1.5 "FreeSans",sans-serif;background:#f6f7f9}div{background:#fff;border:1px solid #ddd;border-radius:8px;padding:20px;margin:0 0 16px}</style><h2>Account settings</h2><div>Display name: Priya Nair</div><div>Email: priya.nair@example.com</div><div>Plan: Team, renews on 1 April 2026</div><div>API key: sk-test-4f9a2c1b8e7d6a5f</div>`);
  out['screenshot-settings'] = ss;
  await browser.close();
  return out;
}

/** A JPEG with camera and GPS EXIF (Dubai Marina), for the EXIF tool. The EXIF block is written by hand here (a
 * big-endian TIFF with IFD0, the Exif IFD and the GPS IFD), so it doesn't depend on the code under test. */
export const GPS = { lat: [25, 4, 48], lon: [55, 8, 24] };
function exifBlock(desc) {
  const enc = new TextEncoder();
  // entries: [tag, type, count, value(Uint8Array for out-of-line or number for inline SHORT/LONG)]
  const ascii = t => enc.encode(t + '\0');
  const rat = parts => { const b = new Uint8Array(parts.length * 8); const v = new DataView(b.buffer); parts.forEach(([n, d], i) => { v.setUint32(i * 8, n); v.setUint32(i * 8 + 4, d); }); return b; };
  const ifd0 = [[0x010e, 2, ascii(desc)], [0x010f, 2, ascii('Localkit')], [0x0110, 2, ascii('Fixture Camera 1')], [0x0131, 2, ascii('Localkit fixtures')], [0x0132, 2, ascii('2026:03:03 10:15:00')], [0x013b, 2, ascii('Localkit test')], [0x8769, 4, 0], [0x8825, 4, 0]];
  const exif = [[0x9003, 2, ascii('2026:03:03 10:15:00')]];
  const gps = [[0x0000, 1, new Uint8Array([2, 3, 0, 0])], [0x0001, 2, ascii('N')], [0x0002, 5, rat(GPS.lat.map(x => [x, 1]))], [0x0003, 2, ascii('E')], [0x0004, 5, rat(GPS.lon.map(x => [x, 1]))]];
  const size = e => (e[2] instanceof Uint8Array ? e[2].length : 4);
  const dirLen = list => 2 + list.length * 12 + 4;
  const extra = list => list.reduce((n, e) => n + (size(e) > 4 ? size(e) + (size(e) & 1) : 0), 0);
  const o0 = 8, oE = o0 + dirLen(ifd0) + extra(ifd0), oG = oE + dirLen(exif) + extra(exif);
  ifd0[6][2] = oE; ifd0[7][2] = oG;
  const total = oG + dirLen(gps) + extra(gps);
  const b = new Uint8Array(total), v = new DataView(b.buffer);
  b.set([0x4d, 0x4d, 0, 42, 0, 0, 0, 8]);
  const write = (list, at) => {
    v.setUint16(at, list.length); let data = at + dirLen(list);
    list.forEach(([tag, type, val], i) => {
      const p = at + 2 + i * 12, count = val instanceof Uint8Array ? (type === 5 ? val.length / 8 : val.length) : 1;
      v.setUint16(p, tag); v.setUint16(p + 2, type); v.setUint32(p + 4, count);
      if (!(val instanceof Uint8Array)) v.setUint32(p + 8, val);
      else if (val.length <= 4) b.set(val, p + 8);
      else { v.setUint32(p + 8, data); b.set(val, data); data += val.length + (val.length & 1); }
    });
    v.setUint32(at + 2 + list.length * 12, 0);
  };
  write(ifd0, o0); write(exif, oE); write(gps, oG);
  const head = enc.encode('Exif\0\0');
  const seg = new Uint8Array(4 + head.length + b.length);
  seg.set([0xff, 0xe1, (seg.length - 2) >> 8, (seg.length - 2) & 255]); seg.set(head, 4); seg.set(b, 4 + head.length);
  return seg;
}
async function exifPhoto(name, src, quality = 92) {
  const sharp = (await import('sharp')).default;
  const jpg = await sharp(src).jpeg({ quality }).toBuffer();
  return Buffer.concat([jpg.subarray(0, 2), exifBlock(name), jpg.subarray(2)]);
}

// Minimal OOXML writers (zip by fflate), so the docx and xlsx don't come from the code under test.
async function zip(files) {
  const { zipSync, strToU8 } = await import('fflate');
  const o = {};
  for (const [k, v] of Object.entries(files)) o[k] = [typeof v === 'string' ? strToU8(v) : v, { mtime: new Date('2026-01-01T00:00:00Z') }];
  return Buffer.from(zipSync(o, { level: 6 }));
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const RESUME = [
  ['h', 'Alex Morgan'],
  ['p', 'Dubai, UAE · alex.morgan@example.com · +971 50 000 0000'],
  ['h', 'Summary'],
  ['p', 'Product engineer with six years of experience building web applications in TypeScript and React, with a focus on data tools and accessibility.'],
  ['h', 'Experience'],
  ['p', 'Senior Product Engineer, Harbour Analytics (2022 to now)'],
  ['b', 'Built a CSV import pipeline in TypeScript that handles files of 2 million rows in the browser.'],
  ['b', 'Worked closely with designers and the product manager on every release.'],
  ['b', 'Was responsible for the accessibility audit of the dashboard.'],
  ['p', 'Frontend Engineer, Souk Cloud (2019 to 2022)'],
  ['b', 'Moved the checkout from jQuery to React, cutting page weight by 40%.'],
  ['b', 'Helped with testing.'],
  ['h', 'Skills'],
  ['p', 'TypeScript, React, Next.js, Node.js, SQL, Playwright, Vitest, WCAG 2.2'],
  ['h', 'Education'],
  ['p', 'BSc Computer Science, 2019'],
];
export const JOB = `Senior Frontend Engineer

We are hiring a senior frontend engineer to build data tools in the browser.

Requirements:
- 5+ years of experience with TypeScript and React
- Experience with Next.js and server rendering
- Strong testing habits with Playwright or Cypress
- Communicate clearly with designers and product stakeholders
- Accessibility (WCAG) experience
- Nice to have: GraphQL and Kubernetes
`;

async function resumeDocx() {
  const para = ([k, t]) => k === 'h' ? `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${esc(t)}</w:t></w:r></w:p>`
    : k === 'b' ? `<w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`
      : `<w:p><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
  return zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${RESUME.map(para).join('')}</w:body></w:document>`,
  });
}
async function resumePdf() {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle('Alex Morgan resume'); doc.setCreationDate(new Date('2026-01-01T00:00:00Z')); doc.setModificationDate(new Date('2026-01-01T00:00:00Z'));
  doc.setProducer('Localkit fixtures'); doc.setCreator('Localkit fixtures');
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595, 842]);
  let y = 790;
  for (const [k, t] of RESUME) {
    for (const part of wrap(k === 'b' ? '- ' + t : t, 92)) { page.drawText(part, { x: 50, y, size: k === 'h' ? 14 : 10.5, font: k === 'h' ? bold : font }); y -= k === 'h' ? 20 : 15; }
    if (k === 'h') y -= 2;
  }
  return doc.save({ useObjectStreams: false });
}

/** airports.xlsx: the UAE, India and Oman rows of airport-codes-20k.csv plus a second sheet, written by hand. */
export function airportRows() {
  const text = fs.readFileSync(path.join(DIR, 'web/airport-codes-20k.csv'), 'utf8');
  const { rows } = parseCsvSimple(text);
  return rows;
}
function parseCsvSimple(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return { rows };
}
const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
async function xlsx(sheets) {
  const strings = [], idx = new Map();
  const si = s => { if (!idx.has(s)) { idx.set(s, strings.length); strings.push(s); } return idx.get(s); };
  const sheetXml = rows => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = colName(ci) + (ri + 1);
    return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : v === '' ? '' : `<c r="${ref}" t="s"><v>${si(v)}</v></c>`;
  }).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const files = {};
  sheets.forEach(([, rows], i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(rows); });
  files['[Content_Types].xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`;
  files['_rels/.rels'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  files['xl/workbook.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(([n], i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  files['xl/sharedStrings.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
  return zip(files);
}
/** The airports kept for the XLSX chain: these countries, in file order. */
export const XLSX_COUNTRIES = ['AE', 'IN', 'OM'];
export const AIRPORT_COLS = ['ident', 'type', 'name', 'elevation_ft', 'iso_country', 'iso_region', 'municipality', 'iata_code'];

/** A survey export: 0–10 recommend score, 1–5 satisfaction, 1–7 effort, a region and a comment. */
export function surveyCsv() {
  const r = rng(2026);
  const good = ['Fast delivery and friendly staff.', 'The app is easy to use.', 'Support solved my problem in minutes.', 'Great value for the price.', 'Checkout was quick.'];
  const bad = ['Delivery was late twice this month.', 'The app keeps logging me out.', 'Support took three days to answer.', 'Too expensive for what you get.', 'Refund took weeks.'];
  const mid = ['It was fine.', 'Average experience overall.', 'Nothing special.'];
  const other = ['التوصيل كان سريعا والخدمة ممتازة', 'التطبيق بطيء جدا', 'डिलीवरी समय पर हुई, धन्यवाद', 'ऐप बार बार बंद हो जाता है'];
  const regions = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Mumbai'];
  const rows = [['response_id', 'submitted', 'region', 'recommend_0_10', 'satisfaction_1_5', 'effort_1_7', 'comment']];
  for (let i = 1; i <= 240; i++) {
    const nps = Math.min(10, Math.max(0, Math.round(7 + (r() - 0.45) * 8)));
    const csat = Math.min(5, Math.max(1, Math.round(nps / 2.2 + r())));
    const ces = Math.min(7, Math.max(1, Math.round(8 - nps / 1.6 + r())));
    const pool = i % 17 === 0 ? other : nps >= 9 ? good : nps <= 6 ? bad : mid;
    const comment = i % 11 === 0 ? '' : pool[Math.floor(r() * pool.length)];
    rows.push([`R${String(i).padStart(4, '0')}`, `2026-03-${String(1 + (i % 28)).padStart(2, '0')}`, regions[i % 4], String(nps), String(csat), String(ces), comment]);
  }
  return rows.map(x => x.map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n') + '\n';
}

async function make(chromium) {
  const M = path.join(DIR, 'made');
  fs.mkdirSync(M, { recursive: true });
  const w = (f, b) => fs.writeFileSync(path.join(M, f), b);
  w('handbook-12-pages.pdf', await textPdf(12));
  w('expense-claim-form.pdf', await formPdf());
  w('resume-alex-morgan.docx', await resumeDocx());
  w('resume-alex-morgan.pdf', await resumePdf());
  w('job-description.txt', JOB);
  w('survey-2026-03.csv', surveyCsv());
  w('coffee-with-gps.jpg', await exifPhoto('coffee', path.join(DIR, 'web/coffee.png')));
  w('chelsea-with-gps.jpg', await exifPhoto('chelsea', path.join(DIR, 'web/chelsea.png')));
  w('rocket-with-gps.jpg', await exifPhoto('rocket', path.join(DIR, 'web/rocket.jpg')));
  const rows = airportRows();
  const head = rows[0], keep = AIRPORT_COLS.map(c => head.indexOf(c));
  const pick = rows.slice(1).filter(x => XLSX_COUNTRIES.includes(x[head.indexOf('iso_country')]));
  const sheet = [AIRPORT_COLS, ...pick.map(x => keep.map((k, i) => (AIRPORT_COLS[i] === 'elevation_ft' && x[k] !== '' ? Number(x[k]) : x[k])))];
  const types = fs.readFileSync(path.join(DIR, 'web/type-counts.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(','));
  w('airports-ae-in-om.xlsx', await xlsx([['Airports', sheet], ['Type counts', [['type', 'count'], ...types.map(([t, n]) => [t, Number(n)])]]]));
  // The second CSV for the join: OurAirports' type codes with the labels and world counts from type-counts.csv.
  const code = t => t.toLowerCase().replace(/ /g, '_');
  w('airport-types.csv', 'type,label,world_count\n' + types.map(([t, n]) => `${code(t)},${t},${n}`).join('\n') + '\n');
  if (chromium) for (const [k, v] of Object.entries(await scans(chromium))) w(k + (k.startsWith('screenshot') ? '.png' : '.pdf'), v);
}

// ---- large: near the limits, made on demand ----

export const LARGE = { photo: 'photo-large.png', pdf: 'scan-pile-large.pdf', csv: 'airports-48mb.csv', text: 'words-19mb.txt' };
/** Makes the large files if they are missing. Deterministic: the same bytes each run. */
export async function makeLarge() {
  const L = path.join(DIR, 'large');
  fs.mkdirSync(L, { recursive: true });
  const sharp = (await import('sharp')).default;
  const p = f => path.join(L, f);
  if (!fs.existsSync(p(LARGE.photo))) {
    // coffee.png upscaled to 3000×2000 with fine grain, so PNG can't shrink it: over 10 MB.
    const { data, info } = await sharp(path.join(DIR, 'web/coffee.png')).resize(3000, 2000, { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
    const r = rng(7);
    for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, data[i] + Math.floor(r() * 9) - 4));
    fs.writeFileSync(p(LARGE.photo), await sharp(data, { raw: info }).png({ compressionLevel: 6 }).toBuffer());
  }
  if (!fs.existsSync(p(LARGE.pdf))) {
    // 15 pages of noisy greyscale "scans" as JPEG: over 50 MB.
    const r = rng(9), imgs = [];
    for (let i = 0; i < 15; i++) {
      const w = 2480, h = 3508, px = Buffer.alloc(w * h);
      for (let j = 0; j < px.length; j++) px[j] = 200 + Math.floor(r() * 56);
      imgs.push(await sharp(px, { raw: { width: w, height: h, channels: 1 } }).jpeg({ quality: 92 }).toBuffer());
    }
    fs.writeFileSync(p(LARGE.pdf), await imagesPdf(imgs));
  }
  if (!fs.existsSync(p(LARGE.csv))) {
    // airport-codes-20k.csv repeated (with a copy number in ident) up to just under the 50 MB table limit.
    const lines = fs.readFileSync(path.join(DIR, 'web/airport-codes-20k.csv'), 'utf8').trim().split('\n');
    const parts = [lines[0]]; let n = lines[0].length + 1, k = 0;
    while (n < 48 * 1048576) { for (let i = 1; i < lines.length && n < 48 * 1048576; i++) { const l = `C${k}-` + lines[i]; parts.push(l); n += Buffer.byteLength(l) + 1; } k++; }
    fs.writeFileSync(p(LARGE.csv), parts.join('\n') + '\n');
  }
  if (!fs.existsSync(p(LARGE.text))) {
    const t = fs.readFileSync(path.join(DIR, 'web/hin-langdata.txt'), 'utf8') + '\n' + HANDBOOK.join('\n') + '\n';
    const reps = Math.floor(19 * 1048576 / Buffer.byteLength(t));
    fs.writeFileSync(p(LARGE.text), t.repeat(reps));
  }
  return Object.fromEntries(Object.entries(LARGE).map(([k, f]) => [k, p(f)]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  if (a.includes('--fetch')) await fetchWeb();
  if (a.includes('--check') || a.includes('--fetch')) check();
  if (a.includes('--make')) { const i = a.indexOf('--chromium'); await make(i >= 0 ? a[i + 1] : null); }
  if (a.includes('--large')) console.log(await makeLarge());
}
