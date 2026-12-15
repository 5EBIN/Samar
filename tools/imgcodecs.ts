// Group 10 part 3.1: where the image tools use jSquash (Apache-2.0) next to the browser's own encoder. Each codec loads only
// when its format is used (engines/jsquash). See docs/quality/codecs.md for the measurements behind these choices.
import type { Ctx } from './types';

/** OxiPNG runs on PNG outputs up to this many pixels: 1.8 MP takes about 1.4 s on a laptop, 13.7 MP about 25 s. */
export const OXIPNG_MAX_PIXELS = 4_000_000;
/** AVIF is single-threaded here (the site is not cross-origin isolated): about 1 s per megapixel on a laptop. */
export const AVIF_MAX_PIXELS = 4_000_000;

/** True for a WebP file (RIFF....WEBP). Safari's canvas writes PNG when asked for WebP. */
export const isWebp = (b: Uint8Array) => b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

/** The smaller of the PNG and its OxiPNG version (lossless: same pixels), when the image is small enough to be quick. */
export async function smallPng(ctx: Ctx, png: Uint8Array, width: number, height: number): Promise<{ bytes: Uint8Array; optimised: boolean }> {
  if (width * height > OXIPNG_MAX_PIXELS) return { bytes: png, optimised: false };
  const o = (await ctx.run('jsquash', { op: 'png', png: png.slice(), level: 2 })).bytes;
  return o.length < png.length ? { bytes: o, optimised: true } : { bytes: png, optimised: false };
}

/** RGBA pixels of an image at its own size, in display colours; background fills under transparency (JPEG has none). */
export async function rgbaOf(ctx: Ctx, image: ArrayBuffer, width: number, height: number, background?: string) {
  return (await ctx.run('canvas', { op: 'resample', image: image.slice(0), width, height, srgb: true, ...(background ? { background } : {}) })).bytes!;
}

/** Encodes RGBA with a jSquash codec. quality 1–100. */
export async function squash(ctx: Ctx, format: 'jpeg' | 'webp' | 'avif', rgba: Uint8Array, width: number, height: number, quality: number) {
  return (await ctx.run('jsquash', { op: 'encode', format, rgba: rgba.slice(), width, height, quality })).bytes;
}

/** Above this many pixels the look-the-same search runs on a sample (sampleTiles), then checks the whole image once. */
export const SAMPLE_OVER = 4_000_000;
/** A grid of n × n full-resolution tiles (side px, multiples of 16 so JPEG and WebP blocks line up with the original's),
 *  spread evenly over the image, packed into one image. The search's encodes and decodes are then about 2 megapixels
 *  however large the photo is (Part 4: a 24-megapixel photo took 50 s and 4.5 GB searching on the whole image). */
export function sampleTiles(rgba: Uint8Array, W: number, H: number, n = 4, side = 352): { rgba: Uint8Array; width: number; height: number } {
  const t = Math.min(side, Math.floor(W / n / 16) * 16, Math.floor(H / n / 16) * 16);
  if (t < 16) return { rgba, width: W, height: H };
  const w = n * t, out = new Uint8Array(w * w * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x0 = Math.floor(((W - t) * i) / (n - 1) / 16) * 16, y0 = Math.floor(((H - t) * j) / (n - 1) / 16) * 16;
    for (let y = 0; y < t; y++) out.set(rgba.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + t) * 4), ((j * t + y) * w + i * t) * 4);
  }
  return { rgba: out, width: w, height: w };
}
