// PaddleOCR (PP-OCR) pre- and post-processing, our own TypeScript (Sebin 12-16, OCR Part 3). The steps follow
// PaddleOCR's own inference code (Apache-2.0): DetResizeForTest and NormalizeImage for the finder, DBPostProcess for its
// boxes, RecResizeImg for the readers and CTCLabelDecode for their text. Nothing here is a model: the models only map
// pixels to probabilities. Images are RGBA; PaddleOCR feeds its models BGR, so the channels are swapped here.

export type PBox = { x0: number; y0: number; x1: number; y1: number };
export type DetBox = PBox & { score: number };

const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

/** Bilinear sample of channel c at (x, y) in an RGBA image. */
function sample(rgba: Uint8Array, w: number, h: number, x: number, y: number, c: number): number {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x))), y0 = Math.max(0, Math.min(h - 1, Math.floor(y)));
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const p = (xx: number, yy: number) => rgba[(yy * w + xx) * 4 + c]!;
  return (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
}

/** The finder's input: the image scaled by `scale` (area-averaged when shrinking), padded to multiples of 32 with
 *  black (PaddleOCR pads with zeros after normalising; here the pad is the normalised value of 0), normalised, BGR, NCHW. */
export function detTensor(rgba: Uint8Array, w: number, h: number, scale: number): { data: Float32Array; W: number; H: number; rw: number; rh: number } {
  const rw = Math.max(32, Math.round(w * scale)), rh = Math.max(32, Math.round(h * scale));
  const W = Math.ceil(rw / 32) * 32, H = Math.ceil(rh / 32) * 32, n = W * H, data = new Float32Array(3 * n);
  const sx = w / rw, sy = h / rh, k = Math.max(1, Math.floor(Math.min(sx, sy)));
  for (let c = 0; c < 3; c++) {
    // BGR: plane 0 is blue (channel 2), with PaddleOCR's first mean and std.
    const src = 2 - c, m = MEAN[c]!, s = STD[c]!, plane = c * n, pad = (0 - m) / s;
    data.fill(pad, plane, plane + n);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      let v: number;
      if (k > 1) { // shrinking: average a k×k block
        let t = 0; const bx = Math.floor(x * sx), by = Math.floor(y * sy);
        for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) t += rgba[(Math.min(h - 1, by + dy) * w + Math.min(w - 1, bx + dx)) * 4 + src]!;
        v = t / (k * k);
      } else v = sample(rgba, w, h, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5, src);
      data[plane + y * W + x] = (v / 255 - m) / s;
    }
  }
  return { data, W, H, rw, rh };
}

/** DBPostProcess: the probability map thresholded at `thresh`, each piece's box (axis-aligned: pages are upright by now)
 *  kept when its mean probability is at least `boxThresh`, grown by DB's unclip (area × ratio / perimeter on each side),
 *  in the original image's pixels. */
export function dbBoxes(prob: Float32Array, W: number, H: number, rw: number, rh: number, w: number, h: number,
  o: { thresh?: number; boxThresh?: number; unclip?: number; minSide?: number } = {}): DetBox[] {
  const thresh = o.thresh ?? 0.3, boxThresh = o.boxThresh ?? 0.6, unclip = o.unclip ?? 1.5, minSide = o.minSide ?? 3;
  const lab = new Int32Array(W * H), out: DetBox[] = [], stack: number[] = [];
  let id = 0;
  for (let s = 0; s < rh * W; s++) {
    const sx = s % W; if (sx >= rw || lab[s] || prob[s]! <= thresh) continue;
    id++; lab[s] = id; stack.push(s);
    let x0 = W, y0 = H, x1 = -1, y1 = -1, sum = 0, n = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % W, y = (p - x) / W;
      sum += prob[p]!; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [p - 1, p + 1, p - W, p + W]) {
        if (q < 0 || q >= rh * W) continue;
        const qx = q % W; if (qx >= rw || Math.abs(qx - x) > 1 || lab[q] || prob[q]! <= thresh) continue;
        lab[q] = id; stack.push(q);
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < minSide) continue;
    const score = sum / n;
    if (score < boxThresh) continue;
    const d = (bw * bh * unclip) / (2 * (bw + bh));
    const fx = w / rw, fy = h / rh;
    out.push({ x0: Math.max(0, (x0 - d) * fx), y0: Math.max(0, (y0 - d) * fy), x1: Math.min(w, (x1 + 1 + d) * fx), y1: Math.min(h, (y1 + 1 + d) * fy), score });
  }
  return out;
}

/** RecResizeImg for one line: the crop scaled to `height` (48) keeping its shape, normalised to -1..1, BGR, NCHW.
 *  Lines wider than `maxW` are squeezed to it. */
export function recTensor(rgba: Uint8Array, w: number, h: number, b: PBox, height = 48, maxW = 3200): { data: Float32Array; W: number } {
  const bw = Math.max(1, b.x1 - b.x0), bh = Math.max(1, b.y1 - b.y0);
  const W = Math.max(8, Math.min(maxW, Math.ceil((height * bw) / bh))), n = W * height, data = new Float32Array(3 * n);
  const sx = bw / W, sy = bh / height;
  for (let c = 0; c < 3; c++) {
    const src = 2 - c, plane = c * n;
    for (let y = 0; y < height; y++) for (let x = 0; x < W; x++) {
      // Area average when the crop is larger than the reader's input, bilinear when smaller.
      let v: number;
      if (sx > 1.5 || sy > 1.5) {
        const xa = b.x0 + x * sx, ya = b.y0 + y * sy, nx = Math.max(1, Math.round(sx)), ny = Math.max(1, Math.round(sy));
        let t = 0; for (let dy = 0; dy < ny; dy++) for (let dx = 0; dx < nx; dx++) t += rgba[(Math.min(h - 1, Math.floor(ya + dy)) * w + Math.min(w - 1, Math.floor(xa + dx))) * 4 + src]!;
        v = t / (nx * ny);
      } else v = sample(rgba, w, h, b.x0 + (x + 0.5) * sx - 0.5, b.y0 + (y + 0.5) * sy - 0.5, src);
      data[plane + y * W + x] = v / 127.5 - 1;
    }
  }
  return { data, W };
}

/** The reader's dictionary: one character per line (the file as PaddleOCR ships it). Index 0 of the output is CTC's
 *  blank, so character i of the file is output i + 1. A dictionary one short of the output gets a space at the end
 *  (PaddleOCR's use_space_char). */
export function dictionary(text: string, classes: number): string[] {
  const d = text.split(/\r?\n/);
  if (d[d.length - 1] === '') d.pop();
  // Some copies keep the blank's place as an empty first line; the model's class 0 is the blank either way.
  if (d[0] === '' && d.length >= classes - 1) d.shift();
  if (d.length === classes - 2) d.push(' ');
  return d;
}

export type Decoded = { text: string; conf: number; words: { text: string; conf: number }[] };
/** CTCLabelDecode, greedy: the most likely class at each step, repeats and blanks dropped. Confidence: the mean of the
 *  kept characters' probabilities (PaddleOCR's), and per word (characters between spaces). */
export function ctcDecode(p: Float32Array, T: number, C: number, dict: string[]): Decoded {
  let prev = -1, text = '';
  const probs: number[] = [], words: { text: string; conf: number }[] = [];
  let wt = '', wp: number[] = [];
  const endWord = () => { if (wt.trim()) words.push({ text: wt.trim(), conf: wp.reduce((s, v) => s + v, 0) / wp.length }); wt = ''; wp = []; };
  for (let t = 0; t < T; t++) {
    let best = 0, bp = -1;
    for (let c = 0; c < C; c++) { const v = p[t * C + c]!; if (v > bp) { bp = v; best = c; } }
    if (best !== 0 && best !== prev) {
      const ch = dict[best - 1] ?? '';
      text += ch; probs.push(bp);
      if (ch === ' ') endWord(); else { wt += ch; wp.push(bp); }
    }
    prev = best;
  }
  endWord();
  return { text: text.trim(), conf: probs.length ? probs.reduce((s, v) => s + v, 0) / probs.length : 0, words };
}
