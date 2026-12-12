import { describe, expect, it } from 'vitest';
import { cleanInk, grayOf, NO_LINES, simplify, sketch, svgText, trace, type Ink } from '@/tools/sketch/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

type P = [number, number];
/** The demo's recursive simplifier, word for word, as the reference. */
const rdpDemo = (pts: P[], e: number): P[] => {
  if (pts.length < 3) return pts;
  let mx = 0, ix = 0;
  const [ax, ay] = pts[0]!, [bx, by] = pts[pts.length - 1]!, L = Math.hypot(bx - ax, by - ay) || 1;
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((bx - ax) * (ay - pts[i]![1]) - (ax - pts[i]![0]) * (by - ay)) / L; if (d > mx) { mx = d; ix = i; } }
  return mx > e ? [...rdpDemo(pts.slice(0, ix + 1), e).slice(0, -1), ...rdpDemo(pts.slice(ix), e)] : [pts[0]!, pts[pts.length - 1]!];
};
/** The demo's tracer, word for word apart from types, as the reference. */
function traceDemo({ w, h, ink }: Ink) {
  const W1 = w + 1, out = new Map<number, number[]>(), add = (a: number, b: number) => { (out.get(a) || out.set(a, []).get(a)!).push(b); }, on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && ink[y * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!ink[y * w + x]) continue; const v = (X: number, Y: number) => Y * W1 + X; if (!on(x, y - 1)) add(v(x, y), v(x + 1, y)); if (!on(x + 1, y)) add(v(x + 1, y), v(x + 1, y + 1)); if (!on(x, y + 1)) add(v(x + 1, y + 1), v(x, y + 1)); if (!on(x - 1, y)) add(v(x, y + 1), v(x, y)); }
  let dpath = '', loops = 0;
  for (const [start] of out) { while (out.get(start) && out.get(start)!.length) { const pts: P[] = []; let cur = start; do { const nx = out.get(cur); if (!nx || !nx.length) break; const nxt = nx.pop()!; if (!nx.length) out.delete(cur); pts.push([cur % W1, (cur / W1) | 0]); cur = nxt; } while (cur !== start); if (pts.length < 4) continue; pts.push(pts[0]!); const half = pts.length >> 1, sp = [...rdpDemo(pts.slice(0, half + 1), 0.9).slice(0, -1), ...rdpDemo(pts.slice(half), 0.9)]; dpath += 'M' + sp.map(p => p[0] + ' ' + p[1]).join('L') + 'Z'; loops++; } }
  return { d: dpath, loops };
}
let seed = 1;
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
/** RGBA for a w×h image from a brightness function. */
const rgba = (w: number, h: number, f: (x: number, y: number) => number) => {
  const b = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = f(x, y), i = (y * w + x) * 4; b[i] = b[i + 1] = b[i + 2] = v; b[i + 3] = 255; }
  return b;
};
const grid = (rows: string[]): Ink => ({ w: rows[0]!.length, h: rows.length, ink: Uint8Array.from(rows.join('').split(''), c => (c === '#' ? 1 : 0)) });

describe('Sketch to clean line art', () => {
  it('keeps a pen line and drops the paper gradient and shadow around it', () => {
    // Paper from 235 to 135 left to right, with a darker shadow band, and a 3-pixel pen line at 70.
    const w = 240, h = 120, g = grayOf(rgba(w, h, (x, y) => (y >= 60 && y < 63 ? 70 : 235 - x * 0.42 - (x > 150 && x < 190 ? 25 : 0))), w, h);
    const { ink } = cleanInk(g, w, h, 0.12, 12);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) expect([x, y, ink[y * w + x]]).toEqual([x, y, y >= 60 && y < 63 ? 1 : 0]);
  });
  it('removes specks smaller than the size given, and nothing at 0', () => {
    const w = 60, h = 60, g = grayOf(rgba(w, h, (x, y) => ((x === 10 || x === 11) && y === 10) || (x === 40 && y >= 30 && y < 50) ? 20 : 230), w, h);
    const dot = (r: Ink) => r.ink[10 * w + 10]! + r.ink[10 * w + 11]!, line = (r: Ink) => r.ink.reduce((s, v) => s + v, 0) - dot(r);
    for (const [speck, dots, lines] of [[0, 2, 20], [2, 2, 20], [3, 0, 20], [20, 0, 20], [21, 0, 0]] as const) {
      const r = cleanInk(g, w, h, 0.12, speck);
      expect([speck, dot(r), line(r)]).toEqual([speck, dots, lines]);
    }
  });
  it('simplifies outlines exactly as the demo did, without recursion', () => {
    for (let t = 0; t < 300; t++) {
      const n = 2 + Math.floor(rand() * 60), pts: P[] = Array.from({ length: n }, () => [Math.floor(rand() * 40), Math.floor(rand() * 40)]);
      expect(simplify(pts, 0.9)).toEqual(rdpDemo(pts, 0.9));
    }
    // A long staircase that the recursive version would split thousands of levels deep.
    const stairs: P[] = Array.from({ length: 200_000 }, (_, i) => [i, i * i / 1e5]);
    expect(simplify(stairs, 0.9).length).toBeLessThan(2000);
  });
  it('traces outlines exactly as the demo did: one loop for a block, two for a ring, even-odd holes', () => {
    expect(trace(grid(['....', '.##.', '.##.', '....']))).toEqual({ d: 'M1 1L3 1L3 3L1 3L1 1Z', loops: 1 });
    const ring = trace(grid(['#####', '#...#', '#...#', '#####']));
    expect(ring.loops).toBe(2);
    expect(trace(grid(['...', '...']))).toEqual({ d: '', loops: 0 });
    for (let t = 0; t < 200; t++) {
      const w = 3 + Math.floor(rand() * 25), h = 3 + Math.floor(rand() * 25), p = rand();
      const ink: Ink = { w, h, ink: Uint8Array.from({ length: w * h }, () => (rand() < p ? 1 : 0)) };
      expect(trace(ink)).toEqual(traceDemo(ink));
    }
    expect(svgText(4, 3, 'M0 0Z')).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3" width="4" height="3"><rect width="100%" height="100%" fill="#fff"/><path fill="#111" fill-rule="evenodd" d="M0 0Z"/></svg>');
  });
  it('saves a clean PNG or an SVG named after the photo, and warns when no lines are found', async () => {
    const seen: Record<string, unknown>[] = [];
    const w = 120, h = 80, px = rgba(w, h, (x, y) => (y === 40 && x > 10 && x < 110) || (x === 60 && y > 10 && y < 70) ? 30 : 225);
    const ctx = fakeCtx({ 'canvas:pixels': () => ({ bytes: px.slice(), width: w, height: h, type: 'raw/rgba' }), 'canvas:ink': () => ({ bytes: new Uint8Array([137, 80]), width: w, height: h, type: 'image/png' }) }, seen);
    const photo = inFile('house study.jpg', new Uint8Array(10), 'image/jpeg');
    const png = await sketch.pipeline(ctx, [photo], {});
    expect(seen[0]).toMatchObject({ op: 'pixels', maxSide: 1600 });
    expect(seen[1]).toMatchObject({ op: 'ink', w, h });
    expect(png).toMatchObject({ kind: 'ok', message: '120×80px', files: [{ name: 'house study-clean.png', type: 'image/png' }] });
    const svg = await sketch.pipeline(ctx, [photo], { format: 'svg', sensitivity: 20, speck: 0 });
    expect(svg).toMatchObject({ kind: 'ok', files: [{ name: 'house study.svg', type: 'image/svg+xml' }] });
    expect(svg.message).toMatch(/^1 shape · \d+ B SVG$/);
    expect(new TextDecoder().decode(svg.files[0]!.bytes)).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 120 80"[^>]*><rect [^>]+\/><path fill="#111" fill-rule="evenodd" d="M[\d LMZ]+"\/><\/svg>$/);
    const blank = fakeCtx({ 'canvas:pixels': () => ({ bytes: rgba(w, h, () => 240), width: w, height: h, type: 'raw/rgba' }), 'canvas:ink': () => ({ bytes: new Uint8Array(1), width: w, height: h }) });
    expect(await sketch.pipeline(blank, [photo], {})).toMatchObject({ kind: 'warn', message: NO_LINES });
  });
  it('validates options and input', async () => {
    const ctx = fakeCtx({});
    await expect(sketch.pipeline(ctx, [], {})).rejects.toThrow('Add a photo of a sketch.');
    await expect(sketch.pipeline(ctx, [inFile('a.pdf', new Uint8Array(4), 'application/pdf')], {})).rejects.toThrow('not a supported file');
    const img = inFile('a.jpg', new Uint8Array(4), 'image/jpeg');
    await expect(sketch.pipeline(ctx, [img, img], {})).rejects.toThrow();
    for (const bad of [{ sensitivity: 2 }, { sensitivity: 36 }, { speck: 81 }, { speck: 1.5 }, { format: 'jpg' }, { x: 1 }])
      await expect(sketch.pipeline(ctx, [img], bad as never)).rejects.toThrow();
    expect(() => grayOf(new Uint8Array(5), 1, 1)).toThrow('could not be read');
  });
});
