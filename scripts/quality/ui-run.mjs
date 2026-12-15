// Group 10 part 4 (Sebin, 12-14): the PDF and image tools on real files, through the real UI of a built site.
// Runs one part against one build and writes docs/quality/ui-<tag>-<part>.json; outputs go to .cache/quality/out/<tag>/.
//   node scripts/quality/ui-run.mjs --url http://127.0.0.1:4174 --tag after --part pdf|pdfops|img|redact [--only name,name]
// Measurements are made in Node on the downloaded files: pdf.js (text, outline, links) and poppler's pdfinfo as a second
// reader; pdftoppm renders pages for a pixel comparison; sharp decodes images; SSIM is our own (lib/ssim.ts).
// Test-only; nothing here ships.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { closeFactor, lumaPlane, ssimPlane } from '../../lib/ssim.ts';

const root = path.resolve(import.meta.dirname, '../..');
const arg = k => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const URL0 = arg('url'), TAG = arg('tag'), PART = arg('part'), ONLY = arg('only')?.split(',');
if (!URL0 || !TAG || !PART) throw new Error('usage: --url --tag --part');
const IN = path.join(root, '.cache/quality'), OUT = path.join(IN, 'out', TAG, PART);
fs.mkdirSync(OUT, { recursive: true });
const corpus = JSON.parse(fs.readFileSync(path.join(root, 'docs/quality/corpus.json'), 'utf8')).files;
const pick = dir => Object.keys(corpus).filter(k => k.startsWith(dir + '/')).filter(k => !ONLY || ONLY.some(o => k.includes(o)));

// ---------- browser, timing and memory ----------
const browser = await chromium.launch({ args: ['--js-flags=--max-old-space-size=4096'] });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
// A phone-like CPU (group 10: "time and peak memory under phone-like throttle"): LK_THROTTLE=4 slows the page's CPU
// four times through the DevTools protocol, as Chrome's own mid-tier mobile preset does.
const THR = Number(process.env.LK_THROTTLE || 0);
if (THR > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: THR });
const errors = [];
page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
const offHost = [];
context.on('request', q => { const u = new URL(q.url()); if (!['blob:', 'data:'].includes(u.protocol) && u.origin !== new URL(URL0).origin) offHost.push(q.url()); });
const cdp = await browser.newBrowserCDPSession();
const pids = async () => ((await cdp.send('SystemInfo.getProcessInfo')).processInfo).map(p => p.id).filter(p => p > 0);
const rssMB = ids => { try { return execFileSync('ps', ['-o', 'rss=', '-p', ids.join(',')], { encoding: 'utf8' }).split('\n').map(Number).filter(n => n > 0).reduce((a, b) => a + b, 0) / 1024; } catch { return 0; } };
/** Runs fn, returning its result with the wall time and the peak memory of all Chromium processes. */
async function measure(fn) {
  let peak = 0, done = false;
  const sampler = (async () => { while (!done) { peak = Math.max(peak, rssMB(await pids().catch(() => []))); await new Promise(r => setTimeout(r, 200)); } })();
  const t0 = performance.now();
  try { const v = await fn(); return { v, ms: Math.round(performance.now() - t0), peakMB: Math.round(peak) }; }
  finally { done = true; await sampler; }
}
async function open(route) {
  await page.goto(URL0 + route);
  await page.waitForFunction(() => { const i = document.querySelector('input[type=file]'); return !!i && Object.keys(i).some(k => k.startsWith('__reactProps')); }, null, { timeout: 30_000 });
}
async function download(click, timeout = 600_000) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout }), click()]);
  const p = path.join(OUT, d.suggestedFilename());
  await d.saveAs(p);
  return p;
}
const statText = async label => (await page.locator('.stat').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) }).locator('b').textContent())?.trim();
const msgText = async () => (await page.locator('#main .msg').last().textContent().catch(() => null))?.trim() ?? null;

// ---------- PDF measurements ----------
let pdfjs;
async function pdfRead(file) {
  pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: false, isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise;
  const text = [], links = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    text.push((await p.getTextContent()).items.map(x => x.str ?? '').join(' ').replace(/\s+/g, ' ').trim());
    links.push((await p.getAnnotations()).filter(a => a.subtype === 'Link').length);
    p.cleanup();
  }
  const outline = await doc.getOutline();
  const count = o => (o ?? []).reduce((n, x) => n + 1 + count(x.items), 0);
  const r = { pages: doc.numPages, text, links: links.reduce((a, b) => a + b, 0), outline: count(outline) };
  await task.destroy();
  return r;
}
function popplerPages(file) {
  try { return Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))?.[1] ?? NaN); }
  catch { return null; }
}
/** Renders pages at 40 dpi with poppler and compares each with the original's: mean absolute difference (0-255) and the
 *  share of pixels that differ by more than 40 in any channel. Pages are listed 1-based; a size change counts as 100%. */
async function renderDiff(a, b, pages, tag) {
  const dir = fs.mkdtempSync(path.join(OUT, '.r-'));
  const out = [];
  for (const n of pages) {
    const ra = path.join(dir, `a-${n}`), rb = path.join(dir, `b-${n}`);
    try {
      execFileSync('pdftoppm', ['-r', '40', '-png', '-singlefile', '-f', String(n), '-l', String(n), a, ra], { stdio: 'ignore' });
      execFileSync('pdftoppm', ['-r', '40', '-png', '-singlefile', '-f', String(n), '-l', String(n), b, rb], { stdio: 'ignore' });
      const [x, y] = await Promise.all([ra, rb].map(f => sharp(f + '.png').removeAlpha().raw().toBuffer({ resolveWithObject: true })));
      if (n === 1 && tag) fs.copyFileSync(rb + '.png', path.join(OUT, `${tag}-p1.png`));
      if (x.info.width !== y.info.width || x.info.height !== y.info.height) { out.push({ page: n, mad: null, over40: 100 }); continue; }
      let sum = 0, over = 0;
      for (let i = 0; i < x.data.length; i += 3) {
        const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]));
        sum += d; if (d > 40) over++;
      }
      const px = x.data.length / 3;
      out.push({ page: n, mad: +(sum / px).toFixed(2), over40: +(100 * over / px).toFixed(2) });
    } catch (e) { out.push({ page: n, error: String(e).slice(0, 100) }); }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}
const samplePages = n => [...new Set([1, 2, Math.ceil(n / 2), n])].filter(p => p >= 1 && p <= n).slice(0, 4);
const chars = t => t.join('').replace(/\s/g, '').length;

// ---------- image measurements ----------
async function rgba(fileOrBuf) {
  const { data, info } = await sharp(fileOrBuf, { limitInputPixels: false }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
/** Our SSIM against a reference at the output's size; alpha composited on white (lib/ssim's luma does this). */
async function ssimTo(ref, out) {
  const b = await rgba(out);
  const a = ref.width === b.width && ref.height === b.height ? ref
    : await rgba(await sharp(Buffer.from(ref.data), { raw: { width: ref.width, height: ref.height, channels: 4 } }).resize(b.width, b.height, { kernel: 'lanczos3', fit: 'fill' }).png().toBuffer());
  const f = closeFactor(b.width, b.height), x = lumaPlane(a, f), y = lumaPlane(b, f);
  return +ssimPlane(x.plane, y.plane, x.width, x.height).toFixed(4);
}
async function meta(file) {
  const m = await sharp(file, { limitInputPixels: false }).metadata();
  const s = fs.readFileSync(file).toString('latin1');
  return { exif: !!m.exif || /Exif\0\0/.test(s), xmp: !!m.xmp || /ns\.adobe\.com\/xap/.test(s), gps: /GPSInfo|GPS/.test(m.exif?.toString('latin1') ?? ''), icc: !!m.icc, width: m.autoOrient?.width ?? m.width, height: m.autoOrient?.height ?? m.height, format: m.format, hasAlpha: !!m.hasAlpha };
}
async function minAlpha(file) {
  const { data, info } = await sharp(file, { limitInputPixels: false }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let m = 255; for (let i = 3; i < data.length; i += 4 * 7) if (data[i] < m) m = data[i];
  return info.channels === 4 ? m : 255;
}

const results = { tag: TAG, part: PART, url: URL0, at: new Date().toISOString(), cpu: THR > 1 ? `${THR}x CPU slowdown` : 'unthrottled', items: [] };
const save = () => fs.writeFileSync(path.join(root, `docs/quality/ui-${TAG}-${PART}${THR > 1 ? '-throttled' : ''}.json`), JSON.stringify({ ...results, errors, offHost }, null, 1) + '\n');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- PDF compress ----------
if (PART === 'pdf') {
  await open('/pdf/compress-pdf');
  const modes = (await page.getByRole('button', { name: 'Balanced' }).count()) ? ['lossless', 'balanced', 'strong'] : ['lossless', 'strong'];
  for (const key of pick('pdf')) {
    const src = path.join(IN, key), name = path.basename(key, '.pdf'), before = fs.statSync(src).size;
    const orig = await pdfRead(src);
    for (const mode of modes) {
      const item = { file: key, kind: corpus[key].kind, mode, before };
      try {
        await open('/pdf/compress-pdf');
        await page.locator('input[type=file]').first().setInputFiles(src);
        await page.getByText(path.basename(key)).first().waitFor({ timeout: 60_000 });
        await page.getByRole('button', { name: mode[0].toUpperCase() + mode.slice(1), exact: true }).click();
        const m = await measure(async () => {
          await page.getByRole('button', { name: 'Compress', exact: true }).click();
          await page.getByRole('button', { name: /^Save (original|compressed) PDF$/ }).and(page.locator(':enabled')).waitFor({ timeout: 900_000 });
          await page.getByRole('button', { name: 'Compress', exact: true }).and(page.locator(':enabled')).waitFor({ timeout: 900_000 });
        });
        item.ms = m.ms; item.peakMB = m.peakMB; item.message = await msgText();
        const out = await download(() => page.getByRole('button', { name: /^Save (original|compressed) PDF$/ }).click());
        const dest = path.join(OUT, `${name}--${mode}.pdf`); fs.renameSync(out, dest);
        item.after = fs.statSync(dest).size; item.saved = +(100 * (1 - item.after / before)).toFixed(1);
        item.larger = item.after > before; item.keptOriginal = item.after === before;
        const r = await pdfRead(dest);
        item.pages = r.pages; item.pagesOk = r.pages === orig.pages; item.poppler = popplerPages(dest);
        item.textChars = [chars(orig.text), chars(r.text)];
        item.textKept = chars(orig.text) < 20 ? 'no text' : +(100 * chars(r.text) / chars(orig.text)).toFixed(1);
        item.outline = [orig.outline, r.outline]; item.links = [orig.links, r.links];
        item.render = await renderDiff(src, dest, samplePages(orig.pages), `${name}--${mode}`);
      } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
      results.items.push(item); save();
      log(key, mode, item.error ?? `${item.saved}% ${item.ms} ms text ${item.textKept}`);
    }
  }
}

// ---------- merge, split, rotate, reorder, extract ----------
if (PART === 'pdfops') {
  const P = k => path.join(IN, 'pdf', k);
  const pairs = [['tracemonkey.pdf', 'scan-eng.pdf'], ['photos.pdf', '160F-2019.pdf'], ['freeculture.pdf', 'form-made.pdf'], ['long-150.pdf', 'ArabicCIDTrueType.pdf']];
  for (const pair of pairs) {
    const item = { op: 'merge', files: pair };
    try {
      await open('/pdf/merge-pdf');
      await page.locator('input[type=file]').first().setInputFiles(pair.map(P));
      await page.locator('.stat').filter({ hasText: 'Files' }).getByText(String(pair.length)).waitFor({ timeout: 60_000 });
      const m = await measure(() => download(() => page.getByRole('button', { name: 'Merge and save' }).click()));
      const ins = await Promise.all(pair.map(f => pdfRead(P(f)))), r = await pdfRead(m.v);
      const dest = path.join(OUT, `merge-${pair.map(f => path.basename(f, '.pdf')).join('+')}.pdf`); fs.renameSync(m.v, dest);
      Object.assign(item, { ms: m.ms, peakMB: m.peakMB, pages: r.pages, expected: ins.reduce((a, x) => a + x.pages, 0), poppler: popplerPages(dest),
        textSame: JSON.stringify(r.text) === JSON.stringify(ins.flatMap(x => x.text)), outline: [ins.map(x => x.outline), r.outline], links: [ins.map(x => x.links), r.links] });
    } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
    results.items.push(item); save(); log('merge', pair.join('+'), item.error ?? `${item.pages}/${item.expected}`);
  }
  for (const f of ['tracemonkey.pdf', 'freeculture.pdf', 'scan-hin.pdf', '160F-2019.pdf', 'long-150.pdf']) {
    const orig = await pdfRead(P(f)), want = [1, 2, 4].filter(n => n <= orig.pages);
    // Extract (split): pages 1-2, 4.
    let item = { op: 'extract', file: f, pagesAsked: '1-2, 4' };
    try {
      await open('/pdf/split-or-extract-pages');
      await page.locator('input[type=file]').first().setInputFiles(P(f));
      await page.getByText(new RegExp(`^${orig.pages} pages`)).first().waitFor({ timeout: 60_000 });
      await page.getByLabel('Pages').fill('1-2, 4');
      const m = await measure(() => download(() => page.getByRole('button', { name: 'Extract and save' }).click()));
      const r = await pdfRead(m.v), dest = path.join(OUT, `extract-${f}`); fs.renameSync(m.v, dest);
      Object.assign(item, { ms: m.ms, peakMB: m.peakMB, pages: r.pages, expected: want.length, poppler: popplerPages(dest), textSame: JSON.stringify(r.text) === JSON.stringify(want.map(n => orig.text[n - 1])), outline: [orig.outline, r.outline], links: [orig.links, r.links] });
    } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
    results.items.push(item); save(); log('extract', f, item.error ?? `${item.pages}/${item.expected} text ${item.textSame}`);
    // Organize: rotate page 1, move page 3 to the front (reorder), delete the last page.
    item = { op: 'organize', file: f, steps: 'rotate 1, move 3 to front, delete last' };
    if (orig.pages < 4) { item.skipped = `only ${orig.pages} page(s): the steps need 4`; results.items.push(item); save(); continue; }
    try {
      await open('/pdf/organize-pdf-pages');
      await page.locator('input[type=file]').first().setInputFiles(P(f));
      await page.getByRole('heading', { name: `${orig.pages} pages` }).waitFor({ timeout: 300_000 });
      await page.getByRole('button', { name: 'Rotate page 1', exact: true }).click();
      for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Move page 3 left', exact: true }).click();
      await page.getByRole('button', { name: `Delete page ${orig.pages}`, exact: true }).click();
      const m = await measure(() => download(() => page.getByRole('button', { name: 'Save PDF' }).click()));
      const dest = path.join(OUT, `organize-${f}`); fs.renameSync(m.v, dest);
      const r = await pdfRead(dest);
      const { PDFDocument } = await import('pdf-lib');
      const rot = (await PDFDocument.load(fs.readFileSync(dest), { ignoreEncryption: true })).getPages().map(p => p.getRotation().angle);
      const origRot = (await PDFDocument.load(fs.readFileSync(P(f)), { ignoreEncryption: true })).getPages().map(p => p.getRotation().angle);
      const order = [3, 1, 2, ...Array.from({ length: orig.pages - 4 }, (_, i) => i + 4)];
      Object.assign(item, { ms: m.ms, peakMB: m.peakMB, pages: r.pages, expected: orig.pages - 1, poppler: popplerPages(dest),
        orderOk: JSON.stringify(r.text) === JSON.stringify(order.map(n => orig.text[n - 1])),
        rotateOk: rot[1] === (origRot[0] + 90) % 360 && rot.every((a, i) => i === 1 || a === origRot[order[i] - 1]),
        outline: [orig.outline, r.outline], links: [orig.links, r.links] });
    } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
    results.items.push(item); save(); log('organize', f, item.error ?? `${item.pages}/${item.expected} order ${item.orderOk} rotate ${item.rotateOk}`);
  }
}

// ---------- image compress, convert, resize ----------
if (PART === 'img') {
  for (const key of pick('img')) {
    const src = path.join(IN, key), name = path.basename(key), base = name.replace(/\.[^.]+$/, ''), before = fs.statSync(src).size;
    const m0 = await meta(src), ref = await rgba(src), alphaIn = m0.hasAlpha ? await minAlpha(src) : 255;
    const promise = { exif: m0.exif, gps: m0.gps, xmp: m0.xmp };
    const check = async (out, item) => {
      const m = await meta(out);
      item.after = fs.statSync(out).size; item.saved = +(100 * (1 - item.after / before)).toFixed(1);
      item.size = `${m.width}x${m.height}`; item.ssim = await ssimTo(ref, out);
      item.metaLeft = m.exif || m.xmp || m.gps ? { exif: m.exif, xmp: m.xmp, gps: m.gps } : null;
      if (alphaIn < 255 && m.format !== 'jpeg') item.alphaKept = (await minAlpha(out)) < 255;
    };
    const runs = [
      ['compress', 'WebP q72 (default)', async () => { await page.locator('#qf').selectOption('image/webp'); }],
      ['compress', 'JPEG, smallest that looks the same', async () => { await page.locator('#qf').selectOption('image/jpeg'); await page.locator('#qm').selectOption('target'); }],
      ...(m0.format === 'png' ? [['compress', 'PNG lossless', async () => { await page.locator('#qf').selectOption('image/png'); }]] : []),
    ];
    for (const [tool, label, set] of runs) {
      const item = { tool, file: key, setting: label, before, inMeta: promise, alphaIn: alphaIn < 255 };
      try {
        await open('/image/image-compressor');
        if (!(await page.locator('#qf option[value="image/png"]').count()) && label.startsWith('PNG')) { item.skipped = 'no PNG option in this build'; results.items.push(item); continue; }
        const r = await measure(async () => {
          await page.locator('input[type=file]').first().setInputFiles(src);
          await page.getByText(name).first().waitFor({ timeout: 120_000 });
          await set();
          await page.getByRole('button', { name: 'Save image' }).and(page.locator(':enabled')).waitFor({ timeout: 900_000 });
        });
        item.ms = r.ms; item.peakMB = r.peakMB; item.message = await msgText();
        const out = await download(() => page.getByRole('button', { name: 'Save image' }).click());
        const dest = path.join(OUT, `compress-${label.split(/[ ,]/)[0].toLowerCase()}${label.includes('smallest') ? '-target' : ''}-${base}${path.extname(out)}`); fs.renameSync(out, dest);
        item.out = path.basename(dest); await check(dest, item);
      } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
      results.items.push(item); save(); log(tool, key, label, item.error ?? `${item.saved}% ssim ${item.ssim} ${item.ms} ms ${item.peakMB} MB`);
    }
    // Convert: every format at the default quality; all rows' sizes, and WebP, AVIF and PNG saved and checked.
    {
      const item = { tool: 'convert', file: key, setting: 'default quality 85', before, inMeta: promise, alphaIn: alphaIn < 255, formats: {} };
      try {
        await open('/image/image-converter');
        const r = await measure(async () => {
          await page.locator('input[type=file]').first().setInputFiles(src);
          await page.getByText(name).first().waitFor({ timeout: 120_000 });
          await page.getByRole('button', { name: /^Save as / }).first().and(page.locator(':enabled')).waitFor({ timeout: 900_000 });
        });
        item.ms = r.ms; item.peakMB = r.peakMB; item.message = await msgText();
        for (const F of ['WebP', 'JPEG', 'PNG', 'AVIF']) {
          const b = page.getByRole('button', { name: `Save as ${F}` });
          if (!(await b.count())) { item.formats[F] = { missing: true }; continue; }
          const out = await download(() => b.click());
          const dest = path.join(OUT, `convert-${F.toLowerCase()}-${base}${path.extname(out)}`); fs.renameSync(out, dest);
          const f = {}; await check(dest, f); item.formats[F] = f;
        }
      } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
      results.items.push(item); save(); log('convert', key, item.error ?? Object.entries(item.formats).map(([k, v]) => `${k} ${v.missing ? '-' : v.saved + '%'}`).join(' '));
    }
    // Resize: 50%, saved in the tool's output format.
    {
      const item = { tool: 'resize', file: key, setting: '50%', before, inMeta: promise, alphaIn: alphaIn < 255 };
      try {
        await open('/image/resize-and-crop');
        const r = await measure(async () => {
          await page.locator('input[type=file]').first().setInputFiles(src);
          await page.getByText(name).first().waitFor({ timeout: 120_000 });
          await page.getByRole('button', { name: '50%', exact: true }).click();
          await page.getByRole('button', { name: 'Save', exact: true }).and(page.locator(':enabled')).waitFor({ timeout: 900_000 });
        });
        item.ms = r.ms; item.peakMB = r.peakMB;
        const out = await download(() => page.getByRole('button', { name: 'Save', exact: true }).click());
        const dest = path.join(OUT, `resize-${base}${path.extname(out)}`); fs.renameSync(out, dest);
        await check(dest, item); item.expect = `${Math.round(m0.width / 2)}x${Math.round(m0.height / 2)}`;
      } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
      results.items.push(item); save(); log('resize', key, item.error ?? `${item.size} vs ${item.expect} ssim ${item.ssim}`);
    }
    // Common free tools on the same file, for comparison: MozJPEG q75 and WebP q75 (Squoosh's defaults), via sharp.
    {
      const j = await sharp(src, { limitInputPixels: false }).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 75, mozjpeg: true }).toBuffer();
      const w = await sharp(src, { limitInputPixels: false }).rotate().webp({ quality: 75 }).toBuffer();
      const item = { tool: 'reference', file: key, before, mozjpeg75: { after: j.length, ssim: await ssimTo(ref, j) }, webp75: { after: w.length, ssim: await ssimTo(ref, w) } };
      if (m0.format === 'png') { const p = await sharp(src, { limitInputPixels: false }).png({ compressionLevel: 9, effort: 10 }).toBuffer(); item.png9 = { after: p.length }; }
      results.items.push(item); save();
    }
  }
}

// ---------- blur and redact, remove EXIF ----------
if (PART === 'redact') {
  for (const key of ['img/gps.jpg', 'img/document-photo.jpg', 'img/photo-alpha.png', 'img/photo-13mp.jpg']) {
    const src = path.join(IN, key), name = path.basename(key), m0 = await meta(src), ref = await rgba(src);
    const box = [Math.round(ref.width * 0.3), Math.round(ref.height * 0.3), Math.round(ref.width * 0.3), Math.round(ref.height * 0.2)];
    for (const style of ['Blur', 'Pixelate', 'Solid']) {
      for (const fmt of ['PNG', 'JPEG']) {
        const item = { tool: 'redact', file: key, style, format: fmt, box, inMeta: { exif: m0.exif, gps: m0.gps } };
        try {
          await open('/image/blur-and-redact-an-image');
          await page.locator('input[type=file]').first().setInputFiles(src);
          await page.getByText(name).first().waitFor({ timeout: 120_000 });
          const sb = page.getByRole('button', { name: style, exact: true });
          if (!(await sb.count())) { item.skipped = `no ${style} style`; results.items.push(item); continue; }
          await sb.click();
          await page.getByText('Add a box by position').click();
          const [x, y, w, h] = box;
          await page.getByLabel('Left').fill(String(x)); await page.getByLabel('Top').fill(String(y));
          await page.getByLabel('Width').fill(String(w)); await page.getByLabel('Height').fill(String(h));
          await page.getByRole('button', { name: 'Add box' }).click();
          const m = await measure(() => download(() => page.getByRole('button', { name: `Save ${fmt}` }).click()));
          const dest = path.join(OUT, `redact-${style.toLowerCase()}-${name.replace(/\.[^.]+$/, '')}${path.extname(m.v)}`); fs.renameSync(m.v, dest);
          Object.assign(item, { ms: m.ms, peakMB: m.peakMB, out: path.basename(dest), after: fs.statSync(dest).size });
          const mo = await meta(dest); item.metaLeft = mo.exif || mo.xmp || mo.gps ? { exif: mo.exif, xmp: mo.xmp, gps: mo.gps } : null;
          Object.assign(item, await recoverable(ref, dest, box));
          item.outsideSsim = await outsideSsim(ref, dest, box);
        } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
        results.items.push(item); save(); log('redact', key, style, fmt, item.error ?? `corr ${item.hpCorr} exact ${item.exactPixels}% left ${JSON.stringify(item.metaLeft)}`);
      }
    }
    const item = { tool: 'exif', file: key, inMeta: { exif: m0.exif, gps: m0.gps, xmp: m0.xmp } };
    try {
      await open('/image/remove-exif-and-location');
      await page.locator('input[type=file]').first().setInputFiles(src);
      await page.getByText(name).first().waitFor({ timeout: 120_000 });
      const m = await measure(() => download(() => page.getByRole('button', { name: 'Save clean copy' }).click()));
      const mo = await meta(m.v);
      Object.assign(item, { ms: m.ms, peakMB: m.peakMB, before: fs.statSync(src).size, after: fs.statSync(m.v).size, metaLeft: mo.exif || mo.xmp || mo.gps ? { exif: mo.exif, xmp: mo.xmp, gps: mo.gps } : null, ssim: await ssimTo(ref, m.v) });
    } catch (e) { item.error = String(e).split('\n')[0].slice(0, 300); }
    results.items.push(item); save(); log('exif', key, item.error ?? JSON.stringify(item.metaLeft));
  }
}

/** Inside the box: the share of output pixels equal to the original's (all channels), and the correlation of the
 *  high-pass detail (each pixel minus its 3×3 mean, on luma) between original and output. Detail that survives a blur
 *  shows as a correlation well above 0; a solid fill has none. Also checks the file holds no run of the original's
 *  pixels as raw bytes (for PNG output, after decoding nothing else is stored). */
async function recoverable(ref, file, [x, y, w, h]) {
  const out = await rgba(file);
  if (out.width !== ref.width || out.height !== ref.height) return { sizeChanged: true };
  const L = (im, i) => 0.299 * im.data[i] + 0.587 * im.data[i + 1] + 0.114 * im.data[i + 2];
  let same = 0, n = 0; const hp = [[], []];
  for (let yy = y + 1; yy < y + h - 1; yy++) for (let xx = x + 1; xx < x + w - 1; xx++) {
    const i = (yy * ref.width + xx) * 4; n++;
    if (ref.data[i] === out.data[i] && ref.data[i + 1] === out.data[i + 1] && ref.data[i + 2] === out.data[i + 2]) same++;
    if ((xx + yy) % 3) continue;
    for (const [k, im] of [[0, ref], [1, out]]) {
      let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += L(im, ((yy + dy) * ref.width + xx + dx) * 4);
      hp[k].push(L(im, i) - s / 9);
    }
  }
  const mean = a => a.reduce((p, q) => p + q, 0) / a.length, ma = mean(hp[0]), mb = mean(hp[1]);
  let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < hp[0].length; i++) { const a = hp[0][i] - ma, b = hp[1][i] - mb; sab += a * b; saa += a * a; sbb += b * b; }
  const corr = sbb === 0 || saa === 0 ? 0 : sab / Math.sqrt(saa * sbb);
  // Raw-byte check: 16 consecutive original RGB pixels from the middle row of the box, as bytes, anywhere in the file.
  const row = y + (h >> 1), seq = [];
  for (let xx = x + (w >> 2); xx < x + (w >> 2) + 16; xx++) { const i = (row * ref.width + xx) * 4; seq.push(ref.data[i], ref.data[i + 1], ref.data[i + 2]); }
  const rawFound = fs.readFileSync(file).includes(Buffer.from(seq));
  return { exactPixels: +(100 * same / n).toFixed(2), hpCorr: +corr.toFixed(3), rawFound };
}
/** SSIM of the whole image with the box area copied from the original into the output: the rest should be untouched. */
async function outsideSsim(ref, file, [x, y, w, h]) {
  const out = await rgba(file);
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) { const i = (yy * ref.width + xx) * 4; for (let c = 0; c < 4; c++) out.data[i + c] = ref.data[i + c]; }
  const f = closeFactor(ref.width, ref.height), a = lumaPlane(ref, f), b = lumaPlane(out, f);
  return +ssimPlane(a.plane, b.plane, a.width, a.height).toFixed(4);
}

save();
await browser.close();
log('done', results.items.length, 'items,', errors.length, 'page errors,', offHost.length, 'off-host requests');
