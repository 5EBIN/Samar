// Group 7 (Sebin, 2026-12-13): pages differ in shape and character, not only colour.
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { art, ART_KINDS } from '@/engines/sitegen/art';
import { choose, compose, fpKey, gates, heroFits, isRotation, macroPlans, MAX_ABOUT_FIRST, MAX_SHARED, MIN_WORDS, orderFits, RUN, sharesRun, sameOrder, SHAPE, shared, type Assembled } from '@/engines/sitegen/compose';
import { ICON_NODES } from '@/engines/sitegen/icon-data';
import { BLINK_MIN, iconAnchors, iconHints, ICONS, pickIcons } from '@/engines/sitegen/icons';
import { content, exportDoc, features, featSteps, L, stepsLike, type Content } from '@/engines/sitegen/gen';
import {
  aaAccL, DARK_SCHEMES, oklchLum,
  FAMILY_SPECS, familyFont, GRID_IDS, HERO_IDS, isViolet, lookCss, MACROS, PAIR_IDS, PAIRS, SCHEME_IDS, secColour, VIOLET, type Fingerprint,
} from '@/engines/sitegen/look';
import { motionCss, REVEALS } from '@/engines/sitegen/motion';
import { FAMILY_IDS, fieldSecs, keepsOrder, MACRO_IDS, RECIPES } from '@/engines/sitegen/recipes';
import { DEFAULTS, EMPTY, generate, nextSeed, sampleFields, seenWith, type Generated, type Options } from '@/tools/uigen/tool';
import { TYPE_IDS } from '@/engines/sitegen/types';
import { BRIEFS as RW_BRIEFS } from '../../fixtures/uigen-briefs';
import { h, toDom, toHtml } from '@/engines/sitegen/vdom';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';

const maxShared = (g: Generated) => {
  let m = 0;
  // Seven axes since 12-14 (Sebin): the six fingerprint choices plus the section order.
  g.results.forEach((x, i) => g.results.forEach((y, j) => { if (i < j) m = Math.max(m, shared(x.fp, y.fp, x.order, y.order)); }));
  return m;
};
/** The gates, recomputed from what was rendered (not from the composer's own record). */
const rendered = (g: Generated, i: number): Assembled => {
  const r = g.results[i]!, secs = r.cand.secs, mid = secs.slice(2, -2), cta = secs.at(-2)!;
  const split = r.fp.scheme === 'split';
  return { hero: r.fp.hero, heroDark: split, cta: { v: cta[1], dark: split || !!(cta[2].dark || cta[2].acc) },
    middle: mid.map(([k, v, vr]) => ({ kind: k, v, shape: SHAPE[`${k}:${v}`]!, dark: !!(vr.dark || vr.acc) })) };
};
const BRIEFS: [string, Options, Parameters<typeof generate>[1]][] = [
  ['clinic', CLINIC.opts, CLINIC.extra], ['cafe', CAFE.opts, CAFE.extra],
  ...TYPE_IDS.map(t => [t + ' sample', { ...DEFAULTS, ...sampleFields(t) }, undefined] as [string, Options, undefined]),
];

describe('fingerprints', () => {
  it('six options share at most 3 of the 7 values (6 choices + section order) pairwise, for every type, light and dark, any style or shape, several seeds', () => {
    let runs = 0;
    for (const [, o, x] of BRIEFS) for (const dark of [false, true]) for (const seed of [7, 11, 99991]) for (const style of ['auto', 'swiss', 'organic'] as const) {
      const g = generate({ ...o, dark, seed, style }, x);
      expect(g.results.length).toBeGreaterThan(0);
      expect(maxShared(g)).toBeLessThanOrEqual(MAX_SHARED);
      expect(new Set(g.results.map(r => fpKey(r.fp))).size).toBe(g.results.length);
      runs++;
    }
    for (const shape of MACRO_IDS) { const g = generate({ ...CLINIC.opts, shape }, CLINIC.extra); expect(maxShared(g)).toBeLessThanOrEqual(MAX_SHARED); }
    expect(runs).toBe(BRIEFS.length * 18);
  });
  it('full clinic and café briefs get six options, each its own shape', () => {
    for (const b of [CLINIC, CAFE]) {
      const g = generate(b.opts, b.extra);
      expect(g.results).toHaveLength(6);
      expect(new Set(g.results.map(r => r.fp.macro)).size).toBe(6);
      // The recipe's own shapes lead.
      expect(RECIPES[b.opts.type].macros).toContain(g.results[0]!.fp.macro);
    }
  });
  it('More options never repeats a fingerprint in the session', () => {
    for (const b of [CLINIC, CAFE, { opts: { ...DEFAULTS, ...sampleFields('gym') }, extra: undefined }]) {
      let seed = b.opts.seed, seen: ReadonlySet<string> = new Set(), g = generate(b.opts, b.extra);
      const all: string[] = g.results.map(r => fpKey(r.fp));
      for (let k = 0; k < 8; k++) {
        seen = seenWith(seen, g); seed = nextSeed(seed);
        g = generate({ ...b.opts, seed }, b.extra, null, seen);
        expect(g.results.length).toBeGreaterThan(0);
        for (const r of g.results) { expect(all).not.toContain(fpKey(r.fp)); all.push(fpKey(r.fp)); }
      }
      expect(new Set(all).size).toBe(all.length);
    }
  });
  it('a fixed style on a thin brief (name, line, features only) still gets six, light and dark (real-world pass, 12-13)', () => {
    for (const b of RW_BRIEFS) for (const style of ['minimal', 'editorial', 'bold', 'swiss', 'retro'] as const) for (const dark of [false, true]) {
      const g = generate({ ...EMPTY, name: b.name, tag: b.tag, sub: b.sub, features: b.features.join('\n'), goal: b.goal, style, dark });
      expect(g.results.length, `${b.type} ${style} ${dark}`).toBe(6);
      for (const x of g.results) for (const y of g.results) if (x !== y) expect(shared(x.fp, y.fp)).toBeLessThanOrEqual(MAX_SHARED);
    }
  });
  it('fewer than six says why: both shape and style fixed', () => {
    const g = generate({ ...CLINIC.opts, style: 'swiss', shape: 'bento' }, CLINIC.extra);
    expect(g.results.length).toBeLessThan(6);
    expect(g.info).toMatch(/Only \d different pages? fits? with both the shape and the style fixed; set either to Match for more\./);
    expect(g.results.every(r => r.fp.macro === 'bento' && r.fp.family === 'swiss')).toBe(true);
  });
  it('every shape and every family can be drawn, and each has its own style sheet', () => {
    for (const m of MACRO_IDS) { const g = generate({ ...CLINIC.opts, shape: m, goal: m === 'pricing-led' ? 'sell' : 'book' }, { ...CLINIC.extra, plans: [['Visit', 'AED 250', '', []], ['Family', 'AED 900 a year', 'Up to 5', ['GP visits']]], logos: ['Harbor Co', 'Dune Ltd'] }, { photos: [px, px, px], logo: null }); expect(g.results.length, m).toBeGreaterThan(0); }
    for (const f of FAMILY_IDS) { const g = generate({ ...CAFE.opts, style: f }, CAFE.extra); expect(g.results.length, f).toBeGreaterThan(0); expect(g.results.every(r => r.page.tree.attrs.class!.toString().includes('f-' + f))).toBe(true); }
    const m0 = MACROS['poster'];
    const famCss = FAMILY_IDS.map(f => lookCss(f, FAMILY_SPECS[f].pairs[0], m0, 'wide', 'paper', 'red'));
    expect(new Set(famCss).size).toBe(FAMILY_IDS.length);
    const macCss = MACRO_IDS.map(m => lookCss('minimal', 'sans', MACROS[m], 'wide', 'paper', 'red'));
    expect(new Set(macCss).size).toBe(MACRO_IDS.length);
    expect(new Set(GRID_IDS.map(gr => lookCss('minimal', 'sans', m0, gr, 'paper', 'red'))).size).toBe(GRID_IDS.length);
    // A pair is its fonts, weight and size: the look's style sheet plus the font record the base sheet is drawn with.
    expect(new Set(PAIR_IDS.map(p => lookCss('minimal', p, m0, 'wide', 'paper', 'red') + JSON.stringify(familyFont('minimal', p)))).size).toBe(PAIR_IDS.length);
    expect(new Set(REVEALS.map(r => motionCss('minimal', r))).size).toBe(REVEALS.length);
    expect(MACRO_IDS.length).toBeGreaterThanOrEqual(15); expect(FAMILY_IDS.length).toBeGreaterThanOrEqual(8);
    expect([HERO_IDS.length, GRID_IDS.length, PAIR_IDS.length, SCHEME_IDS.length]).toEqual([8, 5, 8, 7]);
    // Each pair uses only the site's self-hosted fonts, plus Georgia or system fallbacks.
    for (const p of Object.values(PAIRS)) for (const f of [p.hd, p.bd].flatMap(s => s.split(',')).map(s => s.trim().replace(/'/g, '')))
      expect(['DM Sans', 'DM Serif Display', 'Space Grotesk', 'IBM Plex Mono', 'Georgia', 'Times New Roman', 'system-ui', 'sans-serif', 'serif', 'ui-monospace', 'monospace']).toContain(f);
  });
});

const px = { src: 'data:image/png;base64,iVBORw0KGgo=', w: 1200, h: 800, alt: 'Front room' };

describe('anti-pattern gates', () => {
  const S = (kind: string, v: string, dark = false) => ({ kind: kind as never, v, shape: SHAPE[`${kind}:${v}`]!, dark });
  const ok: Assembled = { hero: 'split', heroDark: false, middle: [S('feat', 'grid'), S('quote', 'big')], cta: { v: 'quiet', dark: false } };
  it('pass a plain good page', () => expect(gates(ok)).toEqual([]));
  it('no centred hero with only a card grid (hero + 3 cards + footer)', () => {
    expect(gates({ ...ok, hero: 'stamp', middle: [S('feat', 'grid')] })).toContain('centred hero with only a card grid');
    expect(gates({ ...ok, hero: 'stamp', middle: [S('logos', 'row'), S('feat', 'grid')] })).toContain('centred hero with only a card grid');
    expect(gates({ ...ok, hero: 'split', middle: [S('feat', 'grid')] })).toEqual([]);
  });
  it('at most one card grid per page', () => expect(gates({ ...ok, middle: [S('feat', 'grid'), S('about', 'line'), S('price', 'cards')] })).toContain('more than one card grid'));
  it('no identical section shapes back to back', () => {
    expect(gates({ ...ok, middle: [S('feat', 'rows'), S('price', 'rows')] })).toContain('two rows sections in a row');
    expect(gates({ ...ok, middle: [S('visit', 'band', true)], cta: { v: 'band', dark: true } })).toContain('two band sections in a row');
  });
  it('no two coloured bands in a row, a dark hero counted', () => {
    expect(gates({ ...ok, heroDark: true, middle: [S('visit', 'band', true), S('feat', 'list')] })).toContain('two coloured bands in a row');
  });
  it('every generated page passes them, as rendered', () => {
    for (const [, o, x] of BRIEFS) for (const dark of [false, true]) {
      const g = generate({ ...o, dark }, x);
      g.results.forEach((_, i) => expect(gates(rendered(g, i))).toEqual([]));
    }
  });
  it('no indigo or violet unless it is the user\'s own colour', () => {
    expect(VIOLET).toEqual([262, 322]);
    for (const [, o, x] of BRIEFS) for (const words of ['', 'AI software for data teams', 'kids school lessons']) {
      const g = generate({ ...o, sub: `${o.sub} ${words}` }, x);
      for (const r of g.results) {
        const hue = Number(r.page.t.acc.split(' ').at(-1)!.replace(')', ''));
        expect(isViolet(hue), `${o.type} ${words} ${r.page.t.acc}`).toBe(false);
        expect(r.page.css).not.toMatch(/indigo|violet|#6366f1|#8b5cf6|#4f46e5/i);
      }
    }
    const own = generate({ ...CAFE.opts, colour: '#7c3aed' }, CAFE.extra);
    expect(own.info).toMatch(/^Your colour \(hue 29\d\)/);
    expect(own.results.every(r => isViolet(Number(r.page.t.acc.split(' ').at(-1)!.replace(')', ''))))).toBe(true);
  });
});

describe('heroes and artwork', () => {
  const c = content({ ...CLINIC.opts, extra: CLINIC.extra });
  const fp = (hero: Fingerprint['hero'], macro: Fingerprint['macro'] = 'card-stack'): Fingerprint => ({ macro, family: 'minimal', hero, grid: 'wide', pair: 'sans', scheme: 'paper' });
  const html = (f: Fingerprint, cc: Content = c) => toHtml(compose(f, cc, 7, 175, null)!.page.tree);
  it('heroes take their part of the content, so nothing shows twice', () => {
    const stat = compose(fp('stat', 'service-list'), c, 7, 175, null)!;
    expect(stat.cand.key).not.toContain('stats:row');
    expect(html(fp('stat', 'service-list'))).toContain('15 min');
    const card = compose(fp('card', 'local-card'), c, 7, 175, null)!;
    expect(card.cand.key.some(k => k.startsWith('visit:'))).toBe(false);
    expect(html(fp('card', 'local-card'))).toMatch(/<div class="hcard" id="visit">/);
    const q = html(fp('quote'));
    expect(q.split('Seen within the hour').length).toBe(2);
    expect(heroFits('offer', c)).toBe(true);
    expect(heroFits('quote', { ...c, quotes: [] })).toBe(false);
  });
  it('the offer hero never leaves a section with a single item (contact sheet, 12-13)', () => {
    const cafe = content({ ...CAFE.opts, extra: CAFE.extra });
    const five = cafe.items.slice(0, 5), six = [...five, { name: 'Cold brew', price: 'AED 22', note: '' }];
    expect(five).toHaveLength(5);
    const hof = (items: typeof five) => {
      const out = toHtml(compose({ ...fp('offer', 'menu-board'), family: 'boutique', pair: 'serif' }, { ...cafe, items }, 7, 45, null)!.page.tree);
      return { inHero: (out.match(/<ul class="hol">.*?<\/ul>/)?.[0].match(/<li>/g) ?? []).length, total: items.filter(({ name: n }) => out.includes(`>${n}<`)).length };
    };
    expect(hof(five)).toEqual({ inHero: 5, total: 5 });
    expect(hof(six)).toEqual({ inHero: 4, total: 6 });
  });
  it('a photo always leads: with one, only heroes that show it', () => {
    const cp = { ...c, img: px };
    for (const h of HERO_IDS) expect(heroFits(h, cp)).toBe(['split', 'art', 'type', 'stamp'].includes(h));
    for (const h of ['split', 'art', 'type', 'stamp'] as const) expect(html(fp(h), cp)).toContain(px.src);
    const g = generate(CLINIC.opts, CLINIC.extra, { photos: [px], logo: null });
    for (const r of g.results) expect(toHtml(r.page.tree)).toContain(px.src);
  });
  it('without a photo, artwork replaces the "Add your image" box', () => {
    for (const b of [CLINIC, CAFE]) for (const r of generate(b.opts, b.extra).results) {
      const h0 = toHtml(r.page.tree);
      expect(h0).not.toContain('Add your image');
      expect(h0).not.toContain('class="slot');
    }
    expect(generate(CAFE.opts, CAFE.extra).results.some(r => toHtml(r.page.tree).includes('<svg'))).toBe(true);
  });
  it('artwork: every kind is seeded, deterministic, inline shapes only, no links', () => {
    for (const k of ART_KINDS) {
      const a1 = toHtml(art(k, 'seed-a')), a2 = toHtml(art(k, 'seed-a')), b1 = toHtml(art(k, 'seed-b'));
      expect(a1).toBe(a2);
      expect(a1).not.toBe(b1);
      expect(a1).toMatch(/^<div class="art r43" aria-hidden="true"><svg viewBox="0 0 400 300"/);
      expect(a1).not.toMatch(/https?:|xlink|href|style=|on[a-z]+=|<script|<use|<image|<text/i);
      const { document } = new JSDOM('<!doctype html><body></body>').window;
      const el = toDom(art(k, 'seed-a'), document) as HTMLElement;
      expect(el.querySelector('svg')!.namespaceURI).toBe('http://www.w3.org/2000/svg');
    }
    // Artwork's second colour is the one harmony colour, 35° on from the brand hue (Sebin, 12-14), for every family.
    for (const f of FAMILY_IDS) expect(secColour(f, 20, false)).toMatch(/ 55\)$/);
    expect(secColour('minimal', 250, false)).toMatch(/ 215\)$/); // 285 would be violet: 35° back instead
  });
  it('exported pages stay script-free and load nothing', () => {
    for (const b of [CLINIC, CAFE]) for (const r of generate(b.opts, b.extra).results) {
      const doc = exportDoc(generate(b.opts, b.extra).content, r.page);
      expect(doc).not.toMatch(/<script|https?:\/\/(?!www\.instagram\.com\/saltbush)|@import|url\(/i);
    }
  });
  it('choose keeps to the family and shape it is given', () => {
    const picks = choose(c, { family: 'retro', families: ['retro'], macro: 'timeline', dark: false, seed: 3, hue: () => 175, chroma: null });
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.every(p => p.fp.family === 'retro' && p.fp.macro === 'timeline')).toBe(true);
  });
  it('the element tree takes SVG shapes only inside <svg>, with only shape attributes', () => {
    expect(() => toHtml(h('div', null, h('path', { d: 'M0 0' })))).toThrow(/SVG tag outside/);
    for (const bad of [{ onload: 'x' }, { href: '#a' }, { style: 'fill:red' }, { fill: 'red' }, { d: 'M0 0 url(x)' }, { d: 'M0 0 "x"' }, { d: 'M0 0 e9' }])
      expect(() => toHtml(h('svg', { viewBox: '0 0 4 3' }, h('path', bad as never))), JSON.stringify(bad)).toThrow();
    for (const t of ['script', 'use', 'image', 'foreignObject', 'text', 'a', 'div']) expect(() => toHtml(h('svg', null, h(t, null))), t).toThrow();
    expect(toHtml(h('svg', { viewBox: '0 0 4 3', 'aria-hidden': 'true' }, h('circle', { cx: 1, cy: 1, r: 1, class: 'a0' })))).toBe('<svg viewBox="0 0 4 3" aria-hidden="true"><circle cx="1" cy="1" r="1" class="a0"></circle></svg>');
  });
  it('the old library is untouched for the old builder', () => expect(Object.keys(L.price)).toEqual(['cards', 'table']));
});

describe('accent contrast (group 8, WCAG AA)', () => {
  it('luminance from OKLCH matches known colours', () => {
    expect(oklchLum(100, 0, 0)).toBeCloseTo(1, 3);
    expect(oklchLum(0, 0, 0)).toBeCloseTo(0, 5);
    expect(oklchLum(62.796, 0.25768, 29.2339)).toBeCloseTo(0.2126, 2); // sRGB red
    expect(oklchLum(86.644, 0.29483, 142.4953)).toBeCloseTo(0.7152, 2); // sRGB green
  });
  it('the light accent reads at 4.5:1 or better on every light surface, for every hue and family chroma', () => {
    for (let hue = 0; hue < 360; hue += 3) for (const c of [0.06, 0.1, 0.14, 0.19, 0.24]) for (const l of [42, 47, 50, 56]) {
      const a = aaAccL(hue, c, l), fg = oklchLum(a, c, hue);
      expect(a).toBeLessThanOrEqual(l);
      for (const [bl, bc] of [[99.3, 0.003], [97, 0.02], [97.5, 0.018], [94.5, 0.03], [93, 0.035], [91, 0.045]] as const)
        expect((oklchLum(bl, bc, hue) + 0.05) / (fg + 0.05), `${hue} ${c} ${l} on ${bl}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});


// Contact-sheet fixes (Sebin, 2026-12-14, part 2).
describe('contact-sheet fixes (12-14)', () => {
  const sets = (b: { opts: Options; extra: Parameters<typeof generate>[1] }) => {
    const g1 = generate(b.opts, b.extra), g2 = generate({ ...b.opts, seed: nextSeed(b.opts.seed) }, b.extra, null, seenWith(new Set(), g1));
    return [g1, g2];
  };
  it('each shape has its own section order, and options rarely open the same way', () => {
    // Every shape names every middle section once.
    for (const id of MACRO_IDS) expect([...MACROS[id].order].sort()).toEqual(['about', 'faq', 'feat', 'gallery', 'items', 'logos', 'price', 'quote', 'stats', 'visit']);
    // No two shapes share an order.
    expect(new Set(MACRO_IDS.map(id => MACROS[id].order.join())).size).toBe(MACRO_IDS.length);
    for (const b of [CLINIC, CAFE]) for (const g of sets(b)) {
      for (const r of g.results) expect(keepsOrder(RECIPES[b.opts.type], r.order)).toBe(true);
      const firsts = new Set(g.results.map(r => r.order[0]));
      expect(firsts.size, g.results.map(r => r.order.join(' ')).join('\n')).toBeGreaterThanOrEqual(3);
    }
  });
  it('More options also stays apart from the six already shown (clinic and café: 12 pages, at most 3 of 7 shared)', () => {
    for (const b of [CLINIC, CAFE]) {
      const all = sets(b).flatMap(g => g.results);
      expect(all).toHaveLength(12);
      for (const [i, x] of all.entries()) for (const y of all.slice(i + 1)) expect(shared(x.fp, y.fp, x.order, y.order), `${fpKey(x.fp)} / ${fpKey(y.fp)}`).toBeLessThanOrEqual(MAX_SHARED);
    }
  });
  it('a page keeps its shape\'s order, moved only as the recipe rules need', () => {
    const av = new Set(['items', 'feat', 'about', 'faq', 'visit'] as const);
    expect(macroPlans(MACROS['service-list'].order, av, RECIPES.clinic)[0]).toEqual(['about', 'feat', 'items', 'faq', 'visit']);
    expect(macroPlans(MACROS['schedule'].order, av, RECIPES.clinic)[0]).toEqual(['visit', 'about', 'feat', 'items', 'faq']);
    expect(sameOrder(['a', 'b', 'c', 'd'], ['a', 'b', 'd', 'c'])).toBe(true);
    expect(sameOrder(['a', 'b', 'c', 'd'], ['b', 'a', 'c', 'd'])).toBe(false);
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(false); // fewer than three: no order to compare
  });
  it('each set of six carries one family from outside the type\'s three; More options brings the next', () => {
    for (const b of [CLINIC, CAFE]) {
      const [g1, g2] = sets(b), fams = RECIPES[b.opts.type].fams;
      const w1 = g1!.results.filter(r => !fams.includes(r.fp.family)).map(r => r.fp.family);
      const w2 = g2!.results.filter(r => !fams.includes(r.fp.family)).map(r => r.fp.family);
      expect(w1.length).toBeGreaterThanOrEqual(1); expect(w2.length).toBeGreaterThanOrEqual(1);
      expect(w1[0]).not.toBe(w2[0]);
    }
    // The sheets show Elegant-dark, Bold, Editorial and Retro between them.
    const shown = new Set([CLINIC, CAFE].flatMap(b => sets(b).flatMap(g => g.results.map(r => r.fp.family))));
    for (const f of ['elegant-dark', 'bold', 'editorial', 'retro'] as const) expect(shown).toContain(f);
    // A fixed style has no wildcard.
    expect(new Set(generate({ ...CAFE.opts, style: 'swiss' }, CAFE.extra).results.map(r => r.fp.family))).toEqual(new Set(['swiss']));
  });
  it('one hue: every option and CTA in the brand hue; artwork in the brand hue, the harmony hue or a neutral', () => {
    for (const b of [CLINIC, CAFE, { opts: { ...CAFE.opts, colour: '#e11d48' }, extra: CAFE.extra }]) for (const g of sets(b)) {
      const hues = new Set(g.results.map(r => r.page.t.acc.split(' ').at(-1)));
      expect(hues.size).toBe(1);
      for (const r of g.results) {
        const brand = Number([...hues][0]!.replace(')', '')), har = Number(/--har-h:(\d+)/.exec(r.page.css)![1]);
        const d = Math.min(Math.abs(har - brand), 360 - Math.abs(har - brand));
        expect(d).toBe(35);
        expect(r.page.css).toContain(`--sec:oklch(`);
        expect(/--sec:oklch\([^)]* (\d+)\)/.exec(r.page.css)![1]).toBe(String(har));
      }
    }
  });
  it('"How it works" only for real steps; café and clinic features are reasons', () => {
    expect(stepsLike([['1. Book', ''], ['2. Visit', '']])).toBe(true);
    expect(stepsLike([['Roasted here', ''], ['Bread at 7', ''], ['Quiet mornings', '']])).toBe(false);
    expect(featSteps({ type: 'cafe', feats: [['1. Order', ''], ['2. Collect', '']] })).toBe(false); // café does not take steps
    expect(featSteps({ type: 'saas', feats: [['1. Sign up', ''], ['2. Invite', '']] })).toBe(true);
    for (const b of [CLINIC, CAFE]) for (const g of sets(b)) for (const r of g.results) {
      const html = exportDoc(g.content, r.page);
      expect(html).not.toContain('How it works');
      expect(html).not.toMatch(/>Features</);
      const allow = fieldSecs(b.opts.type);
      for (const [, f, t] of html.matchAll(/data-f="(\w+)" data-sec="(\w+)"/g)) expect(allow[f!], `${f} as ${t}`).toContain(t);
      expect(html.match(/data-sec="/g)!.length).toBe(r.order.length);
    }
    // Café's features read as reasons, under its own heading.
    expect(exportDoc(sets(CAFE)[0]!.content, sets(CAFE)[0]!.results.find(r => r.order.includes('feat'))!.page)).toContain('Why people stay');
  });
  it('nav links name real sections; the nav button never shrinks and turns into an icon button under 360 px', () => {
    for (const b of [CLINIC, CAFE]) for (const r of generate(b.opts, b.extra).results) {
      const nav = /<nav[^>]*>.*?<\/nav>/.exec(exportDoc(generate(b.opts, b.extra).content, r.page))![0];
      for (const [, t] of nav.matchAll(/<a href="#[a-z-]+">([^<]+)<\/a>/g)) expect(['Care', 'Why us', 'Services', 'Menu', 'Visit', 'Reviews', 'Questions', 'Photos', 'Pricing']).toContain(t);
      expect(nav).toMatch(/class="b[12] nb" href="[^"]*" aria-label="[^"]+"><span class="bt">/);
      expect(r.page.css).toContain('@container (max-width:359px){.pg .nv .nb{');
    }
  });
  it('trust types never get monospace headlines', () => {
    for (const t of ['clinic', 'tutor', 'nonprofit'] as const) for (const seed of [7, 11, 99991]) for (const style of ['auto', 'utility', 'retro'] as const) {
      for (const r of generate({ ...DEFAULTS, ...sampleFields(t), seed, style }).results) expect(PAIRS[r.fp.pair].hd, `${t} ${style}`).not.toContain('Mono');
    }
    // Others still may.
    expect(generate({ ...DEFAULTS, ...sampleFields('gym'), style: 'utility' }).results.some(r => r.fp.pair === 'mono')).toBe(true);
  });
  it('thin sections are compact strips, one column', () => {
    for (const b of [CLINIC, CAFE]) for (const g of sets(b)) for (const r of g.results) {
      const doc = new JSDOM(exportDoc(g.content, r.page)).window.document;
      for (const s of doc.querySelectorAll('.pg > section.mid')) {
        const w = doc.createTreeWalker(s, 4); let n = 0;
        for (let t = w.nextNode(); t; t = w.nextNode()) n += (t.textContent!.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;
        if (n < MIN_WORDS) { expect(s.classList.contains('strip'), s.outerHTML.slice(0, 120)).toBe(true); expect(s.className).not.toMatch(/\b(two|t2a|t2b)\b/); }
        else expect(s.classList.contains('strip')).toBe(false);
      }
    }
  });
});

// Group 10 (Sebin, 2026-12-14): icons, drop cap, short About, numbers, families' schemes and section order.
describe('generator visual fixes (group 10)', () => {
  const all = (b: { opts: Options; extra: Parameters<typeof generate>[1] }) => {
    const g1 = generate(b.opts, b.extra), g2 = generate({ ...b.opts, seed: nextSeed(b.opts.seed) }, b.extra, null, seenWith(new Set(), g1));
    return [g1, g2];
  };
  it('section order: About right after the hero in at most 2 of 6, and no order is another turned round', () => {
    expect(isRotation(['a', 'b', 'c', 'd'], ['c', 'd', 'a', 'b'])).toBe(true);
    expect(isRotation(['a', 'b', 'c'], ['a', 'b', 'c'])).toBe(true);
    expect(isRotation(['a', 'b', 'c', 'd'], ['a', 'c', 'b', 'd'])).toBe(false);
    expect(isRotation(['a', 'b'], ['a', 'b', 'c'])).toBe(false);
    for (const b of [CLINIC, CAFE, ...TYPE_IDS.filter(t => sampleFields(t).audience).map(t => ({ opts: { ...DEFAULTS, ...sampleFields(t) }, extra: CLINIC.extra }))]) for (const g of all(b)) {
      const orders = g.results.map(r => r.order), txt = orders.map(o => o.join(' ')).join('\n');
      expect(g.results).toHaveLength(6);
      expect(orders.filter(o => o[0] === 'about').length, txt).toBeLessThanOrEqual(MAX_ABOUT_FIRST);
      orders.forEach((x, i) => orders.forEach((y, j) => { if (i < j) expect(isRotation(x, y), `${x.join(' ')} / ${y.join(' ')}`).toBe(false); }));
    }
  });
  it('no two options in a set share a run of three middle sections in the same order (group 11)', () => {
    expect(RUN).toBe(3);
    expect(sharesRun(['about', 'features', 'items', 'faq'], ['quote', 'about', 'features', 'items'])).toBe(true);
    expect(sharesRun(['about', 'features', 'items'], ['features', 'about', 'items'])).toBe(false);
    expect(sharesRun(['a', 'b', 'c', 'd'], ['b', 'c', 'e', 'a'])).toBe(false);
    expect(sharesRun(['a', 'b'], ['a', 'b'])).toBe(false);
    for (const b of [CLINIC, CAFE, ...TYPE_IDS.filter(t => sampleFields(t).audience).map(t => ({ opts: { ...DEFAULTS, ...sampleFields(t) }, extra: CLINIC.extra }))]) for (const g of all(b)) {
      const orders = g.results.map(r => r.order);
      orders.forEach((x, i) => orders.forEach((y, j) => { if (i < j) expect(sharesRun(x, y), `${x.join(' ')} / ${y.join(' ')}`).toBe(false); }));
    }
  });
  it('the order rules give way only where a brief has too few orders, never on the clinic and café sheets', () => {
    for (const b of [CLINIC, CAFE]) for (const g of all(b)) {
      expect(g.results).toHaveLength(6);
      g.results.forEach((r, i) => expect(orderFits(g.results.slice(0, i).map(x => x.order), r.order)).toBe(true));
    }
  });
  it('icons: a keyword match per card, all different, or none in the section; never an empty tile', () => {
    expect(pickIcons(features(CLINIC.opts.features), 'clinic')).toEqual(['clock', 'flask-conical', 'baby', 'house']);
    expect(pickIcons(features(CAFE.opts.features), 'cafe')).toEqual(['bean', 'wheat', 'volume-x']);
    expect(pickIcons([['Coffee', 'Espresso.'], ['Mystery', 'Something else.']], 'cafe')).toBeNull();
    expect(pickIcons([['Coffee', 'Espresso.'], ['Mystery', 'Something else.']], 'cafe', { 'Mystery\nSomething else.': 'gift' })).toEqual(['coffee', 'gift']);
    expect(pickIcons([['Coffee', ''], ['Espresso', '']], 'cafe')).toBeNull(); // one icon fits both: no repeats
    for (const n of Object.keys(ICONS)) expect(ICON_NODES[n], n).toBeTruthy();
    for (const b of [CLINIC, CAFE, ...BRIEFS.map(([, o, x]) => ({ opts: o, extra: x }))]) for (const g of all(b)) for (const r of g.results) {
      const html = toHtml(r.page.tree);
      expect(html).not.toMatch(/<i class="ic"><\/i>|<span class="ic"[^>]*><\/span>/);
      for (const m of html.matchAll(/<span class="ic" aria-hidden="true">(.*?)<\/span>/g)) expect(m[1]).toMatch(/^<svg viewBox="0 0 24 24"/);
      const doc = exportDoc(g.content, r.page);
      if (html.includes('class="ic"')) expect(doc).toContain('ISC License');
    }
  });
  it('blink fallback: the nearest icon at 0.35 or more, else none', async () => {
    const anchors = iconAnchors(), idx = anchors.findIndex(a => a[0] === 'gift');
    const unit = (i: number, n: number) => { const v = new Float32Array(n); v[i] = 1; return v; };
    const n = anchors.length + 2;
    // Fake vectors: the first card points at the gift anchor (cosine 1), the second at nothing (cosine 0).
    const embed = (t: string[]) => t.map((_, i) => (i < anchors.length ? unit(i, n) : i === anchors.length ? unit(idx, n) : unit(n - 1, n)));
    const hints = await iconHints([['Mystery', 'One.'], ['Other', 'Two.'], ['Coffee', 'Espresso.']], 'cafe', embed);
    expect(hints).toEqual({ 'Mystery\nOne.': 'gift', 'Other\nTwo.': null });
    expect(BLINK_MIN).toBe(0.35);
  });
  it('drop cap only on a long About; a short About is a one-line strip', () => {
    const c0 = content({ ...CLINIC.opts, extra: CLINIC.extra });
    const f: Fingerprint = { macro: 'editorial-column', family: 'editorial', hero: 'type', grid: 'narrow', pair: 'serif', scheme: 'cream' };
    // Long enough for three lines in either About layout (about 240 characters beside the heading).
    const long = 'Families, children and older patients from Al Wasl and Jumeirah, people new to Dubai who need a doctor this week, and anyone whose own GP is away or booked up until next month. We also see visitors on holiday, students away from home, and staff from the offices along the road.';
    expect(toHtml(compose(f, c0, 7, 175, null)!.page.tree)).not.toContain('abt dc');
    const lp = compose(f, { ...c0, audience: long }, 7, 175, null)!;
    expect(toHtml(lp.page.tree)).toContain('class="abt dc"');
    expect(lp.page.css).toContain('.abt.dc::first-letter');
    expect(lp.page.css).not.toMatch(/\.abt::first-letter/);
    const short = toHtml(compose(f, c0, 7, 175, null)!.page.tree);
    expect(short).toMatch(/<section class="ab[^"]*\bstrip\b/);
  });
  it('numbers stay one group: the big-number hero takes them all, or none', () => {
    const c0 = content({ ...CLINIC.opts, extra: CLINIC.extra });
    const st = compose({ macro: 'service-list', family: 'minimal', hero: 'stat', grid: 'wide', pair: 'sans', scheme: 'paper' }, c0, 7, 175, null)!;
    expect(st.cand.key.some(k => k.startsWith('stats:'))).toBe(false);
    expect(toHtml(st.page.tree).match(/<div class="hsn k(\d)">/)![1]).toBe(String(c0.stats.length));
    for (const b of [CLINIC, CAFE]) for (const g of all(b)) for (const r of g.results) {
      const html = toHtml(r.page.tree);
      expect(+(html.includes('class="hsn') ? 1 : 0) + (html.includes('data-f="stats"') ? 1 : 0)).toBeLessThanOrEqual(1);
    }
  });
  it('Elegant-dark is always dark, with or without Dark version', () => {
    for (const dark of [false, true]) for (const b of [CLINIC, CAFE]) for (const seed of [1, 7, 99]) {
      const g = generate({ ...b.opts, style: 'elegant-dark', dark, seed }, b.extra);
      expect(g.results.length).toBeGreaterThan(0);
      for (const r of g.results) expect(DARK_SCHEMES.has(r.fp.scheme), r.fp.scheme).toBe(true);
    }
    expect(FAMILY_SPECS['elegant-dark'].schemes.light.every(s => DARK_SCHEMES.has(s))).toBe(true);
  });
});
