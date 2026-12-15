// The real-file set for the PDF and image quality runs (Sebin, 12-14, group 10 part 4): 20 PDFs and 20 images.
// Downloads test files from two public test suites (pdf.js and sharp, both on GitHub) and makes the rest from them and
// from the OCR evaluation pages. Files go to .cache/quality (not committed, not served); docs/quality/corpus.json
// records each file's source, kind and sha256, and a rerun checks the downloads against it.
//   OCR_EVAL_DIR=/tmp/ocr-eval node scripts/quality/corpus.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const root = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(root, '.cache/quality');
const OCR = process.env.OCR_EVAL_DIR ?? '/tmp/ocr-eval';
const LOCK = path.join(root, 'docs/quality/corpus.json');
const lock = fs.existsSync(LOCK) ? JSON.parse(fs.readFileSync(LOCK, 'utf8')) : { files: {} };
const PDFJS = 'https://raw.githubusercontent.com/mozilla/pdf.js/master/test/pdfs/';
const SHARP = 'https://raw.githubusercontent.com/lovell/sharp/main/test/fixtures/';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const files = {};

async function get(dir, name, url, kind, note) {
  const p = path.join(OUT, dir, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (!fs.existsSync(p)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    fs.writeFileSync(p, Buffer.from(await r.arrayBuffer()));
  }
  const h = sha(fs.readFileSync(p)), was = lock.files[`${dir}/${name}`]?.sha256;
  if (was && was !== h) throw new Error(`${dir}/${name}: sha256 ${h} differs from the recorded ${was}`);
  files[`${dir}/${name}`] = { kind, source: url, note, sha256: h, bytes: fs.statSync(p).size };
}
function made(dir, name, bytes, kind, source) {
  const p = path.join(OUT, dir, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, bytes);
  files[`${dir}/${name}`] = { kind, source, sha256: sha(bytes), bytes: bytes.length };
}

// PDFs from the pdf.js test suite (Apache-2.0 repository; each file's own licence varies, so they are only read here).
const pdfs = [
  ['tracemonkey.pdf', 'text', 'research paper, 14 pages, links'], ['TAMReview.pdf', 'text', 'review, Type 1 fonts'],
  ['pdfjs_wikipedia.pdf', 'text', 'web page printed to PDF'], ['mixedfonts.pdf', 'text', 'many embedded font types'],
  ['ArabicCIDTrueType.pdf', 'text', 'Arabic CID TrueType text'], ['issue1905.pdf', 'text', 'text with drawings'],
  ['freeculture.pdf', 'long', 'book, 100+ pages, outline'], ['160F-2019.pdf', 'form', 'government tax form with fields'],
  ['annotation-text-widget.pdf', 'form', 'text fields'], ['annotation-choice-widget.pdf', 'form', 'choice fields'],
  ['canvas.pdf', 'image', 'vector and image drawing'], ['issue6068.pdf', 'image', 'image-heavy page'],
  ['alphatrans.pdf', 'image', 'transparency groups'],
];
for (const [n, k, note] of pdfs) await get('pdf', n, PDFJS + n, k, note);
// Images from sharp's test fixtures (Apache-2.0 repository; photos credited there).
const imgs = [
  ['2569067123_aca715a2ee_o.jpg', 'jpg', 'camera photo, 6 MP'], ['Landscape_6.jpg', 'jpg', 'EXIF orientation 6'],
  ['Channel_digital_image_CMYK_color.jpg', 'jpg', 'CMYK JPEG'], ['flowers.jpeg', 'jpg', 'photo'],
  ['50020484-00001.png', 'png', 'transparency'], ['alpha-premultiply-1024x768-paper.png', 'png', 'transparency, soft edges'],
  ['5_webp_a.webp', 'webp', 'transparency'], ['4.webp', 'webp', 'photo'], ['gradients-rgb8.png', 'png', 'smooth gradients'],
  ['tbgn2c16.png', 'png', '16-bit with transparency'], ['swiss.png', 'png', 'flat graphic'], ['dot-and-lines.png', 'png', 'line art'],
];
for (const [n, k, note] of imgs) await get('img', n, SHARP + n, k, note);

// Made here.
const photo = path.join(OUT, 'img/2569067123_aca715a2ee_o.jpg');
made('img', 'photo-13mp.jpg', await sharp(photo).resize(4096, 3344).jpeg({ quality: 92 }).toBuffer(), 'jpg', 'the 6 MP camera photo enlarged to 13.7 MP (12 MP+ load test)');
made('img', 'photo-24mp.jpg', await sharp(photo).resize(6000, 4898).jpeg({ quality: 92 }).toBuffer(), 'jpg', 'the 6 MP camera photo enlarged to 29 MP (memory test)');
made('img', 'photo-13mp.png', await sharp(photo).resize(4096, 3344).png().toBuffer(), 'png', 'the camera photo as a 13.7 MP PNG');
made('img', 'gps.jpg', await sharp(photo).withExif({ IFD0: { Make: 'TestCam', Model: 'Q1', Copyright: 'test' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '25/1 12/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '55/1 16/1 0/1' } }).jpeg({ quality: 90 }).toBuffer(), 'jpg', 'the camera photo with camera and GPS location EXIF added');
fs.copyFileSync(path.join(OCR, 'eng-clean-1.photo.jpg'), path.join(OUT, 'img/document-photo.jpg'));
files['img/document-photo.jpg'] = { kind: 'jpg', source: 'OCR evaluation set (scripts/ocr-eval)', sha256: sha(fs.readFileSync(path.join(OUT, 'img/document-photo.jpg'))), bytes: fs.statSync(path.join(OUT, 'img/document-photo.jpg')).size };
made('img', 'screenshot.png', await sharp(path.join(OCR, 'ara-table-1.scan.jpg')).png().toBuffer(), 'png', 'a text page as PNG (screenshot-like)');
made('img', 'document.webp', await sharp(path.join(OCR, 'hin-multi-1.scan.jpg')).webp({ quality: 90 }).toBuffer(), 'webp', 'a text page as WebP');
made('img', 'photo-alpha.png', await sharp(photo).resize(1600).ensureAlpha().composite([{ input: Buffer.from('<svg width="1600" height="1306"><circle cx="800" cy="653" r="600" fill="#fff"/></svg>'), blend: 'dest-in' }]).png().toBuffer(), 'png', 'photo cut to a circle (transparent corners)');

// PDFs made from the OCR pages and the photos: scanned and image-heavy, as a scanner app or phone would make them.
async function imagePdf(name, jpgs, kind, source) {
  const doc = await PDFDocument.create();
  for (const f of jpgs) {
    const b = fs.readFileSync(f), img = await doc.embedJpg(b), m = await sharp(b).metadata();
    const w = 595, h = Math.round((595 * m.height) / m.width);
    doc.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  made('pdf', name, await doc.save({ useObjectStreams: false }), kind, source);
}
const ocr = (p, k) => fs.readdirSync(OCR).filter(f => f.startsWith(p) && f.endsWith(`.${k}.jpg`)).sort().map(f => path.join(OCR, f));
await imagePdf('scan-eng.pdf', ocr('eng-', 'scan').slice(0, 12), 'scanned', '12 English OCR pages, scanned');
await imagePdf('scan-ara.pdf', ocr('ara-', 'scan'), 'scanned', 'Arabic OCR pages, scanned');
await imagePdf('scan-hin.pdf', ocr('hin-', 'scan'), 'scanned', 'Hindi OCR pages, scanned');
const big = [];
for (const n of ['photo-13mp.jpg', 'gps.jpg', 'flowers.jpeg', 'Landscape_6.jpg', 'document-photo.jpg', '4.webp']) {
  const p = path.join(OUT, 'img', n), j = path.join(OUT, 'tmp', n.replace(/\.\w+$/, '.jpg'));
  fs.mkdirSync(path.dirname(j), { recursive: true });
  fs.writeFileSync(j, await sharp(p).rotate().jpeg({ quality: 95 }).toBuffer()); big.push(j);
}
await imagePdf('photos.pdf', big, 'image', 'six photos at full size, one a page (phone photos to PDF)');
// A long text document with an outline and links, as a word processor makes it.
{
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.TimesRoman);
  const text = fs.readFileSync(path.join(OCR, 'eng-clean-1.gt.txt'), 'utf8').replace(/\s+/g, ' ');
  for (let i = 0; i < 150; i++) {
    const pg = doc.addPage([595, 842]);
    pg.drawText(`Chapter ${Math.floor(i / 10) + 1}, page ${i + 1}`, { x: 60, y: 780, size: 16, font });
    const words = text.split(' '); let y = 740, line = '';
    for (const w of [...words, ...words]) { if (font.widthOfTextAtSize(line + ' ' + w, 11) > 470) { pg.drawText(line, { x: 60, y, size: 11, font, color: rgb(0, 0, 0) }); y -= 15; line = w; if (y < 60) break; } else line = line ? line + ' ' + w : w; }
  }
  made('pdf', 'long-150.pdf', await doc.save(), 'long', '150 pages of text (pdf-lib)');
}
// A fillable form, as an office suite exports it: text fields, a checkbox, a dropdown, filled in.
{
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), pg = doc.addPage([595, 842]), form = doc.getForm();
  pg.drawText('Membership application', { x: 60, y: 780, size: 18, font });
  [['Full name', 'Amal Rahman'], ['Email', 'amal@example.com'], ['Phone', '050 123 4567'], ['City', 'Dubai']].forEach(([l, v], i) => {
    pg.drawText(l, { x: 60, y: 720 - i * 50, size: 12, font });
    const f = form.createTextField(`f${i}`); f.setText(v); f.addToPage(pg, { x: 180, y: 712 - i * 50, width: 300, height: 22 });
  });
  const c = form.createCheckBox('agree'); c.addToPage(pg, { x: 60, y: 480, width: 16, height: 16 }); c.check();
  pg.drawText('I agree to the club rules', { x: 84, y: 483, size: 12, font });
  const d = form.createDropdown('plan'); d.addOptions(['Basic', 'Family', 'Student']); d.select('Family'); d.addToPage(pg, { x: 60, y: 430, width: 200, height: 22 });
  made('pdf', 'form-made.pdf', await doc.save(), 'form', 'filled form with text, checkbox and dropdown fields (pdf-lib)');
}
// Text pages and scanned pages in one file, as a merged office pack is.
{
  const doc = await PDFDocument.create();
  for (const n of ['tracemonkey.pdf', 'scan-ara.pdf']) {
    const src = await PDFDocument.load(fs.readFileSync(path.join(OUT, 'pdf', n)));
    for (const pg of await doc.copyPages(src, src.getPageIndices().slice(0, 4))) doc.addPage(pg);
  }
  made('pdf', 'mixed.pdf', await doc.save(), 'scanned', 'four text pages then four scanned pages');
}
fs.rmSync(path.join(OUT, 'tmp'), { recursive: true, force: true });
fs.mkdirSync(path.dirname(LOCK), { recursive: true });
fs.writeFileSync(LOCK, JSON.stringify({ note: 'Quality-run files (group 10 part 4). Downloaded files are test data only, never committed or served.', files }, null, 1) + '\n');
console.log(Object.keys(files).length, 'files;', Object.keys(files).filter(f => f.startsWith('pdf/')).length, 'PDFs,', Object.keys(files).filter(f => f.startsWith('img/')).length, 'images');
