// Runs in the quality page (Chromium). Encoders: the browser's own canvas encoder (what the site uses today) and jSquash.
import { closeFactor, lumaPlane, ssim, ssimPlane } from '/ssim.js';
// The same measure as the site's target-quality mode: SSIM near full size (closeFactor); `paper` is the paper's scale.
const close = (a, b) => { const f = closeFactor(a.width, a.height), p = lumaPlane(a, f), q = lumaPlane(b, f); return ssimPlane(p.plane, q.plane, p.width, p.height); };

export async function pixelsOf(blob) {
  const bm = await createImageBitmap(blob, { colorSpaceConversion: 'default', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext('2d');
  x.drawImage(bm, 0, 0); bm.close();
  return x.getImageData(0, 0, c.width, c.height);
}
function onWhite(img) {
  const d = new Uint8ClampedArray(img.data);
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; if (a < 1) { d[i] = d[i] * a + 255 * (1 - a); d[i + 1] = d[i + 1] * a + 255 * (1 - a); d[i + 2] = d[i + 2] * a + 255 * (1 - a); d[i + 3] = 255; } }
  return new ImageData(d, img.width, img.height);
}
function canvasOf(img) { const c = new OffscreenCanvas(img.width, img.height); c.getContext('2d').putImageData(img, 0, 0); return c; }
const blob = (buf, type) => new Blob([buf], { type });
const jsq = {};
const mod = async (k, load) => (jsq[k] ??= await load());

export const ENC = {
  'canvas-jpeg': (img, q) => canvasOf(onWhite(img)).convertToBlob({ type: 'image/jpeg', quality: q / 100 }),
  'canvas-webp': (img, q) => canvasOf(img).convertToBlob({ type: 'image/webp', quality: q / 100 }),
  'mozjpeg': async (img, q) => blob(await (await mod('jpeg', () => import('/jsquash/jpeg/encode.js'))).default(onWhite(img), { quality: q }), 'image/jpeg'),
  'webp': async (img, q) => blob(await (await mod('webp', () => import('/jsquash/webp/encode.js'))).default(img, { quality: q }), 'image/webp'),
  'avif': async (img, q) => blob(await (await mod('avif', () => import('/jsquash/avif/encode.js'))).default(img, { quality: q }), 'image/avif'),
};
export const LOSSLESS = {
  'canvas-png': img => canvasOf(img).convertToBlob({ type: 'image/png' }),
  'oxipng': async img => blob(await (await mod('oxipng', () => import('/jsquash/oxipng/optimise.js'))).default(await (await canvasOf(img).convertToBlob({ type: 'image/png' })).arrayBuffer(), { level: 2 }), 'image/png'),
};

const cache = {};
export async function load(url) { return (cache[url] ??= await pixelsOf(await (await fetch(url)).blob())); }
export function drop(url) { delete cache[url]; }

/** One encode: size, SSIM against the original and time. */
export async function once(url, name, q) {
  const ref = await load(url);
  const t = performance.now(); const b = await ENC[name](ref, q); const ms = performance.now() - t;
  const back = await pixelsOf(b);
  return { q, bytes: b.size, ssim: close(ref, back), paper: ssim(ref, back), ms: Math.round(ms) };
}
/** Smallest quality in [lo, hi] whose output reaches SSIM ≥ target (binary search; SSIM rises with quality). */
export async function search(url, name, target = 0.98, lo = 20, hi = 95) {
  const seen = {}; const t0 = performance.now();
  const at = async q => (seen[q] ??= await once(url, name, q));
  let best = await at(hi);
  if (best.ssim < target) return { ...best, reached: false, tries: Object.keys(seen).length, totalMs: Math.round(performance.now() - t0) };
  while (lo < hi) { const m = (lo + hi) >> 1; const r = await at(m); if (r.ssim >= target) { hi = m; best = r; } else lo = m + 1; }
  best = await at(hi);
  return { ...best, reached: true, tries: Object.keys(seen).length, totalMs: Math.round(performance.now() - t0) };
}
export async function lossless(url, name) {
  const ref = await load(url);
  const t = performance.now(); const b = await LOSSLESS[name](ref); const ms = performance.now() - t;
  const back = await pixelsOf(b); let same = back.width === ref.width && back.height === ref.height;
  for (let i = 0; same && i < ref.data.length; i++) if (ref.data[i] !== back.data[i] && ref.data[i - (i % 4) + 3] !== 0) same = false;
  return { bytes: b.size, ms: Math.round(ms), identical: same };
}
export function info(url) { const r = cache[url]; return { w: r.width, h: r.height }; }
