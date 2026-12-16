// Page clean-up before OCR (Sebin, 12-14, group 10). Our own code, no library: greyscale, contrast stretch, upscale
// small text towards about 300 dpi (bicubic), deskew (projection profile), Sauvola binarisation (integral images),
// border and speck removal and a crop to the text (connected components), and ruled-table detection (long runs of
// ink, a morphological opening along rows and columns). Every function is pure and works on plain arrays, so it runs
// in the engines worker and in Node tests alike.

/** A greyscale image, 0 = black, 255 = white, row by row. */
export type Gray = { w: number; h: number; d: Uint8Array };
/** A binary image, 1 = ink. */
export type Bin = { w: number; h: number; d: Uint8Array };
export type Box = { x0: number; y0: number; x1: number; y1: number; n: number };

export function toGray(rgba: Uint8Array, w: number, h: number): Gray {
  const d = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = (rgba[j]! * 299 + rgba[j + 1]! * 587 + rgba[j + 2]! * 114 + 500) / 1000;
  return { w, h, d };
}

/** Stretches the darkest 0.5% to black and the lightest 0.5% to white (contrast normalisation). */
export function normalise(g: Gray): Gray {
  const hist = new Uint32Array(256);
  for (const v of g.d) hist[v]!++;
  const n = g.d.length, lo = pct(hist, n * 0.005), hi = pct(hist, n * 0.995);
  if (hi - lo < 16) return g;
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.max(0, Math.min(255, Math.round(((v - lo) * 255) / (hi - lo))));
  const d = new Uint8Array(n); for (let i = 0; i < n; i++) d[i] = lut[g.d[i]!]!;
  return { w: g.w, h: g.h, d };
}
const pct = (hist: Uint32Array, k: number) => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]!; if (s >= k) return v; } return 255; };

/** Otsu's global threshold. */
export function otsu(g: Gray): number {
  const hist = new Float64Array(256);
  for (const v of g.d) hist[v]!++;
  const n = g.d.length;
  let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v]!;
  let sB = 0, wB = 0, best = 0, t = 127;
  for (let v = 0; v < 256; v++) {
    wB += hist[v]!; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sB += v * hist[v]!;
    const mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; t = v; }
  }
  return t;
}
export const threshold = (g: Gray, t: number): Bin => ({ w: g.w, h: g.h, d: g.d.map(v => (v <= t ? 1 : 0)) });

/** Connected components of ink, 8-connected, as bounding boxes with pixel counts. `labels` is filled when given. */
export function components(b: Bin, labels?: Int32Array): Box[] {
  const { w, h, d } = b, lab = labels ?? new Int32Array(w * h);
  lab.fill(0);
  const out: Box[] = [], stack: number[] = [];
  for (let s = 0; s < d.length; s++) {
    if (!d[s] || lab[s]) continue;
    const id = out.length + 1, box: Box = { x0: w, y0: h, x1: -1, y1: -1, n: 0 };
    lab[s] = id; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      box.n++; if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x; if (y < box.y0) box.y0 = y; if (y > box.y1) box.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (d[q] && !lab[q]) { lab[q] = id; stack.push(q); }
        }
      }
    }
    out.push(box);
  }
  return out;
}

/** Median height of letters, or 0 when there are too few. A letter is a component 4 px to a tenth of the page tall,
 * neither a speck nor a solid block, with another of similar height beside it on the same line: specks in a dark
 * background are mostly alone or of every size, letters come in rows. Bottoms line up in Latin and Arabic, tops in
 * Devanagari (the headline), so either counts. */
export function letterHeight(boxes: Box[], h: number): number { return lineLetters(boxes, h).h; }
/** The letters that sit in rows (see letterHeight) and their median height. */
export function lineLetters(boxes: Box[], h: number): { h: number; boxes: Box[]; near: Box[] } {
  const cand = boxes.filter(b => { const bh = b.y1 - b.y0 + 1, bw = b.x1 - b.x0 + 1, f = b.n / (bw * bh); return bh >= 4 && bh <= h / 10 && bw <= bh * 12 && f >= 0.12 && f <= 0.9 && b.n >= 10; });
  if (cand.length < 20) return { h: 0, boxes: [], near: [] };
  // Bands of rows by the boxes' centres, so each box only looks at boxes on its own line or the next (a band per
  // row, not a grid, because a joined word in Devanagari or Arabic can be many letters wide).
  const hs = cand.map(b => b.y1 - b.y0 + 1).sort((a, b) => a - b), cell = Math.max(8, hs[hs.length >> 1]! * 2);
  const bands = new Map<number, Box[]>(), band = (y: number) => Math.floor(y / cell);
  for (const b of cand) { const k = band((b.y0 + b.y1) / 2); (bands.get(k) ?? bands.set(k, []).get(k)!).push(b); }
  const ok: [number, number][] = [], kept: Box[] = [], near: Box[] = [];
  for (const b of cand) {
    const bh = b.y1 - b.y0 + 1, cy = (b.y0 + b.y1) / 2;
    let found = 0;
    for (let dy = -1; dy <= 1 && found < 2; dy++) for (const o of bands.get(band(cy) + dy) ?? []) {
      if (o === b) continue;
      const oh = o.y1 - o.y0 + 1, gap = Math.max(o.x0 - b.x1, b.x0 - o.x1);
      if (oh >= bh * 0.6 && oh <= bh / 0.6 && (Math.abs(o.y1 - b.y1) <= bh * 0.35 || Math.abs(o.y0 - b.y0) <= bh * 0.35) && gap >= -1 && gap <= bh * 0.8 && ++found >= 2) break;
    }
    // One neighbour makes a letter for the height; two (a word of three letters or more) for the text area.
    if (found) { ok.push([bh, b.n]); near.push(b); if (found >= 2) kept.push(b); }
  }
  if (ok.length < 20) return { h: 0, boxes: [], near: [] };
  // Median by ink, not by count: an i-dot or a Devanagari vowel sign is a small piece with little ink, a word joined
  // under one headline (Devanagari) or by joins (Arabic) is one piece with a lot.
  ok.sort((a, b) => a[0] - b[0]);
  let half = ok.reduce((t, o) => t + o[1], 0) / 2, i = 0;
  while ((half -= ok[i]![1]) > 0) i++;
  return { h: ok[i]![0], boxes: kept, near };
}

/** Bicubic resize (Catmull-Rom, a = -0.5). */
export function resize(g: Gray, W: number, H: number): Gray {
  const { w, h, d } = g, out = new Uint8Array(W * H), sx = w / W, sy = h / H;
  const k = (t: number) => { t = Math.abs(t); return t <= 1 ? 1.5 * t ** 3 - 2.5 * t ** 2 + 1 : t < 2 ? -0.5 * t ** 3 + 2.5 * t ** 2 - 4 * t + 2 : 0; };
  const wx = new Float64Array(4 * W), cx = new Int32Array(4 * W);
  for (let X = 0; X < W; X++) {
    const fx = (X + 0.5) * sx - 0.5, x0 = Math.floor(fx);
    for (let i = 0; i < 4; i++) { wx[X * 4 + i] = k(fx - (x0 - 1 + i)); cx[X * 4 + i] = Math.min(w - 1, Math.max(0, x0 - 1 + i)); }
  }
  // Separable: each source row is resampled along x once (the same sums, in the same order, as per output pixel), then
  // the output rows mix four of those rows. Rows are made as the output needs them and kept while they are near.
  const rows = new Map<number, Float64Array>();
  const rowAt = (yy: number) => {
    const y = Math.min(h - 1, Math.max(0, yy));
    let r = rows.get(y);
    if (!r) {
      r = new Float64Array(W);
      const o = y * w;
      for (let X = 0; X < W; X++) { const q = X * 4; r[X] = wx[q]! * d[o + cx[q]!]! + wx[q + 1]! * d[o + cx[q + 1]!]! + wx[q + 2]! * d[o + cx[q + 2]!]! + wx[q + 3]! * d[o + cx[q + 3]!]!; }
      rows.set(y, r);
    }
    return r;
  };
  for (let Y = 0; Y < H; Y++) {
    const fy = (Y + 0.5) * sy - 0.5, y0 = Math.floor(fy);
    for (const key of rows.keys()) if (key < y0 - 1) rows.delete(key);
    const wy0 = k(fy - (y0 - 1)), wy1 = k(fy - y0), wy2 = k(fy - (y0 + 1)), wy3 = k(fy - (y0 + 2));
    const r0 = rowAt(y0 - 1), r1 = rowAt(y0), r2 = rowAt(y0 + 1), r3 = rowAt(y0 + 2), o = Y * W;
    for (let X = 0; X < W; X++) {
      let s = 0; s += wy0 * r0[X]!; s += wy1 * r1[X]!; s += wy2 * r2[X]!; s += wy3 * r3[X]!;
      out[o + X] = s < 0 ? 0 : s > 255 ? 255 : Math.round(s);
    }
  }
  return { w: W, h: H, d: out };
}

/** The page's skew in degrees (text lines falling to the right are positive, in image coordinates), by projection
 * profiles of points: the angle at which the points' rows are most peaked. Points are the bottom centres of letters,
 * so dark backgrounds and pictures do not pull the answer. Coarse 0.25° steps from -maxDeg to maxDeg, then 0.02° steps
 * around the best. */
export function skewOf(pts: [number, number][], w: number, maxDeg = 8): number {
  if (pts.length < 30) return 0;
  let ymax = 0; for (const p of pts) if (p[1] > ymax) ymax = p[1];
  const bins = new Float64Array(Math.ceil(2 * w + 4 * ymax) + 8), off = w + 2, n = pts.length;
  // Flat copies of the points (typed arrays are faster to walk); the sum of squares grows as each bin does (v² to
  // (v+1)² adds 2v+1), so it is the same whole number as summing the bins afterwards.
  const X = new Float64Array(n), Y = new Float64Array(n);
  for (let i = 0; i < n; i++) { X[i] = pts[i]![0]; Y[i] = pts[i]![1]; }
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180); bins.fill(0);
    let s = 0;
    for (let i = 0; i < n; i++) { const k = Math.round((Y[i]! - X[i]! * t) / 2) + off, v = bins[k]!; s += 2 * v + 1; bins[k] = v + 1; }
    return s;
  };
  let best = 0, bs = -1;
  for (let a = -maxDeg; a <= maxDeg + 1e-9; a += 0.25) { const s = score(a); if (s > bs) { bs = s; best = a; } }
  const c = best;
  for (let a = c - 0.3; a <= c + 0.3 + 1e-9; a += 0.02) { const s = score(a); if (s > bs) { bs = s; best = a; } }
  return Math.round(best * 100) / 100;
}
/** Letter-sized components: height within 0.4 to 2.5 letter heights, width up to 5. */
export const letters = (boxes: Box[], L: number) => boxes.filter(b => { const bh = b.y1 - b.y0 + 1, bw = b.x1 - b.x0 + 1; return bh >= 0.4 * L && bh <= 2.5 * L && bw <= 5 * L && b.n >= 4; });
/** The skew of a binary page: projection profile of the ink of every text-sized component (0.3 to 3 letter heights
 * tall, any width). Taking whole components, not only single letters, keeps joined scripts working: Devanagari words
 * hang from one headline and Arabic letters join, so neither has many letter-sized pieces, but both have peaked rows.
 * Large blobs (a dark background, a picture, a frame) and specks are left out. At most about 300,000 ink points. */
export function skewAngle(b: Bin, maxDeg = 8): number {
  const lab = new Int32Array(b.w * b.h), boxes = components(b, lab), L = letterHeight(boxes, b.h);
  if (!L) return 0;
  const keep = new Uint8Array(boxes.length + 1);
  let ink = 0;
  boxes.forEach((x, i) => { const bh = x.y1 - x.y0 + 1; if (bh >= 0.3 * L && bh <= 3 * L && x.n >= 4) { keep[i + 1] = 1; ink += x.n; } });
  const step = Math.max(1, Math.ceil(ink / 300_000)), pts: [number, number][] = [];
  let k = 0;
  for (let i = 0; i < lab.length; i++) if (keep[lab[i]!] && (k++ % step === 0)) pts.push([i % b.w, (i / b.w) | 0]);
  return skewOf(pts, b.w, maxDeg);
}

/** Rotates by `deg` (positive turns the content clockwise, undoing a page that rises to the right), bilinear, on a
 * canvas grown to fit the corners, filled white. */
export function rotate(g: Gray, deg: number): Gray {
  if (Math.abs(deg) < 0.05) return g;
  const { w, h, d } = g, r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const W = Math.ceil(Math.abs(w * c) + Math.abs(h * s)), H = Math.ceil(Math.abs(w * s) + Math.abs(h * c));
  const out = new Uint8Array(W * H).fill(255), cx = w / 2, cy = h / 2, CX = W / 2, CY = H / 2;
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    // Inverse map: output point turned back by -deg.
    const dx = X - CX + 0.5, dy = Y - CY + 0.5, x = c * dx - s * dy + cx - 0.5, y = s * dx + c * dy + cy - 0.5;
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) continue;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const v = (d[y0 * w + x0]! * (1 - fx) + d[y0 * w + x1]! * fx) * (1 - fy) + (d[y1 * w + x0]! * (1 - fx) + d[y1 * w + x1]! * fx) * fy;
    out[Y * W + X] = Math.round(v);
  }
  return { w: W, h: H, d: out };
}

/** Box blur of radius r along rows then columns (twice gives a soft, nearly Gaussian blur). Takes the pixel noise of
 * a phone photo out before thresholding; letters 30 px tall keep their shape. */
export function boxBlur(g: Gray, r: number): Gray {
  if (r < 1) return g;
  const { w, h } = g, tmp = new Uint8Array(w * h), out = new Uint8Array(w * h), n = 2 * r + 1, d = g.d;
  // Window sums are whole numbers, so running them row by row (cache-friendly) gives exactly the same values.
  for (let y = 0; y < h; y++) {
    let s = 0; const row = y * w;
    for (let x = -r; x <= r; x++) s += d[row + Math.min(w - 1, Math.max(0, x))]!;
    for (let x = 0; x < w; x++) { tmp[row + x] = Math.round(s / n); s += d[row + Math.min(w - 1, x + r + 1)]! - d[row + Math.max(0, x - r)]!; }
  }
  const col = new Float64Array(w);
  for (let y = -r; y <= r; y++) { const o = Math.min(h - 1, Math.max(0, y)) * w; for (let x = 0; x < w; x++) col[x]! += tmp[o + x]!; }
  for (let y = 0; y < h; y++) {
    const o = y * w, add = Math.min(h - 1, y + r + 1) * w, sub = Math.max(0, y - r) * w;
    for (let x = 0; x < w; x++) { out[o + x] = Math.round(col[x]! / n); col[x]! += tmp[add + x]! - tmp[sub + x]!; }
  }
  return { w, h, d: out };
}

/** Sauvola's local threshold, T = m * (1 + k * (s / R - 1)) over a win × win window, with integral images of the sum
 * and the sum of squares so each pixel costs the same whatever the window. */
export function sauvola(g: Gray, win: number, k = 0.34, R = 128): Bin {
  // Window sums from an integral image built one row at a time: running column sums over the window's rows, then a
  // prefix sum along the row. Same sums as a full integral image, in O(width) memory instead of two Float64 copies
  // of the page (about 380 MB for a 24-megapixel page).
  const { w, h, d } = g, half = win >> 1, out = new Uint8Array(w * h);
  const col = new Float64Array(w), col2 = new Float64Array(w), P = new Float64Array(w + 1), P2 = new Float64Array(w + 1);
  let ya = 0, yb = 0;
  for (let y = 0; y < h; y++) {
    const na = Math.max(0, y - half), nb = Math.min(h, y + half + 1);
    for (; yb < nb; yb++) for (let x = 0, o = yb * w; x < w; x++) { const v = d[o + x]!; col[x]! += v; col2[x]! += v * v; }
    for (; ya < na; ya++) for (let x = 0, o = ya * w; x < w; x++) { const v = d[o + x]!; col[x]! -= v; col2[x]! -= v * v; }
    for (let x = 0; x < w; x++) { P[x + 1] = P[x]! + col[x]!; P2[x + 1] = P2[x]! + col2[x]!; }
    const rows = yb - ya;
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - half), xb = Math.min(w, x + half + 1), n = rows * (xb - xa);
      const m = (P[xb]! - P[xa]!) / n, sd = Math.sqrt(Math.max(0, (P2[xb]! - P2[xa]!) / n - m * m));
      out[y * w + x] = d[y * w + x]! <= m * (1 + k * (sd / R - 1)) ? 1 : 0;
    }
  }
  return { w, h, d: out };
}

/** Removes specks and scanner borders, and finds the text area. Specks: components under `minArea` pixels. Borders:
 * components that touch the edge and are long (over a third of that side) or large and dense. Returns the cleaned
 * image and the box around what is left, grown by `margin`. */
export function cleanAndCrop(b: Bin, minArea: number, margin: number, area?: [number, number, number, number]): { bin: Bin; crop: [number, number, number, number] } {
  const { w, h } = b, lab = new Int32Array(w * h), boxes = components(b, lab), drop = new Uint8Array(boxes.length + 1);
  boxes.forEach((x, i) => {
    const bw = x.x1 - x.x0 + 1, bh = x.y1 - x.y0 + 1, edge = x.x0 === 0 || x.y0 === 0 || x.x1 === w - 1 || x.y1 === h - 1;
    if (x.n < minArea) drop[i + 1] = 1;
    else if (edge && (bw > w / 3 || bh > h / 3 || (x.n > bw * bh * 0.5 && x.n > minArea * 200))) drop[i + 1] = 1;
    // A frame: the edge of the paper in a photo, or a box drawn round the text (long and mostly empty inside).
    else if ((bw > w / 3 || bh > h / 3) && x.n < bw * bh * 0.08) drop[i + 1] = 1;
  });
  const [ax, ay, aw, ah] = area ?? [0, 0, w, h];
  const d = new Uint8Array(w * h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let p = 0; p < d.length; p++) {
    const l = lab[p]!;
    if (!l || drop[l]) continue;
    const x = p % w, y = (p - x) / w;
    if (x < ax || y < ay || x >= ax + aw || y >= ay + ah) continue;
    d[p] = 1;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return { bin: { w, h, d }, crop: [0, 0, w, h] };
  const cx0 = Math.max(0, x0 - margin), cy0 = Math.max(0, y0 - margin), cx1 = Math.min(w, x1 + 1 + margin), cy1 = Math.min(h, y1 + 1 + margin);
  return { bin: { w, h, d }, crop: [cx0, cy0, cx1 - cx0, cy1 - cy0] };
}

export function cropBin(b: Bin, [x, y, cw, ch]: [number, number, number, number]): Bin {
  const d = new Uint8Array(cw * ch);
  for (let r = 0; r < ch; r++) d.set(b.d.subarray((y + r) * b.w + x, (y + r) * b.w + x + cw), r * cw);
  return { w: cw, h: ch, d };
}

/** Ruling lines: runs of ink at least `minLen` long along rows (horizontal) and columns (vertical), which is a
 * morphological opening with a 1 × minLen line. Neighbouring rows of one thick line merge. Gaps up to `gap` pixels
 * inside a run are bridged (a scanned rule is rarely unbroken). */
export type Rule = { at: number; from: number; to: number; /** Rows (or columns) the rule spans across. */ thick?: number; /** Its first row (or column); `at` is its last. */ top?: number };
export function rules(b: Bin, minLen: number, gap = 2): { hor: Rule[]; ver: Rule[]; mask: Uint8Array } {
  const { w, h, d } = b, mask = new Uint8Array(w * h);
  const scan = (n: number, len: number, get: (i: number, j: number) => number, set: (i: number, j: number) => void) => {
    const found: Rule[] = [];
    for (let i = 0; i < n; i++) {
      let start = -1, last = -1;
      const flush = () => { if (start >= 0 && last - start + 1 >= minLen) { found.push({ at: i, from: start, to: last }); for (let j = start; j <= last; j++) set(i, j); } };
      for (let j = 0; j < len; j++) {
        if (get(i, j)) { if (start < 0 || j - last > gap + 1) { flush(); start = j; } last = j; }
      }
      flush();
    }
    // Merge runs on neighbouring rows that overlap into one rule.
    const merged: Rule[] = [];
    for (const r of found) {
      const m = merged.find(q => r.at - q.at <= 2 && r.from < q.to && r.to > q.from);
      if (m) { m.at = r.at; m.from = Math.min(m.from, r.from); m.to = Math.max(m.to, r.to); m.thick = (m.thick ?? 1) + 1; } else merged.push({ ...r, thick: 1, top: r.at });
    }
    return merged;
  };
  const hor = scan(h, w, (y, x) => d[y * w + x]!, (y, x) => { mask[y * w + x] = 1; });
  const ver = scan(w, h, (x, y) => d[y * w + x]!, (x, y) => { mask[y * w + x] = 1; });
  return { hor, ver, mask };
}

/** The share of a rule's length that has ink just beside it (2 to 3 pixels above or below a horizontal rule, left or
 * right of a vertical one). A printed rule stands clear of the text in its cells, apart from where rules cross; a run
 * made of letters' tops or a script's joined baseline (Arabic, Devanagari's headline) has strokes leaving it all along. */
export function touching(b: Bin, r: Rule, hor: boolean): number {
  const { w, h, d } = b, a = r.top ?? r.at, z = r.at;
  const at = (i: number, j: number) => (hor ? (i >= 0 && i < h ? d[i * w + j]! : 0) : (i >= 0 && i < w ? d[j * w + i]! : 0));
  let n = 0, t = 0;
  for (let j = r.from; j <= r.to; j++) { n++; if (at(a - 2, j) || at(a - 3, j) || at(z + 2, j) || at(z + 3, j)) t++; }
  return n ? t / n : 0;
}

/** A ruled table: at least three horizontal rules and two vertical ones crossing the same area. Returns the table's
 * box, its column edges (x of the vertical rules) and row edges (y of the horizontal rules), or null. */
export type Table = { box: [number, number, number, number]; cols: number[]; rows: number[] };
export function findTable(hor: Rule[], ver: Rule[]): Table | null {
  for (const v of ver) {
    const hs = hor.filter(r => r.from <= v.at + 3 && r.to >= v.at - 3 && r.at >= v.from - 3 && r.at <= v.to + 3);
    if (hs.length < 3) continue;
    const y0 = Math.min(...hs.map(r => r.at)), y1 = Math.max(...hs.map(r => r.at));
    const x0 = Math.min(...hs.map(r => r.from)), x1 = Math.max(...hs.map(r => r.to));
    const vs = ver.filter(r => r.at >= x0 - 3 && r.at <= x1 + 3 && r.from <= y0 + 6 && r.to >= y1 - 6);
    // Only rules inside the table count as row edges.
    const rows = [...new Set(hs.map(r => r.at))].sort((a, b) => a - b);
    const cols = [...new Set(vs.map(r => r.at))].sort((a, b) => a - b);
    // The table's outer edges count as column edges when no rule was kept there (an outer rule at the edge of the
    // text area is not taken), so the first and last columns' words still have a cell.
    if (cols.length && cols[0]! - x0 > 6) cols.unshift(x0);
    if (cols.length && x1 + 1 - cols[cols.length - 1]! > 6) cols.push(x1 + 1);
    if (vs.length >= 2 && cols.length >= 2) return { box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1], cols, rows };
  }
  // Rows ruled but no column rules (common in print, and a photo often loses thin vertical rules): three or more
  // horizontal rules of about the same span, one above the other. The cells are then split at wide gaps.
  const hs = [...hor].sort((a, b) => a.at - b.at);
  for (let i = 0; i < hs.length; i++) {
    const a = hs[i]!, span = a.to - a.from, same = [a];
    for (let j = i + 1; j < hs.length; j++) {
      const b = hs[j]!;
      if (Math.abs(b.from - a.from) <= span * 0.05 && Math.abs(b.to - a.to) <= span * 0.05 && !same.some(q => Math.abs(q.at - b.at) < 6)) same.push(b);
    }
    if (same.length >= 3) {
      const x0 = Math.min(...same.map(r => r.from)), x1 = Math.max(...same.map(r => r.to)), rows = same.map(r => r.at);
      return { box: [x0, rows[0]!, x1 - x0 + 1, rows[rows.length - 1]! - rows[0]! + 1], cols: [x0, x1 + 1], rows };
    }
  }
  return null;
}

/** A word Tesseract read, with its box in the image it was given. */
export type Word = { text: string; conf: number; x0: number; y0: number; x1: number; y1: number };

/** Words inside a ruled table as rows of cells: each word goes to the row between two horizontal rules and the column
 * between two vertical rules that hold its centre; cells are joined with a tab. Rows with no words are left out. */
export function ruledRows(t: Table, words: Word[], gapMin = Infinity): string[] {
  if (t.cols.length <= 2) {
    // No column rules: each row's words, split into cells at gaps wider than gapMin.
    const rtl = words.some(w => /[\u0590-\u08ff]/.test(w.text)), out: string[] = [];
    for (let i = 0; i + 1 < t.rows.length; i++) {
      const ws = words.filter(w => { const c = (w.y0 + w.y1) / 2; return c >= t.rows[i]! && c < t.rows[i + 1]!; }).sort((a, b) => a.x0 - b.x0);
      if (!ws.length) continue;
      const cells: string[][] = [[ws[0]!.text]];
      for (let k = 1; k < ws.length; k++) { if (ws[k]!.x0 - ws[k - 1]!.x1 > gapMin) cells.push([]); cells[cells.length - 1]!.push(ws[k]!.text); }
      out.push((rtl ? cells.reverse().map(c => c.reverse()) : cells).map(c => c.join(' ')).join('\t'));
    }
    return out;
  }
  const rows: string[][][] = Array.from({ length: Math.max(0, t.rows.length - 1) }, () => Array.from({ length: Math.max(1, t.cols.length - 1) }, () => []));
  // A word past the first or last edge goes in the nearest cell: no word is ever dropped.
  const slot = (edges: number[], v: number) => { for (let i = 0; i + 1 < edges.length; i++) if (v >= edges[i]! && v < edges[i + 1]!) return i; return v < edges[0]! ? 0 : Math.max(0, edges.length - 2); };
  // Words keep the order Tesseract read them in (its line order): sorting by the top edge put Devanagari words, whose
  // headline sits higher, ahead of the Latin words on the same line ("/ नाम Name" for "नाम / Name").
  for (const wd of words) {
    const r = slot(t.rows, (wd.y0 + wd.y1) / 2), c = slot(t.cols, (wd.x0 + wd.x1) / 2);
    rows[r]![c]!.push(wd.text);
  }
  // Right-to-left tables (Arabic) list their cells from the right.
  const rtl = words.some(w => /[\u0590-\u08ff]/.test(w.text));
  return rows.filter(r => r.some(c => c.length)).map(r => (rtl ? [...r].reverse() : r).map(c => c.join(' ')).join('\t'));
}

/** Tables without rules, from the words alone: three or more lines in a row whose gaps (wider than `gapMin`) fall at
 * the same places, within `tol` pixels, at two places or more. Returns each such run of lines as cells (split at the
 * shared gaps, joined with a tab), with the index of its first and last line. */
export function alignedRows(lines: Word[][], gapMin: number, tol: number): { first: number; last: number; rows: string[] }[] {
  const gaps = lines.map(ws => {
    const s = [...ws].sort((a, b) => a.x0 - b.x0), g: number[] = [];
    for (let i = 1; i < s.length; i++) if (s[i]!.x0 - s[i - 1]!.x1 > gapMin) g.push((s[i]!.x0 + s[i - 1]!.x1) / 2);
    return g;
  });
  const shared = (a: number[], b: number[]) => a.filter(x => b.some(y => Math.abs(x - y) <= tol));
  const out: { first: number; last: number; rows: string[] }[] = [];
  for (let i = 0; i < lines.length;) {
    let cut = gaps[i]!, j = i + 1;
    while (j < lines.length && cut.length >= 2) { const s = shared(cut, gaps[j]!); if (s.length < 2) break; cut = s; j++; }
    if (j - i >= 3 && cut.length >= 2) {
      const edges = [...cut].sort((a, b) => a - b);
      const rows = lines.slice(i, j).map(ws => {
        const cells: string[][] = Array.from({ length: edges.length + 1 }, () => []);
        for (const wd of [...ws].sort((a, b) => a.x0 - b.x0)) { const m = (wd.x0 + wd.x1) / 2; let c = 0; while (c < edges.length && m > edges[c]!) c++; cells[c]!.push(wd.text); }
        const rtl = ws.some(w => /[\u0590-\u08ff]/.test(w.text));
        return (rtl ? cells.reverse() : cells).map(c => (rtl ? c.reverse() : c).join(' ')).join('\t');
      });
      out.push({ first: i, last: j - 1, rows });
      i = j;
    } else i++;
  }
  return out;
}

/** Binary PGM (P5), which Tesseract's image reader takes as is: no PNG encoder needed in the worker. */
export function toPgm(g: Gray): Uint8Array {
  const head = new TextEncoder().encode(`P5\n${g.w} ${g.h}\n255\n`), out = new Uint8Array(head.length + g.d.length);
  out.set(head); out.set(g.d, head.length);
  return out;
}
export const binToGray = (b: Bin): Gray => ({ w: b.w, h: b.h, d: b.d.map(v => (v ? 0 : 255)) });

/** What the clean-up did, for the page and the tests. */
/** scale: upscale factor; angle: the skew found; turned: the angle the page was turned back by (0 when not); size: the
 * page after upscaling; turnedSize: after turning; crop: the part kept, in the turned page, with the white border added (so it can reach past the page's edges). */
export type PrepInfo = { scale: number; angle: number; turned: number; size: [number, number]; turnedSize: [number, number]; crop: [number, number, number, number]; letter: number; table: Table | null; rulesRemoved: boolean;
  /** Median height of the pieces of ink on the page as given (only pieces in rows, as letters are;
   *  absent with fewer than ten, or when most pieces are specks):
   *  text of 4 px or less is at most 12 px even enlarged three times, and reads badly (round 13 part C, "too small"). */
  inkHeight?: number;
  /** The ruling lines taken out of the image (when rulesRemoved), in the output image, for the segmentation. */
  ruled?: { dir: 'h' | 'v'; x0: number; y0: number; x1: number; y1: number }[] };
/** Where a point of the cleaned page was on the page as given (for showing the source of an OCR answer). */
export function sourcePoint(i: PrepInfo, px: number, py: number): [number, number] {
  let x = px + i.crop[0], y = py + i.crop[1];
  if (i.turned) {
    const r = (i.turned * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const dx = x - i.turnedSize[0] / 2 + 0.5, dy = y - i.turnedSize[1] / 2 + 0.5;
    x = c * dx - s * dy + i.size[0] / 2 - 0.5; y = s * dx + c * dy + i.size[1] / 2 - 0.5;
  }
  return [x / i.scale, y / i.scale];
}
/** The box on the page as given that holds a box [x0, y0, x1, y1] of the cleaned page, as [x, y, w, h] within w0 × h0. */
export function sourceBox(i: PrepInfo, [x0, y0, x1, y1]: [number, number, number, number], w0: number, h0: number): [number, number, number, number] {
  const pts = [sourcePoint(i, x0, y0), sourcePoint(i, x1, y0), sourcePoint(i, x0, y1), sourcePoint(i, x1, y1)];
  const ax = Math.max(0, Math.floor(Math.min(...pts.map(p => p[0])))), ay = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1]))));
  const bx = Math.min(w0, Math.ceil(Math.max(...pts.map(p => p[0])))), by = Math.min(h0, Math.ceil(Math.max(...pts.map(p => p[1]))));
  return [ax, ay, Math.max(1, bx - ax), Math.max(1, by - ay)];
}
export type PrepOptions = { /** Target letter height in pixels (about 300 dpi for 10 pt text). */ letter?: number; /** Largest output area. */ maxArea?: number; binarise?: boolean; /** Blur pixel noise before thresholding (photos; scans are clean enough without). */ denoise?: boolean; /** Sauvola k (higher keeps thinner strokes out). */ k?: number; /** Blur radius as letter height over this (photos). */ blurDiv?: number; /** Smallest kept blob as letter height squared over this. */ speckDiv?: number; /** Even out the lighting (grey output; on unless false). */ flatten?: boolean; /** Largest upscale (default 3). */ maxScale?: number; /** g0 is already contrast-stretched (normalise). */ normalised?: boolean; /** Measurements and scale from the caller (no measuring here). */ given?: Measure & { scale?: number } };

/** The whole clean-up for one page: greyscale in, an image for Tesseract out, with what was done. */
/** What prepare() measures on the page as given (contrast-stretched): letter height, ink height and skew. */
export type Measure = { L0: number; inkHeight: number; angle: number };
export function measure(g: Gray, skew = true): Measure {
  // Letter height from a first Sauvola pass (a global threshold is fooled by dark backgrounds in photos).
  const first = components(sauvola(g, Math.max(15, Math.round(Math.min(g.w, g.h) / 40) | 1)));
  const L0 = letterHeight(first, g.h);
  // Pieces that sit in a row with another of about their height close beside them: letters do, specks of noise mostly
  // don't (round 13 part C, the "too small" check).
  const cand = first.filter(b => b.n >= 3 && b.y1 - b.y0 + 1 >= 3 && b.y1 - b.y0 + 1 <= g.h / 2).sort((a, b) => a.x0 - b.x0);
  const inRow = cand.filter((b, i) => {
    const bh = b.y1 - b.y0 + 1, cy = (b.y0 + b.y1) / 2;
    for (let j = i + 1; j < cand.length && cand[j]!.x0 <= b.x1 + 2 * bh; j++) {
      const o = cand[j]!, oh = o.y1 - o.y0 + 1;
      if (Math.abs((o.y0 + o.y1) / 2 - cy) <= bh / 2 && oh >= bh / 1.5 && oh <= bh * 1.5) return true;
    }
    return false;
  });
  const pieceH = inRow.map(b => b.y1 - b.y0 + 1).sort((a, b) => a - b);
  const inkHeight = pieceH.length >= 10 && pieceH.length >= 0.3 * cand.length ? pieceH[pieceH.length >> 1]! : 0;
  // Skew at the original size: cheaper, and the threshold window there matches the first letter-height estimate.
  const angle = skew && L0 ? skewAngle(sauvola(g, Math.max(15, Math.round(L0 * 2) | 1))) : 0;
  return { L0, inkHeight, angle };
}

export function prepare(g0: Gray, o: PrepOptions = {}): { image: Gray; info: PrepInfo } {
  const target = o.letter ?? 30, maxArea = o.maxArea ?? 24_000_000;
  let g = o.normalised ? g0 : normalise(g0);
  const { L0, inkHeight, angle } = o.given ?? measure(g);
  let scale: number;
  if (o.given?.scale !== undefined) {
    // The page plan's layout copy (engines/ocrprep/index.ts): a scale chosen by the caller, up or down.
    scale = o.given.scale;
    if (Math.abs(scale - 1) > 0.01) g = resize(g, Math.max(1, Math.round(g.w * scale)), Math.max(1, Math.round(g.h * scale))); else scale = 1;
  } else {
    scale = L0 ? Math.min(o.maxScale ?? 3, Math.max(1, target / L0)) : 1;
    scale = Math.min(scale, Math.sqrt(maxArea / (g.w * g.h)));
    if (scale > 1.1) g = resize(g, Math.round(g.w * scale), Math.round(g.h * scale)); else scale = 1;
  }
  let L = Math.round((L0 || 20) * scale), win = Math.max(15, Math.round(L * 2) | 1);
  const size: [number, number] = [g.w, g.h], turned = Math.abs(angle) >= 0.1 ? angle : 0;
  if (turned) g = rotate(g, turned);
  // A soft blur against pixel noise (radius a twelfth of a letter), for the threshold only.
  const k = o.k ?? 0.34, r = o.denoise === false || o.blurDiv === 0 ? 0 : Math.round(L / (o.blurDiv ?? 12));
  let bin = sauvola(r ? boxBlur(boxBlur(g, r), r) : g, win, k);
  const lab = new Int32Array(g.w * g.h), boxes = components(bin, lab);
  const ll = lineLetters(boxes, g.h);
  L = ll.h || L;
  // The text area: the box round the letters that sit in rows (a title or a line's last word is never cut).
  const near = ll.near.filter(b => { const bh = b.y1 - b.y0 + 1; return bh >= 0.5 * L && bh <= 4 * L; });
  const area = textArea(near.length >= 20 ? near : letters(boxes, L), g.w, g.h, Math.round(L * 2));
  // Rules from the unblurred threshold: a 1 px rule fades under the blur. Gaps up to a third of a letter are bridged:
  // a photographed rule breaks up under noise and blur. A rule counts when it is thin and stands clear of text (see
  // touching): a photo's page edge against a dark desk is thick, and letters' tops or a joined baseline touch strokes.
  const rb = r ? sauvola(g, win, k) : bin;
  const tr = rules(rb, Math.max(L * 8, Math.round(Math.min(g.w, g.h) / 12)), Math.max(2, Math.round(L / 3)));
  const thin = Math.max(4, Math.round(L / 4));
  const clear = (q: Rule, hor: boolean) => (q.thick ?? 1) <= thin && touching(rb, q, hor) < 0.25;
  // A table's outer rules can lie past its letters (cell padding), so the area grows to take in rules that meet it.
  const meets = (q: Rule, hor: boolean) => hor
    ? q.at >= area[1] - 2 * L && q.at <= area[1] + area[3] + 2 * L && q.from < area[0] + area[2] && q.to > area[0]
    : q.at >= area[0] - 2 * L && q.at <= area[0] + area[2] + 2 * L && q.from < area[1] + area[3] && q.to > area[1];
  const hk = tr.hor.filter(q => clear(q, true) && meets(q, true)), vk = tr.ver.filter(q => clear(q, false) && meets(q, false));
  let [ax0, ay0, ax1, ay1] = [area[0], area[1], area[0] + area[2], area[1] + area[3]];
  // Letters that touch a thin line (a card's edge, an underline at the bottom of the image) join it into one long piece
  // that is no letter, so the area above left them out and the crop cut them off (Sebin 12-16, item 5: "MASKED SAMPLE"
  // flush with the card's edge). With the lines' own ink taken out, their letters count too; the crop is never tighter
  // than the outermost text.
  const joined = [...tr.hor.filter(q => (q.thick ?? 1) <= thin && !clear(q, true)).map(q => [q, true] as const), ...tr.ver.filter(q => (q.thick ?? 1) <= thin && !clear(q, false)).map(q => [q, false] as const)];
  if (joined.length) {
    const d = bin.d.slice();
    for (const [q, hor] of joined) for (let a = q.top ?? q.at; a <= q.at; a++) for (let b = q.from; b <= q.to; b++) d[hor ? a * g.w + b : b * g.w + a] = 0;
    const bx = components({ w: g.w, h: g.h, d }), l2 = lineLetters(bx, g.h);
    const near2 = l2.near.filter(b => { const bh = b.y1 - b.y0 + 1; return bh >= 0.5 * L && bh <= 4 * L; });
    const a2 = textArea(near2.length >= 20 ? near2 : letters(bx, L), g.w, g.h, Math.round(L * 2));
    if (a2[2] < g.w || a2[3] < g.h || a2[0] > 0 || a2[1] > 0) { ax0 = Math.min(ax0, a2[0]); ay0 = Math.min(ay0, a2[1]); ax1 = Math.max(ax1, a2[0] + a2[2]); ay1 = Math.max(ay1, a2[1] + a2[3]); }
  }
  for (const q of hk) { ax0 = Math.min(ax0, q.from - L); ax1 = Math.max(ax1, q.to + 1 + L); ay0 = Math.min(ay0, q.at - L); ay1 = Math.max(ay1, q.at + 1 + L); }
  for (const q of vk) { ay0 = Math.min(ay0, q.from - L); ay1 = Math.max(ay1, q.to + 1 + L); ax0 = Math.min(ax0, q.at - L); ax1 = Math.max(ax1, q.at + 1 + L); }
  ax0 = Math.max(0, ax0); ay0 = Math.max(0, ay0); ax1 = Math.min(g.w, ax1); ay1 = Math.min(g.h, ay1);
  const crop: [number, number, number, number] = [ax0, ay0, ax1 - ax0, ay1 - ay0];
  const inside = (q: Rule, hor: boolean) => (hor
    ? q.at > crop[1] && q.at < crop[1] + crop[3] && q.from >= crop[0] && q.to <= crop[0] + crop[2]
    : q.at > crop[0] && q.at < crop[0] + crop[2] && q.from >= crop[1] && q.to <= crop[1] + crop[3]);
  const table = findTable(hk.filter(q => inside(q, true)), vk.filter(q => inside(q, false)));
  // Ruling lines read as rows of 'l' and '_' or join letters, so they are taken out before OCR (the table's cells
  // are found from the rules' positions, kept in `table`).
  // Only the kept rules' own ink is taken out (never letters' tops that happened to make a long run elsewhere).
  let rulesRemoved = false;
  const mask = new Uint8Array(g.w * g.h);
  if (table) {
    for (const q of hk) for (let y = q.top ?? q.at; y <= q.at; y++) for (let x = q.from; x <= q.to; x++) if (rb.d[y * g.w + x]) mask[y * g.w + x] = 1;
    for (const q of vk) for (let x = q.top ?? q.at; x <= q.at; x++) for (let y = q.from; y <= q.to; y++) if (rb.d[y * g.w + x]) mask[y * g.w + x] = 1;
    const d = bin.d.slice(); for (let i = 0; i < d.length; i++) if (mask[i]) d[i] = 0; bin = { ...bin, d }; rulesRemoved = true;
  }
  // Specks only matter for the binarised output; the grey output (the page plan) skips this pass.
  const clean = o.binarise === false ? bin : cleanAndCrop(bin, Math.max(2, Math.round((L * L) / (o.speckDiv ?? 120))), 0, crop).bin;
  let grey = g;
  if (table && o.binarise === false) {
    // The grey page loses its rules too (one pixel round them), or Tesseract takes the ruled area for a picture.
    const d = g.d.slice();
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (mask[y * g.w + x]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < g.h && xx >= 0 && xx < g.w) d[yy * g.w + xx] = 255;
    }
    grey = { ...g, d };
  }
  // A white border round the text: Tesseract misreads letters that touch, or nearly touch, the image's edge.
  const pad = Math.max(16, L);
  const image = padWhite(o.binarise === false ? (o.flatten === false ? cropGray(grey, crop) : normalise(flatten(cropGray(grey, crop), Math.max(8, 2 * L)))) : binToGray(cropBin(clean, crop)), pad);
  const at: [number, number, number, number] = [crop[0] - pad, crop[1] - pad, crop[2] + 2 * pad, crop[3] + 2 * pad];
  if (table) { table.box = [table.box[0] - at[0], table.box[1] - at[1], table.box[2], table.box[3]]; table.cols = table.cols.map(x => x - at[0]); table.rows = table.rows.map(y => y - at[1]); }
  const ruled = rulesRemoved ? [
    ...hk.map(q => ({ dir: 'h' as const, x0: q.from - at[0], x1: q.to + 1 - at[0], y0: (q.top ?? q.at) - at[1], y1: q.at + 1 - at[1] })),
    ...vk.map(q => ({ dir: 'v' as const, x0: (q.top ?? q.at) - at[0], x1: q.at + 1 - at[0], y0: q.from - at[1], y1: q.to + 1 - at[1] })),
  ] : undefined;
  return { image, info: { scale, angle, turned, size, turnedSize: [g.w, g.h], crop: at, letter: L, table, rulesRemoved, ...(inkHeight ? { inkHeight } : {}), ...(ruled ? { ruled } : {}) } };
}
/** Even lighting: each pixel divided by the paper's brightness around it, so a photo's shadow or a dark corner turns
 * white and only the ink stays dark. The paper's brightness is the brightest pixel in each block of `s` × `s` (a block
 * twice a letter tall always holds some paper), smoothed over the neighbouring blocks and interpolated. */
export function flatten(g: Gray, s: number): Gray {
  const { w, h, d } = g, gw = Math.ceil(w / s), gh = Math.ceil(h / s), m = new Float32Array(gw * gh);
  // The brightest pixel after a small blur, so a single bright noise pixel is not taken for the paper.
  const b = boxBlur(boxBlur(g, 2), 2).d;
  const XI = new Int32Array(w); for (let x = 0; x < w; x++) XI[x] = (x / s) | 0;
  for (let y = 0; y < h; y++) { const o = ((y / s) | 0) * gw, row = y * w; for (let x = 0; x < w; x++) { const i = o + XI[x]!, v = b[row + x]!; if (v > m[i]!) m[i] = v; } }
  // A block that is all ink (a heavy title) takes the brightest of its neighbours, then the grid is softened.
  const mx = new Float32Array(gw * gh), sm = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let v = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < gh && xx >= 0 && xx < gw) v = Math.max(v, m[yy * gw + xx]!); } mx[y * gw + x] = v; }
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let v = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < gh && xx >= 0 && xx < gw) { v += mx[yy * gw + xx]!; n++; } } sm[y * gw + x] = v / n; }
  const out = new Uint8Array(w * h);
  const X0 = new Int32Array(w), X1 = new Int32Array(w), TX = new Float64Array(w);
  for (let x = 0; x < w; x++) { const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / s - 0.5)), x0 = Math.floor(fx); X0[x] = x0; X1[x] = Math.min(gw - 1, x0 + 1); TX[x] = fx - x0; }
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / s - 0.5)), y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const x0 = X0[x]!, x1 = X1[x]!, tx = TX[x]!;
      const bg = (sm[y0 * gw + x0]! * (1 - tx) + sm[y0 * gw + x1]! * tx) * (1 - ty) + (sm[y1 * gw + x0]! * (1 - tx) + sm[y1 * gw + x1]! * tx) * ty;
      out[y * w + x] = bg > 0 ? Math.min(255, Math.round((d[y * w + x]! * 255) / bg)) : 255;
    }
  }
  return { w, h, d: out };
}
export function padWhite(g: Gray, p: number): Gray {
  const W = g.w + 2 * p, H = g.h + 2 * p, d = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < g.h; y++) d.set(g.d.subarray(y * g.w, (y + 1) * g.w), (y + p) * W + p);
  return { w: W, h: H, d };
}
/** The box holding the letters that sit in words, grown by `margin` (a title or a line's last word is never cut). */
export function textArea(lt: Box[], w: number, h: number, margin: number): [number, number, number, number] {
  if (lt.length < 20) return [0, 0, w, h];
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (const b of lt) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin); x1 = Math.min(w, x1 + 1 + margin); y1 = Math.min(h, y1 + 1 + margin);
  return [x0, y0, x1 - x0, y1 - y0];
}
export function cropGray(g: Gray, [x, y, cw, ch]: [number, number, number, number]): Gray {
  const d = new Uint8Array(cw * ch);
  for (let r = 0; r < ch; r++) d.set(g.d.subarray((y + r) * g.w + x, (y + r) * g.w + x + cw), r * cw);
  return { w: cw, h: ch, d };
}
