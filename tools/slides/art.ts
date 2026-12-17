// The landing page's generated artwork (engines/sitegen/art.ts) on slides (Sebin, 12-17: "Add artwork"). The same
// seeded drawing, turned into plain outlines so the preview, the HTML deck, the PDF and the PowerPoint file all draw
// the same thing: curves are flattened to short straight segments, the picture is cropped to its box the way the
// landing page crops it (CSS "slice"), and every outline is clipped to the box here, because PowerPoint has no clip.
// Decoration only: it never decides a layout (docs/slide-maker.md §6).
import { art, type ArtKind } from '@/engines/sitegen/art';
import type { VNode } from '@/engines/sitegen/vdom';

/** The artwork's colour classes (a0–a8), resolved to hex by the deck. */
export type ArtColours = Record<'a0' | 'a1' | 'a2' | 'a3' | 'a4' | 'a5' | 'a6' | 'a7' | 'a8', string>;
/** One outline in slide pixels: a filled shape (closed rings) or a stroked line (open runs). */
export type ArtShape = { rings: [number, number][][]; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number };

const AW = 400, AH = 300;
type Pt = [number, number];

/** A path of the shapes art.ts draws (absolute M, L, C, Z only), flattened: each cubic becomes 12 segments. */
function pathRings(d: string): { rings: Pt[][]; closed: boolean } {
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const rings: Pt[][] = [];
  let cur: Pt[] = [], i = 0, cmd = '', closed = false;
  const num = () => Number(tok[i++]);
  while (i < tok.length) {
    if (/[MLCZ]/.test(tok[i]!)) cmd = tok[i++]!;
    if (cmd === 'M') { if (cur.length) rings.push(cur); cur = [[num(), num()]]; cmd = 'L'; }
    else if (cmd === 'L') cur.push([num(), num()]);
    else if (cmd === 'C') {
      const p0 = cur[cur.length - 1]!, p1: Pt = [num(), num()], p2: Pt = [num(), num()], p3: Pt = [num(), num()];
      for (let k = 1; k <= 12; k++) {
        const t = k / 12, u = 1 - t;
        cur.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
      }
    } else if (cmd === 'Z') { closed = true; cmd = ''; }
    else i++;
  }
  if (cur.length) rings.push(cur);
  return { rings, closed };
}

const circle = (cx: number, cy: number, r: number, n = 48): Pt[] => Array.from({ length: n }, (_, k) => [cx + Math.cos((k / n) * 2 * Math.PI) * r, cy + Math.sin((k / n) * 2 * Math.PI) * r]);
function roundRect(x: number, y: number, w: number, h: number, r: number): Pt[] {
  r = Math.min(r, w / 2, h / 2);
  if (r <= 0) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const out: Pt[] = [], corner = (cx: number, cy: number, a0: number) => { for (let k = 0; k <= 6; k++) { const a = a0 + (k / 6) * Math.PI / 2; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  corner(x + w - r, y + r, -Math.PI / 2); corner(x + w - r, y + h - r, 0); corner(x + r, y + h - r, Math.PI / 2); corner(x + r, y + r, Math.PI);
  return out;
}

/** Sutherland–Hodgman: a closed ring clipped to an axis-aligned box. */
function clipRing(ring: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  const edges: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [p => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [p => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [p => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]],
  ];
  let out = ring;
  for (const [inside, cut] of edges) {
    const src = out; out = [];
    src.forEach((cur, k) => {
      const prev = src[(k + src.length - 1) % src.length]!;
      if (inside(cur)) { if (!inside(prev)) out.push(cut(prev, cur)); out.push(cur); }
      else if (inside(prev)) out.push(cut(prev, cur));
    });
    if (!out.length) break;
  }
  return out;
}

/** Liang–Barsky: an open run of segments clipped to a box, as the visible runs. */
function clipRun(run: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (let k = 1; k < run.length; k++) {
    const [a, b] = [run[k - 1]!, run[k]!], dx = b[0] - a[0], dy = b[1] - a[1];
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]] as [number, number][]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    const s: Pt = [a[0] + dx * t0, a[1] + dy * t0], e: Pt = [a[0] + dx * t1, a[1] + dy * t1];
    if (!cur.length || t0 > 0) { if (cur.length > 1) out.push(cur); cur = [s]; }
    cur.push(e);
    if (t1 < 1) { out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

const OPACITY: Record<string, number> = { o1: 0.35, o2: 0.6, o3: 0.85 };
const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * The artwork of one kind and seed, cropped like CSS "xMidYMid slice" into a box of the slide, as outlines in slide
 * pixels. The same kind, seed, box and colours always give the same shapes.
 */
export function artShapes(kind: ArtKind, seed: string, box: { x: number; y: number; w: number; h: number }, col: ArtColours): ArtShape[] {
  const s = Math.max(box.w / AW, box.h / AH), vx = (AW - box.w / s) / 2, vy = (AH - box.h / s) / 2;
  const [x0, y0, x1, y1] = [vx, vy, AW - vx, AH - vy];
  const to = (p: Pt): Pt => [r1(box.x + (p[0] - vx) * s), r1(box.y + (p[1] - vy) * s)];
  const out: ArtShape[] = [];
  const walk = (n: VNode) => {
    for (const c of n.children) if (c && typeof c === 'object' && !Array.isArray(c)) walk(c);
    const a = n.attrs, cls = String(a.class ?? '').split(/\s+/), num = (k: string) => Number(a[k] ?? 0);
    let rings: Pt[][] = [], closed = true;
    switch (n.tag) {
      case 'path': ({ rings, closed } = pathRings(String(a.d))); break;
      case 'circle': rings = [circle(num('cx'), num('cy'), num('r'))]; break;
      case 'rect': rings = [roundRect(num('x'), num('y'), num('width'), num('height'), num('rx'))]; break;
      case 'polygon': rings = [String(a.points).trim().split(/\s+/).map(q => q.split(',').map(Number) as Pt)]; break;
      case 'line': rings = [[[num('x1'), num('y1')], [num('x2'), num('y2')]]]; closed = false; break;
      default: return;
    }
    const stroke = cls.includes('sk'), op = cls.map(k => OPACITY[k]).find(v => v != null);
    const fillKey = cls.find(k => /^a\d$/.test(k)) as keyof ArtColours | undefined;
    const shown = stroke || !closed
      ? rings.flatMap(r => clipRun(closed ? [...r, r[0]!] : r, x0, y0, x1, y1))
      : rings.map(r => clipRing(r, x0, y0, x1, y1)).filter(r => r.length >= 3);
    if (!shown.length) return;
    const shape: ArtShape = { rings: shown.map(r => r.map(to)) };
    if (stroke) { shape.stroke = col.a0; shape.strokeWidth = r1(2 * s); } else if (fillKey) shape.fill = col[fillKey]; else return;
    if (op != null) shape.opacity = op;
    out.push(shape);
  };
  walk(art(kind, seed));
  return out;
}

/** An outline as an SVG / PDF path: M…L…Z for filled rings, M…L… for stroked runs. */
export const shapePath = (sh: ArtShape) => sh.rings.map(r => 'M' + r.map(p => `${p[0]} ${p[1]}`).join('L') + (sh.fill ? 'Z' : '')).join('');

/**
 * The landing page's hero background effect for a family (engines/sitegen/look.ts, the ">.hero" background-image
 * rules), as outlines in a box of the slide. CSS gradients are drawn as stacked translucent layers, because PDF and
 * PowerPoint exports share one drawing: a radial glow is nested ellipses, a fade is stacked bands, and the stripes
 * are 2 px lines 24 px apart. Families with no hero effect on the landing page get none here.
 */
export function heroShapes(family: string, box: { x: number; y: number; w: number; h: number }, col: { acc: string; sec: string; soft: string }): ArtShape[] {
  const { x, y, w, h } = box, [x0, y0, x1, y1] = [x, y, x + w, y + h], N = 14;
  const glow = (cx: number, cy: number, rx: number, ry: number, colour: string, peak: number): ArtShape[] => {
    const a = 1 - Math.pow(1 - peak, 1 / N);
    return Array.from({ length: N }, (_, k) => {
      const f = (N - k) / N, ring = clipRing(Array.from({ length: 64 }, (_, j): Pt => [cx + Math.cos((j / 64) * 2 * Math.PI) * rx * f, cy + Math.sin((j / 64) * 2 * Math.PI) * ry * f]), x0, y0, x1, y1);
      return { rings: [ring.map(p => [r1(p[0]), r1(p[1])] as Pt)], fill: colour, opacity: r1(a * 1000) / 1000 };
    }).filter(s => s.rings[0]!.length >= 3);
  };
  switch (family) {
    // radial-gradient(110% 80% at 100% 0, acc 20%, transparent 62%)
    case 'bold': return glow(x1, y0, w * 1.1 * 0.62, h * 0.8 * 0.62, col.acc, 0.2);
    // radial-gradient(60% 70% at 0 100%, sec 35%, transparent 70%)
    case 'playful': return glow(x0, y1, w * 0.6 * 0.7, h * 0.7 * 0.7, col.sec, 0.35);
    // linear-gradient(180deg, soft, transparent 80%)
    case 'organic': {
      const a = 1 - Math.pow(0.03, 1 / N);
      return Array.from({ length: N }, (_, k) => ({ rings: [[[x0, y0], [x1, y0], [x1, r1(y0 + h * 0.8 * (N - k) / N)], [x0, r1(y0 + h * 0.8 * (N - k) / N)]] as Pt[]], fill: col.soft, opacity: r1(a * 1000) / 1000 }));
    }
    // repeating-linear-gradient(-45deg, transparent 0 22px, sec 20% 22px 24px)
    case 'retro': {
      const step = 24 * Math.SQRT2, runs: Pt[][] = [];
      for (let c = x0 + y0 + step; c < x1 + y1; c += step) runs.push(...clipRun([[c - y0, y0], [c - y1, y1]], x0, y0, x1, y1));
      return runs.length ? [{ rings: runs.map(r => r.map(p => [r1(p[0]), r1(p[1])] as Pt)), stroke: col.sec, strokeWidth: 2, opacity: 0.2 }] : [];
    }
    default: return [];
  }
}
