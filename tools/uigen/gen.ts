// Landing page generator, ported from the demo (UG). No AI model: a brief is matched to a mood by word lists,
// candidate pages are assembled from a hand-made section library by a grammar, filtered by hard rules,
// ranked by a rule score, and the six most distinct are kept (MMR). Candidates are compared only with each other
// (patent watch, HANDOFF §21): no import of an existing page, and no trained quality model.
import { csvCell, FORMULA_START } from '@/lib/csv';
import { h, toHtml, escAttr, escText, type VNode } from './vdom';

export type Content = {
  name: string; tag: string; sub: string; cta: string;
  feats: [string, string][]; stats: [string, string][]; quotes: [string, string, string][];
  plans: [string, string, string, string[]][]; faqs: [string, string][]; logos: string[];
};
export type FamilyId = 'clean' | 'editorial' | 'bold';
export type Goal = 'sell' | 'lead';
export type Family = { n: string; hd: string; bd: string; r: number; hw: number; ls: string };
export type Theme = Record<'bg' | 'alt' | 'ink' | 'mute' | 'acc' | 'on' | 'deep' | 'line' | 'soft', string>;

export const LEX: [RegExp, number, string][] = [[/financ|bank|account|bookkeep|invoice|pay|insur|legal|law|compliance|audit/i, 250, 'trust'], [/health|clinic|care|medic|wellness|therap|pharma/i, 165, 'care'], [/eco|green|climate|solar|farm|plant|garden|sustain/i, 145, 'nature'], [/food|restaurant|cafe|coffee|bake|recipe|kitchen/i, 40, 'warm'], [/kid|child|school|learn|course|tutor|edu/i, 300, 'playful'], [/luxury|fashion|jewel|hotel|spa|wedding|beauty/i, 75, 'luxe'], [/dev|code|api|cloud|ai|data|security|infra|software/i, 275, 'tech'], [/travel|ocean|sea|boat|beach|dive/i, 215, 'open'], [/music|event|party|festival|game|sport|fitness|gym/i, 20, 'energy'], [/real estate|property|build|architect|construct/i, 195, 'solid']];
export const mood = (txt: string): [number, string] => { const m = LEX.find(x => x[0].test(txt)); return m ? [m[1], m[2]] : [255, 'neutral']; };

export const FAM: Record<FamilyId, Family> = {
  clean: { n: 'Clean', hd: "'DM Sans',system-ui,sans-serif", bd: "'DM Sans',system-ui,sans-serif", r: 14, hw: 700, ls: '-.025em' },
  editorial: { n: 'Editorial', hd: "'DM Serif Display',Georgia,serif", bd: "'DM Sans',system-ui,sans-serif", r: 4, hw: 400, ls: '-.01em' },
  bold: { n: 'Bold', hd: "'Space Grotesk','DM Sans',sans-serif", bd: "'DM Sans',system-ui,sans-serif", r: 22, hw: 700, ls: '-.035em' },
};
export const famFor = (m: string, txt: string): FamilyId =>
  /luxe|solid/.test(m) || /studio|agency|journal|magazine|law|architect/i.test(txt) ? 'editorial' : /energy|playful|tech/.test(m) ? 'bold' : 'clean';

export function theme(hue: number, fam: FamilyId, dark: boolean, chroma: number | null): Theme {
  const o = (l: number, c: number, hh = hue) => `oklch(${l}% ${c} ${hh})`;
  const lux = chroma != null ? Math.min(0.2, Math.max(0.03, chroma)) : hue === 75 ? 0.09 : 0.16;
  return dark
    ? { bg: o(15, 0.015), alt: o(19, 0.02), ink: o(96, 0.008), mute: o(76, 0.015), acc: o(74, lux), on: o(16, 0.02), deep: o(30, 0.08), line: o(30, 0.015), soft: o(24, 0.04) }
    : { bg: o(99.3, 0.003), alt: o(96.5, 0.012), ink: o(19, 0.025), mute: o(44, 0.02), acc: o(fam === 'editorial' ? 42 : 52, lux), on: '#fff', deep: o(fam === 'bold' ? 17 : 27, fam === 'bold' ? 0.03 : 0.08), line: o(90, 0.01), soft: o(93, 0.035) };
}

export const SAMPLE: Content = {
  name: 'Ledgerly', tag: 'Bookkeeping that closes itself',
  sub: 'Reconcile bank feeds, chase receipts and close the month in hours, not days. Built for small finance teams.',
  feats: [['Auto-reconcile', 'Matches most bank lines to invoices without a click.'], ['Receipt chase', 'Nudges the right person until the receipt lands.'], ['Close checklist', 'Every month-end task, owner and due date in one place.'], ['Audit trail', 'Every change logged and exportable for your accountant.'], ['Multi-currency', 'AED, INR, USD and 30 more with daily rates.'], ['Roles', 'Approvers, preparers and read-only reviewers.']],
  stats: [['3.2 days', 'saved per close'], ['94%', 'lines auto-matched'], ['1,200+', 'teams']],
  quotes: [['We closed March in a day and a half. That used to take a week.', 'Priya N.', 'Finance lead, Northwind'], ['The receipt chasing alone paid for it.', 'Omar K.', 'Controller, Dunes Retail'], ['Our auditor asked what changed.', 'Lena S.', 'CFO, Halcyon Labs']],
  plans: [['Starter', '$29', '2 users', ['Bank feeds', 'Receipt capture']], ['Team', '$79', '10 users', ['Everything in Starter', 'Close checklist', 'Roles']], ['Scale', '$199', 'Unlimited users', ['Everything in Team', 'Audit export', 'Priority support']]],
  faqs: [['Is my data safe?', 'Data is encrypted at rest and in transit, and you can export or delete it at any time.'], ['Can I switch from spreadsheets?', 'Import a CSV of your chart of accounts and open balances in a few minutes.'], ['Do you offer a trial?', 'Every plan has a 14-day free trial with no card required.'], ['Which banks are supported?', 'Most UAE and Indian banks, plus any bank that exports CSV.']],
  logos: ['Northwind', 'Dunes Retail', 'Halcyon', 'Meridian', 'Arcadia', 'Kestrel'], cta: 'Start free trial',
};

// The demo set each mock bar's width with a style attribute; classes keep the preview free of inline styles.
const BARS = [78, 62, 90, 55, 70];
const AMOUNTS = ['AED 4,210', 'INR 88,400', 'USD 1,950', 'AED 610', 'USD 12,300'];
export const mock = (n = 5, wide = false) => h('div', { class: wide ? 'mk w' : 'mk' }, h('div', { class: 'mh' }, h('i', null), h('i', null), h('i', null)),
  BARS.slice(0, n).map((x, i) => h('div', { class: 'ml' }, h('span', { class: 'w' + x }), h('em', null, AMOUNTS[i]))));
/** Width classes for the mock bars (the demo used style attributes). */
export const barCss = () => BARS.map(x => `.pg .ml .w${x}{width:${x}%}`).join('');
/** Columns for a grid of n items, so that every row is full: 3 or 2 where they divide n, five as two over three,
 * and one column otherwise (an odd count that 3 does not divide). */
export const cols = (n: number) => (n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : n === 5 ? 5 : 1);
/** The bento holds up to five items; with four, the last one takes the whole bottom row so no cell is left empty. */
export const bentoClass = (i: number, n: number) => `cd n${i}${i === 3 && n === 4 ? ' last' : ''}`;

type Variant = { f: string; d?: number; img?: number; dark?: number; acc?: number; h(c: Content): VNode };
type Kind = 'nav' | 'hero' | 'logos' | 'feat' | 'stats' | 'quote' | 'price' | 'faq' | 'cta' | 'foot';
const a = (cls: string | null, text: string) => h('a', cls ? { class: cls } : null, text);
const acts = (...x: VNode[]) => h('div', { class: 'acts' }, ...x);
const sec = (cls: string | null, ...x: (VNode | VNode[] | string)[]) => h('section', cls ? { class: cls } : null, ...x);
const cite = (b: string, rest: string) => h('cite', null, h('b', null, b), ' ' + rest);

/** Section library: kind → variants. f: families (c, e, b); d: density 1–3; dark/acc: a coloured band. */
export const L: Record<Kind, Record<string, Variant>> = {
  nav: {
    bar: { f: 'ceb', h: c => h('nav', { class: 'nv' }, h('b', { class: 'lg' }, c.name), h('span', { class: 'nl' }, a(null, 'Product'), a(null, 'Pricing'), a(null, 'Customers')), a('b1', c.cta)) },
    split: { f: 'e', h: c => h('nav', { class: 'nv' }, h('span', { class: 'nl' }, a(null, 'Product'), a(null, 'Customers')), h('b', { class: 'lg' }, c.name), h('span', { class: 'nl r' }, a(null, 'Log in'), a('b2', c.cta))) },
    pill: { f: 'b', h: c => h('nav', { class: 'nv pill' }, h('b', { class: 'lg' }, c.name), h('span', { class: 'nl' }, a(null, 'Product'), a(null, 'Pricing'), a(null, 'FAQ')), a('b1', c.cta)) },
  },
  hero: {
    split: { f: 'cb', d: 2, img: 1, h: c => sec('hero split', h('div', null, h('h1', null, c.tag), h('p', { class: 'lead' }, c.sub), acts(a('b1', c.cta), a('b2', 'See a demo'))), mock()) },
    center: { f: 'c', d: 1, img: 1, h: c => sec('hero ctr', h('h1', null, c.tag), h('p', { class: 'lead' }, c.sub), acts(a('b1', c.cta), a('b2', 'See a demo')), mock(5, true)) },
    type: { f: 'e', d: 1, img: 0, h: c => sec('hero type', h('h1', null, c.tag), h('div', { class: 'tcol' }, h('p', { class: 'lead' }, c.sub), acts(a('b1', c.cta), a('b2', 'Read how it works')))) },
    band: { f: 'b', d: 1, img: 0, dark: 1, h: c => sec('hero band dk', h('h1', null, c.tag), h('p', { class: 'lead' }, c.sub), acts(a('b1', c.cta), a('b2', 'See a demo'))) },
    bento: { f: 'b', d: 3, img: 1, h: c => sec('hero bh', h('div', { class: 'bm' }, h('h1', null, c.tag), h('p', { class: 'lead' }, c.sub), acts(a('b1', c.cta))), h('div', { class: 'bs a' }, h('b', null, c.stats[0]![0]), h('span', null, c.stats[0]![1])), h('div', { class: 'bs b' }, mock(3))) },
    framed: { f: 'e', d: 2, img: 1, h: c => sec('hero fr', h('div', { class: 'frl' }, h('h1', null, c.tag), h('p', { class: 'lead' }, c.sub), a('b1', c.cta)), h('div', { class: 'frr' }, mock(4), h('p', { class: 'cap' }, `${c.quotes[0]![0]} — ${c.quotes[0]![1]}`))) },
  },
  logos: {
    row: { f: 'ce', d: 1, h: c => sec('lgs', h('p', { class: 'k' }, 'Trusted by finance teams at'), h('div', null, c.logos.map(l => h('span', null, l)))) },
    marquee: { f: 'b', d: 1, h: c => sec('lgs mq', h('div', null, [...c.logos, ...c.logos].flatMap((l, i) => i ? [h('i', null, '✦'), h('span', null, l)] : [h('span', null, l)]))) },
  },
  feat: {
    grid: { f: 'cb', d: 3, h: c => sec(null, h('h2', null, `Everything ${c.name} does for you`), h('div', { class: `g c${cols(c.feats.length)}` }, c.feats.map(f => h('div', { class: 'cd' }, h('i', { class: 'ic' }), h('h3', null, f[0]), h('p', null, f[1]))))) },
    bento: { f: 'b', d: 3, h: c => sec(null, h('h2', null, 'Built for the whole month'), h('div', { class: 'bn' }, c.feats.slice(0, 5).map((f, i, all) => h('div', { class: bentoClass(i, all.length) }, h('h3', null, f[0]), h('p', null, f[1]), i === 0 ? mock(3) : null)))) },
    rows: { f: 'ce', d: 2, h: c => sec(null, h('h2', null, `How ${c.name} works`), c.feats.slice(0, 3).map((f, i) => h('div', { class: i % 2 ? 'zr rv' : 'zr' }, h('div', null, h('p', { class: 'num' }, `0${i + 1}`), h('h3', null, f[0]), h('p', null, f[1])), mock(3)))) },
    list: { f: 'e', d: 2, h: c => sec('two', h('h2', null, 'Made for small teams that want their evenings back'), h('dl', null, c.feats.map(f => h('div', null, h('dt', null, f[0]), h('dd', null, f[1]))))) },
    steps: { f: 'cb', d: 2, h: c => sec(null, h('h2', null, 'Up and running in an afternoon'), h('ol', { class: 'st' }, ['Connect your bank feeds', 'Import your chart of accounts', 'Invite your team and close'].map((s, i) => h('li', null, h('b', null, i + 1), h('h3', null, s), h('p', null, c.feats[i]![1]))))) },
  },
  stats: {
    row: { f: 'cb', d: 1, h: c => sec('sts', c.stats.map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))) },
    ruled: { f: 'e', d: 1, h: c => sec('sts rl', c.stats.map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))) },
  },
  quote: {
    big: { f: 'ceb', d: 1, h: c => sec('qb', h('blockquote', null, `“${c.quotes[0]![0]}”`), cite(c.quotes[0]![1], c.quotes[0]![2])) },
    grid: { f: 'cb', d: 2, h: c => sec(null, h('h2', null, `Teams on ${c.name}`), h('div', { class: 'g c3' }, c.quotes.map(q => h('figure', { class: 'cd' }, h('p', null, `“${q[0]}”`), cite(q[1], q[2]))))) },
    pull: { f: 'e', d: 1, h: c => sec('pq', h('blockquote', null, c.quotes[1]![0]), h('cite', null, `${c.quotes[1]![1]}, ${c.quotes[1]![2]}`)) },
  },
  price: {
    cards: { f: 'cb', d: 2, h: c => sec(null, h('h2', null, 'Simple pricing'), h('div', { class: 'g c3' }, c.plans.map((p, i) => h('div', { class: i === 1 ? 'cd hi' : 'cd' }, h('h3', null, p[0]), h('p', { class: 'pr' }, p[1], h('small', null, '/month')), h('p', null, p[2]), h('ul', null, p[3].map(x => h('li', null, x))), a(i === 1 ? 'b1' : 'b2', `Choose ${p[0]}`))))) },
    table: { f: 'e', d: 2, h: c => sec(null, h('h2', null, 'Plans'), h('div', { class: 'sc' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null), c.plans.map(p => h('th', null, p[0], h('br', null), h('span', { class: 'pr2' }, `${p[1]}/mo`))))),
      h('tbody', null, [...new Set(c.plans.flatMap(p => p[3]))].slice(0, 5).map((f, r) => h('tr', null, h('td', null, f), c.plans.map((_, i) => h('td', null, i >= Math.min(r, 2) ? '✓' : '–')))))))) },
  },
  faq: {
    acc: { f: 'ce', d: 2, h: c => sec('fq', h('h2', null, 'Questions'), h('div', null, c.faqs.map(q => h('details', null, h('summary', null, q[0]), h('p', null, q[1]))))) },
    grid: { f: 'b', d: 2, h: c => sec(null, h('h2', null, 'Questions, answered'), h('div', { class: `g c${c.faqs.length % 2 ? 1 : 2}` }, c.faqs.map(q => h('div', null, h('h3', null, q[0]), h('p', null, q[1]))))) },
  },
  cta: {
    band: { f: 'cb', d: 1, acc: 1, h: c => sec('cta', h('h2', null, 'Close next month in a day'), a('b1 inv', c.cta)) },
    quiet: { f: 'e', d: 1, h: c => sec('ctq', h('h2', null, 'Ready when your next close is.'), acts(a('b1', c.cta), a('b2', 'Talk to us'))) },
    dark: { f: 'b', d: 1, dark: 1, h: c => sec('cta dk', h('h2', null, 'Your evenings, back.'), a('b1', c.cta)) },
  },
  foot: {
    cols: { f: 'ceb', h: c => h('footer', null, h('div', null, h('b', { class: 'lg' }, c.name), h('p', null, `${c.sub.split('.')[0]}.`)), h('div', null, h('b', null, 'Product'), a(null, 'Features'), a(null, 'Pricing'), a(null, 'Security')), h('div', null, h('b', null, 'Company'), a(null, 'About'), a(null, 'Careers'), a(null, 'Contact')), h('small', null, `© 2026 ${c.name}. Sample page made with Localkit.`)) },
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

type Slot = 'logos' | 'stats' | 'feat' | 'feat2' | 'quote' | 'price' | 'faq';
/** Grammar: nav hero [logos] MIDDLE cta foot. Proof comes early or after the features, always before pricing. */
export function plans(goal: Goal): Slot[][] {
  const out: Slot[][] = [];
  for (const logos of [0, 1]) for (const stats of [0, 1]) for (const two of [0, 1]) for (const faq of [0, 1]) for (const qpos of [0, 1]) {
    const m: Slot[] = [];
    if (logos) m.push('logos');
    if (stats) m.push('stats');
    m.push('feat');
    if (two) m.push('feat2');
    if (qpos) m.push('quote'); else m.splice(logos ? 1 : 0, 0, 'quote');
    if (goal === 'sell') m.push('price');
    if (faq) m.push('faq');
    if (m.includes('price') && m.indexOf('quote') > m.indexOf('price')) continue;
    if (m.length < 4 || m.length > 7) continue;
    out.push(m);
  }
  return out;
}

export type Section = [Kind, string, Variant];
export type Candidate = { secs: Section[]; e: number; key: string[] };

/** All candidates that pass the hard rules, scored; then the six most distinct (MMR). Same brief and seed, same pages. */
export function build(fam: FamilyId, goal: Goal, seed: number): Candidate[] {
  const fl = fam[0]!, ok = (k: Kind) => Object.entries(L[k]).filter(([, v]) => v.f.includes(fl));
  let s = seed || 1;
  const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  let cands: Candidate[] = [];
  for (const plan of plans(goal)) for (const [hk, hv] of ok('hero')) for (let t = 0; t < 3; t++) {
    const pick = (k: Kind) => { const o = ok(k); return o[Math.floor(r() * o.length)]!; };
    const feats = ok('feat');
    const f1 = feats[Math.floor(r() * feats.length)]!;
    let f2 = feats[Math.floor(r() * feats.length)]!;
    if (f2[0] === f1[0]) f2 = feats[(feats.indexOf(f1) + 1) % feats.length]!;
    const secs: Section[] = [['nav', ...pick('nav')], ['hero', hk, hv]];
    for (const k of plan) {
      if (k === 'feat') secs.push(['feat', ...f1]);
      else if (k === 'feat2') secs.push(['feat', ...f2]);
      else secs.push([k, ...pick(k)]);
    }
    secs.push(['cta', ...pick('cta')], ['foot', ...pick('foot')]);
    // Hard rules: no two coloured bands in a row; two feature sections must differ.
    let bad = false;
    for (let i = 1; i < secs.length; i++) { const p = secs[i - 1]![2], q = secs[i]![2]; if ((p.dark || p.acc) && (q.dark || q.acc)) bad = true; }
    if (secs.filter(x => x[0] === 'feat').length === 2 && f1[0] === f2[0]) bad = true;
    if (bad) continue;
    // Rule score: rhythm of density, proof, length, image hero, variety.
    const d = secs.slice(1, -1).map(x => x[2].d || 1);
    let rh = 0;
    for (let i = 1; i < d.length; i++) rh += Math.abs(d[i]! - d[i - 1]!);
    const kinds = new Set(secs.map(x => x[1])).size, len = plan.length;
    const e = rh + (plan.includes('quote') ? 2 : 0) + (plan.includes('logos') ? 0.8 : 0) + (hv.img ? 0.6 : 0) + kinds * 0.25 - Math.abs(len - 5) * 1.2 + (plan.includes('faq') ? 0.5 : 0);
    cands.push({ secs, e, key: secs.map(x => x[0] + ':' + x[1]) });
  }
  cands.sort((x, y) => y.e - x.e);
  // The same sections can be drawn twice; keep one of each, or a set can show the same page twice (the demo did).
  const seen = new Set<string>();
  cands = cands.filter(x => { const k = x.key.join(); if (seen.has(k)) return false; seen.add(k); return true; });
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
${barCss()}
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

export type Page = { css: string; tree: VNode; t: Theme; F: Family; sc: number; fam: FamilyId; dark: boolean };
export function page(c: Content, cand: Candidate, fam: FamilyId, hue: number, dark: boolean, chroma: number | null): Page {
  const F = FAM[fam], t = theme(hue, fam, dark, chroma), sc = fam === 'editorial' ? 1.333 : 1.25;
  return { css: css(t, F, sc) + fillCss(), tree: h('div', { class: 'pg' }, cand.secs.map(x => x[2].h(c))), t, F, sc, fam, dark };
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
  const r: string[][] = [['section', 'field', 'text'], ['brand', 'name', c.name], ['hero', 'headline', c.tag], ['hero', 'description', c.sub], ['cta', 'button', c.cta]];
  c.feats.forEach((x, i) => r.push([`feature ${i + 1}`, 'title', x[0]], [`feature ${i + 1}`, 'description', x[1]]));
  c.stats.forEach((x, i) => r.push([`stat ${i + 1}`, 'value', x[0]], [`stat ${i + 1}`, 'label', x[1]]));
  c.quotes.forEach((x, i) => r.push([`quote ${i + 1}`, 'text', x[0]], [`quote ${i + 1}`, 'name', x[1]], [`quote ${i + 1}`, 'role', x[2]]));
  c.plans.forEach((x, i) => r.push([`plan ${i + 1}`, 'name', x[0]], [`plan ${i + 1}`, 'price', x[1]], [`plan ${i + 1}`, 'users', x[2]], [`plan ${i + 1}`, 'includes', x[3].join('; ')]));
  c.faqs.forEach((x, i) => r.push([`faq ${i + 1}`, 'question', x[0]], [`faq ${i + 1}`, 'answer', x[1]]));
  c.logos.forEach((x, i) => r.push([`logo ${i + 1}`, 'name', x]));
  return r.map(x => x.map(csvCell).join(',')).join('\n') + '\n';
}

export type CsvContent = Partial<Pick<Content, 'name' | 'tag' | 'sub' | 'cta'>> & Pick<Content, 'feats' | 'stats' | 'quotes' | 'plans' | 'faqs' | 'logos'>;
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
    else if (s === 'cta' && f === 'button') o.cta = t;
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

// ---- The brief: form fields plus imported content, with the sample filling any gap ----

export type Brief = { name: string; tag: string; sub: string; features: string; extra?: Partial<Content> };
export const MAX_FIELD = 300;
const clip = (s: string, n = MAX_FIELD) => s.trim().slice(0, n);
export function features(text: string): [string, string][] {
  return text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 6)
    .map(l => { const i = l.indexOf(':'); return (i > 0 ? [clip(l.slice(0, i), 80), clip(l.slice(i + 1))] : [clip(l, 80), '']) as [string, string]; });
}
/** The features box as a CSV import fills it: one "Title: description" line per feature. */
export const featuresText = (f: [string, string][]) => f.slice(0, 6).map(x => x.join(': ')).join('\n').slice(0, 4000);
export function content(b: Brief): Content {
  const lines = features(b.features), x = b.extra ?? {};
  // Imported features stay as the CSV had them while the box still holds what the import wrote: a title with a colon
  // in it ("Step 1: Book", a URL) would otherwise be split into a shorter title and a longer description.
  const imported = x.feats && x.feats.length >= 3 && b.features === featuresText(x.feats)
    ? x.feats.slice(0, 6).map(([t, d]) => [clip(t, 80), clip(d)] as [string, string]) : null;
  const c: Content = {
    ...SAMPLE,
    ...(x.stats && x.stats.length >= 3 ? { stats: x.stats.slice(0, 3) } : {}),
    ...(x.quotes && x.quotes.length >= 3 ? { quotes: x.quotes.slice(0, 3) } : {}),
    ...(x.plans && x.plans.length >= 3 ? { plans: x.plans.slice(0, 3) } : {}),
    ...(x.faqs && x.faqs.length ? { faqs: x.faqs.slice(0, 12) } : {}),
    ...(x.logos && x.logos.length ? { logos: x.logos.slice(0, 12) } : {}),
    ...(x.cta ? { cta: clip(x.cta, 40) } : {}),
    name: clip(b.name, 60) || SAMPLE.name, tag: clip(b.tag, 140) || SAMPLE.tag, sub: clip(b.sub) || SAMPLE.sub,
    feats: imported ?? (lines.length >= 3 ? lines : SAMPLE.feats),
  };
  return c;
}

export const fileBase = (name: string) => (name.trim() || 'landing').toLowerCase().replace(/[^a-z0-9]+/g, '-');
export { toHtml };
