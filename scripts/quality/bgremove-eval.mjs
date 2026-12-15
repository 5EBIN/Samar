// Background remover comparison (group 11 part 3): u2netp (shipped) vs silueta (comparison only) on 10 images, through
// the same pre/post code the site uses (engines/bgmask/prep.ts). Four images have exact masks (three synthetic scenes and
// a transparent object laid on a photo), scored by IoU; the rest are shown on the contact sheet. Node, onnxruntime-web
// wasm, one thread. Model files are read from paths given on the command line; nothing is downloaded.
//   node scripts/quality/bgremove-eval.mjs --u2netp <file> --silueta <file> --sheet <out.png>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as ort from 'onnxruntime-web';
import sharp from 'sharp';
import { toTensor, toAlpha, cutOut, iou } from '../../engines/bgmask/prep.ts';

ort.env.wasm.numThreads = 1;
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const root = path.resolve(import.meta.dirname, '../..');
const S = 320;
const MODELS = { u2netp: arg('u2netp'), silueta: arg('silueta') };
const P4 = path.join(root, 'tests/fixtures/phase4'), RW = path.join(root, 'tests/fixtures/real-world/web');
const IMG = '/tmp/p4/img';

async function raw(file) {
  const { data, info } = await sharp(file).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgba: new Uint8Array(data), w: info.width, h: info.height };
}
async function maskOf(file) { const { data } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true }); return new Uint8Array(data); }
/** The transparent dial laid on the coffee photo: the dial's own alpha is the exact mask. */
async function composite() {
  const bg = await sharp(path.join(IMG, 'flowers.jpeg')).resize(600, 400).toBuffer();
  const fg = await sharp(path.join(IMG, '5_webp_a.webp')).resize(260, 260).png().toBuffer();
  const img = await raw(await sharp(bg).composite([{ input: fg, left: 300, top: 70 }]).png().toBuffer());
  const a = await sharp(fg).ensureAlpha().extractChannel(3).raw().toBuffer();
  const mask = new Uint8Array(600 * 400);
  for (let y = 0; y < 260; y++) for (let x = 0; x < 260; x++) mask[(y + 70) * 600 + x + 300] = a[y * 260 + x] > 8 ? 255 : 0; // the dial is see-through inside, so any cover counts
  return { ...img, mask };
}

const SAMPLES = [
  ['Mug, flat background', path.join(P4, 'bg-plain.png'), path.join(P4, 'bg-plain.mask.png')],
  ['Mug, gradient and shadow', path.join(P4, 'bg-gradient.png'), path.join(P4, 'bg-gradient.mask.png')],
  ['Vase, busy background', path.join(P4, 'bg-busy.png'), path.join(P4, 'bg-busy.mask.png')],
  ['Dial laid on a soft photo', 'composite', null],
  ['Cat', path.join(RW, 'chelsea.png'), null],
  ['Coffee cup', path.join(RW, 'coffee.png'), null],
  ['Rocket at night', path.join(RW, 'rocket.jpg'), null],
  ['Tree', path.join(IMG, '4.webp'), null],
  ['Hands and saw (6 MP)', path.join(IMG, '2569067123_aca715a2ee_o.jpg'), null],
  ['People and dog in a park (CMYK)', path.join(IMG, 'Channel_digital_image_CMYK_color.jpg'), null],
];

const sessions = {}, report = { models: {}, images: [] };
for (const [m, f] of Object.entries(MODELS)) {
  if (!f) continue;
  const bytes = fs.readFileSync(f);
  const t0 = performance.now();
  sessions[m] = await ort.InferenceSession.create(new Uint8Array(bytes));
  report.models[m] = { bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), loadMs: Math.round(performance.now() - t0), runMs: [] };
}
const tiles = [];
for (const [name, file, maskFile] of SAMPLES) {
  const img = file === 'composite' ? await composite() : await raw(file);
  const mask = img.mask ?? (maskFile ? await maskOf(maskFile) : null);
  const row = { name, w: img.w, h: img.h };
  const cut = {};
  for (const [m, s] of Object.entries(sessions)) {
    const ms = [];
    let alpha;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      const x = toTensor(img.rgba, img.w, img.h, S);
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) });
      alpha = toAlpha(out[s.outputNames[0]].data, S, img.w, img.h);
      ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    row[m] = { ms: Math.round(ms[1]), kept: Math.round(alpha.reduce((n, a) => n + (a > 127), 0) / alpha.length * 1000) / 1000 };
    if (mask) row[m].iou = Math.round(iou(alpha, mask) * 1000) / 1000;
    report.models[m].runMs.push(row[m].ms);
    cut[m] = { alpha, rgba: cutOut(img.rgba, alpha) };
  }
  if (cut.u2netp && cut.silueta) row.agree = Math.round(iou(cut.u2netp.alpha, cut.silueta.alpha) * 1000) / 1000;
  report.images.push(row);
  tiles.push({ name, img, cut });
  console.log(JSON.stringify(row));
}

const sheet = arg('sheet');
if (sheet) {
  const T = 300, H = 210, cols = 1 + Object.keys(sessions).length, pad = 6, head = 30;
  const checker = await sharp({ create: { width: T, height: H, channels: 4, background: '#ffffff' } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="${H}"><defs><pattern id="c" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#ccc"/><rect x="8" y="8" width="8" height="8" fill="#ccc"/></pattern></defs><rect width="100%" height="100%" fill="url(#c)"/></svg>`) }]).png().toBuffer();
  const fit = async (rgba, w, h) => sharp(Buffer.from(rgba), { raw: { width: w, height: h, channels: 4 } }).resize(T, H, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const parts = [];
  const label = (t, x, y, size = 15) => ({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="${head}"><text x="4" y="20" font-family="sans-serif" font-size="${size}" fill="#111">${t.replace(/&/g, '&amp;')}</text></svg>`), left: x, top: y });
  ['Original', ...Object.keys(sessions).map(m => m === 'u2netp' ? 'u2netp (shipped, 4.6 MB)' : 'silueta (comparison, 44 MB)')].forEach((t, c) => parts.push(label(t, pad + c * (T + pad), 0, 16)));
  for (const [r, t] of tiles.entries()) {
    const y = head + r * (H + head + pad);
    parts.push(label(`${r + 1}. ${t.name}`, pad, y, 14));
    parts.push({ input: await fit(t.img.rgba, t.img.w, t.img.h), left: pad, top: y + head });
    for (const [c, m] of Object.keys(sessions).entries()) {
      const x = pad + (c + 1) * (T + pad);
      parts.push({ input: checker, left: x, top: y + head });
      parts.push({ input: await fit(t.cut[m].rgba, t.img.w, t.img.h), left: x, top: y + head });
      const row = report.images[r][m];
      parts.push(label(row.iou != null ? `IoU ${row.iou}` : `kept ${Math.round(row.kept * 100)}%`, x + T - 110, y, 13));
    }
  }
  await sharp({ create: { width: pad + cols * (T + pad), height: head + tiles.length * (H + head + pad), channels: 4, background: '#ffffff' } }).composite(parts).png().toFile(sheet);
}
fs.writeFileSync(path.join(root, 'docs/quality/bgremove.json'), JSON.stringify(report, null, 1) + '\n');
for (const [m, r] of Object.entries(report.models)) {
  const s = [...r.runMs].sort((a, b) => a - b);
  const ious = report.images.filter(i => i[m].iou != null).map(i => i[m].iou);
  console.log(m, `${(r.bytes / 1048576).toFixed(1)} MB`, `load ${r.loadMs} ms`, `median ${s[Math.floor(s.length / 2)]} ms`, `mean IoU ${(ious.reduce((a, b) => a + b, 0) / ious.length).toFixed(3)}`);
}
