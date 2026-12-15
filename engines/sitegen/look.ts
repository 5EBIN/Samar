// What makes pages differ in shape and character, not only colour (Sebin, 2026-12-13, group 7). Sources:
// - dev.to, "6 theme families": a look is a family of decisions (type, colour logic, density, shapes), not a palette;
// - Hallmark's page structures (macrostructures): the page's shape is chosen before its surface;
// - WebZum and Creative Bloq on what makes small-business sites look generic (centred hero, three cards, a footer).
// A page is a fingerprint of six choices: macrostructure (shape), family (surface), hero archetype, grid, type pair and
// colour scheme. All rules; nothing here is learned or scored by a model (patent watch, handoff §21).
import { artCss, type ArtKind } from './art';
import type { Family, Theme } from './gen';
import { FAMILIES, type FamilyKey, type MacroId, type Part } from './recipes';

// ---- Type pairs: the four self-hosted OFL families (DM Sans, DM Serif Display, Space Grotesk, IBM Plex Mono), plus
// Georgia for book-style body text. Adding typefaces would mean new font files; none were added.
const SANS = "'DM Sans',system-ui,sans-serif", GROT = "'Space Grotesk','DM Sans',sans-serif", SERIF = "'DM Serif Display',Georgia,serif";
const BOOK = "Georgia,'Times New Roman',serif", MONO = "'IBM Plex Mono',ui-monospace,monospace";
export const PAIR_IDS = ['sans', 'sans-light', 'grotesk', 'grotesk-sans', 'serif', 'serif-book', 'mono', 'caps'] as const;
export type PairId = (typeof PAIR_IDS)[number];
export const PAIRS: Record<PairId, { name: string; hd: string; bd: string; hw: number; ls: string; up?: boolean; h1: number }> = {
  sans: { name: 'DM Sans', hd: SANS, bd: SANS, hw: 700, ls: '-.03em', h1: 1 },
  'sans-light': { name: 'DM Sans medium', hd: SANS, bd: SANS, hw: 500, ls: '-.025em', h1: 1 },
  grotesk: { name: 'Space Grotesk', hd: GROT, bd: GROT, hw: 700, ls: '-.04em', h1: 1 },
  'grotesk-sans': { name: 'Space Grotesk + DM Sans', hd: GROT, bd: SANS, hw: 700, ls: '-.035em', h1: 1 },
  serif: { name: 'DM Serif Display + DM Sans', hd: SERIF, bd: SANS, hw: 400, ls: '-.01em', h1: 1.04 },
  'serif-book': { name: 'DM Serif Display + Georgia', hd: SERIF, bd: BOOK, hw: 400, ls: '-.005em', h1: 1 },
  mono: { name: 'IBM Plex Mono + DM Sans', hd: MONO, bd: SANS, hw: 500, ls: '-.03em', h1: 0.8 },
  caps: { name: 'DM Sans capitals', hd: SANS, bd: SANS, hw: 700, ls: '0', up: true, h1: 0.84 },
};

// ---- Colour schemes. The accent keeps the hue the info line reports; schemes change where colour goes.
export const SCHEME_IDS = ['paper', 'tint', 'cream', 'split', 'night', 'deep', 'contrast'] as const;
export type SchemeId = (typeof SCHEME_IDS)[number];
export const DARK_SCHEMES: ReadonlySet<SchemeId> = new Set(['night', 'deep', 'contrast']);
export const SCHEME_NAMES: Record<SchemeId, string> = { paper: 'Paper', tint: 'Tinted', cream: 'Cream', split: 'Dark hero', night: 'Night', deep: 'Deep colour', contrast: 'High contrast' };

/** Indigo and violet (OKLCH hue): never chosen by us, only when it is the user's own brand colour (Sebin: "no
 * indigo/violet fallback"). Tailwind's indigo-500 is hue 277 and violet-500 293, the usual AI-site defaults. */
export const VIOLET: readonly [number, number] = [262, 322];
export const isViolet = (hue: number) => { const x = ((hue % 360) + 360) % 360; return x >= VIOLET[0] && x <= VIOLET[1]; };

const oklchLin = (l: number, c: number, h: number) => {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180), L = l / 100;
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_, -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_];
};
const lumOf = (lin: number[]) => { const v = lin.map(x => Math.min(1, Math.max(0, x))); return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!; };
/** Relative luminance (WCAG) of an OKLCH colour as a browser may paint it. Out of the sRGB gamut, browsers either clip
 * each channel or lower the chroma (CSS Color 4 gamut mapping); this returns the lighter of the two, the worse case
 * for dark text on a light page. */
export function oklchLum(l: number, c: number, h: number): number {
  const clipped = lumOf(oklchLin(l, c, h));
  const inG = (cc: number) => oklchLin(l, cc, h).every(x => x >= -1e-6 && x <= 1 + 1e-6);
  if (inG(c)) return clipped;
  let lo = 0, hi = c;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (inG(m)) lo = m; else hi = m; }
  return Math.max(clipped, lumOf(oklchLin(l, lo, h)));
}
/** The light-scheme accent is also text (eyebrows, badges, links), so it is darkened until it reads at WCAG AA (4.5:1,
 * with a margin) on the darkest light surface text sits on. The reference is the same for every scheme, so the user's
 * own colour stays one accent across the six options. */
export function aaAccL(hue: number, chroma: number, accL: number): number {
  const ref = oklchLum(91, 0.045, hue);
  let l = accL;
  while (l > 20 && (ref + 0.05) / (oklchLum(l, chroma, hue) + 0.05) < 4.6) l -= 1;
  return l;
}

/** `own`: the accent is the user's brand colour, kept the same in every scheme of a mode. */
export function schemeTheme(s: SchemeId, hue: number, chroma: number, accL: number, own = false): Theme {
  const o = (l: number, c: number, hh: number = hue) => `oklch(${l}% ${c} ${hh})`;
  const acc = o(aaAccL(hue, chroma, accL), chroma), accD = o(76, chroma);
  switch (s) {
    case 'tint': return { bg: o(97, 0.02), alt: o(94, 0.03), ink: o(20, 0.03), mute: o(40, 0.03), acc, on: '#fff', deep: o(25, 0.09), line: o(87, 0.025), soft: o(91, 0.045) };
    case 'cream': return { bg: o(97.5, 0.018, 85), alt: o(94.5, 0.024, 80), ink: o(22, 0.02, 60), mute: o(41, 0.025, 60), acc, on: '#fff', deep: o(24, 0.05), line: o(88, 0.022, 80), soft: o(92, 0.035) };
    case 'night': return { bg: o(15, 0.015), alt: o(19, 0.02), ink: o(96, 0.008), mute: o(76, 0.015), acc: accD, on: o(16, 0.02), deep: o(30, 0.08), line: o(30, 0.015), soft: o(24, 0.04) };
    case 'deep': return { bg: o(19, 0.045), alt: o(23, 0.05), ink: o(96, 0.01), mute: o(80, 0.02), acc: own ? accD : o(78, chroma), on: o(16, 0.02), deep: o(31, 0.09), line: o(33, 0.04), soft: o(27, 0.06) };
    case 'contrast': return { bg: 'oklch(11% 0 0)', alt: o(16, 0.006), ink: 'oklch(98% 0 0)', mute: o(80, 0.006), acc: own ? accD : o(80, Math.min(0.2, chroma + 0.03)), on: 'oklch(12% 0 0)', deep: o(26, 0.07), line: o(28, 0.01), soft: o(21, 0.03) };
    default: return { bg: o(99.3, 0.003), alt: o(96.5, 0.012), ink: o(19, 0.025), mute: o(44, 0.02), acc, on: '#fff', deep: o(26, 0.08), line: o(90, 0.01), soft: o(93, 0.035) };
  }
}

// ---- Aesthetic families (the surface).
export type FamilySpec = {
  pairs: [PairId, PairId]; chroma: number; accL: number; sec: number | { abs: number };
  schemes: { light: SchemeId[]; dark: SchemeId[] }; gradients: boolean; art: [ArtKind, ArtKind];
  /** In words, for DECISIONS and the contact sheet. */
  density: string; shapes: string; buttons: string; motif: string; css: string;
};
const F = (k: string) => `.pg.f-${k}`;
export const FAMILY_SPECS: Record<FamilyKey, FamilySpec> = {
  minimal: { pairs: ['sans-light', 'sans'], chroma: 0.11, accL: 50, sec: 0, gradients: false, art: ['pattern', 'rings'],
    schemes: { light: ['paper', 'tint', 'split'], dark: ['night', 'contrast'] }, density: 'airy', shapes: 'soft corners, hairlines', buttons: 'small radius', motif: 'none',
    css: `${F('minimal')}{--r:10px}${F('minimal')}>section.mid{padding-block:clamp(64px,8cqi,120px)}${F('minimal')} .cd{background:none}${F('minimal')} :is(.b1,.b2){border-radius:8px}`
      + `${F('minimal')} .hero .k{color:var(--mute);letter-spacing:.14em}${F('minimal')} .ic{background:none;border-radius:50%}` },
  swiss: { pairs: ['grotesk', 'grotesk-sans'], chroma: 0.19, accL: 50, sec: 0, gradients: false, art: ['grid', 'mesh'],
    schemes: { light: ['paper', 'split', 'cream'], dark: ['contrast', 'night'] }, density: 'regular', shapes: 'square, heavy rules', buttons: 'square', motif: 'numbered labels and thick rules',
    css: `${F('swiss')}{--r:0px}${F('swiss')} .hero h1{line-height:.95;letter-spacing:-.045em}${F('swiss')} section.mid h2{border-top:4px solid var(--ink);padding-top:14px;max-width:none}`
      + `${F('swiss')} .cd{border:0;border-top:2px solid var(--ink);border-radius:0;padding:18px 0 0;background:none}${F('swiss')} :is(.b1,.b2){border-radius:0}`
      + `${F('swiss')} :is(.k,.num){text-transform:uppercase;letter-spacing:.08em}${F('swiss')} .ic{border-radius:0;background:var(--acc);border:0;width:14px;height:14px}` },
  editorial: { pairs: ['serif-book', 'serif'], chroma: 0.1, accL: 44, sec: 0, gradients: false, art: ['rings', 'waves'],
    schemes: { light: ['cream', 'paper', 'split'], dark: ['night', 'deep'] }, density: 'compact text, wide margins', shapes: 'square, thin rules', buttons: 'square, outlined second', motif: 'drop cap and italic labels',
    css: `${F('editorial')}{--r:2px}${F('editorial')} section.mid h2{font-size:clamp(30px,4cqi,54px)}`
      + `${F('editorial')} .ab .abt.dc::first-letter{float:left;font:400 3.2em/.82 var(--hd);margin:6px 10px 0 0;color:var(--acc)}`
      + `${F('editorial')} .cd{border:0;border-top:1px solid var(--ink);border-radius:0;background:none;padding:18px 0 0}${F('editorial')} :is(.b1,.b2){border-radius:0}${F('editorial')} .b2{border-color:var(--ink)}`
      + `${F('editorial')} .hero .k{font-style:italic;text-transform:none;letter-spacing:0;color:var(--mute);font-size:17px;font-weight:400}` },
  bold: { pairs: ['grotesk-sans', 'caps'], chroma: 0.2, accL: 50, sec: 40, gradients: true, art: ['mesh', 'iso'],
    schemes: { light: ['paper', 'split', 'tint'], dark: ['deep', 'contrast'] }, density: 'tight', shapes: 'big radius, filled blocks', buttons: 'large pills', motif: 'oversized numbers and glow',
    css: `${F('bold')}{--r:22px}${F('bold')} .cd{border:0;background:var(--soft)}${F('bold')} :is(.b1,.b2){border-radius:999px;min-height:52px;padding:0 26px;font-weight:700}`
      + `${F('bold')}>.hero{background-image:radial-gradient(110% 80% at 100% 0,color-mix(in oklch,var(--acc) 20%,transparent),transparent 62%)}${F('bold')} .sts b{font-size:clamp(44px,6cqi,76px)}` },
  playful: { pairs: ['sans', 'grotesk-sans'], chroma: 0.18, accL: 50, sec: 140, gradients: true, art: ['blobs', 'pattern'],
    schemes: { light: ['tint', 'cream', 'paper'], dark: ['deep', 'night'] }, density: 'regular', shapes: 'very round, outlined cards with offset shadow', buttons: 'pills with a ledge', motif: 'sticker labels and blobs',
    css: `${F('playful')}{--r:26px}${F('playful')} .cd{border:2px solid var(--ink);box-shadow:4px 4px 0 var(--sec)}${F('playful')} .b1{border-radius:999px;box-shadow:0 4px 0 color-mix(in oklab,var(--acc) 55%,var(--ink))}`
      + `${F('playful')} .b2{border-radius:999px;border-width:2px;border-color:var(--ink)}${F('playful')} .hero .k{display:inline-block;background:var(--sec);color:var(--ink);padding:4px 12px;border-radius:999px;letter-spacing:.02em;text-transform:none}`
      + `${F('playful')}>.hero{background-image:radial-gradient(60% 70% at 0 100%,color-mix(in oklch,var(--sec) 35%,transparent),transparent 70%)}` },
  boutique: { pairs: ['serif', 'serif-book'], chroma: 0.1, accL: 46, sec: 30, gradients: false, art: ['arches', 'blobs'],
    schemes: { light: ['cream', 'tint', 'split'], dark: ['deep', 'night'] }, density: 'airy', shapes: 'soft, arches', buttons: 'pills', motif: 'short accent rule under headings, spaced capitals',
    css: `${F('boutique')}{--r:16px}${F('boutique')} section.mid h2::after{content:'';display:block;width:48px;height:2px;background:var(--acc);margin-top:14px}`
      + `${F('boutique')} :is(.b1,.b2){border-radius:999px}${F('boutique')} .hero .k{letter-spacing:.2em;font-size:13px}${F('boutique')}>section.mid{padding-block:clamp(60px,7.5cqi,110px)}` },
  utility: { pairs: ['mono', 'sans'], chroma: 0.14, accL: 48, sec: 0, gradients: false, art: ['grid', 'pattern'],
    schemes: { light: ['paper', 'tint', 'cream'], dark: ['night', 'contrast'] }, density: 'dense', shapes: 'small radius, boxed', buttons: 'small radius', motif: 'status chips with a dot',
    css: `${F('utility')}{--r:6px}${F('utility')}>section.mid{padding-block:44px}${F('utility')} .cd{background:var(--alt)}${F('utility')} section.mid h2{font-size:clamp(24px,2.8cqi,34px)}`
      + `${F('utility')} .hero .k{display:inline-flex;gap:8px;align-items:center;border:1px solid var(--line);border-radius:6px;padding:4px 10px;color:var(--ink);letter-spacing:0;text-transform:none}`
      + `${F('utility')} .hero .k::before{content:'';width:8px;height:8px;border-radius:50%;background:var(--acc)}${F('utility')} :is(.b1,.b2){border-radius:6px}` },
  // Elegant-dark owns its colour scheme (Sebin, 12-14, group 10): always a dark scheme, with or without Dark version.
  'elegant-dark': { pairs: ['serif', 'serif-book'], chroma: 0.09, accL: 44, sec: { abs: 85 }, gradients: false, art: ['rings', 'waves'],
    schemes: { light: ['contrast', 'deep', 'night'], dark: ['contrast', 'deep', 'night'] }, density: 'airy', shapes: 'square, fine lines', buttons: 'square capitals', motif: 'gold hairlines, spaced capitals',
    css: `${F('elegant-dark')}{--r:0px}${F('elegant-dark')} :is(.k,h3){letter-spacing:.14em;text-transform:uppercase;font-size:14px}${F('elegant-dark')} h2{font-weight:400}`
      + `${F('elegant-dark')} .cd{border:1px solid color-mix(in oklab,var(--sec) 45%,var(--line));background:none}${F('elegant-dark')} .b1{border-radius:0;letter-spacing:.08em;text-transform:uppercase;font-size:14px}`
      + `${F('elegant-dark')} .b2{border-radius:0;border-color:var(--sec)}${F('elegant-dark')} .hero h1{letter-spacing:0}`
      + `${F('elegant-dark')} section.mid h2::after{content:'';display:block;width:40px;height:1px;background:var(--sec);margin-top:18px}` },
  organic: { pairs: ['serif', 'sans-light'], chroma: 0.1, accL: 46, sec: -50, gradients: true, art: ['blobs', 'waves'],
    schemes: { light: ['cream', 'tint', 'paper'], dark: ['deep', 'night'] }, density: 'regular', shapes: 'blob shapes, uneven corners', buttons: 'pills', motif: 'soft gradient and blobs',
    css: `${F('organic')}{--r:28px}${F('organic')} .cd{border:0;background:var(--soft);border-radius:28px 28px 28px 8px}${F('organic')} :is(.im,.art){border-radius:46% 54% 48% 52%/40% 44% 56% 60%}`
      + `${F('organic')} :is(.b1,.b2){border-radius:999px}${F('organic')}>.hero{background-image:linear-gradient(180deg,var(--soft),transparent 80%)}` },
  retro: { pairs: ['caps', 'mono'], chroma: 0.15, accL: 48, sec: 180, gradients: true, art: ['sun', 'iso'],
    schemes: { light: ['cream', 'paper', 'split'], dark: ['deep', 'contrast'] }, density: 'regular', shapes: 'thick outlines, hard shadows', buttons: 'outlined with a hard shadow', motif: 'diagonal stripes, offset title shadow',
    css: `${F('retro')}{--r:12px}${F('retro')} .cd{border:2px solid var(--ink);box-shadow:6px 6px 0 var(--ink);background:var(--bg)}${F('retro')} .b1{border:2px solid var(--ink);box-shadow:4px 4px 0 var(--ink);border-radius:10px}`
      + `${F('retro')} .b2{border:2px solid var(--ink);border-radius:10px}${F('retro')} section.mid h2{text-shadow:2px 2px 0 color-mix(in oklch,var(--sec) 70%,transparent)}`
      + `${F('retro')}>.hero{background-image:repeating-linear-gradient(-45deg,transparent 0 22px,color-mix(in oklch,var(--sec) 20%,transparent) 22px 24px)}` },
};

/** One page's six choices. Two options share at most three of them (tested). */
export type Fingerprint = { macro: MacroId; family: FamilyKey; hero: HeroId; grid: GridId; pair: PairId; scheme: SchemeId };

// ---- Hero archetypes and grids.
export const HERO_IDS = ['type', 'split', 'art', 'stat', 'quote', 'card', 'offer', 'stamp'] as const;
export type HeroId = (typeof HERO_IDS)[number];
export const HERO_NAMES: Record<HeroId, string> = { type: 'Type only', split: 'Text and picture', art: 'Full picture', stat: 'Big number', quote: 'Customer quote', card: 'Info card', offer: 'Offer list', stamp: 'Badge' };
export const GRID_IDS = ['wide', 'narrow', 'rail', 'offset', 'duo'] as const;
export type GridId = (typeof GRID_IDS)[number];
export const GRID_NAMES: Record<GridId, string> = { wide: 'Wide', narrow: 'Narrow column', rail: 'Heading rail', offset: 'Offset', duo: 'Two-up' };

// ---- Macrostructures (the page shape).
export type Place = 'top' | 'poster' | 'inset' | 'side' | 'stack';
export type Body = 'plain' | 'ruled' | 'bands' | 'cards' | 'tiles' | 'zig' | 'timeline' | 'numbered' | 'board' | 'wall';
export type Divider = 'none' | 'rule' | 'thick' | 'scallop' | 'zigzag' | 'ornament' | 'space';
export type ImageT = 'round' | 'square' | 'arch' | 'frame' | 'circle' | 'bleed';
export type Reveal = 'rise' | 'fade' | 'cascade' | 'zoom' | 'wipe';
export type MacroSpec = {
  place: Place; body: Body; divider: Divider; image: ImageT; reveal: Reveal;
  /** Sections moved to the front, in this order, where the page has them (the order rules still apply). */
  lead: Part[]; heroes: HeroId[]; grids: GridId[];
  /** The shape's own section order (Sebin, 12-14): every middle section, in the order this shape tells its story.
   * A page keeps it for the sections it has, moved only as far as the recipe's order rules need. */
  order: Part[];
  /** Least content the shape needs to show: middle sections, and parts it is built around. */
  min: number; needs?: Part[]; needsAny?: Part[];
};
export const MACROS: Record<MacroId, MacroSpec> = {
  poster: { place: 'poster', body: 'plain', divider: 'thick', image: 'bleed', reveal: 'zoom', lead: [], heroes: ['type', 'art', 'stamp', 'stat'], grids: ['wide', 'narrow'], order: ['stats', 'feat', 'gallery', 'items', 'quote', 'about', 'price', 'faq', 'visit', 'logos'], min: 0 },
  'split-story': { place: 'top', body: 'zig', divider: 'rule', image: 'round', reveal: 'rise', lead: ['about'], heroes: ['split', 'quote', 'type'], grids: ['wide', 'offset'], order: ['about', 'feat', 'gallery', 'quote', 'items', 'stats', 'price', 'visit', 'faq', 'logos'], min: 2 },
  bento: { place: 'inset', body: 'tiles', divider: 'none', image: 'round', reveal: 'cascade', lead: ['stats', 'feat'], heroes: ['stat', 'split', 'art'], grids: ['wide'], order: ['stats', 'feat', 'items', 'gallery', 'quote', 'price', 'logos', 'about', 'faq', 'visit'], min: 3 },
  'editorial-column': { place: 'top', body: 'ruled', divider: 'rule', image: 'frame', reveal: 'fade', lead: ['about', 'quote'], heroes: ['type', 'quote', 'split'], grids: ['narrow', 'rail'], order: ['about', 'quote', 'feat', 'items', 'gallery', 'stats', 'price', 'faq', 'visit', 'logos'], min: 0 },
  'magazine-grid': { place: 'stack', body: 'ruled', divider: 'thick', image: 'square', reveal: 'fade', lead: ['gallery', 'quote', 'feat'], heroes: ['art', 'split', 'type'], grids: ['duo', 'wide'], order: ['gallery', 'quote', 'feat', 'about', 'items', 'stats', 'logos', 'price', 'visit', 'faq'], min: 2 },
  'colour-bands': { place: 'top', body: 'bands', divider: 'none', image: 'bleed', reveal: 'wipe', lead: ['stats'], heroes: ['art', 'type', 'stat'], grids: ['wide', 'offset'], order: ['stats', 'about', 'feat', 'quote', 'items', 'gallery', 'price', 'faq', 'visit', 'logos'], min: 2 },
  'card-stack': { place: 'inset', body: 'cards', divider: 'none', image: 'round', reveal: 'cascade', lead: ['feat'], heroes: ['split', 'offer', 'card'], grids: ['narrow', 'wide'], order: ['feat', 'items', 'price', 'quote', 'faq', 'about', 'stats', 'gallery', 'visit', 'logos'], min: 2 },
  timeline: { place: 'top', body: 'timeline', divider: 'none', image: 'circle', reveal: 'cascade', lead: ['about', 'feat'], heroes: ['type', 'split', 'stamp'], grids: ['rail', 'narrow'], order: ['about', 'feat', 'items', 'stats', 'quote', 'gallery', 'price', 'faq', 'visit', 'logos'], min: 3 },
  'menu-board': { place: 'top', body: 'board', divider: 'ornament', image: 'arch', reveal: 'fade', lead: ['items', 'gallery'], heroes: ['offer', 'split', 'stamp'], grids: ['wide', 'rail'], order: ['items', 'gallery', 'quote', 'feat', 'about', 'visit', 'faq', 'stats', 'price', 'logos'], min: 1, needs: ['items'] },
  'service-list': { place: 'top', body: 'numbered', divider: 'rule', image: 'round', reveal: 'rise', lead: ['items', 'feat'], heroes: ['split', 'card', 'type'], grids: ['rail', 'offset'], order: ['items', 'feat', 'faq', 'about', 'quote', 'stats', 'price', 'visit', 'gallery', 'logos'], min: 2, needsAny: ['items', 'feat'] },
  'gallery-wall': { place: 'stack', body: 'wall', divider: 'none', image: 'square', reveal: 'zoom', lead: ['gallery', 'quote'], heroes: ['art', 'split'], grids: ['wide', 'duo'], order: ['gallery', 'quote', 'items', 'about', 'feat', 'stats', 'visit', 'faq', 'price', 'logos'], min: 1, needs: ['gallery'] },
  schedule: { place: 'top', body: 'ruled', divider: 'thick', image: 'round', reveal: 'rise', lead: ['visit', 'items'], heroes: ['type', 'split', 'stamp'], grids: ['rail', 'wide'], order: ['visit', 'items', 'feat', 'faq', 'quote', 'about', 'stats', 'price', 'gallery', 'logos'], min: 1, needs: ['visit'] },
  curriculum: { place: 'side', body: 'numbered', divider: 'space', image: 'round', reveal: 'cascade', lead: ['about', 'items', 'feat'], heroes: ['type', 'stat', 'split'], grids: ['narrow', 'rail'], order: ['about', 'items', 'feat', 'price', 'faq', 'quote', 'stats', 'gallery', 'visit', 'logos'], min: 3 },
  'product-tour': { place: 'top', body: 'zig', divider: 'scallop', image: 'round', reveal: 'rise', lead: ['feat', 'logos'], heroes: ['split', 'art', 'stat'], grids: ['wide', 'offset'], order: ['feat', 'logos', 'stats', 'quote', 'price', 'faq', 'items', 'about', 'gallery', 'visit'], min: 2, needs: ['feat'] },
  'local-card': { place: 'top', body: 'cards', divider: 'none', image: 'arch', reveal: 'rise', lead: ['visit', 'items'], heroes: ['card', 'offer', 'split'], grids: ['wide', 'duo'], order: ['visit', 'items', 'quote', 'feat', 'gallery', 'about', 'faq', 'stats', 'price', 'logos'], min: 0, needs: ['visit'] },
  'long-letter': { place: 'side', body: 'plain', divider: 'ornament', image: 'frame', reveal: 'fade', lead: ['about', 'quote'], heroes: ['type', 'quote', 'stamp'], grids: ['narrow'], order: ['about', 'quote', 'feat', 'stats', 'items', 'gallery', 'visit', 'faq', 'price', 'logos'], min: 0 },
  'pricing-led': { place: 'top', body: 'plain', divider: 'rule', image: 'round', reveal: 'rise', lead: ['quote', 'price', 'faq'], heroes: ['type', 'split', 'stat'], grids: ['wide', 'offset'], order: ['price', 'quote', 'faq', 'feat', 'items', 'logos', 'stats', 'about', 'gallery', 'visit'], min: 1, needs: ['price'] },
  'proof-wall': { place: 'top', body: 'wall', divider: 'zigzag', image: 'circle', reveal: 'cascade', lead: ['quote', 'stats', 'logos'], heroes: ['quote', 'stat', 'type'], grids: ['wide', 'duo'], order: ['quote', 'stats', 'logos', 'feat', 'items', 'price', 'gallery', 'about', 'faq', 'visit'], min: 2, needsAny: ['quote', 'stats', 'logos'] },
};
/** Shapes any business can use besides its recipe's own four. */
export const GENERIC_MACROS: MacroId[] = ['poster', 'split-story', 'editorial-column', 'card-stack', 'colour-bands', 'bento', 'timeline', 'long-letter', 'magazine-grid', 'proof-wall', 'product-tour'];

/** The one harmony colour's hue (Sebin, 12-14): analogous, 35° on from the brand hue, or 35° back where that would
 * land in the indigo-violet band. Every accent and every piece of artwork is the brand hue, this hue or a neutral. */
export const harmonyHue = (hue: number) => { const up = (hue + 35) % 360; return isViolet(up) && !isViolet(hue) ? (hue + 325) % 360 : up; };
/** The secondary colour, in the harmony hue: for artwork and decoration only (never text). */
export function secColour(fk: FamilyKey, hue: number, dark: boolean): string {
  const s = FAMILY_SPECS[fk].sec;
  return `oklch(${dark ? 44 : 82}% ${typeof s === 'number' && s === 0 ? 0.06 : 0.11} ${Math.round(harmonyHue(hue))})`;
}

/** A family drawn in one of its type pairs, as the section library's font record. */
export function familyFont(fk: FamilyKey, pair: PairId): Family {
  const p = PAIRS[pair], r = Number(/--r:(\d+)px/.exec(FAMILY_SPECS[fk].css)?.[1] ?? 14);
  return { n: FAMILIES[fk].name, hd: p.hd, bd: p.bd, r, hw: p.hw, ls: p.ls, ui: SANS };
}

/** The look's own style sheet: shared rules, family, shape (placement, body, dividers, images), grid, then the colour
 * scheme, so the scheme decides the hero and closing bands. */
export function lookCss(fk: FamilyKey, pair: PairId, m: MacroSpec, grid: GridId, scheme: SchemeId, sec: string): string {
  const P = PAIRS[pair];
  const base = `.pg.lk{--sec:${sec};--hd:${P.hd};--bd:${P.bd};--h1s:${P.h1}}.pg.lk>section{position:relative}.pg.lk :is(h1,h2,h3){overflow-wrap:break-word}`
    + `.pg.lk h1{font-size:calc(clamp(36px,6.2cqi,76px)*var(--h1s))}.pg.lk .lg{font-family:var(--hd)}`
    + (P.up ? '.pg.lk :is(h1,h2){text-transform:uppercase}' : '')
    + `.pg.lk :is(.b1,.b2,.nl,.k,cite,.num,summary){font-family:${SANS}}`
    + '.pg.lk>.bg2{background:var(--alt)}.pg.lk>section.mid,.pg.lk>.cta,.pg.lk>.ctq{padding-inline:var(--pl) var(--pr)}'
    // Hero archetypes.
    + '.pg .hero.hart{display:grid;align-items:center;min-height:clamp(420px,46cqi,640px);overflow:hidden}.pg .hart>.hbg{position:absolute;inset:0}.pg .hart>.hbg>*{width:100%;height:100%;border-radius:0;aspect-ratio:auto;object-fit:cover;border:0}'
    + '.pg .htx{position:relative;max-width:640px;background:color-mix(in oklch,var(--bg) 90%,transparent);padding:clamp(24px,4cqi,48px);border-radius:var(--r)}'
    + '.pg .hero.hst,.pg .hero.hq,.pg .hero.hcd,.pg .hero.hof{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:clamp(28px,5cqi,64px);align-items:center}'
    + '.pg .hsn{display:grid;gap:14px}.pg .hsn div{background:var(--soft);border-radius:var(--r);padding:24px}.pg .hsn b{display:block;font:var(--hw,700) clamp(44px,6cqi,84px)/1 var(--hd);color:var(--acc)}.pg .hsn span{color:var(--mute)}'
    + '.pg .hqb{border-left:4px solid var(--acc);padding:8px 0 8px 24px}.pg .hqb p{font:400 clamp(21px,2.4cqi,30px)/1.35 var(--hd);color:var(--ink);max-width:28ch}.pg .hqb cite{margin-top:12px}'
    + '.pg .hcard{background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:var(--r);padding:clamp(20px,3cqi,32px);display:grid;gap:14px}.pg .hcard h3{font-size:15px;text-transform:uppercase;letter-spacing:.06em;margin:0}'
    + '.pg .hcard dl{display:grid;grid-template-columns:auto 1fr;gap:6px 18px;margin:0}.pg .hcard dt{font-weight:650}.pg .hcard dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}.pg .hcard p{margin:0;color:var(--mute)}'
    + '.pg .hol{list-style:none;padding:0;margin:0;display:grid;gap:0;border-top:2px solid var(--ink)}.pg .hol li{display:flex;justify-content:space-between;gap:16px;padding:14px 0;border-bottom:1px solid var(--line);font-weight:650}.pg .hol li span{color:var(--mute);font-weight:400;white-space:nowrap}'
    + '.pg .hero.hsp{text-align:center;display:grid;justify-items:center}.pg .hero.hsp h1,.pg .hero.hsp .lead{margin-inline:auto}.pg .hero.hsp .acts{justify-content:center}'
    + '.pg .stmp{display:grid;place-items:center;width:150px;height:150px;border-radius:50%;border:2px dashed var(--acc);color:var(--acc);font:700 14px/1.2 var(--bd);text-transform:uppercase;letter-spacing:.1em;text-align:center;padding:18px;margin-bottom:28px;overflow-wrap:anywhere}'
    + '.pg .hero .art.band{margin-top:clamp(28px,4cqi,48px);aspect-ratio:5/1}.pg .hero .im.band{margin-top:clamp(28px,4cqi,48px);aspect-ratio:21/9;object-fit:cover}'
    + '.pg.lk .hero.type h1{font-size:calc(clamp(44px,9cqi,112px)*var(--h1s))}.pg .hero.split>.art{max-width:560px}.pg .hart>.hbg>.art{max-width:none}'
    + '.pg .prl{display:grid;border-top:2px solid var(--ink)}.pg .prw{display:grid;grid-template-columns:minmax(0,1.3fr) auto minmax(0,1.5fr) auto;gap:24px;align-items:center;padding:20px 0;border-bottom:1px solid var(--line)}'
    + '.pg .prw .pr{margin:0;font-size:clamp(26px,3cqi,34px)}.pg .prw h3{margin:0}.pg .prw p{margin:0}.pg .prw.hi{border-left:4px solid var(--acc);padding-left:16px}.pg .prw .inc{font-size:15px}'
    + '@container (max-width:760px){.pg .prw{grid-template-columns:minmax(0,1fr);gap:8px}.pg .hero.hst,.pg .hero.hq,.pg .hero.hcd,.pg .hero.hof{grid-template-columns:minmax(0,1fr)}.pg .hero.hart{min-height:0}.pg .hero .art.band{aspect-ratio:3/1}}';
  return base + FAMILY_SPECS[fk].css + macroCss(m) + gridCss(grid) + schemeCss(scheme) + artCss();
}

function macroCss(m: MacroSpec): string {
  const PL: Record<Place, string> = {
    top: '',
    poster: '.pg.lk.p-poster>.hero{min-height:clamp(460px,56cqi,760px);align-content:center;padding-block:clamp(56px,8cqi,120px)}.pg.p-poster>.hero:not(.hart){display:grid}'
      + '.pg.lk.p-poster>.hero h1{font-size:calc(clamp(40px,9cqi,124px)*var(--h1s));max-width:13ch;line-height:.96}',
    inset: '.pg.p-inset>.hero{margin:12px max(3cqi,10px) 0;border-radius:calc(var(--r) + 14px);background-color:var(--soft);padding:clamp(40px,6cqi,88px) max(5cqi,18px)}',
    side: '@container (min-width:980px){.pg.p-side>.hero{float:left;width:38%;min-height:720px;background-color:var(--alt);padding:64px 40px;display:block}.pg.p-side>.hero>*+*{margin-top:22px}'
      + '.pg.p-side>.hero .tcol{grid-template-columns:minmax(0,1fr)}.pg.p-side>section:not(.hero){margin-left:38%;--pl:max(4cqi,24px);--pr:max(4cqi,24px)}.pg.p-side>footer{clear:both}.pg.p-side>.hero h1{font-size:calc(clamp(34px,3.8cqi,56px)*var(--h1s))}.pg.p-side>.hero :is(.art,.im){max-width:none}}',
    stack: '.pg.p-stack>.hero.split{grid-template-columns:minmax(0,1fr);gap:36px}.pg.p-stack>.hero.split>:is(.im,.art){max-width:none;aspect-ratio:21/9}.pg.p-stack>.hero.hart{min-height:clamp(460px,52cqi,720px)}',
  };
  const BD: Record<Body, string> = {
    plain: '.pg.b-plain>section.mid{padding-block:clamp(56px,7cqi,104px)}',
    ruled: '.pg.b-ruled>section.mid+section{border-top:1px solid var(--line)}',
    bands: '.pg.b-bands>section.mid{padding-block:clamp(64px,8cqi,120px)}.pg.b-bands>.bg2{background:var(--soft)}',
    cards: '.pg.b-cards{background:var(--alt)}.pg.b-cards>section.mid{margin:14px max(3cqi,10px);border-radius:calc(var(--r) + 10px);background:var(--bg);border:1px solid var(--line)}.pg.b-cards>section.mid.bg2{background:var(--bg)}',
    tiles: '.pg.b-tiles{background:var(--alt);display:flex;flex-wrap:wrap;column-gap:14px;align-items:stretch}.pg.b-tiles>*{flex:1 1 100%;min-width:0}'
      + '.pg.b-tiles>section.mid{margin:7px max(3cqi,10px);flex-basis:calc(100% - 2*max(3cqi,10px));border-radius:calc(var(--r) + 10px);background:var(--bg)}.pg.b-tiles>section.mid.bg2{background:var(--soft)}'
      + '@container (min-width:900px){.pg.b-tiles>section.t2{flex-basis:calc(50% - max(3cqi,10px) - 7px)}.pg.b-tiles>section.t2a{margin-right:0}.pg.b-tiles>section.t2b{margin-left:0}}',
    zig: '@container (min-width:900px){.pg.b-zig>section.mid.zg{padding-left:max(var(--pl),26cqi)}.pg.b-zig>section.mid:not(.zg){padding-right:max(var(--pr),26cqi)}}.pg.b-zig>.bg2{background:var(--alt)}',
    timeline: '.pg.b-timeline>section.mid{padding-left:calc(var(--pl) + 44px)}.pg.b-timeline>section.mid::after{content:"";position:absolute;left:calc(var(--pl) + 11px);top:0;bottom:0;width:2px;background:color-mix(in oklab,var(--acc) 40%,var(--line))}'
      + '.pg.b-timeline>section.mid>:first-child::before{content:"";position:absolute;left:calc(var(--pl) + 4px);width:16px;height:16px;border-radius:50%;background:var(--acc);margin-top:10px}',
    numbered: '.pg.b-numbered{counter-reset:mid}.pg.b-numbered>section.mid:has(>h2){counter-increment:mid}.pg.b-numbered>section.mid>h2::before{content:counter(mid,decimal-leading-zero);display:block;font:500 15px/1 var(--bd);color:var(--acc);letter-spacing:.08em;margin-bottom:12px}',
    board: '.pg.b-board>section.mn{border:3px double var(--line);margin:24px max(4cqi,12px);border-radius:var(--r);background:var(--soft)}.pg.b-board>section.mn>h2{text-align:center;margin-inline:auto}.pg.b-board .mnl{margin-inline:auto}.pg.b-board>.bg2{background:var(--alt)}',
    wall: '.pg.b-wall .gl:not(.strip){display:block;columns:3 200px;column-gap:12px}.pg.b-wall .gl:not(.strip) .ph{margin-bottom:12px;break-inside:avoid;height:auto}.pg.b-wall .gl:not(.strip) .ph:nth-child(3n+1){aspect-ratio:3/4}'
      + '.pg.b-wall>.bg2{background:var(--alt)}.pg.b-wall .qb blockquote{font-size:clamp(30px,4.4cqi,54px)}',
  };
  const DV: Record<Divider, string> = {
    none: '', space: '.pg.d-space>section.mid{padding-block:clamp(72px,10cqi,140px)}',
    rule: '.pg.d-rule>section.mid+section{border-top:1px solid var(--line)}',
    thick: '.pg.d-thick>section.mid+section{border-top:5px solid var(--ink)}',
    scallop: '.pg.d-scallop>section.mid+section::before{content:"";position:absolute;left:0;right:0;top:0;height:10px;background:radial-gradient(circle at 10px 0,color-mix(in oklch,var(--acc) 45%,transparent) 8px,transparent 9px) 0 0/20px 10px repeat-x}',
    zigzag: '.pg.d-zigzag>section.mid+section::before{content:"";position:absolute;left:0;right:0;top:0;height:10px;background:linear-gradient(135deg,var(--sec) 25%,transparent 25%) -5px 0/10px 10px,linear-gradient(225deg,var(--sec) 25%,transparent 25%) -5px 0/10px 10px}',
    ornament: '.pg.d-ornament>section.mid+section{border-top:1px solid var(--line)}.pg.d-ornament>section.mid+section::before{content:"✦";position:absolute;top:-.75em;left:50%;transform:translateX(-50%);color:var(--acc);background:var(--bg);padding:0 14px;font-size:18px;line-height:1.5}',
  };
  const IM: Record<ImageT, string> = {
    round: '', square: '.pg.i-square :is(.im,.ph,.art){border-radius:0}',
    arch: '.pg.i-arch :is(.hero .im,.hero .art,.ph){border-radius:999px 999px var(--r) var(--r)}',
    frame: '.pg.i-frame :is(.im,.ph,.art){padding:8px;background:var(--bg);border:1px solid var(--line);box-shadow:0 12px 30px -20px var(--ink)}',
    circle: '.pg.i-circle .ph{border-radius:50%;aspect-ratio:1}.pg.i-circle .hero :is(.im,.art){border-radius:50%;aspect-ratio:1;object-fit:cover;max-width:min(100%,440px);justify-self:center}',
    bleed: '.pg.i-bleed :is(.im,.ph,.art){border-radius:0;border:0}',
  };
  return PL[m.place] + BD[m.body] + DV[m.divider] + IM[m.image];
}

function gridCss(g: GridId): string {
  const wide = 'max(6cqi,16px,calc(50cqi - 560px))';
  return ({
    wide: `.pg.g-wide{--pl:${wide};--pr:${wide}}`,
    narrow: '.pg.g-narrow{--pl:max(6cqi,16px,calc(50cqi - 380px));--pr:max(6cqi,16px,calc(50cqi - 380px))}',
    offset: `.pg.g-offset{--pl:${wide};--pr:max(6cqi,16px,calc(100cqi - 940px - ${wide}))}`,
    rail: `.pg.g-rail{--pl:${wide};--pr:${wide}}@container (min-width:761px){.pg.g-rail>section.mid.rl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2.3fr);column-gap:48px;align-items:start}`
      + '.pg.g-rail>section.mid.rl>h2{grid-column:1;grid-row:1/span 4}.pg.g-rail>section.mid.rl>:not(h2){grid-column:2}}',
    duo: `.pg.g-duo{--pl:${wide};--pr:${wide};display:flex;flex-wrap:wrap}.pg.g-duo>*{flex:1 1 100%;min-width:0}`
      + '@container (min-width:900px){.pg.g-duo>section.t2{flex-basis:40%}.pg.g-duo>section.t2a{--pr:max(3cqi,16px)}.pg.g-duo>section.t2b{--pl:max(3cqi,16px);border-left:1px solid var(--line)}}',
  } as Record<GridId, string>)[g];
}

function schemeCss(s: SchemeId): string {
  if (s !== 'split') return '';
  const W = 'color-mix(in oklch,#fff 82%,var(--deep))';
  return '.pg.s-split>.hero,.pg.s-split>.ctq{background-color:var(--deep);color:#fff}.pg.s-split>.cta{background:var(--deep)!important;color:#fff}'
    + `.pg.s-split>:is(.hero,.ctq) :is(p,cite){color:${W}}.pg.s-split>.hero .k{color:${W}}.pg.s-split>:is(.hero,.ctq,.cta) .b2{color:#fff;border-color:color-mix(in oklch,#fff 35%,transparent)}`
    + '.pg.s-split>.hero .htx{background:color-mix(in oklch,var(--deep) 88%,transparent)}.pg.s-split>.hero .hsn div{background:color-mix(in oklch,#fff 10%,var(--deep))}.pg.s-split>.hero .hsn span{color:' + W + '}'
    + '.pg.s-split>.hero .hsn b{color:#fff}.pg.s-split>.hero .hqb p{color:#fff}.pg.s-split>.hero cite b{color:#fff}.pg.s-split>.hero .hol{border-top-color:#fff}.pg.s-split>.hero .hol li span{color:' + W + '}'
    + '.pg.s-split>.hero .stmp{color:#fff;border-color:#fff}'
    // The hours card in a card hero is a light card on the dark band, so its notes keep the card's muted ink (layout
    // checker, café sheet option 12 at 360 px, 12-14: "Villa 22, Street 13" was light grey on white).
    + '.pg.s-split>.hero .hcard :is(p,cite){color:var(--mute)}.pg.s-split>.hero .hol li{border-bottom-color:color-mix(in oklch,#fff 25%,transparent)}';
}
