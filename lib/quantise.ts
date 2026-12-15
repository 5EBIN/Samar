// Palette quantiser for "PNG, 256 colours" (group 10 part 3: our own median cut with optional dithering; libimagequant is
// GPL-3.0 and is not used). Pure and deterministic: the same pixels and options always give the same palette and indexes.
//
// 1. Exact: an image with at most `colours` distinct RGBA values keeps them all (no change to any pixel).
// 2. Otherwise median cut on an RGBA histogram (6 bits per colour, 3 for alpha) (fully transparent pixels are one entry). The box to split
//    is the one with the largest count × widest channel range; it is split on that channel where the pixel count halves.
//    Each palette colour is the mean of the real pixels that fell in its box.
// 3. Mapping: nearest palette colour (squared distance, alpha weighted like a channel), cached per histogram cell; with
//    dithering, Floyd–Steinberg error diffusion in RGBA, serpentine, with the error clamped so flat areas stay flat.

export type Quantised = { palette: Uint8Array; index: Uint8Array; colours: number; exact: boolean };

// Histogram cells: 6 bits per colour channel and 3 for alpha (2^21 cells, 8 MB of counts). Alpha has few levels in real
// images; 5 bits for colour left gradients with fewer than 256 cells to split.
const B = 6, A = 3, S = 8 - B, SA = 8 - A, N = 1 << (3 * B + A);
const key = (r: number, g: number, b: number, a: number) => a === 0 ? 0 : ((r >> S) << (2 * B + A)) | ((g >> S) << (B + A)) | ((b >> S) << A) | Math.max(1, a >> SA); // a > 0 never shares key 0 with fully transparent

export function quantise(rgba: Uint8Array, width: number, height: number, opts: { colours?: number; dither?: boolean } = {}): Quantised {
  const max = Math.max(2, Math.min(256, Math.floor(opts.colours ?? 256)));
  const n = width * height;
  if (!(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0) || rgba.length !== n * 4) throw new Error('bad pixels');

  // 1. Exact palette when it fits.
  const seen = new Map<number, number>();
  const index = new Uint8Array(n);
  let exact = true;
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3]!;
    const c = a === 0 ? 0 : ((rgba[i * 4]! << 24) | (rgba[i * 4 + 1]! << 16) | (rgba[i * 4 + 2]! << 8) | a) >>> 0;
    let k = seen.get(c);
    if (k === undefined) { if (seen.size >= max) { exact = false; break; } k = seen.size; seen.set(c, k); }
    index[i] = k;
  }
  if (exact) {
    const palette = new Uint8Array(seen.size * 4);
    for (const [c, k] of seen) { palette[k * 4] = c >>> 24; palette[k * 4 + 1] = (c >>> 16) & 255; palette[k * 4 + 2] = (c >>> 8) & 255; palette[k * 4 + 3] = c & 255; }
    return { palette, index, colours: seen.size, exact: true };
  }

  // 2. Histogram and median cut.
  const count = new Uint32Array(N);
  for (let i = 0; i < n; i++) count[key(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!, rgba[i * 4 + 3]!)]!++;
  const ids: number[] = [];
  for (let k = 0; k < N; k++) if (count[k]) ids.push(k);
  const slot = new Int32Array(N).fill(-1);
  ids.forEach((k, j) => { slot[k] = j; });
  const sum = new Float64Array(ids.length * 4);
  for (let i = 0; i < n; i++) {
    const p = i * 4, j = slot[key(rgba[p]!, rgba[p + 1]!, rgba[p + 2]!, rgba[p + 3]!)]! * 4;
    sum[j]! += rgba[p]!; sum[j + 1]! += rgba[p + 1]!; sum[j + 2]! += rgba[p + 2]!; sum[j + 3]! += rgba[p + 3]!;
  }
  // Channel c of a cell, on one 0..63 scale for all four so their ranges compare (alpha's 3 bits are scaled up).
  const SH = [2 * B + A, B + A, A];
  const ch = (k: number, c: number) => c < 3 ? (k >> SH[c]!) & ((1 << B) - 1) : (k & ((1 << A) - 1)) << (B - A);
  type Box = { items: number[]; total: number; score: number; axis: number };
  const measure = (items: number[]): Box => {
    let total = 0, best = -1, axis = 0;
    const lo = [63, 63, 63, 63], hi = [0, 0, 0, 0];
    for (const k of items) { total += count[k]!; for (let c = 0; c < 4; c++) { const v = ch(k, c); if (v < lo[c]!) lo[c] = v; if (v > hi[c]!) hi[c] = v; } }
    for (let c = 0; c < 4; c++) if (hi[c]! - lo[c]! > best) { best = hi[c]! - lo[c]!; axis = c; }
    return { items, total, score: items.length > 1 ? total * (best + 1) : -1, axis };
  };
  const boxes: Box[] = [measure(ids)];
  while (boxes.length < max) {
    let at = -1, top = 0;
    boxes.forEach((b, i) => { if (b.score > top) { top = b.score; at = i; } });
    if (at < 0) break;
    const b = boxes[at]!;
    const sorted = b.items.slice().sort((x, y) => ch(x, b.axis) - ch(y, b.axis) || x - y);
    let acc = 0, cut = 1;
    for (let i = 0; i < sorted.length - 1; i++) { acc += count[sorted[i]!]!; if (acc * 2 >= b.total) { cut = i + 1; break; } cut = i + 1; }
    boxes.splice(at, 1, measure(sorted.slice(0, cut)), measure(sorted.slice(cut)));
  }
  const pal: number[][] = boxes.map(b => {
    const s = [0, 0, 0, 0];
    for (const k of b.items) { const j = slot[k]! * 4; for (let c = 0; c < 4; c++) s[c]! += sum[j + c]!; }
    return s.map(v => Math.round(v / b.total));
  });
  const palette = new Uint8Array(pal.length * 4);
  pal.forEach((p, i) => palette.set(p, i * 4));

  // 3. Mapping.
  const P = pal.length;
  const near = (r: number, g: number, b: number, a: number) => {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < P; i++) {
      const q = i * 4, dr = palette[q]! - r, dg = palette[q + 1]! - g, db = palette[q + 2]! - b, da = palette[q + 3]! - a;
      const d = dr * dr + dg * dg + db * db + da * da;
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  };
  const cache = new Int16Array(N).fill(-1);
  const pick = (r: number, g: number, b: number, a: number) => {
    const k = key(r, g, b, a);
    let v = cache[k]!;
    if (v < 0) { v = near(r, g, b, a); cache[k] = v; }
    return v;
  };
  if (!opts.dither) {
    for (let i = 0; i < n; i++) { const p = i * 4; index[i] = pick(rgba[p]!, rgba[p + 1]!, rgba[p + 2]!, rgba[p + 3]!); }
  } else {
    const LIMIT = 32; // clamps each pixel's carried error, so smooth areas do not pick up noise
    let cur = new Float32Array((width + 2) * 4), nxt = new Float32Array((width + 2) * 4);
    const cl = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v;
    for (let y = 0; y < height; y++) {
      const rev = (y & 1) === 1;
      for (let s = 0; s < width; s++) {
        const x = rev ? width - 1 - s : s, i = y * width + x, p = i * 4, e = (x + 1) * 4;
        const v = [0, 1, 2, 3].map(c => cl(rgba[p + c]! + Math.max(-LIMIT, Math.min(LIMIT, cur[e + c]!))));
        const k = rgba[p + 3] === 0 ? pick(0, 0, 0, 0) : pick(v[0]! | 0, v[1]! | 0, v[2]! | 0, v[3]! | 0);
        index[i] = k;
        if (rgba[p + 3] === 0) continue;
        const d = rev ? -4 : 4;
        for (let c = 0; c < 4; c++) {
          const err = v[c]! - palette[k * 4 + c]!;
          cur[e + d + c]! += err * 7 / 16; nxt[e - d + c]! += err * 3 / 16; nxt[e + c]! += err * 5 / 16; nxt[e + d + c]! += err / 16;
        }
      }
      [cur, nxt] = [nxt, cur]; nxt.fill(0);
    }
  }
  return { palette, index, colours: P, exact: false };
}

/** The RGBA pixels a quantised image shows (for SSIM and tests). */
export function expand(q: Pick<Quantised, 'palette' | 'index'>): Uint8Array {
  const out = new Uint8Array(q.index.length * 4);
  for (let i = 0; i < q.index.length; i++) out.set(q.palette.subarray(q.index[i]! * 4, q.index[i]! * 4 + 4), i * 4);
  return out;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array, c = 0xffffffff) { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 255]! ^ (c >>> 8); return c; }

/** An 8-bit palette PNG (IHDR, PLTE, tRNS when any colour is not opaque, IDAT, IEND). `deflate` is zlib (RFC 1950). */
export function palettePng(q: Pick<Quantised, 'palette' | 'index'>, width: number, height: number, deflate: (raw: Uint8Array) => Uint8Array): Uint8Array {
  const P = q.palette.length / 4;
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) raw.set(q.index.subarray(y * width, (y + 1) * width), y * (width + 1) + 1); // filter 0
  const plte = new Uint8Array(P * 3);
  let lastAlpha = -1;
  for (let i = 0; i < P; i++) { plte.set(q.palette.subarray(i * 4, i * 4 + 3), i * 3); if (q.palette[i * 4 + 3]! < 255) lastAlpha = i; }
  const trns = lastAlpha < 0 ? null : Uint8Array.from({ length: lastAlpha + 1 }, (_, i) => q.palette[i * 4 + 3]!);
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height); ihdr[8] = 8; ihdr[9] = 3;
  const chunks: [string, Uint8Array][] = [['IHDR', ihdr], ['PLTE', plte], ...(trns ? [['tRNS', trns] as [string, Uint8Array]] : []), ['IDAT', deflate(raw)], ['IEND', new Uint8Array(0)]];
  const size = 8 + chunks.reduce((s, [, d]) => s + 12 + d.length, 0);
  const out = new Uint8Array(size), ov = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let o = 8;
  for (const [t, d] of chunks) {
    ov.setUint32(o, d.length);
    const td = new Uint8Array(4 + d.length);
    for (let i = 0; i < 4; i++) td[i] = t.charCodeAt(i);
    td.set(d, 4);
    out.set(td, o + 4);
    ov.setUint32(o + 8 + d.length, (crc32(td) ^ 0xffffffff) >>> 0);
    o += 12 + d.length;
  }
  return out;
}
