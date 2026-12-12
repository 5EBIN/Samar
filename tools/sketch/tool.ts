import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

/** The demo works on the photo shrunk to 1600 px on its longer side. */
export const WORK_SIDE = 1600;

export const Options = z.object({
  sensitivity: z.number().int().min(3).max(35).default(12),
  speck: z.number().int().min(0).max(80).default(12),
  format: z.enum(['png', 'svg']).default('png'),
}).strict();
export type Options = z.input<typeof Options>;

export type Ink = { w: number; h: number; ink: Uint8Array };

/** Brightness of each pixel (Rec. 601 weights), from RGBA bytes drawn on white. */
export function grayOf(rgba: Uint8Array, w: number, h: number): Float32Array {
  if (rgba.length !== w * h * 4) throw new ToolError('The image could not be read.');
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
  return g;
}

/**
 * The demo's cleaner. A pixel is ink when it is darker than the local average by more than `sens` (0.03 to 0.35), so
 * paper colour, gradients and shadows drop out. The window is a square of radius max(8, longer side / 40), averaged with
 * an integral image. Then 4-connected ink blobs smaller than `speck` pixels are removed.
 */
export function cleanInk(g: Float32Array, w: number, h: number, sens: number, speck: number): Ink {
  const W1 = w + 1, I = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) { let rs = 0; for (let x = 0; x < w; x++) { rs += g[y * w + x]!; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1]! + rs; } }
  const R = Math.max(8, Math.round(Math.max(w, h) / 40)), ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1);
      const m = (I[y1 * W1 + x1]! - I[y0 * W1 + x1]! - I[y1 * W1 + x0]! + I[y0 * W1 + x0]!) / ((x1 - x0) * (y1 - y0));
      ink[y * w + x] = g[y * w + x]! < m * (1 - sens) ? 1 : 0;
    }
  }
  if (speck > 0) {
    const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), comp = new Int32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (!ink[i] || seen[i]) continue;
      let sp = 0, n = 0;
      stack[sp++] = i; seen[i] = 1;
      while (sp) {
        const p = stack[--sp]!, px = p % w, py = (p / w) | 0;
        comp[n++] = p;
        if (px > 0 && ink[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (px < w - 1 && ink[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (py > 0 && ink[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
        if (py < h - 1 && ink[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
      }
      if (n < speck) for (let k = 0; k < n; k++) ink[comp[k]!] = 0;
    }
  }
  return { w, h, ink };
}

/** Ramer-Douglas-Peucker on an open polyline, without recursion so a long outline can't overflow the stack. Same points as the demo's recursive version. */
export function simplify(pts: [number, number][], e: number): [number, number][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length), todo: [number, number][] = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop()!;
    if (b - a < 2) continue;
    const [ax, ay] = pts[a]!, [bx, by] = pts[b]!, L = Math.hypot(bx - ax, by - ay) || 1;
    let mx = 0, ix = 0;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - pts[i]![1]) - (ax - pts[i]![0]) * (by - ay)) / L; if (d > mx) { mx = d; ix = i; } }
    if (mx > e) { keep[ix] = 1; todo.push([a, ix], [ix, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * The demo's tracer: every ink pixel edge that borders paper becomes a unit edge, edges are chained into closed
 * outlines, and each outline is simplified in two halves at 0.9 px. Filled with the even-odd rule, holes stay holes.
 */
export function trace({ w, h, ink }: Ink): { d: string; loops: number } {
  const W1 = w + 1, out = new Map<number, number[]>();
  const add = (a: number, b: number) => { const l = out.get(a); if (l) l.push(b); else out.set(a, [b]); };
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && ink[y * w + x] === 1;
  const v = (X: number, Y: number) => Y * W1 + X;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!ink[y * w + x]) continue;
    if (!on(x, y - 1)) add(v(x, y), v(x + 1, y));
    if (!on(x + 1, y)) add(v(x + 1, y), v(x + 1, y + 1));
    if (!on(x, y + 1)) add(v(x + 1, y + 1), v(x, y + 1));
    if (!on(x - 1, y)) add(v(x, y + 1), v(x, y));
  }
  const parts: string[] = [];
  let loops = 0;
  for (const [start] of out) {
    while (out.get(start)?.length) {
      const pts: [number, number][] = [];
      let cur = start;
      do {
        const nx = out.get(cur);
        if (!nx?.length) break;
        const nxt = nx.pop()!;
        if (!nx.length) out.delete(cur);
        pts.push([cur % W1, (cur / W1) | 0]);
        cur = nxt;
      } while (cur !== start);
      if (pts.length < 4) continue;
      pts.push(pts[0]!);
      const half = pts.length >> 1;
      const sp = [...simplify(pts.slice(0, half + 1), 0.9).slice(0, -1), ...simplify(pts.slice(half), 0.9)];
      parts.push('M' + sp.map(p => p[0] + ' ' + p[1]).join('L') + 'Z');
      loops++;
    }
  }
  return { d: parts.join(''), loops };
}

export const shapes = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'shape' : 'shapes'}`;
export const NO_LINES = 'No lines found. Raise Line sensitivity or lower Remove specks.';

export const svgText = (w: number, h: number, d: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#fff"/><path fill="#111" fill-rule="evenodd" d="${d}"/></svg>`;

export const sketch: ToolDef<Options> = {
  id: 'sketch',
  engines: ['canvas'],
  accepts: ['image/'],
  limits: { maxBytes: 100 * 1048576, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts), f = files[0];
    if (!f) throw new ToolError('Add a photo of a sketch.');
    const px = await ctx.run('canvas', { op: 'pixels', image: f.bytes.slice(0), maxSide: WORK_SIDE });
    const res = cleanInk(grayOf(px.bytes!, px.width, px.height), px.width, px.height, o.sensitivity / 100, o.speck);
    const inked = res.ink.reduce((s, x) => s + x, 0);
    if (o.format === 'svg') {
      const t = trace(res), text = svgText(res.w, res.h, t.d), bytes = new TextEncoder().encode(text);
      return { files: [{ name: baseName(f.name) + '.svg', type: 'image/svg+xml', bytes }], message: inked ? `${shapes(t.loops)} · ${kb(bytes.length)} SVG` : NO_LINES, kind: inked ? 'ok' : 'warn', stats: { width: res.w, height: res.h, loops: t.loops, inked } };
    }
    const png = await ctx.run('canvas', { op: 'ink', ink: res.ink, w: res.w, h: res.h });
    return { files: [{ name: baseName(f.name) + '-clean.png', type: 'image/png', bytes: png.bytes! }], message: inked ? `${res.w}×${res.h}px` : NO_LINES, kind: inked ? 'ok' : 'warn', stats: { width: res.w, height: res.h, inked } };
  },
};
