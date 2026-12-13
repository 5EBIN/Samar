// Generated artwork (Sebin, 2026-12-13, group 7): seeded SVG drawn from the page's own colours, for pages without a
// photo. Our own code, written for Localkit; no library (and not Trianglify, which is GPL-3.0). Shapes carry classes
// (a0–a8, sk, o1–o3), never colours, so the page's style sheet paints them from the brand colour, light or dark.
// The same seed always draws the same picture.
import { h, type VNode } from './vdom';

export const ART_KINDS = ['blobs', 'waves', 'pattern', 'mesh', 'iso', 'grid', 'rings', 'sun', 'arches'] as const;
export type ArtKind = (typeof ART_KINDS)[number];

/** FNV-1a, then mulberry32: a small, fast, seeded generator (both public-domain algorithms, written out here). */
export function rng(seed: string): () => number {
  let x = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) { x ^= seed.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 400, H = 300;
const f = (n: number) => String(Math.round(n * 10) / 10);
const pick = <T,>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
const FILLS = ['a0', 'a1', 'a2', 'a3', 'a4'];
const OP = ['o1', 'o2', 'o3', ''];

/** A smooth closed curve through points (Catmull-Rom turned into cubic Béziers). */
function closed(pts: [number, number][]): string {
  const n = pts.length, at = (i: number) => pts[(i + n) % n]!;
  let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
}

const DRAW: Record<ArtKind, (r: () => number) => VNode[]> = {
  blobs: r => Array.from({ length: 3 }, (_, k) => {
    const cx = 60 + r() * 280, cy = 50 + r() * 200, rad = 70 + r() * 70 - k * 12, n = 7;
    const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, q = rad * (0.72 + r() * 0.45); return [cx + Math.cos(a) * q, cy + Math.sin(a) * q] as [number, number]; });
    return h('path', { d: closed(pts), class: `${['a0', 'a4', 'a2'][k]} ${['', 'o3', 'o2'][k]}`.trim() });
  }),
  waves: r => Array.from({ length: 4 }, (_, k) => {
    const base = 120 + k * 45, amp = 14 + r() * 22, ph = r() * 6, fr = 1 + r() * 1.5;
    let d = `M0 ${f(base)}`;
    for (let x = 0; x <= W; x += 25) d += `L${x} ${f(base + Math.sin(x / W * Math.PI * 2 * fr + ph) * amp)}`;
    return h('path', { d: d + `L${W} ${H}L0 ${H}Z`, class: ['a4 o2', 'a2', 'a1', 'a0'][k]! });
  }),
  pattern: r => {
    const out: VNode[] = [], s = 50, kind = Math.floor(r() * 3);
    for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) {
      const c = `${pick(r, FILLS)} ${pick(r, OP)}`.trim(), m = s / 2;
      if (kind === 0) out.push(h('circle', { cx: x + m, cy: y + m, r: f(6 + r() * 16), class: c }));
      else if (kind === 1) out.push(h('polygon', { points: `${x + m},${y + 6} ${x + s - 6},${y + m} ${x + m},${y + s - 6} ${x + 6},${y + m}`, class: c }));
      else out.push(h('rect', { x: x + 8, y: y + 8, width: s - 16, height: s - 16, rx: f(r() * 12), class: c }));
    }
    return out;
  },
  mesh: r => {
    const nx = 7, ny = 5, dx = W / (nx - 1), dy = H / (ny - 1);
    const p = Array.from({ length: ny }, (_, j) => Array.from({ length: nx }, (_, i) => [
      i === 0 || i === nx - 1 ? i * dx : i * dx + (r() - 0.5) * dx * 0.7, j === 0 || j === ny - 1 ? j * dy : j * dy + (r() - 0.5) * dy * 0.7] as [number, number]));
    const out: VNode[] = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const [a, b, c, d] = [p[j]![i]!, p[j]![i + 1]!, p[j + 1]![i + 1]!, p[j + 1]![i]!];
      // The fill follows position (a0 at one corner to a4 at the other), with a little noise.
      const tone = (k: number) => FILLS[Math.max(0, Math.min(4, Math.round((i + j) / (nx + ny - 4) * 4 + (r() - 0.5) * 1.2 + k)))]!;
      out.push(h('polygon', { points: [a, b, c].map(q => q.map(f).join(',')).join(' '), class: tone(0) }), h('polygon', { points: [a, c, d].map(q => q.map(f).join(',')).join(' '), class: tone(0.4) }));
    }
    return out;
  },
  iso: r => {
    const s = 34, out: VNode[] = [], hx = s * Math.cos(Math.PI / 6), hy = s / 2;
    const cells: [number, number][] = [];
    for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) if (r() < 0.42) cells.push([col, row]);
    for (const [col, row] of cells.sort((a, b) => a[1] - b[1])) {
      const x = 30 + col * hx * 2 + (row % 2) * hx, y = 20 + row * hy * 1.6, t = Math.floor(r() * 3);
      const top = `${f(x)},${f(y)} ${f(x + hx)},${f(y + hy)} ${f(x)},${f(y + s)} ${f(x - hx)},${f(y + hy)}`;
      const left = `${f(x - hx)},${f(y + hy)} ${f(x)},${f(y + s)} ${f(x)},${f(y + s * 2)} ${f(x - hx)},${f(y + hy + s)}`;
      const right = `${f(x + hx)},${f(y + hy)} ${f(x)},${f(y + s)} ${f(x)},${f(y + s * 2)} ${f(x + hx)},${f(y + hy + s)}`;
      out.push(h('g', null, h('polygon', { points: top, class: ['a4', 'a3', 'a6'][t]! }), h('polygon', { points: left, class: ['a0', 'a1', 'a2'][t]! }), h('polygon', { points: right, class: 'a7' })));
    }
    return out;
  },
  grid: r => {
    const out: VNode[] = [], c = 8, rw = 6, s = W / c;
    for (let y = 0; y < rw; y++) for (let x = 0; x < c; x++) {
      const v = r();
      if (v < 0.16) out.push(h('rect', { x: f(x * s), y: f(y * (H / rw)), width: f(s * (r() < 0.3 ? 2 : 1)), height: f(H / rw), class: 'a0' }));
      else if (v < 0.24) out.push(h('rect', { x: f(x * s), y: f(y * (H / rw)), width: f(s), height: f(H / rw), class: 'a7' }));
      else if (v < 0.34) out.push(h('circle', { cx: f(x * s + s / 2), cy: f(y * (H / rw) + H / rw / 2), r: f(s / 2.6), class: 'a4' }));
    }
    for (let x = 1; x < c; x++) out.push(h('line', { x1: f(x * s), y1: 0, x2: f(x * s), y2: H, class: 'sk o1' }));
    for (let y = 1; y < rw; y++) out.push(h('line', { x1: 0, y1: f(y * (H / rw)), x2: W, y2: f(y * (H / rw)), class: 'sk o1' }));
    return out;
  },
  rings: r => {
    const cx = 120 + r() * 160, cy = 80 + r() * 140, out: VNode[] = [];
    for (let k = 1; k <= 9; k++) out.push(h('circle', { cx: f(cx), cy: f(cy), r: k * 26, class: k % 3 ? 'sk o2' : 'sk' }));
    out.push(h('circle', { cx: f(cx), cy: f(cy), r: 14, class: 'a0' }));
    return out;
  },
  sun: r => {
    const cx = W / 2, cy = H + 10, n = 18, out: VNode[] = [], tilt = r() * 0.15;
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI + (i / n) * Math.PI + tilt, a1 = Math.PI + ((i + 0.5) / n) * Math.PI + tilt;
      out.push(h('polygon', { points: `${f(cx)},${f(cy)} ${f(cx + Math.cos(a0) * 520)},${f(cy + Math.sin(a0) * 520)} ${f(cx + Math.cos(a1) * 520)},${f(cy + Math.sin(a1) * 520)}`, class: i % 2 ? 'a4 o2' : 'a1 o1' }));
    }
    out.push(h('circle', { cx: f(cx), cy: f(cy - 20), r: 90, class: 'a0' }));
    for (let k = 0; k < 4; k++) out.push(h('rect', { x: 0, y: H - 70 + k * 18, width: W, height: 8, class: 'a8 o3' }));
    return out;
  },
  arches: r => {
    const out: VNode[] = [], n = 3 + Math.floor(r() * 2), w = W / n;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const x0 = i * w + 10 + k * 14, x1 = (i + 1) * w - 10 - k * 14, rr = (x1 - x0) / 2, top = 70 + k * 14 + (i % 2) * 30;
      out.push(h('path', { d: `M${f(x0)} ${H}L${f(x0)} ${f(top + rr)}C${f(x0)} ${f(top - rr * 0.33)} ${f(x1)} ${f(top - rr * 0.33)} ${f(x1)} ${f(top + rr)}L${f(x1)} ${H}Z`, class: ['a0', 'a4', 'a6'][k]! }));
    }
    return out;
  },
};

/** The artwork as an inline SVG: a soft background, then the shapes. Decorative, so hidden from screen readers. */
export function art(kind: ArtKind, seed: string, cls = 'art r43'): VNode {
  const r = rng(kind + ':' + seed);
  return h('div', { class: cls, 'aria-hidden': 'true' },
    h('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid slice', focusable: 'false', 'aria-hidden': 'true' },
      h('rect', { x: 0, y: 0, width: W, height: H, class: 'a5' }), ...DRAW[kind](r)));
}

/** The style rules that paint the artwork from the page's colours (--acc, --sec, --soft, --alt, --deep, --bg). */
export const artCss = () => '.pg .art{display:block;width:100%;overflow:hidden;border-radius:var(--r)}.pg .art svg{display:block;width:100%;height:100%}'
  + '.pg .a0{fill:var(--acc)}.pg .a1{fill:color-mix(in oklch,var(--acc) 70%,var(--sec))}.pg .a2{fill:color-mix(in oklch,var(--acc) 45%,var(--sec))}'
  + '.pg .a3{fill:color-mix(in oklch,var(--acc) 22%,var(--sec))}.pg .a4{fill:var(--sec)}.pg .a5{fill:var(--soft)}.pg .a6{fill:var(--alt)}.pg .a7{fill:var(--deep)}.pg .a8{fill:var(--bg)}'
  + '.pg .sk{fill:none;stroke:var(--acc);stroke-width:2}.pg .o1{fill-opacity:.35;stroke-opacity:.35}.pg .o2{fill-opacity:.6;stroke-opacity:.6}.pg .o3{fill-opacity:.85;stroke-opacity:.85}';
