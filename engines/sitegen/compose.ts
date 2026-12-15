// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text (brief matching, icons, content routing, section-type matching). Layout choice
// stays with hand-written rules, the energy score, fingerprint diversity and the gates.
// Composer (Sebin, 2026-12-13, group 7). Picks six fingerprints (shape, surface, hero, grid, type pair, colour
// scheme) that differ from each other, then assembles each page by rules: the business type's recipe and order
// rules, the shape's lead sections, and the anti-pattern gates. Candidates are compared only with each other (patent
// watch, handoff §21): no import of an existing page and no trained model; blink-8M is not used here.
import { art, rng } from './art';
import {
  a, acts, available, B1, b2, briefCss, css, featSteps, fillCss, hasHero, L, p, plans, sec, SEC_ID, slotCss, targets,
  type Candidate, type Content, type Ctx, type FamilyId, type Kind, type Page, type Section, type Slot, type Variant,
} from './gen';
import {
  DARK_SCHEMES, FAMILY_SPECS, familyFont, GENERIC_MACROS, GRID_NAMES, harmonyHue, HERO_NAMES, lookCss, MACROS, PAIRS, SCHEME_NAMES, schemeTheme, secColour,
  type Body, type Fingerprint, type HeroId,
} from './look';
import { motionCss } from './motion';
import { FAMILIES, keepsOrder, MACRO_NAMES, RECIPES, type FamilyKey, type MacroId, type Part, type Recipe, type SecType } from './recipes';
import { COPY } from './types';
import { h, type VNode } from './vdom';

export const FP_KEYS = ['macro', 'family', 'hero', 'grid', 'pair', 'scheme'] as const;
export const fpKey = (f: Fingerprint) => FP_KEYS.map(k => f[k]).join('|');
/** The seventh axis (Sebin, 12-14): the order of the middle sections. Two orders count as the same when they open with
 * the same section and keep at least 80% of the pairs they share in the same order. Pages with fewer than three
 * middle sections have no order to compare. */
export const sameOrder = (x: readonly string[], y: readonly string[]) => {
  // With fewer than three middle sections there is no order to tell apart; the axis then counts as not shared.
  if (x.length < 3 || y.length < 3) return false;
  if (x[0] !== y[0]) return false;
  const common = x.filter(k => y.includes(k));
  let same = 0, all = 0;
  for (let i = 0; i < common.length; i++) for (let j = i + 1; j < common.length; j++) { all++; if (y.indexOf(common[i]!) < y.indexOf(common[j]!)) same++; }
  return !all || same / all >= 0.8;
};
/** How many of the six fingerprint choices two pages share; with their section orders, how many of seven. */
export const shared = (x: Fingerprint, y: Fingerprint, ox?: readonly string[], oy?: readonly string[]) =>
  FP_KEYS.filter(k => x[k] === y[k]).length + (ox && oy && sameOrder(ox, oy) ? 1 : 0);
export const MAX_SHARED = 3;
const ORDER_NAMES: Record<Part, string> = { logos: 'logos', about: 'about', stats: 'numbers', feat: 'features', items: 'items', gallery: 'photos', quote: 'reviews', price: 'pricing', faq: 'questions', visit: 'visit' };
/** The fingerprint in words, as printed under each option; with the section order when given. */
export const fpText = (f: Fingerprint, order?: readonly Part[]) =>
  `${MACRO_NAMES[f.macro]} · ${FAMILIES[f.family].name} · ${HERO_NAMES[f.hero]} hero · ${GRID_NAMES[f.grid]} grid · ${PAIRS[f.pair].name} · ${SCHEME_NAMES[f.scheme]}`
  + (order?.length ? ` · ${order.map(k => ORDER_NAMES[k]).join(' → ')}` : '');

// ---- Section shapes, for the gates. Two sections side by side must not share a shape; a page has one card grid
// at most. Keyed kind:variant.
export const SHAPE: Record<string, string> = {
  'logos:row': 'strip', 'logos:marquee': 'strip',
  'feat:grid': 'cards', 'feat:bento': 'cards', 'feat:rows': 'rows', 'feat:list': 'list', 'feat:steps': 'steps',
  'about:line': 'text', 'about:split': 'split',
  'items:menu': 'menu', 'items:cols': 'menu', 'items:cards': 'cards',
  'gallery:grid': 'photos', 'gallery:strip': 'reel',
  'visit:cols': 'cols', 'visit:band': 'band', 'visit:split': 'split',
  'stats:row': 'numbers', 'stats:ruled': 'numbers',
  'quote:big': 'quote', 'quote:grid': 'cards', 'quote:pull': 'pull',
  'price:cards': 'cards', 'price:table': 'table', 'price:rows': 'rows',
  'faq:acc': 'faq', 'faq:grid': 'grid2',
  'cta:band': 'band', 'cta:quiet': 'close', 'cta:dark': 'band',
};
/** Pricing as rows: one line per plan, for pages that already have their one card grid. */
export const EXTRA: Partial<Record<Kind, Record<string, Variant>>> = {
  price: {
    rows: { f: 'ceb', d: 2, h: (c, x) => sec('prr', h('h2', null, 'Pricing'), h('div', { class: 'prl' }, c.plans.map((pl, i) => h('div', { class: i === 1 ? 'prw hi' : 'prw' },
      h('div', null, h('h3', null, pl[0]), p(null, pl[2])), h('p', { class: 'pr' }, pl[1]), pl[3].length ? h('p', { class: 'inc' }, pl[3].join(' · ')) : h('span', null),
      B1(c, x, i === 1 ? 'b1' : 'b2'))))) },
  },
};
const variants = (k: Kind): [string, Variant][] => [...Object.entries(L[k]), ...Object.entries(EXTRA[k] ?? {})];

/** Sections each body and each family leans towards (rules; the first is liked most). */
const BODY_PREF: Record<Body, string[]> = {
  plain: ['about:line', 'quote:big', 'feat:rows'], ruled: ['feat:list', 'about:split', 'quote:pull', 'stats:ruled', 'faq:acc', 'items:menu', 'price:rows'],
  bands: ['about:line', 'quote:big', 'stats:row', 'feat:rows', 'visit:cols'], cards: ['feat:list', 'feat:rows', 'items:menu', 'quote:big', 'price:rows', 'faq:acc'],
  tiles: ['feat:bento', 'stats:row', 'quote:big', 'about:line', 'visit:cols', 'gallery:grid'], zig: ['feat:rows', 'about:split', 'visit:split', 'quote:pull'],
  timeline: ['feat:rows', 'feat:steps', 'about:line', 'items:menu', 'quote:pull'], numbered: ['feat:steps', 'feat:rows', 'items:menu', 'faq:acc', 'price:rows'],
  board: ['items:menu', 'items:cols', 'gallery:strip', 'quote:pull', 'visit:cols'], wall: ['gallery:grid', 'quote:grid', 'quote:big', 'stats:row', 'logos:marquee'],
};
const FAM_PREF: Record<FamilyKey, string[]> = {
  minimal: ['feat:list', 'faq:acc', 'logos:row', 'cta:quiet'], swiss: ['feat:list', 'stats:ruled', 'price:table', 'cta:band'], editorial: ['quote:pull', 'about:split', 'stats:ruled', 'cta:quiet'],
  bold: ['feat:bento', 'stats:row', 'logos:marquee', 'cta:dark'], playful: ['feat:grid', 'quote:grid', 'cta:band', 'gallery:strip'], boutique: ['items:menu', 'quote:big', 'gallery:strip', 'cta:quiet'],
  utility: ['visit:cols', 'faq:acc', 'items:menu', 'cta:band'], 'elegant-dark': ['quote:pull', 'items:menu', 'price:table', 'cta:dark'],
  organic: ['about:line', 'quote:big', 'feat:rows', 'cta:band'], retro: ['feat:grid', 'stats:row', 'logos:marquee', 'cta:dark'],
};
const NAV: Record<FamilyKey, string> = { minimal: 'bar', swiss: 'bar', editorial: 'split', bold: 'pill', playful: 'pill', boutique: 'split', utility: 'bar', 'elegant-dark': 'split', organic: 'pill', retro: 'bar' };
/** Sections short enough to sit two to a row in the tile and two-up layouts. */
const SHORT = new Set(['about:line', 'quote:big', 'logos:row', 'visit:cols']);
/** Sections with their own two-column layout: the heading rail leaves them as they are. */
const OWN_GRID = /\b(?:two|fq|pq)\b/;
const CENTRED: ReadonlySet<HeroId> = new Set(['stamp']);

// ---- Gates.
export type Assembled = { hero: HeroId; middle: { kind: Kind; v: string; shape: string; dark: boolean }[]; cta: { v: string; dark: boolean }; heroDark: boolean };
/** The anti-pattern gates. Returns the broken rules, empty when the page passes. */
export function gates(x: Assembled): string[] {
  const out: string[] = [], m = x.middle;
  const shapes = m.map(s => s.shape);
  if (shapes.filter(s => s === 'cards').length > 1) out.push('more than one card grid');
  for (let i = 1; i < m.length; i++) if (shapes[i] === shapes[i - 1]) out.push(`two ${shapes[i]} sections in a row`);
  const darks = [x.heroDark, ...m.map(s => s.dark), x.cta.dark];
  for (let i = 1; i < darks.length; i++) if (darks[i] && darks[i - 1]) out.push('two coloured bands in a row');
  const solid = m.filter(s => s.shape !== 'strip');
  if (CENTRED.has(x.hero) && solid.length <= 1 && solid.every(s => s.shape === 'cards')) out.push('centred hero with only a card grid');
  if (m.length && shapes.at(-1) === (x.cta.v === 'quiet' ? 'close' : 'band')) out.push(`two ${shapes.at(-1)} sections in a row`);
  return [...new Set(out)];
}

// ---- What the hero takes from the content.
const hasVisit = (c: Content) => !!(c.hours.length || c.address || c.phone);
/** Whether this content can carry the hero; a photo always goes in the hero, so with one only picture heroes and
 * the two that add it as a band are possible. */
export function heroFits(hero: HeroId, c: Content): boolean {
  if (c.img && !['split', 'art', 'type', 'stamp'].includes(hero)) return false;
  return hero === 'stat' ? c.stats.length > 0 : hero === 'quote' ? c.quotes.length > 0 : hero === 'card' ? hasVisit(c) : hero === 'offer' ? c.items.length >= 3 : true;
}
/** The content left for the rest of the page once the hero has shown its part. */
function rest(c: Content, hero: HeroId): Content {
  // The big-number hero shows every number (up to four), so the numbers stay one group (Sebin, 12-14, group 10:
  // clinic option 9 had its third number alone far down the page).
  if (hero === 'stat') return { ...c, stats: c.stats.slice(4) };
  if (hero === 'quote') return { ...c, quotes: c.quotes.slice(1) };
  if (hero === 'offer') return { ...c, items: c.items.slice(offerN(c)) };
  if (hero === 'card') return { ...c, hours: [], address: '', area: '', phone: null, email: null };
  return c;
}
/** How many items the offer hero lists: all of them up to five, so the rest never leaves a section of one item. */
const offerN = (c: { items: unknown[] }) => (c.items.length <= 5 ? c.items.length : 4);
const TAKES: Partial<Record<HeroId, Part>> = { stat: 'stats', quote: 'quote', offer: 'items', card: 'visit' };

function heroNode(fp: Fingerprint, c: Content, x: Ctx, seed: string): VNode {
  const kinds = FAMILY_SPECS[fp.family].art, kind = kinds[rng(seed)() < 0.5 ? 0 : 1]!;
  // Only heroes that take a picture (split, art, and the photo band of type and stamp) are drop targets (part 6E).
  const slot = x.slots ? 'hero' : null;
  const media = (cls: string) => {
    if (c.img) return h('img', { class: 'im', src: c.img.src, alt: c.img.alt || c.name, width: c.img.w, height: c.img.h, ...(slot ? { 'data-slot': slot } : {}) });
    const n = art(kind, seed, cls);
    return slot ? { ...n, attrs: { ...n.attrs, 'data-slot': slot } } : n;
  };
  const band = c.img ? h('img', { class: 'im band', src: c.img.src, alt: c.img.alt || c.name, width: c.img.w, height: c.img.h, ...(slot ? { 'data-slot': slot } : {}) }) : null;
  const text = () => [...hasHero(c), acts(B1(c, x), b2(c, x))];
  switch (fp.hero) {
    case 'type': return sec('hero type', c.area ? h('p', { class: 'k' }, c.area) : null, h('h1', null, c.tag), h('div', { class: 'tcol' }, p('lead', c.sub) ?? h('span', null), acts(B1(c, x), b2(c, x))), band);
    case 'split': return sec('hero split', h('div', null, ...text()), media('art r43'));
    case 'art': return sec('hero hart', h('div', { class: 'hbg' }, media('art')), h('div', { class: 'htx' }, ...text()));
    case 'stat': return sec('hero hst', h('div', null, ...text()), h('div', { class: `hsn k${Math.min(c.stats.length, 4)}` }, c.stats.slice(0, 4).map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))));
    case 'quote': { const q = c.quotes[0]!; return sec('hero hq', h('div', null, ...text()), h('div', { class: 'hqb' }, h('p', null, `“${q[0]}”`), h('cite', null, h('b', null, q[1]), q[2] ? ' ' + q[2] : ''))); }
    case 'card': return sec('hero hcd', h('div', null, ...text()), h('div', { class: 'hcard', id: 'visit' }, h('h3', null, c.area || 'Visit us'),
      c.hours.length ? h('dl', null, c.hours.slice(0, 5).flatMap(([d, t]) => [h('dt', null, d), h('dd', null, t || '')])) : null,
      c.address ? h('p', null, c.address) : null, c.phone ? h('p', null, a('tl', c.phone.show, 'tel:' + c.phone.tel)) : null));
    case 'offer': return sec('hero hof', h('div', null, ...text()), h('ul', { class: 'hol' }, c.items.slice(0, offerN(c)).map(({ name: n, price: pr }) => h('li', null, n, pr ? h('span', null, pr) : null))));
    case 'stamp': return sec('hero hsp', h('div', { class: 'stmp' }, c.area || c.name), ...hasHero(c).slice(1), acts(B1(c, x), b2(c, x)), band);
  }
}

// ---- Section types and thin sections (Sebin, 12-14).
/** The content field each middle section shows, declared on the page (data-f). */
export const FIELD: Record<Part, string> = { feat: 'feats', items: 'items', about: 'audience', stats: 'stats', quote: 'quotes', price: 'plans', faq: 'faqs', visit: 'visit', gallery: 'gallery', logos: 'logos' };
/** What the section is (data-sec): the recipe declares which types each field may fill (fieldSecs). */
export const secType = (k: Part, c: Content): SecType => k === 'feat' ? (featSteps(c) ? 'steps' : 'reasons')
  : k === 'items' ? (c.type === 'cafe' || c.type === 'restaurant' ? 'menu' : 'services')
  : ({ about: 'about', stats: 'numbers', quote: 'reviews', price: 'pricing', faq: 'questions', visit: 'visit', gallery: 'photos', logos: 'logos' } as const)[k];
/** Least words a full section carries; under it, a section is drawn as a compact strip. */
export const MIN_WORDS = 25;
/** Words a node shows, counted like the layout checker counts them. */
export const words = (n: VNode | string | null | undefined | (VNode | string | null)[]): number =>
  n == null ? 0 : typeof n === 'string' ? (n.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length
    : Array.isArray(n) ? n.reduce<number>((s, x) => s + words(x), 0) : n.tag === 'svg' ? 0 : words(n.children as (VNode | string)[]);
const STRIP_CSS = '.pg .nv .lg{min-width:0;flex:0 1 auto;overflow-wrap:anywhere;line-height:1.2}.pg .nv .nb{flex:none;gap:8px}.pg .nv .bi{display:none;width:20px;height:20px;fill:currentColor}.pg .nv .nl.r{flex:none}'
  + '@container (max-width:359px){.pg .nv .nb{padding:0;width:46px;justify-content:center}.pg .nv .nb .bt{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.pg .nv .nb .bi{display:block}}'
  // The bento's feature card stays dark under every family's card colour (contact sheet 12-14, clinic option 5: the
  // utility family's card colour replaced the dark one and left white text on a pale card).
  + '.pg.lk .bn .cd.n3{background:var(--deep);color:#fff}'
  // Tints of the accent are mixed in OKLab with a grey of the page's lightness, not with the page colour itself: a cream
  // page mixed in pulled a green icon tile to hue 143 (layout checker, clinic sheet option 12, 12-14).
  + '.pg.lk .ic{background:color-mix(in oklab,var(--acc) 18%,oklch(from var(--bg) l 0 0));border-color:color-mix(in oklab,var(--acc) 35%,oklch(from var(--bg) l 0 0))}'
  // Feature icons (group 10): Lucide line icons in the accent colour; Swiss and Minimal drop the tile behind them.
  + '.pg .ic{display:grid;place-items:center;color:var(--acc)}.pg .ic svg{width:60%;height:60%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.pg .ic svg .f{fill:currentColor}'
  + '.pg.f-swiss .ic{width:28px;height:28px;background:none;border:0}.pg.f-swiss .ic svg{width:100%;height:100%}.pg.f-minimal .ic{background:none}'
  + '.pg .hsn.k4{grid-template-columns:repeat(2,minmax(0,1fr))}'
  // A short About ("who we care for", under MIN_WORDS) is one centred line, heading and text side by side (Sebin,
  // 12-14, group 10: as a strip it was still a wide, half-empty band in clinic options 1, 2, 7 and 9).
  + '.pg>section.ab.strip{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:center;column-gap:clamp(16px,2.5cqi,32px);row-gap:6px;text-align:center}'
  + '.pg>section.ab.strip>h2{margin:0;font-size:clamp(20px,2.2cqi,26px)}.pg>section.ab.strip .abt{margin:0;font-size:clamp(17px,1.7cqi,20px);max-width:60ch}'
  + '.pg>section.strip{padding-block:clamp(32px,4.5cqi,52px)}.pg>section.strip:is(.fq,.pq,.vs,.mn){display:block}'
  + '.pg>section.strip>h2{font-size:clamp(22px,2.6cqi,30px);margin-bottom:14px}.pg>section.strip .abt{max-width:60ch}'
  // A strip keeps its compact padding in styles that pad every section more (Minimal), and in the numbered body the
  // section number sits on the heading's line rather than above it (group 10: clinic options 1 and 7).
  + '.pg>section.mid.strip{padding-block:clamp(32px,4.5cqi,52px)}.pg.b-numbered>section.strip>h2::before{display:inline;margin:0 10px 0 0}';

/** A shape's order for the sections a page has (Sebin, 12-14), moved only as far as the recipe's order rules (and the
 * rule that reviews come before pricing) need; then the same with optional sections left out, and with two neighbours
 * swapped, for the gates to choose from. The first plan is the shape's own order. */
export function macroPlans(order: readonly Part[], av: Set<Slot>, rec?: Recipe): Slot[][] {
  const rules: [Part, Part][] = [...(rec?.order ?? []), ['quote', 'price']];
  const fix = (pl: Slot[]) => {
    const q = [...pl];
    for (let n = 0; n < 30; n++) {
      let moved = false;
      for (const [x, y] of rules) { const i = q.indexOf(x), j = q.indexOf(y); if (i >= 0 && j >= 0 && i > j) { q.splice(i, 1); q.splice(j, 0, x); moved = true; } }
      if (!moved) break;
    }
    return q;
  };
  const base = fix(order.filter(k => av.has(k)) as Slot[]);
  const optional = base.filter(k => (k === 'logos' || k === 'stats' || k === 'faq') && !rec?.required.includes(k));
  const out: Slot[][] = [], seen = new Set<string>();
  const push = (pl: Slot[]) => { const k = pl.join(); if (!seen.has(k) && (!rec || keepsOrder(rec, pl)) && !(pl.includes('price') && pl.indexOf('quote') > pl.indexOf('price'))) { seen.add(k); out.push(pl); } };
  for (let mask = 0; mask < 1 << optional.length; mask++) {
    const pl = base.filter(k => !optional.some((o, i) => o === k && mask & (1 << i)));
    push(pl);
    for (let i = 0; i + 1 < pl.length; i++) { const q = [...pl]; [q[i], q[i + 1]] = [q[i + 1]!, q[i]!]; push(q); }
  }
  return out;
}

/** Plans that fit a set's order rules: the given ones that fit, else each with one section moved, else two. Moves keep
 * the recipe's order rules and reviews before pricing. Ordered as given, so the shape's own order stays first. */
function fitting(plans: Slot[][], set: readonly (readonly Part[])[], rec?: Recipe): Slot[][] {
  const ok = (pl: Slot[]) => (!rec || keepsOrder(rec, pl)) && !(pl.includes('price') && pl.indexOf('quote') > pl.indexOf('price')) && orderFits(set, pl as Part[]);
  const moves = (pl: Slot[]) => { const out: Slot[][] = []; for (let i = 0; i < pl.length; i++) for (let j = 0; j < pl.length; j++) if (i !== j && j !== i + 1) { const q = [...pl]; const [x] = q.splice(i, 1); q.splice(j > i ? j - 1 : j, 0, x!); out.push(q); } return out; };
  let level = plans;
  for (let depth = 0; depth < 3; depth++) {
    const seen = new Set<string>(), out: Slot[][] = [];
    for (const pl of level) { const k = pl.join(); if (!seen.has(k) && ok(pl)) { seen.add(k); out.push(pl); } }
    if (out.length) return out;
    if (depth === 2) break;
    const next: Slot[][] = [], nk = new Set<string>();
    for (const pl of level) for (const q of moves(pl)) { const k = q.join(); if (!nk.has(k)) { nk.add(k); next.push(q); } }
    level = next.slice(0, 4000);
  }
  return [];
}

/** Middle sections, cta and nav for one fingerprint, or null when no arrangement passes the gates. */
export function arrange(fp: Fingerprint, c: Content, seed: number, set: readonly (readonly Part[])[] = []): { plan: Slot[]; picks: [Kind, string][]; cta: string; a: Assembled } | null {
  const m = MACROS[fp.macro], c2 = rest(c, fp.hero), rec = c.type ? RECIPES[c.type] : undefined;
  const av = available(c2), took = TAKES[fp.hero];
  const met = (k: Part) => av.has(k) || took === k;
  if (m.needs && !m.needs.every(met)) return null;
  if (m.needsAny && !m.needsAny.some(met)) return null;
  if (fp.macro === 'gallery-wall' && c.gallery.length < 2) return null;
  if (fp.macro === 'schedule' && !c.hours.length) return null;
  const r = rng(`${seed}|${fpKey(fp)}|plan`);
  // The shape's own order first, with optional sections dropped or two neighbours swapped only where the gates need it.
  // With other pages of the set given (group 11), only orders that fit the set's order rules (orderFits) are tried:
  // the shape's own plans first, then each with one section moved, then two, the least moved scoring best.
  const own0 = macroPlans(m.order, av, rec), base = own0[0] ?? [];
  const own = set.length ? fitting(own0, set, rec) : own0;
  const dist = (pl: Slot[]) => { let d = 0; for (let i = 0; i < pl.length; i++) for (let j = i + 1; j < pl.length; j++) if (base.indexOf(pl[i]!) > base.indexOf(pl[j]!)) d++; return d; };
  if (set.length && own0.length && !own.length) return null;
  const scored = [...own.map(pl => ({ pl, s: 20 + pl.length * 1.2 - dist(pl) * 2 + r() * 0.3 })),
    ...(own.length ? [] : (plans(av, rec).length ? plans(av, rec) : plans(av)).map(pl => ({ pl, s: pl.length * 0.6 + r() * 0.8 })))]
    .filter(x => x.pl.length >= m.min).sort((x, y) => y.s - x.s);
  const split = fp.scheme === 'split';
  const pref = [...BODY_PREF[m.body], ...FAM_PREF[fp.family]];
  const score = (key: string, rr: () => number) => { const i = pref.indexOf(key); return (i < 0 ? 0 : 10 - Math.min(i, 9)) + rr() * 3; };
  const ctas = variants('cta').map(([v, vr]) => ({ v, dark: split || !!(vr.dark || vr.acc) })).sort((x, y) => score('cta:' + y.v, r) - score('cta:' + x.v, r));
  for (const { pl } of scored.slice(0, 12)) {
    const opts = pl.map(k => variants(k).filter(([, vr]) => !vr.need || vr.need(c2)).map(([v, vr]) => ({ v, vr, s: score(`${k}:${v}`, r) })).sort((x, y) => y.s - x.s));
    if (opts.some(o => !o.length)) continue;
    for (const cta of ctas) {
      const pick: { v: string; shape: string; dark: boolean }[] = [];
      const dfs = (i: number, cards: number): boolean => {
        if (i === pl.length) return gates({ hero: fp.hero, middle: pick.map((x, j) => ({ kind: pl[j]!, ...x })), cta, heroDark: split }).length === 0;
        for (const o of opts[i]!) {
          const shape = SHAPE[`${pl[i]}:${o.v}`]!, dark = !!(o.vr.dark || o.vr.acc);
          if (shape === 'cards' && cards) continue;
          if (i > 0 && (pick[i - 1]!.shape === shape || (pick[i - 1]!.dark && dark))) continue;
          if (i === 0 && split && dark) continue;
          pick.push({ v: o.v, shape, dark });
          if (dfs(i + 1, cards + (shape === 'cards' ? 1 : 0))) return true;
          pick.pop();
        }
        return false;
      };
      if (dfs(0, 0)) return { plan: pl, picks: pl.map((k, j) => [k, pick[j]!.v]), cta: cta.v,
        a: { hero: fp.hero, middle: pick.map((x, j) => ({ kind: pl[j]!, ...x })), cta, heroDark: split } };
    }
  }
  return null;
}

/** Builds one page for a fingerprint. `hue` is the accent hue; `chroma` the user's own colour's, if given. */
export function compose(fp: Fingerprint, c: Content, seed: number, hue: number, chroma: number | null, pre?: ReturnType<typeof arrange>, site?: SiteNav, extra: Own[] = [], slots = false): { cand: Candidate; page: Page; a: Assembled } | null {
  // `pre`: the arrangement for this fingerprint, brief and seed, when the caller has already made it.
  const ar = pre !== undefined ? pre : arrange(fp, c, seed);
  if (!ar) return null;
  const spec = FAMILY_SPECS[fp.family], m = MACROS[fp.macro], dark = DARK_SCHEMES.has(fp.scheme);
  const own = chroma != null, t = schemeTheme(fp.scheme, hue, own ? Math.min(0.2, Math.max(0.03, chroma)) : spec.chroma, own ? 47 : spec.accL, own);
  const F = familyFont(fp.family, fp.pair), sc = PAIRS[fp.pair].hd.includes('Serif') ? 1.333 : 1.25;
  const c2 = rest(c, fp.hero);
  const kinds: Kind[] = ['nav', 'hero', ...ar.plan, 'cta', 'foot'];
  const tk = fp.hero === 'card' ? [...kinds, 'visit' as Kind] : kinds;
  const x: Ctx = { kinds: tk, ...targets(c, tk), nb: true, ...(slots ? { slots: true } : {}), ...siteCtx(site, c, tk) };
  const get = (k: Kind, v: string) => (L[k][v] ?? EXTRA[k]![v])!;
  const list: Mid[] = ar.picks.map(([k, v]) => ({ k, v, n: get(k, v).h(c2, x) }));
  for (const o of extra) list.splice(Math.min(o.at, list.length), 0, { k: 'x', v: 'own', n: o.n, f: o.f, t: o.t });
  const mids = middles(fp, list, c2);
  const heroSeed = `${fpKey(fp)}|${c.name}|${seed}`;
  const nav = L.nav[NAV[fp.family]]!.h(c, x), hero = heroNode(fp, c, x, heroSeed);
  const cta = get('cta', ar.cta).h(c, x), foot = L.foot.cols!.h(c, x);
  const root = ['pg', 'lk', `f-${fp.family}`, `p-${m.place}`, `b-${m.body}`, `d-${m.divider}`, `i-${m.image}`, `g-${fp.grid}`, `s-${fp.scheme}`, `r-${m.reveal}`].join(' ');
  const pageCss = css(t, F, sc).replace('.pg section:nth-of-type(even):not(.dk):not(.cta){background:var(--alt)}', '')
    + fillCss() + slotCss() + briefCss() + lookCss(fp.family, fp.pair, m, fp.grid, fp.scheme, secColour(fp.family, hue, dark)) + motionCss(fp.family, m.reveal)
    + `.pg{--har-h:${Math.round(harmonyHue(hue))}}` + STRIP_CSS;
  const secs: Section[] = [['nav', NAV[fp.family], L.nav[NAV[fp.family]]!], ['hero', fp.hero, { f: 'ceb', h: () => hero }],
    ...ar.picks.map(([k, v]) => [k, v, get(k, v)] as Section), ['cta', ar.cta, get('cta', ar.cta)], ['foot', 'cols', L.foot.cols!]];
  const fam: FamilyId = FAMILIES[fp.family].surface;
  return {
    cand: { secs, e: 0, key: secs.map(s => s[0] + ':' + s[1]) },
    page: { css: pageCss, tree: h('div', { class: root }, nav, hero, ...mids, cta, foot), t, F, sc, fam, dark, motion: fp.family, fp },
    a: ar.a,
  };
}

/** The middle sections' marks, shared by the landing page and every page of a site: the section id, its field and
 * type, the drop cap, thin sections as strips, alternate bands, two short sections side by side, the heading rail. */
export type Mid = { k: Kind | 'x'; v: string; n: VNode; f?: string; t?: string };
/** A section the Website maker draws itself (text, products, form), placed at `at` among the composer's sections. */
export type Own = { at: number; n: VNode; f: string; t: string };
export function middles(fp: Fingerprint, xs: Mid[], c2: Content): VNode[] {
  const m = MACROS[fp.macro];
  const two = m.body === 'tiles' || fp.grid === 'duo';
  const alt = ['bands', 'zig', 'board', 'wall'].includes(m.body);
  const short = xs.map(({ k, v }) => two && SHORT.has(`${k}:${v}`));
  const pair = short.map(() => '');
  for (let i = 0; i + 1 < short.length; i++) if (short[i] && short[i + 1] && !pair[i]) { pair[i] = ' t2 t2a'; pair[i + 1] = ' t2 t2b'; i++; }
  return xs.map(({ k, v, n, f, t }, i) => {
    const id = k === 'x' ? null : SEC_ID[k];
    if (id) n.attrs.id = id;
    n.attrs['data-f'] = k === 'x' ? f : FIELD[k as Part]; n.attrs['data-sec'] = k === 'x' ? t : secType(k as Part, c2);
    // A drop cap only on a paragraph of three lines or more (Sebin, 12-14, group 10): about 50 characters fit a line
    // of the big about text at desktop width (40ch at 32px), 70 beside the heading; at 390 lines only get shorter.
    if (k === 'about') for (const ch of n.children) if (ch && typeof ch === 'object' && !Array.isArray(ch) && ch.attrs.class === 'abt'
      && c2.audience.length >= 3.4 * (v === 'split' ? 70 : 50)) ch.attrs.class = 'abt dc';
    // A section under MIN_WORDS words is a compact strip, one column (Sebin, 12-14): no half-empty two-column block.
    const thin = words(n) < MIN_WORDS;
    const cls = thin ? String(n.attrs.class ?? '').replace(/\b(?:two|t2[ab]?)\b/g, '') : String(n.attrs.class ?? '');
    const extra = ' mid' + (alt && i % 2 ? ' bg2' : '') + (m.body === 'zig' && i % 2 ? ' zg' : '') + (thin ? ' strip' : pair[i])
      + (!thin && fp.grid === 'rail' && !OWN_GRID.test(cls) && (n.children[0] as VNode | undefined)?.tag === 'h2' ? ' rl' : '');
    n.attrs.class = (cls + extra).replace(/\s+/g, ' ').trim();
    return n;
  });
}

// ---- Website maker pages (group 11, part 6B). Same look as the picked home page; the composer's rules pick each
// section's variant (the home page's own where it has that section). No model takes part (standing rule).
/** Links to the site's pages and the page shown; `at` maps a section id to the page file that holds it, so a button
 * that leads to a section on another page links there. */
export type SiteNav = { nav: [string, string][]; here: string; at: Partial<Record<string, string>>; legal?: [string, string] };
function siteCtx(site: SiteNav | undefined, c: Content, kinds: Kind[]): Partial<Ctx> {
  if (!site) return {};
  const t = targets(c, [...kinds, ...(['visit', 'price'] as Kind[]).filter(k => site.at[SEC_ID[k]!])]);
  const fix = (u: string | null) => (u?.startsWith('#') && !kinds.includes(u === '#visit' ? 'visit' : 'price') ? (site.at[u.slice(1)] ? `${site.at[u.slice(1)]}${u}` : null) : u);
  return { nav: site.nav, here: site.here, legal: site.legal, h1: fix(t.h1), h2: fix(t.h2), slots: true };
}
/** Variants for an inner page's sections: the home page's where it used that kind, else the composer's preferences
 * for the shape and family, with the gates' neighbour rules (no two same shapes or dark bands in a row, one card grid). */
export function innerVariants(fp: Fingerprint, kinds: Part[], c: Content, seed: number, home: Partial<Record<string, string>>): string[] | null {
  const m = MACROS[fp.macro], r = rng(`${seed}|${fpKey(fp)}|inner|${kinds.join(',')}`);
  const pref = [...BODY_PREF[m.body], ...FAM_PREF[fp.family]];
  const score = (key: string) => { const i = pref.indexOf(key); return (i < 0 ? 0 : 10 - Math.min(i, 9)) + r() * 3; };
  const opts = kinds.map(k => {
    const all = variants(k).filter(([, vr]) => !vr.need || vr.need(c)).map(([v, vr]) => ({ v, vr, s: score(`${k}:${v}`) + (home[k] === v ? 100 : 0) }));
    return all.sort((x, y) => y.s - x.s);
  });
  if (opts.some(o => !o.length)) return null;
  const pick: { v: string; shape: string; dark: boolean }[] = [];
  const dfs = (i: number, cards: number): boolean => {
    if (i === kinds.length) return true;
    for (const o of opts[i]!) {
      const shape = SHAPE[`${kinds[i]}:${o.v}`]!, dark = !!(o.vr.dark || o.vr.acc);
      if (shape === 'cards' && cards) continue;
      if (i > 0 && (pick[i - 1]!.shape === shape || (pick[i - 1]!.dark && dark))) continue;
      pick.push({ v: o.v, shape, dark });
      if (dfs(i + 1, cards + (shape === 'cards' ? 1 : 0))) return true;
      pick.pop();
    }
    return false;
  };
  // With every combination ruled out, each kind keeps its best variant (a page of one long list has no neighbours).
  return dfs(0, 0) ? pick.map(x => x.v) : opts.map(o => o[0]!.v);
}
/** One inner page: the home page's nav, a page heading, the given sections, the home page's closing band and footer.
 * `own` are sections the Website maker builds itself (text, products, form), placed after the composer's ones. */
export function innerPage(fp: Fingerprint, home: Page, homeCta: string, c: Content, seed: number, site: SiteNav, title: string, lead: string,
  parts: Part[], homeV: Partial<Record<string, string>>, own: Own[]): Page {
  const kinds: Kind[] = ['nav', ...parts, 'cta', 'foot'];
  const x: Ctx = { kinds, ...targets(c, kinds), nb: true, ...siteCtx(site, c, kinds) };
  const vs = innerVariants(fp, parts, c, seed, homeV) ?? [];
  const get = (k: Kind, v: string) => (L[k][v] ?? EXTRA[k]![v])!;
  const list: Mid[] = parts.map((k, i) => ({ k, v: vs[i]!, n: get(k, vs[i]!).h(c, x) }));
  for (const o of own) list.splice(Math.min(o.at, list.length), 0, { k: 'x', v: 'own', n: o.n, f: o.f, t: o.t });
  const mids = middles(fp, list, c);
  const head = sec('hero phd', h('h1', null, title), p('lead', lead));
  const root = String(home.tree.attrs.class ?? 'pg');
  const nav = L.nav[NAV[fp.family]]!.h(c, x), cta = get('cta', homeCta).h(c, x), foot = L.foot.cols!.h(c, x);
  return { ...home, tree: h('div', { class: root }, nav, head, ...mids, cta, foot) };
}

// ---- Choosing six fingerprints.
export type Pick = { fp: Fingerprint; cand: Candidate; page: Page; a: Assembled; order: Part[]; hue: number };
/** Up to `n` pages whose fingerprints share at most three of six values pairwise, none of them in `avoid` (the
 * fingerprints this session has already shown). Scores are rules: the recipe's shapes and families first, then a
 * seeded nudge so that More options brings up others. */
type ChooseOpts = { family: FamilyKey | null; families: FamilyKey[]; wild?: FamilyKey | null; macro: MacroId | null; dark: boolean; seed: number; avoid?: ReadonlySet<string>; hue: (i: number) => number; chroma: number | null; n?: number;
  /** Preview only (part 4, Sebin 12-15): mark picture boxes as drop targets. Marks never change the design and exports strip them. */ slots?: boolean };
/** Whether two section orders are the same list turned round (Sebin, 12-14, group 10): ABCD and CDAB read as one
 * order. The same order counts too. */
export const isRotation = (x: readonly string[], y: readonly string[]) => x.length === y.length && x.length > 0
  && x.some((_, k) => x.every((v, i) => v === y[(i + k) % y.length]));
/** At most this many of a set open with About right after the hero (Sebin, 12-14, group 10). */
export const MAX_ABOUT_FIRST = 2;
/** Length of a run of middle sections two pages of a set may not share (Sebin, 12-15, group 11): about → features →
 * items in two options reads as the same page however the rest is ordered. */
export const RUN = 3;
/** Whether two section orders share a run of `len` consecutive sections in the same order. */
export const sharesRun = (x: readonly string[], y: readonly string[], len = RUN) => {
  if (x.length < len || y.length < len) return false;
  const runs = new Set<string>();
  for (let i = 0; i + len <= x.length; i++) runs.add(x.slice(i, i + len).join('>'));
  for (let i = 0; i + len <= y.length; i++) if (runs.has(y.slice(i, i + len).join('>'))) return true;
  return false;
};
/** Whether a page may join a set by the order rules: no order a rotation of another's, no shared run of three middle
 * sections, About first in at most two. */
export const orderFits = (set: readonly (readonly Part[])[], ord: readonly Part[]) =>
  !set.some(o => isRotation(o, ord) || sharesRun(o, ord)) && !(ord[0] === 'about' && set.filter(o => o[0] === 'about').length >= MAX_ABOUT_FIRST);
export function choose(c: Content, o: ChooseOpts): Pick[] {
  const rec = c.type ? RECIPES[c.type] : null, n = o.n ?? 6, r = rng(`choose|${o.seed}`);
  // The type's families, then one wildcard from outside them (Sebin, 12-14): each set of six carries it.
  const wild = o.family ? null : o.wild ?? null;
  const fams = o.family ? [o.family] : [...new Set([...o.families.slice(0, 4), ...(wild ? [wild] : [])])];
  const macros = o.macro ? [o.macro] : [...new Set([...(rec?.macros ?? []), ...GENERIC_MACROS])];
  const pool: { fp: Fingerprint; s: number; key: string }[] = [];
  for (const [fi, family] of fams.entries()) {
    const spec = FAMILY_SPECS[family];
    for (const [mi, macro] of macros.entries()) {
      const M = MACROS[macro], inRec = rec ? rec.macros.indexOf(macro) : -1;
      for (const [hi, hero] of M.heroes.entries()) {
        if (!heroFits(hero, c)) continue;
        for (const [gi, grid] of M.grids.entries()) for (const [pi, pair] of spec.pairs.entries()) for (const [si, scheme] of spec.schemes[o.dark ? 'dark' : 'light'].entries()) {
          // Trust types: no monospace headlines (mono stays for labels and body).
          if (rec?.trust && PAIRS[pair].hd.includes('Mono')) continue;
          const s = (fams.length - fi) * 0.9 + (inRec >= 0 ? 4 - inRec * 0.5 : o.macro ? 4 : 1 - mi * 0.02) + (1 - hi * 0.3) + (0.4 - gi * 0.2) + (0.3 - pi * 0.15) + (0.3 - si * 0.1) + r() * 1.6;
          const fp: Fingerprint = { macro, family, hero, grid, pair, scheme };
          pool.push({ fp, s, key: fpKey(fp) });
        }
      }
    }
  }
  pool.sort((x, y) => y.s - x.s);
  // Whether a page can be arranged depends only on its shape, hero, family and whether the hero is dark.
  const can = new Map<string, boolean>(), opens = new Map<string, string>();
  const canKey = (f: Fingerprint) => `${f.macro}|${f.hero}|${f.family}|${f.scheme === 'split'}`;
  const arrangeable = (f: Fingerprint) => {
    const k = canKey(f); let v = can.get(k);
    if (v == null) { const a = arrange(f, c, o.seed); can.set(k, v = !!a); if (a) opens.set(k, a.a.middle[0]?.kind ?? ''); }
    return v;
  };
  // Arrangements by fingerprint: the section order is known before a page is built, so a page that breaks the order
  // rules is passed over without building it.
  const arr = new Map<string, ReturnType<typeof arrange>>();
  const arrOf = (f: Fingerprint, set: readonly (readonly Part[])[] = []) => { const k = fpKey(f) + '#' + set.map(x => x.join('>')).join(';'); let a = arr.get(k); if (a === undefined) arr.set(k, a = arrange(f, c, o.seed, set)); return a; };
  const out: Pick[] = [], bad = new Set<string>(), uses = new Map<string, number>();
  const use = (k: string) => uses.get(k) ?? 0;
  /** The last free place goes to the wildcard when no page has it yet. */
  const needWild = () => !!wild && out.length === n - 1 && !out.some(p0 => p0.fp.family === wild);
  const orderOf = (b: { a: Assembled }) => b.a.middle.map(s => s.kind as Part);
  // More options: prefer pages unlike the ones already shown too, not only unlike each other (a soft rule: if the
  // brief leaves few shapes, near repeats still come rather than no pages).
  const prev = [...(o.avoid ?? [])].filter(k => !k.startsWith('order:')).map(k => k.split('|')).filter(a => a.length === FP_KEYS.length)
    .map(a => Object.fromEntries(FP_KEYS.map((k, i) => [k, a[i]])) as unknown as Fingerprint);
  const near = (f: Fingerprint) => prev.reduce((m, p0) => Math.max(m, shared(p0, f)), 0);
  // Shown pages with their orders (seenWith's `order:` entries): a new page shares at most three of seven with each,
  // unless no page can fill the place that way (then the order rules and this give way together).
  const shownPages = [...(o.avoid ?? [])].filter(k => k.startsWith('order:')).map(k => {
    const [key, ord] = k.slice(6).split('#'); const a = key!.split('|');
    return { fp: Object.fromEntries(FP_KEYS.map((k2, i) => [k2, a[i]])) as unknown as Fingerprint, order: (ord ? ord.split('>') : []) as Part[] };
  });
  const apartFromShown = (f: Fingerprint, ord: readonly Part[]) => !shownPages.some(p0 => shared(p0.fp, f, p0.order, ord) > MAX_SHARED);
  // The order rules (orderFits) hold whenever another page can take the place; a thin brief has few orders to give
  // (three sections make six orders in two rotation families), so a place no page fills by the rules is filled
  // without them rather than left empty.
  const skip = new Set<string>();
  let relax = false;
  while (out.length < n) {
    let best: { fp: Fingerprint; v: number } | null = null;
    const orders = out.map(p0 => p0.order), keys = new Set(out.map(p0 => fpKey(p0.fp)));
    for (const q of pool) {
      const key = q.key;
      if (bad.has(key) || skip.has(key) || o.avoid?.has(key) || keys.has(key) || !arrangeable(q.fp) || out.some(p0 => shared(p0.fp, q.fp) > MAX_SHARED)) continue;
      if (needWild() && q.fp.family !== wild) continue;
      // Pages that open with the same section look alike at a glance, so the opening counts like the shape does.
      const v = q.s - 1.2 * Math.max(0, near(q.fp) - 2) - 2 * use('o' + opens.get(canKey(q.fp))) - 6 * use('m' + q.fp.macro) - 1.2 * use('f' + q.fp.family) - 0.9 * use('h' + q.fp.hero) - 0.4 * use('s' + q.fp.scheme) - 0.3 * use('g' + q.fp.grid);
      if (best && v <= best.v) continue;
      // The order rules, checked only for a page that would win: its order is known from the arrangement.
      // Its order is fitted to the set when another order of the shape can fit; a shape with none is passed over.
      if (!relax) { const a = arrOf(q.fp, orders); if (!a || !apartFromShown(q.fp, orderOf(a))) { skip.add(key); continue; } }
      best = { fp: q.fp, v };
    }
    if (!best) { if (!relax && skip.size) { relax = true; skip.clear(); continue; } break; }
    const ar = arrangeable(best.fp) ? (relax ? arrOf(best.fp) : arrOf(best.fp, out.map(p0 => p0.order))) : null, ord = ar ? orderOf(ar) : [];
    // Seven axes: the section order counts too, so two pages share at most three of seven.
    if (!ar || out.some(p0 => shared(p0.fp, best!.fp, p0.order, ord) > MAX_SHARED)) { bad.add(fpKey(best.fp)); continue; }
    if (!relax && (!orderFits(out.map(p0 => p0.order), ord) || !apartFromShown(best.fp, ord))) { skip.add(fpKey(best.fp)); continue; }
    const hue = o.hue(out.length), built = compose(best.fp, c, o.seed, hue, o.chroma, ar, undefined, [], o.slots);
    if (!built) { bad.add(fpKey(best.fp)); continue; }
    out.push({ fp: best.fp, ...built, order: orderOf(built), hue });
    relax = false;
    for (const k of ['o' + (built.a.middle[0]?.kind ?? ''), 'm' + best.fp.macro, 'f' + best.fp.family, 'h' + best.fp.hero, 's' + best.fp.scheme, 'g' + best.fp.grid]) uses.set(k, use(k) + 1);
  }
  if (out.length >= n) return out;
  // The greedy pick can paint itself into a corner (a fixed style on a thin brief). Search for a full set of n among the
  // pages that can be drawn, best scores first and each shape once where possible, before settling for fewer.
  const seen = new Set<string>();
  const cands = pool.filter(q => { const k = q.key; if (seen.has(k) || bad.has(k) || o.avoid?.has(k)) return false; seen.add(k); return arrangeable(q.fp); }).map(q => q.fp);
  for (const [strict, macroOnce] of [[true, true], [false, true], [false, false]] as const) {
    let budget = 40_000;
    const pick: Fingerprint[] = [];
    const dfs = (from: number): boolean => {
      if (pick.length === n) return true;
      for (let i = from; i < cands.length && budget-- > 0; i++) {
        const f = cands[i]!;
        if (pick.some(p0 => shared(p0, f) > MAX_SHARED || (macroOnce && p0.macro === f.macro))) continue;
        pick.push(f);
        if (dfs(i + 1)) return true;
        pick.pop();
      }
      return false;
    };
    if (!dfs(0)) continue;
    if (wild && !pick.some(f => f.family === wild)) continue;
    const ars: ReturnType<typeof arrange>[] = [], orders: Part[][] = [];
    for (const f of pick) { const a = arrOf(f, strict ? orders : []); ars.push(a); if (!a) break; orders.push(orderOf(a)); }
    if (!ars.every(Boolean) || ars.length < pick.length) continue;
    if (pick.some((f, i) => pick.some((g, j) => i < j && shared(f, g, orders[i], orders[j]) > MAX_SHARED))) continue;
    if (strict && orders.some((ord, i) => !orderFits(orders.slice(0, i), ord))) continue;
    const built = pick.map((f, i) => compose(f, c, o.seed, o.hue(i), o.chroma, ars[i], undefined, [], o.slots));
    if (!built.every(Boolean)) continue;
    return pick.map((fp, i) => ({ fp, ...built[i]!, order: orders[i]!, hue: o.hue(i) }));
  }
  return out;
}
