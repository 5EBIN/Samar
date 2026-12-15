// Group 10 part 3.1: jSquash codecs vs the browser's canvas encoder (what the site uses today), in Chromium.
// For each image and encoder: the smallest quality whose output reaches SSIM ≥ 0.98 against the original (our own SSIM),
// its size and encode time. PNG inputs also get the lossless pair: canvas PNG vs canvas PNG through OxiPNG.
// AVIF is searched on images up to AVIF_MAX_MP (default 4) megapixels and timed once at q 50 on the larger ones.
//   node scripts/quality/codecs.mjs [--only a,b]   → docs/quality/codecs.json and docs/quality/codecs.md
import fs from 'node:fs';
import path from 'node:path';
import { browser, root, serve } from './harness.mjs';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const corpus = JSON.parse(fs.readFileSync(path.join(root, 'docs/quality/corpus.json'), 'utf8')).files;
const imgs = Object.keys(corpus).filter(k => k.startsWith('img/') && (!only || only.some(o => k.includes(o))));
const AVIF_MAX = Number(process.env.AVIF_MAX_MP ?? 4) * 1e6;
const { server, url } = await serve({ '/q/': 'scripts/quality/' });
const b = await browser(); const page = await b.newPage();
page.on('console', m => { if (m.type() === 'error') console.log('page:', m.text()); });
await page.goto(url + '/');
const call = (fn, ...a) => page.evaluate(async ([fn, a]) => (await import('/q/codecs-page.js'))[fn](...a), [fn, a]);
const out = {};
for (const k of imgs) {
  const u = '/files/' + k; const r = { file: k, bytes: corpus[k].bytes };
  try {
    await call('load', u); Object.assign(r, await call('info', u));
    const mp = r.w * r.h;
    for (const e of ['canvas-jpeg', 'mozjpeg', 'canvas-webp', 'webp']) { r[e] = await call('search', u, e); console.log(k, e, JSON.stringify(r[e])); }
    if (mp <= AVIF_MAX) r.avif = await call('search', u, 'avif');
    else r.avif = { ...(await call('once', u, 'avif', 50)), single: true };
    console.log(k, 'avif', JSON.stringify(r.avif));
    if (k.endsWith('.png')) for (const e of ['canvas-png', 'oxipng']) { r[e] = await call('lossless', u, e); console.log(k, e, JSON.stringify(r[e])); }
  } catch (e) { r.error = String(e).slice(0, 200); console.log(k, 'ERROR', r.error); }
  await call('drop', u); out[k] = r;
  fs.mkdirSync(path.join(root, 'docs/quality'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/quality/codecs.json'), JSON.stringify(out, null, 1));
}
await b.close(); server.close();
console.log('done', Object.keys(out).length);
