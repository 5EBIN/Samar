// Slide layouts (docs/slide-maker.md §6, §8). A deck is laid out into absolutely placed items on a 1280×720 slide;
// the HTML, .pptx and PDF printers all draw these same items, so every export matches the preview.
//
// Design-around rules for US11615233, enforced here and in tests/unit/slides/deck.test.ts:
//  1. The slide type comes only from what the content is (outline.ts). Nothing here reads text length, item count,
//     picture size or slide order to choose a layout.
//  2. One layout per slide type per family: the layout id is family:type. The family is chosen for the whole deck.
//  3. Overflow: smaller font down to the role's minimum, then the content is split over more slides with the same
//     layout ("(1 of 2)"), at item or paragraph boundaries (engines/text-layout place()).
//  4/5. A layout changes only when the slide's type changes or the user picks another type or look.
//  6. Checks verify; they never select a layout (checks.ts).
import { rng } from '@/engines/sitegen/art';
import { contentHash } from '@/engines/cache/sha256';
import { buildTree, type Tree } from '@/engines/cache/merkle';
import { FAMILY_SPECS, PAIRS, schemeTheme, secColour, DARK_SCHEMES, isViolet, type PairId, type SchemeId } from '@/engines/sitegen/look';
import { artShapes, heroShapes, type ArtColours, type ArtShape } from './art';
import { FAMILY_IDS, type FamilyKey } from '@/engines/sitegen/recipes';
import { balanceTitle, breakLines, fitToBox, lineMetrics, METRICS_VERSION, place, textWidth, type FaceId, type Line, type Role } from '@/engines/text-layout/layout';
import type { Block, SlideType, TypedSlide } from './outline';

export const W = 1280, H = 720;
/** Bump when a change to this file would change any layout, so cached layouts are never read across versions. */
export const ENGINE_VERSION = 3; // 2: landing-page artwork and headline letter spacing; 3: landing-page backgrounds (12-17)

// ── Colour ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** OKLCH → sRGB hex, with chroma lowered into the gamut (as CSS Color 4 does), so .pptx and PDF get the colour the
 *  preview shows. */
export function oklchHex(l: number, c: number, h: number): string {
  const lin = (cc: number) => {
    const a = cc * Math.cos(h * Math.PI / 180), b = cc * Math.sin(h * Math.PI / 180), L = l / 100;
    const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_, -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_];
  };
  const inG = (cc: number) => lin(cc).every(x => x >= -1e-6 && x <= 1 + 1e-6);
  let cc = c;
  if (!inG(c)) { let lo = 0, hi = c; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (inG(m)) lo = m; else hi = m; } cc = lo; }
  const enc = (x: number) => { const v = Math.min(1, Math.max(0, x)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); };
  return '#' + lin(cc).map(enc).map(n => n.toString(16).padStart(2, '0')).join('');
}
const toHex = (css: string) => {
  if (/^#[0-9a-f]{6}$/i.test(css)) return css.toLowerCase();
  if (css === '#fff') return '#ffffff';
  const m = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)/.exec(css);
  if (!m) throw new Error(`slides: colour ${css}`);
  return oklchHex(Number(m[1]), Number(m[2]), Number(m[3]));
};
/** WCAG relative luminance and contrast ratio of hex colours. */
export const luminance = (hex: string) => {
  const ch = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
};
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

// ── Look ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type Palette = { bg: string; alt: string; ink: string; mute: string; acc: string; on: string; line: string; soft: string; deep: string };
export type Look = { family: FamilyKey; pair: PairId; scheme: SchemeId; hue: number; dark: boolean; seed: string };
export type Faces = { head: FaceId; body: FaceId; caps: boolean; serif: boolean; /** headline letter spacing, em, as the landing page */ track: number };

/** The hosted faces for a type pair. Body text set in Georgia on the web uses DM Sans here, because exports carry
 *  only our own fonts. */
export function facesOf(pair: PairId): Faces {
  const p = PAIRS[pair], hw = p.hw >= 700 ? 700 : p.hw >= 500 ? 500 : 400;
  const head: FaceId = p.hd.startsWith("'DM Serif") ? 'DM Serif Display/400' : p.hd.startsWith("'Space") ? (`Space Grotesk/${hw}` as FaceId)
    : p.hd.startsWith("'IBM") ? 'IBM Plex Mono/500' : (`DM Sans/${hw}` as FaceId);
  const body: FaceId = p.bd.startsWith("'Space") ? 'Space Grotesk/400' : 'DM Sans/400';
  return { head, body, caps: !!p.up, serif: head.startsWith('DM Serif'), track: Number(p.ls.replace('em', '')) || 0 };
}

export function makeLook(family: FamilyKey, o: { dark?: boolean; hue?: number; seed?: string; variant?: number } = {}): Look {
  const spec = FAMILY_SPECS[family], v = o.variant ?? 0, dark = o.dark ?? family === 'elegant-dark';
  let hue = o.hue ?? 205;
  if (o.hue == null && isViolet(hue)) hue = 205;
  const schemes = spec.schemes[dark ? 'dark' : 'light'];
  return { family, pair: spec.pairs[v % 2]!, scheme: schemes[v % schemes.length]!, hue, dark: DARK_SCHEMES.has(schemes[v % schemes.length]!), seed: o.seed ?? 'deck' };
}

const parseOklch = (css: string): [number, number, number] => {
  const m = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)/.exec(css);
  if (!m) throw new Error(`slides: colour ${css}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};
/** CSS color-mix(in oklch, a p, b): lightness and chroma mixed, hue the shorter way round. */
const mixOklch = (a: string, b: string, p: number) => {
  const [l1, c1, h1] = parseOklch(a), [l2, c2, h2] = parseOklch(b);
  let d = h2 - h1; if (d > 180) d -= 360; if (d < -180) d += 360;
  return oklchHex(l1 * p + l2 * (1 - p), c1 * p + c2 * (1 - p), (((h1 + d * (1 - p)) % 360) + 360) % 360);
};
/** sRGB mix of two hex colours, p of the first: the landing page's color-mix for white text on the dark band. */
const mixHex = (a: string, b: string, p: number) => '#' + [1, 3, 5].map(k => Math.round(parseInt(a.slice(k, k + 2), 16) * p + parseInt(b.slice(k, k + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('');
/** The artwork's colours exactly as the landing page's style sheet paints them (engines/sitegen/art.ts artCss). */
export function artColours(look: Look): ArtColours {
  const spec = FAMILY_SPECS[look.family], t = schemeTheme(look.scheme, look.hue, spec.chroma, spec.accL), sec = secColour(look.family, look.hue, look.dark);
  return { a0: toHex(t.acc), a1: mixOklch(t.acc, sec, 0.7), a2: mixOklch(t.acc, sec, 0.45), a3: mixOklch(t.acc, sec, 0.22), a4: toHex(sec),
    a5: toHex(t.soft), a6: toHex(t.alt), a7: toHex(t.deep), a8: toHex(t.bg) };
}

export function paletteOf(look: Look): Palette {
  const spec = FAMILY_SPECS[look.family], t = schemeTheme(look.scheme, look.hue, spec.chroma, spec.accL);
  const p = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, toHex(v)])) as Palette;
  return p;
}

// ── Items ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type Align = 'left' | 'center';
export type TextItem = { kind: 'text'; role: 'title' | 'body' | 'figure' | 'quote' | 'caption' | 'label' | 'number'; x: number; y: number; w: number; h: number;
  face: FaceId; size: number; lineHeight: number; colour: string; align: Align; paras: Line[][]; gap: number; marker?: 'bullet' | 'number'; start?: number; indent?: number; /** letter spacing, em */ track?: number };
/** Room left of a list's text for its bullet or number. */
export const MARKER_INDENT = 52;
export type ShapeItem = { kind: 'rect' | 'ellipse'; x: number; y: number; w: number; h: number; fill: string; opacity?: number; radius?: number; deco?: boolean };
export type LineItem = { kind: 'line'; x1: number; y1: number; x2: number; y2: number; colour: string; width: number };
export type PictureItem = { kind: 'picture'; x: number; y: number; w: number; h: number; radius: number; fill: string };
/** The landing page's generated artwork, as outlines already cropped to the box (tools/slides/art.ts). */
export type ArtItem = { kind: 'art'; x: number; y: number; w: number; h: number; shapes: ArtShape[] };
export type Item = TextItem | ShapeItem | LineItem | PictureItem | ArtItem;
export type SlideLayout = { layoutId: string; type: SlideType; index: number; part: [number, number]; bg: string; items: Item[]; notes: string[]; warnings: string[] };

/** Per-family drawing parameters. Each family gives exactly one layout per type (rule 2). */
type FamilyStyle = { align: Align; margin: number; radius: number; rule: 'none' | 'thin' | 'thick' | 'short'; deco: 'none' | 'dots' | 'rings' | 'blocks' };
const STYLE: Record<FamilyKey, FamilyStyle> = {
  minimal: { align: 'left', margin: 96, radius: 10, rule: 'none', deco: 'none' },
  swiss: { align: 'left', margin: 72, radius: 0, rule: 'thick', deco: 'none' },
  editorial: { align: 'left', margin: 112, radius: 2, rule: 'thin', deco: 'rings' },
  bold: { align: 'left', margin: 72, radius: 22, rule: 'none', deco: 'blocks' },
  playful: { align: 'center', margin: 80, radius: 26, rule: 'none', deco: 'dots' },
  boutique: { align: 'center', margin: 104, radius: 16, rule: 'short', deco: 'rings' },
  utility: { align: 'left', margin: 64, radius: 6, rule: 'thin', deco: 'none' },
  'elegant-dark': { align: 'center', margin: 112, radius: 0, rule: 'short', deco: 'rings' },
  organic: { align: 'left', margin: 88, radius: 28, rule: 'none', deco: 'dots' },
  retro: { align: 'left', margin: 80, radius: 12, rule: 'thick', deco: 'blocks' },
};
export const styleOf = (f: FamilyKey) => STYLE[f];

const SCALE = [14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 44, 48, 56, 64, 72, 88, 104, 128, 160, 200] as const;
const role = (face: FaceId, max: number, min: number, lineHeight: number, balance = false, paragraphGap = 0.5, track = 0): Role =>
  ({ face, scale: SCALE.filter(s => s <= max), minSize: min, lineHeight, balance, paragraphGap, ...(track ? { track } : {}) });
/** Minimum sizes per role (rule 3): text never goes below these; past them the slide splits. */
export const MIN = { title: 32, body: 20, figure: 72, quote: 28, caption: 16 } as const;

const plain = (b: Block): string[] => b.kind === 'p' || b.kind === 'h3' ? [b.text] : b.kind === 'table' ? b.rows.map(r => r.join(' · ')) : b.items;
const strip = (s: string) => s.replace(/\*\*|__|`/g, '');

function textItem(r: TextItem['role'], paras: string[], ro: Role, box: { x: number; y: number; w: number; h: number }, colour: string, align: Align, extra: Partial<TextItem> = {}): TextItem {
  const f = fitToBox(paras, ro, { width: box.w, height: box.h });
  return { kind: 'text', role: r, ...box, face: ro.face, size: f.size, lineHeight: ro.lineHeight, colour, align, paras: f.lines, gap: f.size * (ro.paragraphGap ?? 0), ...(ro.track ? { track: ro.track } : {}), ...extra };
}

type Ctx = { look: Look; pal: Palette; faces: Faces; st: FamilyStyle; art: ArtColours };

function titleBlock(c: Ctx, title: string, items: Item[], y = c.st.margin, h = 150) {
  const m = c.st.margin, t = c.faces.caps ? title.toUpperCase() : title;
  items.push(textItem('title', [t], role(c.faces.head, 64, MIN.title, 1.08, true, 0.5, c.faces.track), { x: m, y, w: W - 2 * m, h }, c.pal.ink, c.st.align));
  ruleUnder(c, items, y + h + 8);
}
function ruleUnder(c: Ctx, items: Item[], y: number, right = W - c.st.margin) {
  const m = c.st.margin;
  if (c.st.rule === 'thick') items.push({ kind: 'rect', x: m, y, w: right - m, h: 6, fill: c.pal.ink });
  else if (c.st.rule === 'thin') items.push({ kind: 'line', x1: m, y1: y + 2, x2: right, y2: y + 2, colour: c.pal.line, width: 2 });
  else if (c.st.rule === 'short') { const w = 56, x = c.st.align === 'center' ? (m + right - w) / 2 : m; items.push({ kind: 'rect', x, y, w, h: 3, fill: c.pal.acc }); }
}

/** Seeded Poisson-disk sampling (Bridson's algorithm) of decoration points inside the slide but outside every text and
 *  picture box (with a margin), so decorations never sit under text. Same seed, same points. */
export function poissonDisk(seed: string, r: number, keepOut: { x: number; y: number; w: number; h: number }[], pad = 24, k = 20): [number, number][] {
  const rand = rng(seed), cell = r / Math.SQRT2, gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  const grid = new Array<number>(gw * gh).fill(-1), pts: [number, number][] = [], active: number[] = [];
  const free = (x: number, y: number) => x > 8 && y > 8 && x < W - 8 && y < H - 8 && keepOut.every(b => x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + pad);
  const ok = (x: number, y: number) => {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    for (let j = Math.max(0, gy - 2); j <= Math.min(gh - 1, gy + 2); j++) for (let i = Math.max(0, gx - 2); i <= Math.min(gw - 1, gx + 2); i++) {
      const q = grid[j * gw + i]!; if (q >= 0 && (pts[q]![0] - x) ** 2 + (pts[q]![1] - y) ** 2 < r * r) return false;
    }
    return true;
  };
  const add = (x: number, y: number) => { pts.push([x, y]); active.push(pts.length - 1); grid[Math.floor(y / cell) * gw + Math.floor(x / cell)] = pts.length - 1; };
  for (let t = 0; t < 30 && !pts.length; t++) { const x = rand() * W, y = rand() * H; if (free(x, y)) add(x, y); }
  while (active.length) {
    const ai = Math.floor(rand() * active.length), [px, py] = pts[active[ai]!]!;
    let found = false;
    for (let t = 0; t < k; t++) {
      const a = rand() * 2 * Math.PI, d = r * (1 + rand()), x = px + Math.cos(a) * d, y = py + Math.sin(a) * d;
      if (free(x, y) && ok(x, y)) { add(x, y); found = true; break; }
    }
    if (!found) active.splice(ai, 1);
  }
  return pts.filter(([x, y]) => free(x, y));
}

function decorate(c: Ctx, items: Item[], seed: string, types: SlideType) {
  if (c.st.deco === 'none' || !['number', 'quote'].includes(types)) return;
  const boxes = items.filter((i): i is TextItem | PictureItem => i.kind === 'text' || i.kind === 'picture').map(i => ({ x: i.x, y: i.y, w: i.w, h: i.h }));
  const pts = poissonDisk(seed, c.st.deco === 'blocks' ? 150 : 110, boxes);
  const rand = rng(seed + ':size');
  for (const [x, y] of pts.slice(0, 14)) {
    const s = c.st.deco === 'dots' ? 10 + rand() * 18 : c.st.deco === 'rings' ? 18 + rand() * 30 : 22 + rand() * 26;
    items.unshift({ kind: c.st.deco === 'blocks' ? 'rect' : 'ellipse', x: x - s / 2, y: y - s / 2, w: s, h: s, fill: c.st.deco === 'rings' ? c.pal.line : c.pal.acc, opacity: c.st.deco === 'rings' ? 1 : 0.22, radius: c.st.deco === 'blocks' ? 4 : undefined, deco: true });
  }
}

/** One slide's content, laid out into one or more slides with the same layout. */
function layoutSlide(c: Ctx, s: TypedSlide, index: number): SlideLayout[] {
  const { pal, st, faces } = c, m = st.margin, layoutId = `${c.look.family}:${s.type}`;
  const bodyTop = m + 180, bodyBox = { x: m, y: bodyTop, w: W - 2 * m, h: H - bodyTop - m * 0.8 };
  const base = (items: Item[], part: [number, number] = [1, 1]): SlideLayout => ({ layoutId, type: s.type, index, part, bg: pal.bg, items, notes: s.notes, warnings: [] });
  const seed = slideKey(s, c.look);
  const out: SlideLayout[] = [];
  const title = strip(s.title);
  switch (s.type) {
    case 'title': case 'section': {
      // The landing page's artwork (its family's own kind, as on the landing page): a panel on the right for
      // left-aligned families, a band along the bottom for centred ones. Fixed per family, never chosen from content.
      // Backgrounds as on the landing page (Sebin, 12-17: "Add backgrounds"): the title slide is the hero, on the
      // soft tint with its family's glow, fade or stripes (organic's fade starts from the page colour, as there);
      // section slides are the dark band, in the deep colour with white text.
      const items: Item[] = [];
      const spec = FAMILY_SPECS[c.look.family], kind = spec.art[Math.max(0, spec.pairs.indexOf(c.look.pair))]!;
      const side = st.align === 'left', artBox = side ? { x: Math.round(W * 0.6), y: 0, w: W - Math.round(W * 0.6), h: H } : { x: 0, y: Math.round(H * 0.7), w: W, h: H - Math.round(H * 0.7) };
      const section = s.type === 'section', bg = section ? pal.deep : c.look.family === 'organic' ? pal.bg : pal.soft;
      const sc: Ctx = section ? { ...c, pal: { ...pal, ink: '#ffffff', mute: mixHex('#ffffff', pal.deep, 0.78), line: mixHex('#ffffff', pal.deep, 0.3) } } : c;
      if (!section) {
        const textBox = side ? { x: 0, y: 0, w: artBox.x, h: H } : { x: 0, y: 0, w: W, h: artBox.y };
        const fx = heroShapes(c.look.family, textBox, { acc: c.art.a0, sec: c.art.a4, soft: c.art.a5 });
        if (fx.length) items.push({ kind: 'art', ...textBox, shapes: fx });
      }
      items.push({ kind: 'art', ...artBox, shapes: artShapes(kind, seed, artBox, c.art) });
      const right = side ? artBox.x - 56 : W - m, tw = right - m;
      const [ty, th, ry, cy, ch] = side ? [H * 0.26, H * 0.34, H * 0.62, H * 0.66, H * 0.2] : [H * 0.1, H * 0.34, H * 0.46, H * 0.5, H * 0.16];
      const t = faces.caps ? title.toUpperCase() : title;
      items.push(textItem('title', [t], role(faces.head, s.type === 'title' ? 104 : 88, MIN.title + 8, 1.04, true, 0.5, faces.track), { x: m, y: ty, w: tw, h: th }, sc.pal.ink, st.align));
      ruleUnder(sc, items, ry, right);
      const sub = s.blocks.flatMap(plain).map(strip);
      if (sub.length) items.push(textItem('caption', sub, role(faces.body, 32, MIN.caption + 4, 1.3), { x: m, y: cy, w: tw, h: ch }, sc.pal.mute, st.align));
      return [{ ...base(items), bg }];
    }
    case 'number': {
      const items: Item[] = [], paras = s.blocks.flatMap(plain).map(strip);
      const fig = title || paras[0] || '', label = title ? paras : paras.slice(1);
      items.push(textItem('figure', [fig], role(faces.head, 200, MIN.figure, 1), { x: m, y: H * 0.18, w: W - 2 * m, h: H * 0.38 }, pal.acc, 'center'));
      if (label.length) items.push(textItem('caption', label, role(faces.body, 40, MIN.caption + 4, 1.25, true), { x: m + 80, y: H * 0.6, w: W - 2 * m - 160, h: H * 0.22 }, pal.ink, 'center'));
      decorate(c, items, seed, s.type);
      return [base(items)];
    }
    case 'quote': {
      const items: Item[] = [], paras = s.blocks.flatMap(plain).map(strip);
      const attrib = paras.filter(p => /^(—|–|--|~)\s*/.test(p)).map(p => p.replace(/^(—|–|--|~)\s*/, '— '));
      const words = /^["“'‘«]/.test(title) ? [title] : paras.filter(p => !/^(—|–|--|~)\s*/.test(p));
      const quoteFace: FaceId = faces.serif ? faces.head : 'DM Serif Display/400';
      items.push({ kind: 'text', role: 'label', x: m, y: H * 0.06, w: 140, h: 170, face: quoteFace, size: 160, lineHeight: 1, colour: pal.acc, align: 'left', paras: [[{ text: '“', width: textWidth('“', quoteFace, 160) }]], gap: 0 });
      items.push(textItem('quote', words.length ? words : [title], role(quoteFace, 64, MIN.quote, 1.2, true), { x: m + 40, y: H * 0.24, w: W - 2 * m - 80, h: H * 0.44 }, pal.ink, st.align === 'center' ? 'center' : 'left'));
      if (attrib.length) items.push(textItem('caption', attrib, role(faces.body, 28, MIN.caption + 2, 1.3), { x: m + 40, y: H * 0.72, w: W - 2 * m - 80, h: H * 0.12 }, pal.mute, st.align === 'center' ? 'center' : 'left'));
      decorate(c, items, seed, s.type);
      return [base(items)];
    }
    case 'image': {
      const items: Item[] = [];
      titleBlock(c, title, items, m, 110);
      const capt = s.blocks.flatMap(plain).map(strip);
      const pic = { kind: 'picture' as const, x: m, y: m + 140, w: W - 2 * m, h: H - m - 140 - (capt.length ? 96 : m * 0.6), radius: st.radius, fill: pal.alt };
      items.push(pic);
      if (capt.length) items.push(textItem('caption', capt, role(faces.body, 24, MIN.caption, 1.3), { x: m, y: pic.y + pic.h + 16, w: W - 2 * m, h: 64 }, pal.mute, st.align));
      return [base(items)];
    }
    case 'chart': return [base(chartItems(c, s, title))];
    case 'comparison': return [base(comparisonItems(c, s, title))];
    default: {
      // text, list, steps: the body is a sequence of paragraphs or items; overflow splits it (rule 3).
      const isList = s.type === 'list' || s.type === 'steps';
      const paras = s.blocks.flatMap(plain).map(strip);
      const ro = role(faces.body, 36, MIN.body, 1.32, false, isList ? 0.55 : 0.7);
      const marker = s.type === 'steps' ? 'number' as const : s.type === 'list' ? 'bullet' as const : undefined;
      const indent = marker ? MARKER_INDENT : 0;
      const placed = place(paras.length ? paras : [''], ro, { width: bodyBox.w - indent, height: bodyBox.h }, { isList });
      let start = 1;
      placed.parts.forEach((p, i) => {
        const items: Item[] = [];
        const tt = placed.parts.length > 1 ? `${title} (${i + 1} of ${placed.parts.length})` : title;
        titleBlock(c, tt, items);
        items.push({ kind: 'text', role: 'body', ...bodyBox, face: ro.face, size: p.fit.size, lineHeight: ro.lineHeight, colour: pal.ink, align: 'left', paras: p.fit.lines, gap: p.fit.size * (ro.paragraphGap ?? 0), ...(marker ? { marker, start, indent } : {}) });
        start += p.paras.length;
        const sl = base(items, [i + 1, placed.parts.length]);
        if (!p.fit.fits) sl.warnings.push('An item is too long for one slide even at the smallest size.');
        out.push(sl);
      });
      return out;
    }
  }
}

function tableOf(s: TypedSlide): string[][] {
  const t = s.blocks.find(b => b.kind === 'table');
  if (t && t.kind === 'table') return t.rows.map(r => r.map(strip));
  const lists = s.blocks.filter(b => b.kind === 'ul' || b.kind === 'ol') as { items: string[] }[];
  const names = s.title.split(/\s(?:vs\.?|versus)\s/i).map(x => x.trim());
  const n = Math.max(...lists.map(l => l.items.length), 0);
  return [['', ...lists.map((_, i) => names[i] ?? `Option ${i + 1}`)], ...Array.from({ length: n }, (_, r) => ['', ...lists.map(l => strip(l.items[r] ?? ''))])];
}

function comparisonItems(c: Ctx, s: TypedSlide, title: string): Item[] {
  const { pal, st, faces } = c, m = st.margin, items: Item[] = [];
  titleBlock(c, title, items);
  const rows = tableOf(s), cols = rows[0]?.length ?? 1, hasLabels = rows.slice(1).some(r => r[0]);
  const top = m + 190, labelW = hasLabels ? 220 : 0, colW = (W - 2 * m - labelW) / Math.max(1, cols - 1), rowH = Math.min(84, (H - top - m * 0.6) / Math.max(1, rows.length));
  rows.forEach((r, ri) => {
    const y = top + ri * rowH;
    if (ri === 0) items.push({ kind: 'rect', x: m + labelW, y, w: W - 2 * m - labelW, h: rowH - 8, fill: pal.soft, radius: Math.min(st.radius, 12) });
    else items.push({ kind: 'line', x1: m, y1: y - 4, x2: W - m, y2: y - 4, colour: pal.line, width: 1.5 });
    r.forEach((cell, ci) => {
      if (ci === 0 && !hasLabels) return;
      const x = ci === 0 ? m : m + labelW + (ci - 1) * colW;
      const w = ci === 0 ? labelW - 16 : colW - 16;
      items.push(textItem(ri === 0 || ci === 0 ? 'label' : 'body', [cell], role(ri === 0 ? faces.head : faces.body, 28, MIN.caption, 1.2), { x: x + 8, y: y + 8, w, h: rowH - 20 }, ri === 0 ? pal.ink : ci === 0 ? pal.mute : pal.ink, ci === 0 ? 'left' : 'center'));
    });
  });
  return items;
}

function chartItems(c: Ctx, s: TypedSlide, title: string): Item[] {
  const { pal, st, faces } = c, m = st.margin, items: Item[] = [];
  titleBlock(c, title, items);
  const rows = tableOf(s).slice(1).filter(r => r.length > 1);
  const val = (x: string) => Number(x.replace(/[^\d.-]/g, '')) || 0;
  const series = (rows[0]?.length ?? 2) - 1, top = m + 200, bottom = H - m - 40, left = m + 20, right = W - m;
  const max = Math.max(1, ...rows.flatMap(r => r.slice(1).map(val)));
  const kind = s.chart ?? 'bar';
  const colours = [pal.acc, pal.deep, pal.mute];
  if (kind === 'pie') {
    // A pie as stacked proportional bars (one row): exports draw it with the same rectangles, no arc maths per app.
    const total = rows.reduce((t, r) => t + val(r[1] ?? '0'), 0) || 1;
    let x = left;
    rows.forEach((r, i) => {
      const w = (right - left) * val(r[1] ?? '0') / total;
      items.push({ kind: 'rect', x, y: top + 40, w: Math.max(0, w - 4), h: 120, fill: i % 2 ? pal.deep : pal.acc, opacity: 1 - (i % 3) * 0.25, radius: Math.min(st.radius, 8) });
      items.push(textItem('caption', [`${r[0]} ${r[1]}`], role(faces.body, 22, MIN.caption, 1.2), { x, y: top + 176, w: Math.max(80, w - 4), h: 60 }, pal.ink, 'left'));
      x += w;
    });
    return items;
  }
  const slot = (right - left) / Math.max(1, rows.length), bw = (slot * 0.62) / Math.max(1, series);
  items.push({ kind: 'line', x1: left, y1: bottom, x2: right, y2: bottom, colour: pal.line, width: 2 });
  let prev: [number, number] | null = null;
  rows.forEach((r, i) => {
    for (let k = 0; k < series; k++) {
      const v = val(r[k + 1] ?? '0'), h = (bottom - top - 40) * v / max, x = left + i * slot + slot * 0.19 + k * bw;
      if (kind === 'line' && k === 0) {
        const pt: [number, number] = [left + i * slot + slot / 2, bottom - h];
        if (prev) items.push({ kind: 'line', x1: prev[0], y1: prev[1], x2: pt[0], y2: pt[1], colour: pal.acc, width: 4 });
        items.push({ kind: 'ellipse', x: pt[0] - 7, y: pt[1] - 7, w: 14, h: 14, fill: pal.acc });
        prev = pt;
      } else if (kind === 'bar') items.push({ kind: 'rect', x, y: bottom - h, w: bw - 6, h, fill: colours[k % 3]!, radius: Math.min(st.radius, 6) });
    }
    items.push(textItem('caption', [r[0] ?? ''], role(faces.body, 22, MIN.caption, 1.1), { x: left + i * slot, y: bottom + 8, w: slot, h: 32 }, pal.mute, 'center'));
  });
  return items;
}

export type DeckLayout = { look: Look; palette: Palette; faces: Faces; slides: SlideLayout[]; keys: string[]; tree: Tree; reused: number };

/** Content hash of one slide in one look (plan §10): its content, type, look, engine and metrics versions.
 *  It is also the decoration seed, so an unchanged slide draws the same wherever it moves. */
export const slideKey = (s: TypedSlide, look: Look) => contentHash({ e: ENGINE_VERSION, m: METRICS_VERSION, look, s });

/** Where laid-out slides are kept between edits; engines/cache's TwoLevelCache fits. */
export type LayoutCache = { getSync(k: string): SlideLayout[] | undefined; setSync(k: string, v: SlideLayout[]): void };

/** Content slides alternate between the page colour and the second tint, as the landing page's sections do (every
 *  second one on --alt). Set by position after the cache, because a cached slide can move; parts of a split slide
 *  keep their slide's colour. A picture slot on the tint is drawn in the page colour so it stays visible. */
function band(pal: Palette, l: SlideLayout): SlideLayout {
  if (l.type === 'title' || l.type === 'section' || l.index % 2 === 0) return l;
  return { ...l, bg: pal.alt, items: l.items.map(i => i.kind === 'picture' && i.fill === pal.alt ? { ...i, fill: pal.bg } : i) };
}

/** Lay out a whole deck in one look. The same slides and look always give the same layout; with a cache, only slides
 *  whose content hash is new are laid out again. */
export function layoutDeck(slides: readonly TypedSlide[], look: Look, cache?: LayoutCache): DeckLayout {
  const pal = paletteOf(look), faces = facesOf(look.pair), st = STYLE[look.family];
  const c: Ctx = { look, pal, faces, st, art: artColours(look) };
  const keys = slides.map(s => slideKey(s, look));
  let group = 0, reused = 0;
  const tree = buildTree(slides.map((s, i) => ({ hash: keys[i]!, group: s.type === 'section' ? ++group : group })));
  const out = slides.flatMap((s, i) => {
    const hit = cache?.getSync(keys[i]!);
    if (hit) { reused++; return hit.map(l => band(pal, { ...l, index: i })); }
    const laid = layoutSlide(c, s, i);
    cache?.setSync(keys[i]!, laid);
    return laid.map(l => band(pal, l));
  });
  return { look, palette: pal, faces, slides: out, keys, tree, reused };
}

export const FAMILIES = FAMILY_IDS;
export { lineMetrics, breakLines, balanceTitle };

/** Each line's baseline and left x, as every printer places them. */
export function textLines(t: TextItem) {
  const { ascent, descent } = lineMetrics(t.face, t.size), lh = t.size * t.lineHeight, lead = (lh - ascent - descent) / 2;
  const out: { text: string; x: number; y: number; width: number; para: number; first: boolean }[] = [];
  let y = t.y;
  t.paras.forEach((p, pi) => {
    p.forEach((l, li) => {
      const left = t.x + (t.indent ?? 0);
      const x = t.align === 'center' ? t.x + (t.w - l.width) / 2 : left;
      out.push({ text: l.text, x, y: y + lead + ascent, width: l.width, para: pi, first: li === 0 });
      y += lh;
    });
    y += t.gap;
  });
  return out;
}
