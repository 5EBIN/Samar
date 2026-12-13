// Composer (Sebin, 2026-12-13, group 7). Picks six fingerprints (shape, surface, hero, grid, type pair, colour
// scheme) that differ from each other, then assembles each page by rules: the business type's recipe and order
// rules, the shape's lead sections, and the anti-pattern gates. Candidates are compared only with each other (patent
// watch, handoff §21): no import of an existing page and no trained model; blink-8M is not used here.
import { art, rng } from './art';
import {
  a, acts, available, B1, b2, briefCss, css, fillCss, hasHero, L, p, plans, sec, SEC_ID, slotCss, targets,
  type Candidate, type Content, type Ctx, type FamilyId, type Kind, type Page, type Section, type Slot, type Variant,
} from './gen';
import {
  DARK_SCHEMES, FAMILY_SPECS, familyFont, GENERIC_MACROS, GRID_NAMES, HERO_NAMES, lookCss, MACROS, PAIRS, SCHEME_NAMES, schemeTheme, secColour,
  type Body, type Fingerprint, type HeroId,
} from './look';
import { motionCss } from './motion';
import { FAMILIES, MACRO_NAMES, RECIPES, type FamilyKey, type MacroId, type Part } from './recipes';
import { h, type VNode } from './vdom';

export const FP_KEYS = ['macro', 'family', 'hero', 'grid', 'pair', 'scheme'] as const;
export const fpKey = (f: Fingerprint) => FP_KEYS.map(k => f[k]).join('|');
/** How many of the six choices two pages share. */
export const shared = (x: Fingerprint, y: Fingerprint) => FP_KEYS.filter(k => x[k] === y[k]).length;
export const MAX_SHARED = 3;
/** The fingerprint in words, as printed under each option. */
export const fpText = (f: Fingerprint) =>
  `${MACRO_NAMES[f.macro]} · ${FAMILIES[f.family].name} · ${HERO_NAMES[f.hero]} hero · ${GRID_NAMES[f.grid]} grid · ${PAIRS[f.pair].name} · ${SCHEME_NAMES[f.scheme]}`;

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
  if (hero === 'stat') return { ...c, stats: c.stats.slice(2) };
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
  const media = (cls: string) => (c.img ? h('img', { class: 'im', src: c.img.src, alt: c.img.alt || c.name, width: c.img.w, height: c.img.h }) : art(kind, seed, cls));
  const band = c.img ? h('img', { class: 'im band', src: c.img.src, alt: c.img.alt || c.name, width: c.img.w, height: c.img.h }) : null;
  const text = () => [...hasHero(c), acts(B1(c, x), b2(c, x))];
  switch (fp.hero) {
    case 'type': return sec('hero type', c.area ? h('p', { class: 'k' }, c.area) : null, h('h1', null, c.tag), h('div', { class: 'tcol' }, p('lead', c.sub) ?? h('span', null), acts(B1(c, x), b2(c, x))), band);
    case 'split': return sec('hero split', h('div', null, ...text()), media('art r43'));
    case 'art': return sec('hero hart', h('div', { class: 'hbg' }, media('art')), h('div', { class: 'htx' }, ...text()));
    case 'stat': return sec('hero hst', h('div', null, ...text()), h('div', { class: 'hsn' }, c.stats.slice(0, 2).map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))));
    case 'quote': { const q = c.quotes[0]!; return sec('hero hq', h('div', null, ...text()), h('div', { class: 'hqb' }, h('p', null, `“${q[0]}”`), h('cite', null, h('b', null, q[1]), q[2] ? ' ' + q[2] : ''))); }
    case 'card': return sec('hero hcd', h('div', null, ...text()), h('div', { class: 'hcard', id: 'visit' }, h('h3', null, c.area || 'Visit us'),
      c.hours.length ? h('dl', null, c.hours.slice(0, 5).flatMap(([d, t]) => [h('dt', null, d), h('dd', null, t || '')])) : null,
      c.address ? h('p', null, c.address) : null, c.phone ? h('p', null, a('tl', c.phone.show, 'tel:' + c.phone.tel)) : null));
    case 'offer': return sec('hero hof', h('div', null, ...text()), h('ul', { class: 'hol' }, c.items.slice(0, offerN(c)).map(([n, pr]) => h('li', null, n, pr ? h('span', null, pr) : null))));
    case 'stamp': return sec('hero hsp', h('div', { class: 'stmp' }, c.area || c.name), ...hasHero(c).slice(1), acts(B1(c, x), b2(c, x)), band);
  }
}

/** Middle sections, cta and nav for one fingerprint, or null when no arrangement passes the gates. */
export function arrange(fp: Fingerprint, c: Content, seed: number): { plan: Slot[]; picks: [Kind, string][]; cta: string; a: Assembled } | null {
  const m = MACROS[fp.macro], c2 = rest(c, fp.hero), rec = c.type ? RECIPES[c.type] : undefined;
  const av = available(c2), took = TAKES[fp.hero];
  const met = (k: Part) => av.has(k) || took === k;
  if (m.needs && !m.needs.every(met)) return null;
  if (m.needsAny && !m.needsAny.some(met)) return null;
  if (fp.macro === 'gallery-wall' && c.gallery.length < 2) return null;
  if (fp.macro === 'schedule' && !c.hours.length) return null;
  let ps = plans(av, rec);
  if (!ps.length) ps = plans(av);
  const r = rng(`${seed}|${fpKey(fp)}|plan`);
  const lead = (pl: Slot[]) => m.lead.reduce((s, k, li) => { const i = pl.indexOf(k); return i < 0 ? s : s + (m.lead.length - li) * (pl.length - i) / pl.length; }, 0);
  const scored = ps.filter(pl => pl.length >= m.min).map(pl => ({ pl, s: lead(pl) * 2 + pl.length * 0.6 + r() * 0.8 })).sort((x, y) => y.s - x.s);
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
export function compose(fp: Fingerprint, c: Content, seed: number, hue: number, chroma: number | null): { cand: Candidate; page: Page; a: Assembled } | null {
  const ar = arrange(fp, c, seed);
  if (!ar) return null;
  const spec = FAMILY_SPECS[fp.family], m = MACROS[fp.macro], dark = DARK_SCHEMES.has(fp.scheme);
  const own = chroma != null, t = schemeTheme(fp.scheme, hue, own ? Math.min(0.2, Math.max(0.03, chroma)) : spec.chroma, own ? 47 : spec.accL, own);
  const F = familyFont(fp.family, fp.pair), sc = PAIRS[fp.pair].hd.includes('Serif') ? 1.333 : 1.25;
  const c2 = rest(c, fp.hero);
  const kinds: Kind[] = ['nav', 'hero', ...ar.plan, 'cta', 'foot'];
  const tk = fp.hero === 'card' ? [...kinds, 'visit' as Kind] : kinds;
  const x: Ctx = { kinds: tk, ...targets(c, tk) };
  const get = (k: Kind, v: string) => (L[k][v] ?? EXTRA[k]![v])!;
  const two = m.body === 'tiles' || fp.grid === 'duo';
  const alt = ['bands', 'zig', 'board', 'wall'].includes(m.body);
  const short = ar.picks.map(([k, v]) => two && SHORT.has(`${k}:${v}`));
  const pair = short.map(() => '');
  for (let i = 0; i + 1 < short.length; i++) if (short[i] && short[i + 1] && !pair[i]) { pair[i] = ' t2 t2a'; pair[i + 1] = ' t2 t2b'; i++; }
  const mids = ar.picks.map(([k, v], i) => {
    const n = get(k, v).h(c2, x), id = SEC_ID[k];
    if (id) n.attrs.id = id;
    const cls = String(n.attrs.class ?? '');
    const extra = ' mid' + (alt && i % 2 ? ' bg2' : '') + (m.body === 'zig' && i % 2 ? ' zg' : '') + pair[i]
      + (fp.grid === 'rail' && !OWN_GRID.test(cls) && (n.children[0] as VNode | undefined)?.tag === 'h2' ? ' rl' : '');
    n.attrs.class = (cls + extra).trim();
    return n;
  });
  const heroSeed = `${fpKey(fp)}|${c.name}|${seed}`;
  const nav = L.nav[NAV[fp.family]]!.h(c, x), hero = heroNode(fp, c, x, heroSeed);
  const cta = get('cta', ar.cta).h(c, x), foot = L.foot.cols!.h(c, x);
  const root = ['pg', 'lk', `f-${fp.family}`, `p-${m.place}`, `b-${m.body}`, `d-${m.divider}`, `i-${m.image}`, `g-${fp.grid}`, `s-${fp.scheme}`, `r-${m.reveal}`].join(' ');
  const pageCss = css(t, F, sc).replace('.pg section:nth-of-type(even):not(.dk):not(.cta){background:var(--alt)}', '')
    + fillCss() + slotCss() + briefCss() + lookCss(fp.family, fp.pair, m, fp.grid, fp.scheme, secColour(fp.family, hue, dark)) + motionCss(fp.family, m.reveal);
  const secs: Section[] = [['nav', NAV[fp.family], L.nav[NAV[fp.family]]!], ['hero', fp.hero, { f: 'ceb', h: () => hero }],
    ...ar.picks.map(([k, v]) => [k, v, get(k, v)] as Section), ['cta', ar.cta, get('cta', ar.cta)], ['foot', 'cols', L.foot.cols!]];
  const fam: FamilyId = FAMILIES[fp.family].surface;
  return {
    cand: { secs, e: 0, key: secs.map(s => s[0] + ':' + s[1]) },
    page: { css: pageCss, tree: h('div', { class: root }, nav, hero, ...mids, cta, foot), t, F, sc, fam, dark, motion: fp.family, fp },
    a: ar.a,
  };
}

// ---- Choosing six fingerprints.
export type Pick = { fp: Fingerprint; cand: Candidate; page: Page; a: Assembled };
/** Up to `n` pages whose fingerprints share at most three of six values pairwise, none of them in `avoid` (the
 * fingerprints this session has already shown). Scores are rules: the recipe's shapes and families first, then a
 * seeded nudge so that More options brings up others. */
export function choose(c: Content, o: { family: FamilyKey | null; families: FamilyKey[]; macro: MacroId | null; dark: boolean; seed: number; avoid?: ReadonlySet<string>; hue: (i: number) => number; chroma: number | null; n?: number }): Pick[] {
  const rec = c.type ? RECIPES[c.type] : null, n = o.n ?? 6, r = rng(`choose|${o.seed}`);
  const fams = o.family ? [o.family] : [...new Set(o.families)].slice(0, 4);
  const macros = o.macro ? [o.macro] : [...new Set([...(rec?.macros ?? []), ...GENERIC_MACROS])];
  const pool: { fp: Fingerprint; s: number }[] = [];
  for (const [fi, family] of fams.entries()) {
    const spec = FAMILY_SPECS[family];
    for (const [mi, macro] of macros.entries()) {
      const M = MACROS[macro], inRec = rec ? rec.macros.indexOf(macro) : -1;
      for (const [hi, hero] of M.heroes.entries()) {
        if (!heroFits(hero, c)) continue;
        for (const [gi, grid] of M.grids.entries()) for (const [pi, pair] of spec.pairs.entries()) for (const [si, scheme] of spec.schemes[o.dark ? 'dark' : 'light'].entries()) {
          const s = (fams.length - fi) * 0.9 + (inRec >= 0 ? 4 - inRec * 0.5 : o.macro ? 4 : 1 - mi * 0.02) + (1 - hi * 0.3) + (0.4 - gi * 0.2) + (0.3 - pi * 0.15) + (0.3 - si * 0.1) + r() * 1.6;
          pool.push({ fp: { macro, family, hero, grid, pair, scheme }, s });
        }
      }
    }
  }
  pool.sort((x, y) => y.s - x.s);
  // Whether a page can be arranged depends only on its shape, hero, family and whether the hero is dark.
  const can = new Map<string, boolean>();
  const arrangeable = (f: Fingerprint) => { const k = `${f.macro}|${f.hero}|${f.family}|${f.scheme === 'split'}`; let v = can.get(k); if (v == null) can.set(k, v = !!arrange(f, c, o.seed)); return v; };
  const out: Pick[] = [], bad = new Set<string>(), uses = new Map<string, number>();
  const use = (k: string) => uses.get(k) ?? 0;
  while (out.length < n) {
    let best: { fp: Fingerprint; v: number } | null = null;
    for (const q of pool) {
      const key = fpKey(q.fp);
      if (bad.has(key) || o.avoid?.has(key) || can.get(`${q.fp.macro}|${q.fp.hero}|${q.fp.family}|${q.fp.scheme === 'split'}`) === false || out.some(p0 => fpKey(p0.fp) === key || shared(p0.fp, q.fp) > MAX_SHARED)) continue;
      const v = q.s - 6 * use('m' + q.fp.macro) - 1.2 * use('f' + q.fp.family) - 0.9 * use('h' + q.fp.hero) - 0.4 * use('s' + q.fp.scheme) - 0.3 * use('g' + q.fp.grid);
      if (!best || v > best.v) best = { fp: q.fp, v };
    }
    if (!best) break;
    const built = arrangeable(best.fp) ? compose(best.fp, c, o.seed, o.hue(out.length), o.chroma) : null;
    if (!built) { bad.add(fpKey(best.fp)); continue; }
    out.push({ fp: best.fp, ...built });
    for (const k of ['m' + best.fp.macro, 'f' + best.fp.family, 'h' + best.fp.hero, 's' + best.fp.scheme, 'g' + best.fp.grid]) uses.set(k, use(k) + 1);
  }
  if (out.length >= n) return out;
  // The greedy pick can paint itself into a corner (a fixed style on a thin brief). Search for a full set of n among the
  // pages that can be drawn, best scores first and each shape once where possible, before settling for fewer.
  const seen = new Set<string>();
  const cands = pool.filter(q => { const k = fpKey(q.fp); if (seen.has(k) || bad.has(k) || o.avoid?.has(k)) return false; seen.add(k); return arrangeable(q.fp); }).map(q => q.fp);
  for (const macroOnce of [true, false]) {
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
    const built = pick.map((f, i) => compose(f, c, o.seed, o.hue(i), o.chroma));
    if (built.every(Boolean)) return pick.map((fp, i) => ({ fp, ...built[i]! }));
  }
  return out;
}
