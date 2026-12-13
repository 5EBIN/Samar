// Landing page generator, ported from the demo (UG). No AI model: a brief is matched to a mood by word lists,
// candidate pages are assembled from a hand-made section library by a grammar, filtered by hard rules,
// ranked by a rule score, and the six most distinct are kept (MMR). Candidates are compared only with each other
// (patent watch, HANDOFF §21): no import of an existing page, and no trained quality model.
import { csvCell, FORMULA_START } from '@/lib/csv';
import { h, toHtml, escAttr, escText, type VNode } from './vdom';

/** The user's own picture, as a data: URL with its pixel size. It stays on the device. */
export type Img = { src: string; w: number; h: number; alt: string };
/** What a page is made from. cta and cta2 are the buttons (by goal, the brief's button text first); button is the
 * brief's own button text, if any. Every list holds only what the brief or the imported CSV gave. */
export type Content = {
  name: string; tag: string; sub: string; goal: Goal; button: string; cta: string; cta2: string;
  feats: [string, string][]; stats: [string, string][]; quotes: [string, string, string][];
  plans: [string, string, string, string[]][]; faqs: [string, string][]; logos: string[]; img: Img | null;
};
export type FamilyId = 'clean' | 'editorial' | 'bold';
export type Goal = 'sell' | 'lead';
export type Family = { n: string; hd: string; bd: string; r: number; hw: number; ls: string };
export type Theme = Record<'bg' | 'alt' | 'ink' | 'mute' | 'acc' | 'on' | 'deep' | 'line' | 'soft', string>;

/** Mood words, matched as whole words only (Sebin, 2026-12-13: "ai" no longer matches inside "Dubai", nor "insur"
 * inside "insurance" for a clinic). Each list spells out the forms it accepts. */
const W = (words: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.trim().split(/\s+/).map(w => w.replace(/_/g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
export const LEX: [RegExp, number, string][] = [
  [W('finance finances financial fintech bank banks banking accounting accountant accountants bookkeeping invoice invoices invoicing payment payments payroll insurance insurer legal law lawyer lawyers compliance audit audits tax taxes'), 250, 'trust'],
  [W('health healthcare clinic clinics care medical medicine doctor doctors gp gps nurse nurses dental dentist wellness therapy therapist physio pharmacy'), 165, 'care'],
  [W('eco green climate solar farm farms plant plants garden gardens gardening sustainable sustainability organic recycling'), 145, 'nature'],
  [W('food restaurant restaurants cafe café cafes cafés coffee bakery bakes baked baking recipe recipes kitchen menu dining brunch breakfast'), 40, 'warm'],
  [W('kid kids child children school schools learn learning course courses tutor tutors tutoring lessons education academy'), 300, 'playful'],
  [W('luxury fashion jewellery jewelry hotel hotels spa salon beauty wedding weddings boutique'), 75, 'luxe'],
  [W('developer developers code coding api apis cloud ai data security infrastructure software saas app apps platform'), 275, 'tech'],
  [W('travel ocean sea boat boats beach beaches dive diving sailing marina'), 215, 'open'],
  [W('music event events party parties festival festivals game games sport sports fitness gym gyms concert'), 20, 'energy'],
  [W('real_estate property properties building architect architects architecture construction'), 195, 'solid'],
];
export const mood = (txt: string): [number, string] => { const m = LEX.find(x => x[0].test(txt)); return m ? [m[1], m[2]] : [255, 'neutral']; };

export const FAM: Record<FamilyId, Family> = {
  clean: { n: 'Clean', hd: "'DM Sans',system-ui,sans-serif", bd: "'DM Sans',system-ui,sans-serif", r: 14, hw: 700, ls: '-.025em' },
  editorial: { n: 'Editorial', hd: "'DM Serif Display',Georgia,serif", bd: "'DM Sans',system-ui,sans-serif", r: 4, hw: 400, ls: '-.01em' },
  bold: { n: 'Bold', hd: "'Space Grotesk','DM Sans',sans-serif", bd: "'DM Sans',system-ui,sans-serif", r: 22, hw: 700, ls: '-.035em' },
};
const STUDIO = W('studio studios agency agencies journal magazine law architect architects architecture');
export const famFor = (m: string, txt: string): FamilyId =>
  /luxe|solid/.test(m) || STUDIO.test(txt) ? 'editorial' : /energy|playful|tech/.test(m) ? 'bold' : 'clean';

export function theme(hue: number, fam: FamilyId, dark: boolean, chroma: number | null): Theme {
  const o = (l: number, c: number, hh = hue) => `oklch(${l}% ${c} ${hh})`;
  const lux = chroma != null ? Math.min(0.2, Math.max(0.03, chroma)) : hue === 75 ? 0.09 : 0.16;
  return dark
    ? { bg: o(15, 0.015), alt: o(19, 0.02), ink: o(96, 0.008), mute: o(76, 0.015), acc: o(74, lux), on: o(16, 0.02), deep: o(30, 0.08), line: o(30, 0.015), soft: o(24, 0.04) }
    : { bg: o(99.3, 0.003), alt: o(96.5, 0.012), ink: o(19, 0.025), mute: o(44, 0.02), acc: o(fam === 'editorial' ? 42 : 52, lux), on: '#fff', deep: o(fam === 'bold' ? 17 : 27, fam === 'bold' ? 0.03 : 0.08), line: o(90, 0.01), soft: o(93, 0.035) };
}

/** Button text by goal: the brief's own button text replaces the first. */
export const BUTTONS: Record<Goal, [string, string]> = { sell: ['Start free', 'Sign up'], lead: ['Contact us', 'Book a call'] };

/** Columns for a grid of n items, so that every row is full: 3 or 2 where they divide n, five as two over three,
 * and one column otherwise (an odd count that 3 does not divide). */
export const cols = (n: number) => (n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : n === 5 ? 5 : 1);
/** The bento holds three to five items; with four, the last one takes the whole bottom row so no cell is left empty. */
export const bentoClass = (i: number, n: number) => `cd n${i}${i === 3 && n === 4 ? ' last' : ''}`;

/** The picture in a hero: the user's own image when given, otherwise a plain box of the intended size that says so. */
export const SLOT: Record<string, [number, number, string]> = { split: [1200, 900, 'r43'], center: [1600, 900, 'r169'], bento: [800, 600, 'r43'], framed: [1000, 800, 'r54'] };
export const imageSlot = (c: Content, at: keyof typeof SLOT) => {
  const [w, hh, r] = SLOT[at]!;
  return c.img
    ? h('img', { class: 'im', src: c.img.src, alt: c.img.alt || c.name, width: c.img.w, height: c.img.h })
    : h('div', { class: `slot ${r}` }, h('b', null, 'Add your image'), h('span', null, `${w} × ${hh} px`));
};

type Ctx = { kinds: Kind[] };
type Variant = { f: string; d?: number; img?: number; dark?: number; acc?: number; need?(c: Content): boolean; h(c: Content, x: Ctx): VNode };
export type Kind = 'nav' | 'hero' | 'logos' | 'feat' | 'stats' | 'quote' | 'price' | 'faq' | 'cta' | 'foot';
const a = (cls: string | null, text: string) => h('a', cls ? { class: cls } : null, text);
const acts = (...x: (VNode | null)[]) => h('div', { class: 'acts' }, ...x);
const sec = (cls: string | null, ...x: (VNode | VNode[] | string | null)[]) => h('section', cls ? { class: cls } : null, ...x);
const cite = (b: string, rest: string) => h('cite', null, h('b', null, b), rest ? ' ' + rest : '');
const p = (cls: string | null, text: string) => (text ? h('p', cls ? { class: cls } : null, text) : null);
const b2 = (c: Content) => (c.cta2 ? a('b2', c.cta2) : null);
/** Links to the sections the page has, in page order (nav and footer). */
const LINK: Partial<Record<Kind, string>> = { feat: 'Features', quote: 'Reviews', price: 'Pricing', faq: 'Questions' };
const links = (x: Ctx) => [...new Set(x.kinds.filter(k => LINK[k]))].map(k => LINK[k]!);
const navLinks = (x: Ctx, n: number, cls = 'nl') => { const l = links(x).slice(0, n); return l.length ? h('span', { class: cls }, l.map(t => a(null, t))) : null; };
const hasHero = (c: Content) => [h('h1', null, c.tag), p('lead', c.sub)];

/** Section library: kind → variants. f: families (c, e, b); d: density 1–3; dark/acc: a coloured band; need: the
 * content the variant cannot do without. Headings are the brief's own words or neutral ones (Sebin, 2026-12-13). */
export const L: Record<Kind, Record<string, Variant>> = {
  nav: {
    bar: { f: 'ceb', h: (c, x) => h('nav', { class: 'nv' }, h('b', { class: 'lg' }, c.name), navLinks(x, 3), a('b1', c.cta)) },
    split: { f: 'e', h: (c, x) => h('nav', { class: 'nv' }, navLinks(x, 2) ?? h('span', { class: 'nl' }), h('b', { class: 'lg' }, c.name), h('span', { class: 'nl r' }, c.cta2 ? a('lk', c.cta2) : null, a('b2', c.cta))) },
    pill: { f: 'b', h: (c, x) => h('nav', { class: 'nv pill' }, h('b', { class: 'lg' }, c.name), navLinks(x, 3), a('b1', c.cta)) },
  },
  hero: {
    split: { f: 'cb', d: 2, img: 1, h: c => sec('hero split', h('div', null, ...hasHero(c), acts(a('b1', c.cta), b2(c))), imageSlot(c, 'split')) },
    center: { f: 'c', d: 1, img: 1, h: c => sec('hero ctr', ...hasHero(c), acts(a('b1', c.cta), b2(c)), imageSlot(c, 'center')) },
    type: { f: 'e', d: 1, img: 0, h: c => sec('hero type', h('h1', null, c.tag), h('div', { class: 'tcol' }, p('lead', c.sub) ?? h('span', null), acts(a('b1', c.cta), b2(c)))) },
    band: { f: 'b', d: 1, img: 0, dark: 1, h: c => sec('hero band dk', ...hasHero(c), acts(a('b1', c.cta), b2(c))) },
    bento: { f: 'b', d: 3, img: 1, h: c => sec('hero bh', h('div', { class: 'bm' }, ...hasHero(c), acts(a('b1', c.cta))),
      c.stats[0] ? h('div', { class: 'bs a' }, h('b', null, c.stats[0][0]), h('span', null, c.stats[0][1])) : null,
      h('div', { class: c.stats[0] ? 'bs b' : 'bs b tall' }, imageSlot(c, 'bento'))) },
    framed: { f: 'e', d: 2, img: 1, h: c => sec('hero fr', h('div', { class: 'frl' }, ...hasHero(c), a('b1', c.cta)),
      h('div', { class: 'frr' }, imageSlot(c, 'framed'), c.quotes[0] ? h('p', { class: 'cap' }, `${c.quotes[0][0]} — ${c.quotes[0][1]}`) : null)) },
  },
  logos: {
    row: { f: 'ce', d: 1, h: c => sec('lgs', h('p', { class: 'k' }, 'Trusted by'), h('div', null, c.logos.map(l => h('span', null, l)))) },
    marquee: { f: 'b', d: 1, h: c => sec('lgs mq', h('div', null, [...c.logos, ...c.logos].flatMap((l, i) => i ? [h('i', null, '✦'), h('span', null, l)] : [h('span', null, l)]))) },
  },
  feat: {
    grid: { f: 'cb', d: 3, h: c => sec(null, h('h2', null, 'What you get'), h('div', { class: `g c${cols(c.feats.length)}` }, c.feats.map(f => h('div', { class: 'cd' }, h('i', { class: 'ic' }), h('h3', null, f[0]), p(null, f[1]))))) },
    bento: { f: 'b', d: 3, need: c => c.feats.length >= 3 && c.feats.length <= 5, h: c => sec(null, h('h2', null, 'What you get'), h('div', { class: 'bn' }, c.feats.map((f, i, all) => h('div', { class: bentoClass(i, all.length) }, h('h3', null, f[0]), p(null, f[1]))))) },
    rows: { f: 'ceb', d: 2, need: c => c.feats.length >= 2, h: c => sec(null, h('h2', null, 'How it works'), c.feats.map((f, i) => h('div', { class: 'zr tx' }, h('div', null, h('p', { class: 'num' }, String(i + 1).padStart(2, '0')), h('h3', null, f[0])), p(null, f[1])))) },
    list: { f: 'ce', d: 2, h: c => sec('two', h('h2', null, 'What you get'), h('dl', null, c.feats.map(f => h('div', null, h('dt', null, f[0]), f[1] ? h('dd', null, f[1]) : null)))) },
    steps: { f: 'cb', d: 2, need: c => c.feats.length % 3 === 0, h: c => sec(null, h('h2', null, 'How it works'), h('ol', { class: 'st' }, c.feats.map((f, i) => h('li', null, h('b', null, i + 1), h('h3', null, f[0]), p(null, f[1]))))) },
  },
  stats: {
    row: { f: 'cb', d: 1, h: c => sec(`sts k${c.stats.length}`, c.stats.map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))) },
    ruled: { f: 'e', d: 1, h: c => sec(`sts rl k${c.stats.length}`, c.stats.map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))) },
  },
  quote: {
    big: { f: 'ceb', d: 1, h: c => sec('qb', h('blockquote', null, `“${c.quotes[0]![0]}”`), cite(c.quotes[0]![1], c.quotes[0]![2])) },
    grid: { f: 'cb', d: 2, need: c => c.quotes.length >= 2, h: c => sec(null, h('h2', null, 'What customers say'), h('div', { class: `g c${cols(c.quotes.length)}` }, c.quotes.map(q => h('figure', { class: 'cd' }, h('p', null, `“${q[0]}”`), cite(q[1], q[2]))))) },
    pull: { f: 'e', d: 1, h: c => sec('pq', h('blockquote', null, c.quotes[0]![0]), h('cite', null, [c.quotes[0]![1], c.quotes[0]![2]].filter(Boolean).join(', '))) },
  },
  price: {
    cards: { f: 'ceb', d: 2, h: c => sec(null, h('h2', null, 'Pricing'), h('div', { class: `g c${cols(c.plans.length)}` }, c.plans.map((pl, i) => h('div', { class: i === 1 ? 'cd hi' : 'cd' }, h('h3', null, pl[0]), h('p', { class: 'pr' }, pl[1]), p(null, pl[2]), pl[3].length ? h('ul', null, pl[3].map(x => h('li', null, x))) : null, a(i === 1 ? 'b1' : 'b2', c.cta))))) },
    // A tick only where the plan lists that item.
    table: { f: 'e', d: 2, need: c => c.plans.some(pl => pl[3].length), h: c => sec(null, h('h2', null, 'Pricing'), h('div', { class: 'sc' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null), c.plans.map(pl => h('th', null, pl[0], h('br', null), h('span', { class: 'pr2' }, pl[1]))))),
      h('tbody', null, [...new Set(c.plans.flatMap(pl => pl[3]))].map(f => h('tr', null, h('td', null, f), c.plans.map(pl => h('td', null, pl[3].includes(f) ? '✓' : '–')))))))) },
  },
  faq: {
    acc: { f: 'ce', d: 2, h: c => sec('fq', h('h2', null, 'Questions'), h('div', null, c.faqs.map(q => h('details', null, h('summary', null, q[0]), p(null, q[1]))))) },
    grid: { f: 'b', d: 2, h: c => sec(null, h('h2', null, 'Questions'), h('div', { class: `g c${c.faqs.length % 2 ? 1 : 2}` }, c.faqs.map(q => h('div', null, h('h3', null, q[0]), p(null, q[1]))))) },
  },
  cta: {
    band: { f: 'ceb', d: 1, acc: 1, h: c => sec('cta', h('h2', null, 'Get started'), a('b1 inv', c.cta)) },
    quiet: { f: 'ce', d: 1, h: c => sec('ctq', h('h2', null, `Get started with ${c.name}`), acts(a('b1', c.cta), b2(c))) },
    dark: { f: 'b', d: 1, dark: 1, h: c => sec('cta dk', h('h2', null, `Get started with ${c.name}`), a('b1', c.cta)) },
  },
  foot: {
    cols: { f: 'ceb', h: (c, x) => h('footer', null, h('div', null, h('b', { class: 'lg' }, c.name), p(null, c.sub ? `${c.sub.split('.')[0]}.` : '')),
      links(x).length ? h('div', null, h('b', null, 'On this page'), links(x).map(t => a(null, t))) : null,
      h('div', null, h('b', null, 'Next step'), a(null, c.cta), c.cta2 ? a(null, c.cta2) : null), h('small', null, `© ${c.name}`)) },
  },
};
export const sectionCount = () => Object.values(L).reduce((n, k) => n + Object.keys(k).length, 0);

/** Brand colour (#rrggbb) to OKLCH lightness, chroma and hue. */
export function hex2lch(hex: string) {
  const n = parseInt(hex.slice(1), 16), f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const r = f(n >> 16 & 255), g = f(n >> 8 & 255), b = f(n & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const Lk = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: Lk * 100, C: Math.hypot(A, B), H: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
}

export type Slot = 'logos' | 'stats' | 'feat' | 'quote' | 'price' | 'faq';
/** The optional sections this content can fill. Pricing needs plans and the sign-up goal; when the page has a quote,
 * the quote comes before pricing (Sebin, 2026-12-13: pricing shows without a quote too). */
export function available(c: Content): Set<Slot> {
  const s = new Set<Slot>();
  if (c.logos.length) s.add('logos');
  if (c.stats.length) s.add('stats');
  if (c.feats.length) s.add('feat');
  if (c.quotes.length) s.add('quote');
  if (c.goal === 'sell' && c.plans.length) s.add('price');
  if (c.faqs.length) s.add('faq');
  return s;
}
/** Grammar: nav hero [logos] MIDDLE cta foot, with only the sections the content fills. Proof comes early or after the
 * features, and before pricing whenever the page has both; features, quotes and pricing always show when there is content for them. */
export function plans(av: Set<Slot>): Slot[][] {
  const out: Slot[][] = [], seen = new Set<string>();
  const opt = (k: Slot) => (av.has(k) ? [0, 1] : [0]);
  for (const logos of opt('logos')) for (const stats of opt('stats')) for (const faq of opt('faq')) for (const qpos of av.has('quote') ? [0, 1] : [-1]) {
    const m: Slot[] = [];
    if (logos) m.push('logos');
    if (stats) m.push('stats');
    if (av.has('feat')) m.push('feat');
    if (qpos === 1) m.push('quote'); else if (qpos === 0) m.splice(logos ? 1 : 0, 0, 'quote');
    if (av.has('price')) m.push('price');
    if (faq) m.push('faq');
    if (m.includes('price') && m.indexOf('quote') > m.indexOf('price')) continue;
    const k = m.join();
    if (seen.has(k)) continue;
    seen.add(k); out.push(m);
  }
  return out;
}

export type Section = [Kind, string, Variant];
export type Candidate = { secs: Section[]; e: number; key: string[] };

/** Every page the grammar and the section library allow for this content that passes the hard rules, scored; then
 * the six most distinct (MMR), or fewer where fewer exist. Same content and seed, same pages; the seed nudges scores
 * so that More options brings up others. */
export function build(fam: FamilyId, c: Content, seed: number): Candidate[] {
  const fl = fam[0]!, ok = (k: Kind) => Object.entries(L[k]).filter(([, v]) => v.f.includes(fl) && (!v.need || v.need(c)));
  let s = seed || 1;
  const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  const cands: Candidate[] = [];
  for (const plan of plans(available(c))) {
    const kinds: Kind[] = ['nav', 'hero', ...plan, 'cta', 'foot'];
    const opts = kinds.map(k => ok(k));
    if (opts.some(o => !o.length)) continue;
    const idx = kinds.map(() => 0);
    for (;;) {
      const secs: Section[] = kinds.map((k, i) => [k, ...opts[i]![idx[i]!]!] as Section);
      // Hard rule: no two coloured bands in a row.
      let bad = false;
      for (let i = 1; i < secs.length; i++) { const p0 = secs[i - 1]![2], q = secs[i]![2]; if ((p0.dark || p0.acc) && (q.dark || q.acc)) bad = true; }
      if (!bad) {
        // Rule score: rhythm of density, proof, length, image hero, variety; plus a small seeded nudge.
        const d = secs.slice(1, -1).map(x => x[2].d || 1);
        let rh = 0;
        for (let i = 1; i < d.length; i++) rh += Math.abs(d[i]! - d[i - 1]!);
        const hv = secs[1]![2], nk = new Set(secs.map(x => x[1])).size, len = plan.length;
        const e = rh + (plan.includes('quote') ? 2 : 0) + (plan.includes('logos') ? 0.8 : 0) + (hv.img ? 0.6 : 0) + nk * 0.25 - Math.abs(len - 5) * 1.2 + (plan.includes('faq') ? 0.5 : 0) + r() * 1.5;
        cands.push({ secs, e, key: secs.map(x => x[0] + ':' + x[1]) });
      }
      let i = idx.length - 1;
      while (i >= 0 && ++idx[i]! >= opts[i]!.length) idx[i--] = 0;
      if (i < 0) break;
    }
  }
  cands.sort((x, y) => y.e - x.e);
  if (!cands.length) return [];
  // MMR: score against similarity to the pages already kept; the hero variant weighs most.
  const sim = (x: Candidate, y: Candidate) => { let n = 0; x.key.forEach(k => { if (y.key.includes(k)) n += k.startsWith('hero') ? 3 : 1; }); return n / (x.key.length + 2); };
  const ch = [cands[0]!], top = cands[0]!.e || 1;
  while (ch.length < 6 && ch.length < cands.length) {
    let best: Candidate | null = null, bv = -1e9;
    for (const x of cands) { if (ch.includes(x)) continue; const v = 0.55 * x.e / top - 0.45 * Math.max(...ch.map(y => sim(x, y))); if (v > bv) { bv = v; best = x; } }
    ch.push(best!);
  }
  return ch;
}

/** Why a set has fewer than six pages: the content that would allow more. */
export function missing(c: Content): string[] {
  const av = available(c), m: string[] = [];
  if (!av.has('feat')) m.push('features');
  if (!av.has('quote')) m.push('customer quotes');
  if (!av.has('stats')) m.push('stats');
  if (!av.has('faq')) m.push('questions');
  if (!av.has('logos')) m.push('customer logos');
  if (c.goal === 'sell' && !c.plans.length) m.push('plans');
  return m;
}

export function css(t: Theme, F: Family, scale: number): string {
  const z = [0, 1, 2, 3, 4].map(i => (16 * scale ** i).toFixed(1) + 'px');
  return `
.pg{container-type:inline-size;--bg:${t.bg};--alt:${t.alt};--ink:${t.ink};--mute:${t.mute};--acc:${t.acc};--on:${t.on};--deep:${t.deep};--line:${t.line};--soft:${t.soft};--r:${F.r}px;background:var(--bg);color:var(--ink);font:17px/1.6 ${F.bd};text-align:left}
.pg *{box-sizing:border-box;margin:0;min-width:0}.pg a{color:inherit;text-decoration:none;cursor:pointer}
.pg section,.pg nav,.pg footer{padding:${z[3]} max(6cqi,16px)}.pg section:nth-of-type(even):not(.dk):not(.cta){background:var(--alt)}
.pg h1,.pg h2,.pg h3{font-family:${F.hd};font-weight:${F.hw};letter-spacing:${F.ls};line-height:1.06;text-wrap:balance}
.pg h1{font-size:clamp(36px,6.2cqi,${z[4] === '64.0px' ? '68px' : '76px'});max-width:15ch}.pg h2{font-size:clamp(28px,3.6cqi,${z[3]});margin-bottom:${z[2]};max-width:22ch}.pg h3{font-size:19px;margin-bottom:6px;font-family:${F.bd};font-weight:650;letter-spacing:0}
.pg p{color:var(--mute);max-width:62ch}.pg .lead{font-size:clamp(17px,1.7cqi,21px);margin:${z[1]} 0 ${z[2]}}
.pg .b1,.pg .b2{display:inline-flex;align-items:center;min-height:46px;padding:0 20px;border-radius:min(var(--r),999px);font-weight:650;white-space:nowrap}.pg .b1{background:var(--acc);color:var(--on)}.pg .b2{border:1px solid var(--line);color:var(--ink)}.pg .acts{display:flex;flex-wrap:wrap;gap:10px}
.pg .nv{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-block:18px;border-bottom:1px solid var(--line)}.pg .nl{display:flex;gap:24px;color:var(--mute);align-items:center}.pg .lg{font-family:${F.hd};font-size:21px;font-weight:${F.hw}}
.pg .nv.pill{margin:14px max(4cqi,12px) 0;border:1px solid var(--line);border-radius:999px;padding:10px 10px 10px 22px}
.pg .hero.split{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:56px;align-items:center}
.pg .hero.ctr{text-align:center}.pg .hero.ctr h1,.pg .hero.ctr .lead{margin-inline:auto}.pg .hero.ctr .acts{justify-content:center}.pg .hero.ctr .mk{margin:${z[3]} auto 0}
.pg .hero.type h1{font-size:clamp(44px,9cqi,112px);max-width:13ch;line-height:.98}.pg .tcol{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:32px;align-items:end;margin-top:${z[2]};border-top:1px solid var(--ink);padding-top:${z[1]}}.pg .hero.type .lead{margin:0}
.pg .dk{background:var(--deep)!important;color:#fff}.pg .dk p{color:color-mix(in oklch,#fff 78%,var(--deep))}.pg .dk .b2{color:#fff;border-color:color-mix(in oklch,#fff 30%,transparent)}.pg .hero.band{padding-block:clamp(56px,9cqi,120px)}
.pg .hero.bh{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);grid-template-rows:auto auto;gap:16px}.pg .bm{grid-row:span 2;background:var(--soft);border-radius:var(--r);padding:${z[3]}}.pg .bs{border-radius:var(--r);padding:${z[2]};background:var(--alt)}.pg .bs.a{background:var(--acc);color:var(--on)}.pg .bs.a b{font:700 clamp(40px,5cqi,64px)/1 ${F.hd};display:block}.pg .bs.b .mk{border:0;padding:0;background:none}
.pg .hero.fr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0;border-bottom:1px solid var(--line);padding:0}.pg .frl{padding:${z[4]} max(6cqi,16px);border-right:1px solid var(--line)}.pg .frl .b1{margin-top:8px}.pg .frr{padding:${z[4]} max(6cqi,16px);background:var(--alt);display:grid;gap:20px;align-content:center}.pg .cap{font-style:italic}
.pg .mk{background:var(--bg);border:1px solid var(--line);border-radius:var(--r);padding:16px;max-width:560px;width:100%}.pg .mk.w{max-width:860px}.pg .mh{display:flex;gap:6px;margin-bottom:8px}.pg .mh i{width:9px;height:9px;border-radius:50%;background:var(--line)}
.pg .ml{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--line);font-size:15px}.pg .ml span{height:9px;border-radius:5px;background:color-mix(in oklch,var(--acc) 40%,var(--alt))}.pg .ml em{margin-left:auto;font-style:normal;font-variant-numeric:tabular-nums;white-space:nowrap}
.pg .lgs{padding-block:${z[2]}}.pg .lgs .k{font-size:14px;margin-bottom:14px}.pg .lgs div{display:flex;flex-wrap:wrap;gap:12px 40px;font-family:${F.hd};font-size:22px;color:var(--mute);font-weight:${F.hw}}.pg .mq div{flex-wrap:nowrap;overflow:hidden;gap:28px;white-space:nowrap}.pg .mq i{color:var(--acc);font-style:normal}.pg .mq div>*{flex-shrink:0}
.pg .g{display:grid;gap:18px}.pg .c3{grid-template-columns:repeat(3,minmax(0,1fr))}.pg .c2{grid-template-columns:repeat(2,minmax(0,1fr))}
.pg .cd{border:1px solid var(--line);border-radius:var(--r);padding:24px;background:var(--bg)}.pg .ic{display:block;width:36px;height:36px;border-radius:calc(var(--r)/2);background:color-mix(in oklch,var(--acc) 18%,var(--bg));border:1px solid color-mix(in oklch,var(--acc) 35%,var(--bg));margin-bottom:16px}
.pg .bn{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(150px,auto);gap:16px}.pg .bn .n0{grid-column:span 2;grid-row:span 2;background:var(--soft)}.pg .bn .n0 .mk{margin-top:18px}.pg .bn .n3{grid-column:span 2;background:var(--deep);color:#fff}.pg .bn .n3 p{color:color-mix(in oklch,#fff 75%,var(--deep))}
.pg .zr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;align-items:center;margin-top:44px}.pg .zr.rv>div:first-child{order:2}.pg .num{font:600 14px ${F.bd};color:var(--acc);margin-bottom:8px}
.pg .two{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.3fr);gap:56px}.pg dl{display:grid;gap:0}.pg dl div{padding:16px 0;border-top:1px solid var(--line)}.pg dt{font-weight:650}.pg dd{margin:0;color:var(--mute)}
.pg .st{list-style:none;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;counter-reset:s}.pg .st li b{display:grid;place-items:center;width:42px;height:42px;border-radius:50%;background:var(--acc);color:var(--on);margin-bottom:14px}
.pg .sts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;padding-block:${z[3]}}.pg .sts b{display:block;font:${F.hw} clamp(34px,4.6cqi,54px)/1.05 ${F.hd};color:var(--acc);letter-spacing:${F.ls}}.pg .sts span{color:var(--mute)}.pg .sts.rl div{border-top:2px solid var(--ink);padding-top:14px}.pg .sts.rl b{color:var(--ink)}
.pg .qb{text-align:center}.pg .qb blockquote{font:${F.hw} clamp(26px,3.4cqi,40px)/1.25 ${F.hd};max-width:30ch;margin:auto;letter-spacing:${F.ls}}.pg cite{display:block;margin-top:16px;font-style:normal;color:var(--mute);font-size:15px}.pg cite b{color:var(--ink);margin-right:6px}
.pg .pq{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,1fr);gap:32px;align-items:end}.pg .pq blockquote{font:400 clamp(30px,4.4cqi,56px)/1.12 ${F.hd};border-left:3px solid var(--acc);padding-left:24px}
.pg .cd.hi{outline:2px solid var(--acc);outline-offset:-1px}.pg .pr{font:${F.hw} 40px/1.1 ${F.hd};color:var(--ink);margin:10px 0 4px}.pg .pr small{font:400 14px ${F.bd};color:var(--mute)}.pg .cd ul{padding-left:18px;margin:14px 0 20px;color:var(--mute)}.pg .cd .b1,.pg .cd .b2{width:100%;justify-content:center}
.pg .sc{overflow-x:auto}.pg table{width:100%;border-collapse:collapse;font-size:16px}.pg th,.pg td{padding:14px 12px;border-bottom:1px solid var(--line);text-align:left}.pg th{font-family:${F.hd};font-weight:${F.hw};font-size:20px}.pg .pr2{font:400 14px ${F.bd};color:var(--mute)}.pg td:not(:first-child){text-align:center;color:var(--acc);font-weight:700}
.pg .fq{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.4fr);gap:48px}.pg details{border-top:1px solid var(--line);padding:16px 0}.pg summary{font-weight:650;cursor:pointer}.pg details p{margin-top:8px}
.pg .cta{background:var(--acc)!important;color:var(--on);text-align:center}.pg .cta h2{margin-inline:auto}.pg .cta .b1.inv{background:var(--on);color:var(--acc)}.pg .cta.dk{background:var(--deep)!important;color:#fff}.pg .cta.dk .b1{background:var(--acc);color:var(--on)}
.pg .ctq{border-top:1px solid var(--line)}.pg .ctq h2{font-size:clamp(32px,5cqi,60px)}
.pg footer{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr);gap:24px;border-top:1px solid var(--line);color:var(--mute);font-size:15px}.pg footer a{display:block;margin-top:6px}.pg footer b{color:var(--ink)}.pg footer small{grid-column:1/-1;padding-top:14px;border-top:1px solid var(--line)}
@container (max-width:760px){.pg .hero.split,.pg .zr,.pg .two,.pg .fq,.pg .hero.bh,.pg .hero.fr,.pg .pq,.pg .tcol{grid-template-columns:minmax(0,1fr)}.pg .zr.rv>div:first-child{order:0}.pg .c3,.pg .st,.pg .bn{grid-template-columns:minmax(0,1fr)}.pg .bn .n0,.pg .bn .n3{grid-column:auto;grid-row:auto}.pg .nl{display:none}.pg .nv .nl.r{display:flex}.pg .nv .nl.r a:first-child{display:none}.pg .frl{border-right:0}.pg .hero.bh .bm{grid-row:auto}.pg footer{grid-template-columns:1fr 1fr}.pg footer>div:first-child{grid-column:1/-1}}
@container (max-width:520px){.pg .c2,.pg .sts{grid-template-columns:minmax(0,1fr)}.pg section,.pg nav,.pg footer{padding-block:44px}.pg .nv{padding-block:14px}.pg .nv.pill{padding:8px 8px 8px 18px}}`;
}

/** Grid rules that keep every row full (one column, five as two over three, the four-item bento's last row). Added
 * after the demo's style sheet, which stays as it was. */
export const fillCss = () => '.pg .c1{grid-template-columns:minmax(0,1fr)}.pg .c5{grid-template-columns:repeat(6,minmax(0,1fr))}'
  + '.pg .c5>:nth-child(-n+2){grid-column:span 3}.pg .c5>:nth-child(n+3){grid-column:span 2}.pg .bn .n3.last{grid-column:span 3}'
  + '@container (max-width:760px){.pg .c5{grid-template-columns:minmax(0,1fr)}.pg .c5>:nth-child(n),.pg .bn .n3.last{grid-column:auto}}';
/** Rules for what replaced the demo's sample content: the image slot, text-only feature rows, two to four stats, and
 * the split navigation's text link (Sebin, 2026-12-13). */
export const slotCss = () => '.pg .slot{display:grid;place-content:center;gap:4px;text-align:center;width:100%;border:2px dashed var(--line);border-radius:var(--r);background:var(--alt);color:var(--mute);font-size:15px}'
  + '.pg .slot b{color:var(--ink);font-weight:650}.pg .r43{aspect-ratio:4/3}.pg .r169{aspect-ratio:16/9}.pg .r54{aspect-ratio:5/4}'
  + '.pg .im{display:block;width:100%;height:auto;border-radius:var(--r);border:1px solid var(--line)}'
  + '.pg .hero.split>.slot,.pg .hero.split>.im{max-width:560px}.pg .hero.ctr>.slot,.pg .hero.ctr>.im{max-width:860px;margin:32px auto 0}'
  + '.pg .bs.b .slot{background:var(--bg)}.pg .hero.bh .bs.b.tall{grid-row:span 2}.pg .bn .n0 h3{font-size:clamp(22px,2.4cqi,30px)}'
  + '.pg .zr.tx{align-items:start;margin-top:0;padding:22px 0;border-top:1px solid var(--line)}.pg .zr.tx h3{margin:0}'
  + '.pg .sts.k1{grid-template-columns:minmax(0,1fr)}.pg .sts.k2{grid-template-columns:repeat(2,minmax(0,1fr))}.pg .sts.k4{grid-template-columns:repeat(4,minmax(0,1fr))}'
  + '@container (max-width:760px){.pg .hero.bh .bs.b.tall{grid-row:auto}.pg .sts.k4{grid-template-columns:repeat(2,minmax(0,1fr))}.pg .nv .nl.r a:first-child{display:revert}.pg .nv .nl.r .lk{display:none}}'
  + '@container (max-width:520px){.pg .sts.k2,.pg .sts.k4{grid-template-columns:minmax(0,1fr)}}';

export type Page = { css: string; tree: VNode; t: Theme; F: Family; sc: number; fam: FamilyId; dark: boolean };
export function page(c: Content, cand: Candidate, fam: FamilyId, hue: number, dark: boolean, chroma: number | null): Page {
  const F = FAM[fam], t = theme(hue, fam, dark, chroma), sc = fam === 'editorial' ? 1.333 : 1.25;
  const x = { kinds: cand.secs.map(s => s[0]) };
  return { css: css(t, F, sc) + fillCss() + slotCss(), tree: h('div', { class: 'pg' }, cand.secs.map(s => s[2].h(c, x))), t, F, sc, fam, dark };
}

export function tokens(p: Page) {
  const z = [0, 1, 2, 3, 4].map(i => Math.round(16 * p.sc ** i * 10) / 10);
  return { name: 'Localkit page theme', mode: p.dark ? 'dark' : 'light', style: p.F.n, color: { ...p.t },
    font: { heading: p.F.hd, body: p.F.bd, headingWeight: p.F.hw, letterSpacing: p.F.ls }, type: { ratio: p.sc, sizesPx: z }, radius: { basePx: p.F.r }, spacing: { gridPx: 8 } };
}
export function cssVars(p: Page) {
  const k = tokens(p);
  return `:root{\n${Object.entries(k.color).map(([n, v]) => `  --color-${n}: ${v};`).join('\n')}\n  --font-heading: ${k.font.heading};\n  --font-body: ${k.font.body};\n  --radius: ${k.radius.basePx}px;\n${k.type.sizesPx.map((s, i) => `  --text-${i}: ${s}px;`).join('\n')}\n}\n`;
}

/** The exported HTML file. fontFaces is CSS with the self-hosted fonts embedded as data: URLs (empty in tests). */
export function exportDoc(c: Content, p: Page, fontFaces = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escText(c.name)}</title><meta name="description" content="${escAttr(c.sub)}"><style>body{margin:0}${fontFaces}${p.css}</style></head><body>${toHtml(p.tree)}</body></html>`;
}

// ---- Content as CSV, for editing in a spreadsheet ----

/** A CSV cell. Cells that a spreadsheet would run as a formula get a leading apostrophe. A carriage return is
 * quoted too (the demo left it bare, which split the row). */
export { csvCell };
export function toCsv(c: Content): string {
  const r: string[][] = [['section', 'field', 'text'], ['brand', 'name', c.name], ['hero', 'headline', c.tag], ['hero', 'description', c.sub], ['cta', 'button', c.button]];
  c.feats.forEach((x, i) => r.push([`feature ${i + 1}`, 'title', x[0]], [`feature ${i + 1}`, 'description', x[1]]));
  c.stats.forEach((x, i) => r.push([`stat ${i + 1}`, 'value', x[0]], [`stat ${i + 1}`, 'label', x[1]]));
  c.quotes.forEach((x, i) => r.push([`quote ${i + 1}`, 'text', x[0]], [`quote ${i + 1}`, 'name', x[1]], [`quote ${i + 1}`, 'role', x[2]]));
  c.plans.forEach((x, i) => r.push([`plan ${i + 1}`, 'name', x[0]], [`plan ${i + 1}`, 'price', x[1]], [`plan ${i + 1}`, 'users', x[2]], [`plan ${i + 1}`, 'includes', x[3].join('; ')]));
  c.faqs.forEach((x, i) => r.push([`faq ${i + 1}`, 'question', x[0]], [`faq ${i + 1}`, 'answer', x[1]]));
  c.logos.forEach((x, i) => r.push([`logo ${i + 1}`, 'name', x]));
  return r.map(x => x.map(csvCell).join(',')).join('\n') + '\n';
}

export type CsvContent = Partial<Pick<Content, 'name' | 'tag' | 'sub' | 'button'>> & Pick<Content, 'feats' | 'stats' | 'quotes' | 'plans' | 'faqs' | 'logos'>;
/** Reads the CSV that toCsv writes. A leading apostrophe added by csvCell is taken off again. */
export function fromCsv(rows: string[][]): CsvContent {
  const un = (t: string) => (t.startsWith("'") && FORMULA_START.test(t.slice(1)) ? t.slice(1) : t);
  const o: CsvContent = { feats: [], stats: [], quotes: [], plans: [], faqs: [], logos: [] };
  const g: Record<string, Record<string, string>[]> = {};
  for (const row of rows) {
    if (row.length < 3 || !row[0] || row[0] === 'section') continue;
    const s = row[0].replace(/^﻿/, '').trim().toLowerCase(), f = row[1]!.trim().toLowerCase(), t = un((row[2] ?? '').trim());
    const m = s.match(/^(feature|stat|quote|plan|faq|logo) (\d+)$/);
    if (s === 'brand' && f === 'name') o.name = t;
    else if (s === 'hero' && f === 'headline') o.tag = t;
    else if (s === 'hero' && f === 'description') o.sub = t;
    else if (s === 'cta' && f === 'button') o.button = t;
    else if (m) { const i = +m[2]! - 1; if (i < 0 || i >= 50) continue; const list = (g[m[1]!] ??= []); (list[i] ??= {})[f] = t; }
  }
  const G = <T,>(k: string, fn: (x: Record<string, string>) => T) => (g[k] ?? []).filter(Boolean).map(fn);
  o.feats = G('feature', x => [x.title ?? '', x.description ?? ''] as [string, string]);
  o.stats = G('stat', x => [x.value ?? '', x.label ?? ''] as [string, string]);
  o.quotes = G('quote', x => [x.text ?? '', x.name ?? '', x.role ?? ''] as [string, string, string]);
  o.plans = G('plan', x => [x.name ?? '', x.price ?? '', x.users ?? '', (x.includes ?? '').split(';').map(y => y.trim()).filter(Boolean)] as [string, string, string, string[]]);
  o.faqs = G('faq', x => [x.question ?? '', x.answer ?? ''] as [string, string]);
  o.logos = G('logo', x => x.name ?? '');
  return o;
}

// ---- The brief: form fields plus imported content. Nothing is filled in from a sample (Sebin, 2026-12-13) ----

export type Brief = { name: string; tag: string; sub: string; features: string; goal: Goal; button?: string; img?: Img | null; extra?: CsvContent };
export const MAX_FIELD = 300;
const clip = (s: string, n = MAX_FIELD) => s.trim().slice(0, n);
export function features(text: string): [string, string][] {
  return text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 6)
    .map(l => { const i = l.indexOf(':'); return (i > 0 ? [clip(l.slice(0, i), 80), clip(l.slice(i + 1))] : [clip(l, 80), '']) as [string, string]; });
}
/** The features box as a CSV import fills it: one "Title: description" line per feature. */
export const featuresText = (f: [string, string][]) => f.slice(0, 6).map(x => x.join(': ')).join('\n').slice(0, 4000);
const filled = <T extends unknown[]>(rows: T[] | undefined, n: number, key: (x: T) => string) => (rows ?? []).filter(x => key(x).trim()).slice(0, n);
export function content(b: Brief): Content {
  const lines = features(b.features), x = b.extra;
  // Imported features stay as the CSV had them while the box still holds what the import wrote: a title with a colon
  // in it ("Step 1: Book", a URL) would otherwise be split into a shorter title and a longer description.
  const imported = x?.feats.length && b.features === featuresText(x.feats)
    ? x.feats.slice(0, 6).map(([t, d]) => [clip(t, 80), clip(d)] as [string, string]).filter(f => f[0]) : null;
  const name = clip(b.name, 60) || 'Your business', button = clip(b.button ?? '', 40);
  const [def1, def2] = BUTTONS[b.goal], cta = button || def1;
  return {
    name, tag: clip(b.tag, 140) || name, sub: clip(b.sub), goal: b.goal, button,
    cta, cta2: def2.toLowerCase() === cta.toLowerCase() ? '' : def2,
    feats: imported ?? lines,
    stats: filled(x?.stats, 4, s => s[0]),
    quotes: filled(x?.quotes, 6, q => q[0]),
    plans: filled(x?.plans, 4, pl => pl[0]),
    faqs: filled(x?.faqs, 12, q => q[0]),
    logos: (x?.logos ?? []).filter(l => l.trim()).slice(0, 12),
    img: b.img ?? null,
  };
}

export const fileBase = (name: string) => (name.trim() || 'landing').toLowerCase().replace(/[^a-z0-9]+/g, '-');
export { toHtml };
