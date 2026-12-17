// Text on coloured bands (Sebin 12-16, OCR item 2). The grey conversion (luminance) loses light text on a mid-tone
// colour: white on orange is 255 against about 176, and the band, darker than the paper, became a "picture" with the
// letters as holes in it, so nothing was read. Here each band whose holes are a row of letters is re-made from the one
// colour channel (red, green, blue, or the luminance) with the most contrast between the band and its letters, scaled
// so the letters come out black and the band white, as on paper. Everything outside such bands keeps its luminance.

import type { Gray } from './prep';
import { components } from './prep';

type Band = { x0: number; y0: number; x1: number; y1: number };

/** Bands with a row of light (or dark) letters in them, on a copy about `work` px wide, in full-size pixels. */
export function findBands(rgba: Uint8Array, w: number, h: number, work = 800): Band[] {
  const f = Math.min(1, work / w), sw = Math.max(1, Math.round(w * f)), sh = Math.max(1, Math.round(h * f));
  // A colour pixel: saturated (its channels differ by more than 60) and not near white, with its hue (0–359°). Bands
  // are found per hue window (70° wide, every 30°), so two bands of different colours that touch (orange over green)
  // are two bands, and a colour near a window's edge is still whole in the next one. Grey or white is none.
  const hue = new Int16Array(sw * sh).fill(-1);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const j = (Math.min(h - 1, Math.floor(y / f)) * w + Math.min(w - 1, Math.floor(x / f))) * 4;
    const r = rgba[j]!, g = rgba[j + 1]!, b = rgba[j + 2]!, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn <= 60 || mn >= 200) continue;
    const c = mx - mn, hd = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
    hue[y * sw + x] = Math.round(hd * 60) % 360;
  }
  const out: Band[] = [];
  for (let hc = 0; hc < 360; hc += 30) {
  const col = new Uint8Array(sw * sh);
  let any = 0;
  for (let i = 0; i < col.length; i++) { const v = hue[i]!; if (v >= 0 && Math.min(Math.abs(v - hc), 360 - Math.abs(v - hc)) <= 35) { col[i] = 1; any++; } }
  if (any < 300) continue;
  for (const c of components({ w: sw, h: sh, d: col })) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    // A band: wide, at least 8 px tall here, mostly filled with its colour (holes for the letters).
    if (bh < 8 || bw < 3 * bh || bw < 40 || c.n < 0.6 * bw * bh) continue;
    // Its holes: the pixels in its box that are not its colour, as pieces that do not touch the box's edge.
    const hole = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) hole[y * bw + x] = col[(c.y0 + y) * sw + c.x0 + x] ? 0 : 1;
    const hs = components({ w: bw, h: bh, d: hole }).filter(p => p.x0 > 0 && p.y0 > 0 && p.x1 < bw - 1 && p.y1 < bh - 1 && p.n >= 3);
    // Letters, or words whose letters join (Devanagari's headline): pieces a quarter of the band's height or more.
    const tall = hs.filter(p => p.y1 - p.y0 + 1 >= 0.25 * bh && p.y1 - p.y0 + 1 <= 0.95 * bh);
    // In a row: pieces round the same middle, together at least one and a half band-heights long.
    const mids = tall.map(p => (p.y0 + p.y1) / 2).sort((a, b) => a - b), m = mids[mids.length >> 1] ?? 0;
    const row = tall.filter(p => Math.abs((p.y0 + p.y1) / 2 - m) <= bh / 4);
    if (row.length < 2 || row.reduce((t, p) => t + p.x1 - p.x0 + 1, 0) < 1.5 * bh) continue;
    const nb = { x0: Math.floor(c.x0 / f), y0: Math.floor(c.y0 / f), x1: Math.min(w, Math.ceil((c.x1 + 1) / f)), y1: Math.min(h, Math.ceil((c.y1 + 1) / f)) };
    // The same band from a neighbouring window: keep one.
    const ov = (a: Band, b: Band) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const same = out.findIndex(o => ov(o, nb) >= 0.5 * Math.min((o.x1 - o.x0) * (o.y1 - o.y0), (nb.x1 - nb.x0) * (nb.y1 - nb.y0)));
    if (same >= 0) { const o = out[same]!; if ((nb.x1 - nb.x0) * (nb.y1 - nb.y0) > (o.x1 - o.x0) * (o.y1 - o.y0)) out[same] = nb; continue; }
    out.push(nb);
  }
  }
  return out;
}

const lum = (r: number, g: number, b: number) => (r * 299 + g * 587 + b * 114 + 500) / 1000;

/** The grey page with each band re-made from its best channel (letters black, band white). `g` is the luminance. */
export function liftBands(rgba: Uint8Array, w: number, h: number, g: Gray): { gray: Gray; bands: number } {
  const bands = findBands(rgba, w, h);
  if (!bands.length) return { gray: g, bands: 0 };
  const d = g.d.slice();
  for (const b of bands) {
    // The band's colour and its letters' colour: medians of the saturated and the unsaturated pixels in its box.
    const sat: number[][] = [[], [], [], []], un: number[][] = [[], [], [], []];
    for (let y = b.y0; y < b.y1; y += 1) for (let x = b.x0; x < b.x1; x += 1) {
      const j = (y * w + x) * 4, r = rgba[j]!, gg = rgba[j + 1]!, bl = rgba[j + 2]!, s = Math.max(r, gg, bl) - Math.min(r, gg, bl) > 60 && Math.min(r, gg, bl) < 200;
      const t = s ? sat : un; t[0]!.push(r); t[1]!.push(gg); t[2]!.push(bl); t[3]!.push(lum(r, gg, bl));
    }
    if (!un[0]!.length) continue;
    const med = (a: number[]) => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]!; };
    const bc = sat.map(med), tc = un.map(med);
    let ch = 3, best = Math.abs(bc[3]! - tc[3]!);
    for (let k = 0; k < 3; k++) if (Math.abs(bc[k]! - tc[k]!) > best + 20) { best = Math.abs(bc[k]! - tc[k]!); ch = k; }
    if (best < 40) continue;
    const t = tc[ch]!, bg = bc[ch]!;
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
      const j = (y * w + x) * 4, v = ch === 3 ? lum(rgba[j]!, rgba[j + 1]!, rgba[j + 2]!) : rgba[j + ch]!;
      d[y * w + x] = Math.max(0, Math.min(255, Math.round((255 * (v - t)) / (bg - t))));
    }
  }
  return { gray: { w, h, d }, bands: bands.length };
}
