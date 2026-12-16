// Landing page generator, ported from the demo (UG). No AI model: a brief is matched to a mood by word lists,
// candidate pages are assembled from a hand-made section library by a grammar, filtered by hard rules,
// ranked by a rule score, and the six most distinct are kept (MMR). Candidates are compared only with each other
// (patent watch, HANDOFF §21): no import of an existing page, and no trained quality model.
import type { Fingerprint } from './look';
import { motionCss, type MotionKey } from './motion';
import { csvCell, FORMULA_START } from '@/lib/csv';
import { andList, parseEmail, parseHours, parseItems, parseLangs, parsePhone, parseSocial, type Tone } from './brief';
import { keepsOrder, RECIPES, type Part, type Recipe } from './recipes';
import { COPY, type TypeId } from './types';
import { ICON_NODES, LUCIDE_NOTICE, LUCIDE_VERSION } from './icon-data';
import { pickIcons } from './icons';
import { h, toHtml, escAttr, escText, type VNode } from './vdom';

/** The user's own picture, as a data: URL with its pixel size. It stays on the device. */
export type Img = { src: string; w: number; h: number; alt: string };
/** What a page is made from. cta and cta2 are the buttons (by goal, the brief's button text first); button is the
 * brief's own button text, if any. Every list holds only what the brief or the imported CSV gave. */
export type Content = {
  name: string; tag: string; sub: string; goal: Goal; button: string; cta: string; cta2: string;
  feats: [string, string][]; stats: [string, string][]; quotes: [string, string, string][];
  plans: [string, string, string, string[]][]; faqs: [string, string][]; logos: string[]; img: Img | null;
  /** The fuller brief (Sebin, 2026-12-13, group 2). Every field may be empty; an empty one adds nothing to the page. */
  type: TypeId | null; area: string; hours: [string, string][]; phone: { show: string; tel: string } | null; email: string | null;
  address: string; items: Item[]; audience: string; tone: Tone; logo: Img | null; gallery: Img[];
  social: [string, string][]; langs: string[];
  /** What the brief gave that was left out, and why ("phone: not a phone number"). */
  left: string[];
  /** One icon per feature (icons.ts), or none at all when any feature has no fitting icon. */
  icons?: string[] | null;
};
/** A product or service (Sebin, 2026-12-15, group 11 part 6D). The landing page uses name, price and note; the
 * Website maker also shows the picture, groups by tag and links each item to an order route. */
export type Item = { name: string; price: string; note: string; img?: Img | null; tag?: string; order?: string };
export const item = (name: string, price = '', note = ''): Item => ({ name, price, note });
export type FamilyId = 'clean' | 'editorial' | 'bold';
export type Goal = 'sell' | 'lead' | 'visit' | 'book';
export type Family = { n: string; hd: string; bd: string; r: number; hw: number; ls: string; ui?: string };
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
/** Style from the brief: the tone, when given, decides (playful and bold → Bold; elegant and calm → Editorial;
 * friendly and professional → Clean); otherwise the mood words. */
export const famFor = (m: string, txt: string, tone: Tone = 'auto'): FamilyId =>
  tone === 'playful' || tone === 'bold' ? 'bold' : tone === 'elegant' || tone === 'calm' ? 'editorial' : tone !== 'auto' ? 'clean'
    : /luxe|solid/.test(m) || STUDIO.test(txt) ? 'editorial' : /energy|playful|tech/.test(m) ? 'bold' : 'clean';

export function theme(hue: number, fam: FamilyId, dark: boolean, chroma: number | null): Theme {
  const o = (l: number, c: number, hh = hue) => `oklch(${l}% ${c} ${hh})`;
  const lux = chroma != null ? Math.min(0.2, Math.max(0.03, chroma)) : hue === 75 ? 0.09 : 0.16;
  return dark
    ? { bg: o(15, 0.015), alt: o(19, 0.02), ink: o(96, 0.008), mute: o(76, 0.015), acc: o(74, lux), on: o(16, 0.02), deep: o(30, 0.08), line: o(30, 0.015), soft: o(24, 0.04) }
    : { bg: o(99.3, 0.003), alt: o(96.5, 0.012), ink: o(19, 0.025), mute: o(44, 0.02), acc: o(fam === 'editorial' ? 42 : 52, lux), on: '#fff', deep: o(fam === 'bold' ? 17 : 27, fam === 'bold' ? 0.03 : 0.08), line: o(90, 0.01), soft: o(93, 0.035) };
}

/** Button text by goal: the brief's own button text replaces the first. */
export const BUTTONS: Record<Goal, [string, string]> = { sell: ['Start free', 'Sign up'], lead: ['Contact us', 'Book a call'], visit: ['Find us', 'Call us'], book: ['Book now', 'Call us'] };
export const GOALS: Goal[] = ['sell', 'lead', 'visit', 'book'];

/** Columns for a grid of n items, so that every row is full: 3 or 2 where they divide n, five as two over three,
 * and one column otherwise (an odd count that 3 does not divide). */
export const cols = (n: number) => (n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : n === 5 ? 5 : 1);
/** The bento holds three to five items; with four, the last one takes the whole bottom row so no cell is left empty. */
export const bentoClass = (i: number, n: number) => `cd n${i}${i === 3 && n === 4 ? ' last' : ''}`;
/** Words on a feature card, its title and its line together. */
export const cardWords = (f: readonly [string, string]) => `${f[0]} ${f[1]}`.split(/\s+/).filter(Boolean).length;
/** The bento's large card needs enough text to fill it (Sebin, group 11): under BENTO_BIG words it would be one line in
 * a large box. So the first card with enough words moves into the large slot (the others keep their order), and when no
 * card has enough, the large slot becomes an ordinary tile. Returns the cards in order and whether the first is large. */
export const BENTO_BIG = 15;
export const bentoCards = <T extends readonly [string, string]>(feats: readonly T[]): [T[], boolean] => {
  const j = feats.findIndex(f => cardWords(f) >= BENTO_BIG);
  if (j < 0) return [[...feats], false];
  return [[feats[j]!, ...feats.filter((_, i) => i !== j)], true];
};

/** The picture in a hero: the user's own image when given, otherwise a plain box of the intended size that says so. */
export const SLOT: Record<string, [number, number, string]> = { split: [1200, 900, 'r43'], center: [1600, 900, 'r169'], bento: [800, 600, 'r43'], framed: [1000, 800, 'r54'] };
export const imageSlot = (c: Content, at: keyof typeof SLOT) => {
  const [w, hh, r] = SLOT[at]!;
  return c.img
    ? h('img', { class: 'im', src: c.img.src, alt: c.img.alt || c.name, width: c.img.w, height: c.img.h })
    : h('div', { class: `slot ${r}` }, h('b', null, 'Add your image'), h('span', null, `${w} × ${hh} px`));
};

/** What a section knows of the page: its kinds in order, and where the two buttons lead. */
export type Ctx = { kinds: Kind[]; h1: string | null; h2: string | null; /** The generator's nav button (never truncated). */ nb?: boolean;
  /** Website maker (group 11): links to the site's pages, in nav order, and the page shown; without it, links go to
   * the page's own sections as before. */ nav?: [string, string][]; here?: string; /** The privacy notice, linked from the footer. */ legal?: [string, string];
  /** Website maker preview (part 6E): mark the hero picture and gallery photos as drop targets (data-slot). Exports
   * strip them (pack.ts stripSlots). */ slots?: boolean };
export type Variant = { f: string; d?: number; img?: number; dark?: number; acc?: number; need?(c: Content): boolean; h(c: Content, x: Ctx): VNode };
export type Kind = 'nav' | 'hero' | 'logos' | 'about' | 'feat' | 'items' | 'gallery' | 'stats' | 'quote' | 'price' | 'faq' | 'visit' | 'cta' | 'foot';
export const a = (cls: string | null, text: string, href?: string | null) => h('a', { class: cls, href: href ?? null }, text);
/** The first button leads where the goal says (x.h1); the second to its own target (x.h2). */
export const B1 = (c: Content, x: Ctx, cls = 'b1') => a(cls, c.cta, x.h1);
export const acts = (...x: (VNode | null)[]) => h('div', { class: 'acts' }, ...x);
/** The nav's button (Sebin, 12-14): never truncated; the name wraps instead, and in a page narrower than 360 px it
 * becomes an icon button, its name kept as the label. */
export const NB = (c: Content, x: Ctx, cls = 'b1') => h('a', { class: cls + ' nb', href: x.h1 ?? null, 'aria-label': c.cta }, h('span', { class: 'bt' }, c.cta),
  h('svg', { class: 'bi', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, h('path', { d: 'M5 11L15.6 11L11.3 6.7L12.7 5.3L19.4 12L12.7 18.7L11.3 17.3L15.6 13L5 13Z' })));
export const sec = (cls: string | null, ...x: (VNode | VNode[] | string | null)[]) => h('section', cls ? { class: cls } : null, ...x);
export const cite = (b: string, rest: string) => h('cite', null, h('b', null, b), rest ? ' ' + rest : '');
export const p = (cls: string | null, text: string) => (text ? h('p', cls ? { class: cls } : null, text) : null);
export const b2 = (c: Content, x: Ctx) => (c.cta2 ? a('b2', c.cta2, x.h2) : null);
/** Links to the sections the page has, in page order (nav and footer). */
const LINK: Partial<Record<Kind, string>> = { feat: 'What you get', items: 'Services', gallery: 'Photos', quote: 'Reviews', price: 'Pricing', faq: 'Questions', visit: 'Visit' };
/** Features that read as steps: two or more, each titled with a number or a step word ("1. Book", "Step 2", "Then"). */
export const stepsLike = (f: [string, string][]) => f.length >= 2 && f.every(([t]) => /^(?:\d+[.):]?\s|step\b|first\b|then\b|next\b|finally\b)/i.test(t.trim()));
/** "How it works" only for real steps (Sebin, 12-14): the type must allow steps and the brief's features must read as them. */
export const featSteps = (c: Pick<Content, 'type' | 'feats'>) => (!c.type || RECIPES[c.type].feats.includes('steps')) && stepsLike(c.feats);
/** The features' heading and nav name: the section's own name, never "Features". */
/** A feature's icon in its tile, or nothing: no empty tile (Sebin, 12-14, group 10). */
const icon = (c: Content, i: number) => {
  const name = c.icons?.[i], nodes = name ? ICON_NODES[name] : null;
  return nodes ? h('span', { class: 'ic', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 24 24', focusable: 'false', 'aria-hidden': 'true' }, nodes.map(([t, a]) => h(t, a)))) : null;
};
const featHead = (c: Content) => (featSteps(c) ? 'How it works' : COPY.featHead(c.type));
const featNav = (c: Content) => (featSteps(c) ? 'How it works' : c.type ? RECIPES[c.type].copy.featNav : COPY.featHead(null));
/** Section ids, for the nav, the footer and the buttons. */
export const SEC_ID: Partial<Record<Kind, string>> = { about: 'about', feat: 'features', items: 'services', gallery: 'photos', quote: 'reviews', price: 'pricing', faq: 'questions', visit: 'visit' };
const linkName = (k: Kind, c: Content) => (k === 'items' ? COPY.itemsNav(c.type) : k === 'visit' ? COPY.visitNav(c.type) : k === 'feat' ? featNav(c) : LINK[k]!);
const links = (x: Ctx, c: Content) => (x.nav ? x.nav.map(([l, u]) => h('a', { href: u, 'aria-current': u === x.here ? 'page' : null }, l))
  : [...new Set(x.kinds.filter(k => LINK[k]))].map(k => a(null, linkName(k, c), '#' + SEC_ID[k])));
const navLinks = (c: Content, x: Ctx, n: number, cls = 'nl') => {
  const l = links(x, c).slice(0, x.nav ? 6 : n);
  if (!l.length) return null;
  // A site's pages stay reachable on a phone, where the bar hides its links: a menu that opens without script.
  return x.nav ? [h('span', { class: cls }, l), h('details', { class: 'mnav' }, h('summary', null, 'Pages'), h('div', null, links(x, c)))] : h('span', { class: cls }, l);
};
/** The name, with the logo before it when the brief has one. */
const brand = (c: Content, x?: Ctx) => h(x?.nav ? 'a' : 'b', { class: 'lg', href: x?.nav ? 'index.html' : null }, c.logo ? h('img', { class: 'lgi', src: c.logo.src, alt: '', width: c.logo.w, height: c.logo.h }) : null, c.name);
export const hasHero = (c: Content) => [c.area ? h('p', { class: 'k' }, c.area) : null, h('h1', null, c.tag), p('lead', c.sub)];
export const hoursT = (c: Content) => (c.hours.length ? h('div', null, h('h3', null, 'Opening hours'), h('table', { class: 'hrs' }, h('tbody', null, c.hours.map(([d, t]) => h('tr', null, h('td', { colspan: t ? null : 2 }, d), t ? h('td', null, t) : null))))) : null);
export const findT = (c: Content) => (c.area || c.address ? h('div', null, h('h3', null, 'Find us'), p(null, c.address || c.area)) : null);
export const contactT = (c: Content) => (c.phone || c.email || c.langs.length ? h('div', null, h('h3', null, 'Contact'),
  c.phone ? h('p', null, a('tl', c.phone.show, 'tel:' + c.phone.tel)) : null, c.email ? h('p', null, a('tl', c.email, 'mailto:' + c.email)) : null,
  c.langs.length ? p('sm', `We speak ${andList(c.langs)}.`) : null) : null);
export const visitBlocks = (c: Content) => [hoursT(c), findT(c), contactT(c)].filter(Boolean);
const photo = (c: Content, im: Img, i: number, x?: Ctx) => h('img', { class: 'ph', src: im.src, alt: im.alt || `${c.name}, photo ${i + 1}`, width: im.w, height: im.h, ...(x?.slots ? { 'data-slot': `gallery-${i}` } : {}) });
const itemList = (c: Content, cls: string) => h('ul', { class: cls }, c.items.map(({ name: n, price: pr, note: no }) => h('li', null, h('span', { class: 'mnn' }, n, no ? h('small', null, no) : null), h('i', { class: 'ld' }), pr ? h('b', null, pr) : null)));

/** Section library: kind → variants. f: families (c, e, b); d: density 1–3; dark/acc: a coloured band; need: the
 * content the variant cannot do without. Headings are the brief's own words or neutral ones (Sebin, 2026-12-13). */
export const L: Record<Kind, Record<string, Variant>> = {
  nav: {
    bar: { f: 'ceb', h: (c, x) => h('nav', { class: 'nv' }, brand(c, x), navLinks(c, x, 3), (x.nb ? NB(c, x) : B1(c, x))) },
    split: { f: 'e', h: (c, x) => h('nav', { class: 'nv' }, navLinks(c, x, 2) ?? h('span', { class: 'nl' }), brand(c, x), h('span', { class: 'nl r' }, c.cta2 ? a('lk', c.cta2, x.h2) : null, (x.nb ? NB(c, x, 'b2') : B1(c, x, 'b2')))) },
    pill: { f: 'b', h: (c, x) => h('nav', { class: 'nv pill' }, brand(c, x), navLinks(c, x, 3), (x.nb ? NB(c, x) : B1(c, x))) },
  },
  hero: {
    split: { f: 'cb', d: 2, img: 1, h: (c, x) => sec('hero split', h('div', null, ...hasHero(c), acts(B1(c, x), b2(c, x))), imageSlot(c, 'split')) },
    center: { f: 'c', d: 1, img: 1, h: (c, x) => sec('hero ctr', ...hasHero(c), acts(B1(c, x), b2(c, x)), imageSlot(c, 'center')) },
    type: { f: 'e', d: 1, img: 0, h: (c, x) => sec('hero type', c.area ? h('p', { class: 'k' }, c.area) : null, h('h1', null, c.tag), h('div', { class: 'tcol' }, p('lead', c.sub) ?? h('span', null), acts(B1(c, x), b2(c, x)))) },
    band: { f: 'b', d: 1, img: 0, dark: 1, h: (c, x) => sec('hero band dk', ...hasHero(c), acts(B1(c, x), b2(c, x))) },
    bento: { f: 'b', d: 3, img: 1, h: (c, x) => sec('hero bh', h('div', { class: 'bm' }, ...hasHero(c), acts(B1(c, x))),
      c.stats[0] ? h('div', { class: 'bs a' }, h('b', null, c.stats[0][0]), h('span', null, c.stats[0][1])) : null,
      h('div', { class: c.stats[0] ? 'bs b' : 'bs b tall' }, imageSlot(c, 'bento'))) },
    framed: { f: 'e', d: 2, img: 1, h: (c, x) => sec('hero fr', h('div', { class: 'frl' }, ...hasHero(c), B1(c, x)),
      h('div', { class: 'frr' }, imageSlot(c, 'framed'), c.quotes[0] ? h('p', { class: 'cap' }, `${c.quotes[0][0]} — ${c.quotes[0][1]}`) : null)) },
  },
  logos: {
    row: { f: 'ce', d: 1, h: (c, x) => sec('lgs', h('p', { class: 'k' }, 'Trusted by'), h('div', null, c.logos.map(l => h('span', null, l)))) },
    marquee: { f: 'b', d: 1, h: (c, x) => sec('lgs mq', h('div', null, [...c.logos, ...c.logos].flatMap((l, i) => i ? [h('i', null, '✦'), h('span', null, l)] : [h('span', null, l)]))) },
  },
  feat: {
    grid: { f: 'cb', d: 3, h: (c, x) => sec(null, h('h2', null, featHead(c)), h('div', { class: `g c${cols(c.feats.length)}` }, c.feats.map((f, i) => h('div', { class: 'cd' }, icon(c, i), h('h3', null, f[0]), p(null, f[1]))))) },
    bento: { f: 'b', d: 3, need: c => c.feats.length >= 3 && c.feats.length <= 5, h: (c, x) => sec(null, h('h2', null, featHead(c)), h('div', { class: 'bn' }, ((([cards, big]) => cards.map((f, i, all) => h('div', { class: bentoClass(i, all.length) + (i === 0 && !big ? ' tile' : '') }, h('h3', null, f[0]), p(null, f[1]))))(bentoCards(c.feats))))) },
    // Numbered only when the features are steps; otherwise the same rows, marked, under the type's own heading.
    rows: { f: 'ceb', d: 2, need: c => c.feats.length >= 2, h: (c, x) => sec(null, h('h2', null, featHead(c)), c.feats.map((f, i) => h('div', { class: 'zr tx' }, h('div', null, featSteps(c) ? h('p', { class: 'num' }, String(i + 1).padStart(2, '0')) : icon(c, i), h('h3', null, f[0])), p(null, f[1])))) },
    list: { f: 'ce', d: 2, h: (c, x) => sec('two', h('h2', null, featHead(c)), h('dl', null, c.feats.map(f => h('div', null, h('dt', null, f[0]), f[1] ? h('dd', null, f[1]) : null)))) },
    steps: { f: 'cb', d: 2, need: c => featSteps(c) && c.feats.length % 3 === 0, h: (c, x) => sec(null, h('h2', null, 'How it works'), h('ol', { class: 'st' }, c.feats.map((f, i) => h('li', null, h('b', null, i + 1), h('h3', null, f[0]), p(null, f[1]))))) },
  },
  about: {
    line: { f: 'ceb', d: 1, h: (c, x) => sec('ab', h('h2', null, COPY.aboutHead(c.type)), h('p', { class: 'abt' }, c.audience)) },
    split: { f: 'ce', d: 1, h: (c, x) => sec('ab two', h('h2', null, COPY.aboutHead(c.type)), p('abt', c.audience)) },
  },
  items: {
    menu: { f: 'ce', d: 2, h: (c, x) => sec('mn', h('h2', null, COPY.itemsHead(c.type)), itemList(c, 'mnl')) },
    cols: { f: 'eb', d: 2, need: c => c.items.length >= 4, h: (c, x) => sec('mn', h('h2', null, COPY.itemsHead(c.type)), itemList(c, 'mnl c2l')) },
    cards: { f: 'cb', d: 3, need: c => c.items.length >= 2 && c.items.length <= 9, h: (c, x) => sec(null, h('h2', null, COPY.itemsHead(c.type)),
      h('div', { class: `g c${cols(c.items.length)}` }, c.items.map(({ name: n, price: pr, note: no }) => h('div', { class: 'cd' }, h('h3', null, n), pr ? h('p', { class: 'pr' }, pr) : null, p(null, no))))) },
  },
  gallery: {
    grid: { f: 'ceb', d: 2, h: (c, x) => sec(`gl k${Math.min(c.gallery.length, 4)}`, c.gallery.map((im, i) => photo(c, im, i + 1, x))) },
    strip: { f: 'eb', d: 1, need: c => c.gallery.length >= 2, h: (c, x) => sec('gl strip', c.gallery.map((im, i) => photo(c, im, i + 1, x))) },
  },
  visit: {
    cols: { f: 'ce', d: 2, h: (c, x) => sec('vs', h('h2', null, COPY.visitHead(c.type, c.area)), h('div', { class: 'vg' }, visitBlocks(c))) },
    band: { f: 'b', d: 2, dark: 1, h: (c, x) => sec('vs dk', h('h2', null, COPY.visitHead(c.type, c.area)), h('div', { class: 'vg' }, visitBlocks(c))) },
    split: { f: 'ceb', d: 1, need: c => visitBlocks(c).length >= 2, h: (c, x) => sec('vs two', h('div', null, h('h2', null, COPY.visitHead(c.type, c.area)), findT(c), contactT(c)), hoursT(c) ?? h('span', null)) },
  },
  stats: {
    row: { f: 'cb', d: 1, h: (c, x) => sec(`sts k${c.stats.length}`, c.stats.map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))) },
    ruled: { f: 'e', d: 1, h: (c, x) => sec(`sts rl k${c.stats.length}`, c.stats.map(s => h('div', null, h('b', null, s[0]), h('span', null, s[1])))) },
  },
  quote: {
    big: { f: 'ceb', d: 1, h: (c, x) => sec('qb', h('blockquote', null, `“${c.quotes[0]![0]}”`), cite(c.quotes[0]![1], c.quotes[0]![2])) },
    grid: { f: 'cb', d: 2, need: c => c.quotes.length >= 2, h: (c, x) => sec(null, h('h2', null, COPY.quoteHead(c.type)), h('div', { class: `g c${cols(c.quotes.length)}` }, c.quotes.map(q => h('figure', { class: 'cd' }, h('p', null, `“${q[0]}”`), cite(q[1], q[2]))))) },
    pull: { f: 'e', d: 1, h: (c, x) => sec('pq', h('blockquote', null, c.quotes[0]![0]), h('cite', null, [c.quotes[0]![1], c.quotes[0]![2]].filter(Boolean).join(', '))) },
  },
  price: {
    cards: { f: 'ceb', d: 2, h: (c, x) => sec(null, h('h2', null, 'Pricing'), h('div', { class: `g c${cols(c.plans.length)}` }, c.plans.map((pl, i) => h('div', { class: i === 1 ? 'cd hi' : 'cd' }, h('h3', null, pl[0]), h('p', { class: 'pr' }, pl[1]), p(null, pl[2]), pl[3].length ? h('ul', null, pl[3].map(x => h('li', null, x))) : null, B1(c, x, i === 1 ? 'b1' : 'b2'))))) },
    // A tick only where the plan lists that item.
    table: { f: 'e', d: 2, need: c => c.plans.some(pl => pl[3].length), h: (c, x) => sec(null, h('h2', null, 'Pricing'), h('div', { class: 'sc' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null), c.plans.map(pl => h('th', null, pl[0], h('br', null), h('span', { class: 'pr2' }, pl[1]))))),
      h('tbody', null, [...new Set(c.plans.flatMap(pl => pl[3]))].map(f => h('tr', null, h('td', null, f), c.plans.map(pl => h('td', null, pl[3].includes(f) ? '✓' : '–')))))))) },
  },
  faq: {
    acc: { f: 'ce', d: 2, h: (c, x) => sec('fq', h('h2', null, 'Questions'), h('div', null, c.faqs.map(q => h('details', null, h('summary', null, q[0]), p(null, q[1]))))) },
    grid: { f: 'b', d: 2, h: (c, x) => sec(null, h('h2', null, 'Questions'), h('div', { class: `g c${c.faqs.length % 2 ? 1 : 2}` }, c.faqs.map(q => h('div', null, h('h3', null, q[0]), p(null, q[1]))))) },
  },
  cta: {
    band: { f: 'ceb', d: 1, acc: 1, h: (c, x) => sec('cta', h('h2', null, COPY.ctaHead(c.type, c.name, true)), B1(c, x, 'b1 inv')) },
    quiet: { f: 'ce', d: 1, h: (c, x) => sec('ctq', h('h2', null, COPY.ctaHead(c.type, c.name)), acts(B1(c, x), b2(c, x))) },
    dark: { f: 'b', d: 1, dark: 1, h: (c, x) => sec('cta dk', h('h2', null, COPY.ctaHead(c.type, c.name)), B1(c, x)) },
  },
  foot: {
    cols: { f: 'ceb', h: (c, x) => h('footer', null, h('div', null, brand(c), p(null, c.sub ? `${c.sub.split('.')[0]}.` : '')),
      links(x, c).length ? h('div', null, h('b', null, x.nav ? 'Pages' : 'On this page'), links(x, c)) : null,
      h('div', null, h('b', null, 'Next step'), a(null, c.cta, x.h1), c.cta2 ? a(null, c.cta2, x.h2) : null),
      c.social.length ? h('div', null, h('b', null, 'Follow'), c.social.map(([l, u]) => a(null, l, u))) : null,
      h('small', null, `© ${c.name}`), x.legal ? h('small', null, a(null, x.legal[0], x.legal[1])) : null) },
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

export type Slot = 'logos' | 'about' | 'stats' | 'feat' | 'items' | 'gallery' | 'quote' | 'price' | 'faq' | 'visit';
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
  if (c.audience) s.add('about');
  if (c.items.length) s.add('items');
  if (c.gallery.length) s.add('gallery');
  if (c.hours.length || c.address || c.area || c.phone || c.email) s.add('visit');
  return s;
}
/** Grammar: nav hero [logos] MIDDLE cta foot (the fuller brief adds who it's for, services, photos and the visit
 * section: who it's for early or after the features, photos after the services or near the end, visit last), with only the sections the content fills. Proof comes early or after the
 * features, and before pricing whenever the page has both; features, quotes and pricing always show when there is content for them. */
export function plans(av: Set<Slot>, rec?: Recipe): Slot[][] {
  const out: Slot[][] = [], seen = new Set<string>();
  // A recipe's required sections are always placed when the brief fills them.
  const opt = (k: Slot) => (av.has(k) ? (rec?.required.includes(k as Part) ? [1] : [0, 1]) : [0]);
  const pos = (k: Slot) => (av.has(k) ? [0, 1] : [-1]);
  // With a recipe, services can come before the features and photos before them too, so its order rules can apply.
  const ipos = av.has('items') ? (rec ? [0, 1] : [1]) : [-1];
  const gpos2 = (k: Slot) => (av.has(k) ? (rec ? [2, 0, 1] : [0, 1]) : [-1]);
  for (const logos of opt('logos')) for (const stats of opt('stats')) for (const faq of opt('faq')) for (const qpos of pos('quote'))
  for (const apos of pos('about')) for (const gpos of gpos2('gallery')) for (const ip of ipos) {
    const m: Slot[] = [];
    if (logos) m.push('logos');
    if (qpos === 0) m.push('quote');
    if (apos === 0) m.push('about');
    if (stats) m.push('stats');
    if (ip === 0) m.push('items');
    if (gpos === 2) m.push('gallery');
    if (av.has('feat')) m.push('feat');
    if (apos === 1) m.push('about');
    if (ip === 1) m.push('items');
    if (gpos === 0) m.push('gallery');
    if (qpos === 1) m.push('quote');
    if (av.has('price')) m.push('price');
    if (faq) m.push('faq');
    if (gpos === 1) m.push('gallery');
    if (av.has('visit')) m.push('visit');
    if (m.includes('price') && m.indexOf('quote') > m.indexOf('price')) continue;
    if (rec && !keepsOrder(rec, m)) continue;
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
  const av = available(c), rec = c.type ? RECIPES[c.type] : undefined;
  let ps = plans(av, rec);
  if (!ps.length) ps = plans(av); // a recipe's order rules never leave a brief with no page
  for (const plan of ps) {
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
const PART_NAME: Record<Part, string> = { feat: 'features', quote: 'customer quotes', stats: 'stats', faq: 'questions', logos: 'customer logos',
  price: 'plans', items: 'services with prices', gallery: 'photos', about: 'an audience', visit: 'opening hours, an address or a phone number' };
export function missing(c: Content): string[] {
  const av = available(c), m: string[] = [];
  // The recipe's own sections first: what a page for this business needs most.
  if (c.type) for (const k of RECIPES[c.type].required) if (!av.has(k) && (k !== 'price' || c.goal === 'sell')) m.push(PART_NAME[k]);
  if (!av.has('feat')) m.push('features');
  if (!av.has('quote')) m.push('customer quotes');
  if (!av.has('stats')) m.push('stats');
  if (!av.has('faq')) m.push('questions');
  if (!av.has('logos')) m.push('customer logos');
  if (c.goal === 'sell' && !c.plans.length) m.push('plans');
  if (!av.has('items')) m.push('services with prices');
  if (!av.has('gallery')) m.push('photos');
  if (!av.has('about')) m.push('an audience');
  return [...new Set(m)];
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
  + '.pg .c5>:nth-child(-n+2){grid-column:span 3}.pg .c5>:nth-child(n+3){grid-column:span 2}.pg .bn .n3.last{grid-column:span 3}.pg .bn .n0.tile{grid-column:auto;grid-row:auto}.pg .bn:has(.n0.tile){grid-auto-rows:auto}'
  + '@container (max-width:760px){.pg .c5{grid-template-columns:minmax(0,1fr)}.pg .c5>:nth-child(n),.pg .bn .n3.last{grid-column:auto}.pg .zr.tx{gap:8px}}';
/** Rules for what replaced the demo's sample content: the image slot, text-only feature rows, two to four stats, and
 * the split navigation's text link (Sebin, 2026-12-13). */
export const slotCss = () => '.pg .slot{display:grid;place-content:center;gap:4px;text-align:center;width:100%;border:2px dashed var(--line);border-radius:var(--r);background:var(--alt);color:var(--mute);font-size:15px}'
  + '.pg .slot b{color:var(--ink);font-weight:650}.pg .r43{aspect-ratio:4/3}.pg .r169{aspect-ratio:16/9}.pg .r54{aspect-ratio:5/4}'
  + '.pg .im{display:block;width:100%;height:auto;border-radius:var(--r);border:1px solid var(--line)}'
  + '.pg .hero.split>.slot,.pg .hero.split>.im{max-width:560px}.pg .hero.ctr>.slot,.pg .hero.ctr>.im{max-width:860px;margin:32px auto 0}'
  + '.pg .bs.b .slot{background:var(--bg)}.pg .hero.bh .bs.b.tall{grid-row:span 2}.pg .bn .n0:not(.tile) h3{font-size:clamp(22px,2.4cqi,30px)}'
  + '.pg .zr.tx{align-items:start;margin-top:0;padding:22px 0;border-top:1px solid var(--line)}.pg .zr.tx h3{margin:0}'
  + '.pg .sts.k1{grid-template-columns:minmax(0,1fr)}.pg .sts.k2{grid-template-columns:repeat(2,minmax(0,1fr))}.pg .sts.k4{grid-template-columns:repeat(4,minmax(0,1fr))}'
  + '@container (max-width:760px){.pg .hero.bh .bs.b.tall{grid-row:auto}.pg .sts.k4{grid-template-columns:repeat(2,minmax(0,1fr))}.pg .nv .nl.r a:first-child{display:revert}.pg .nv .nl.r .lk{display:none}}'
  + '@container (max-width:520px){.pg .sts.k2,.pg .sts.k4{grid-template-columns:minmax(0,1fr)}}';

/** Where the buttons lead: the first by goal (sign-ups to pricing, leads to mail or phone, visits to the visit
 * section, bookings to the phone), the second ("Call us") to the phone. A button with nowhere to go has no link. */
export function targets(c: Content, kinds: Kind[]): { h1: string | null; h2: string | null } {
  const tel = c.phone ? 'tel:' + c.phone.tel : null, mail = c.email ? 'mailto:' + c.email : null, visit = kinds.includes('visit') ? '#visit' : null;
  const h1 = c.goal === 'sell' ? (kinds.includes('price') ? '#pricing' : null) : c.goal === 'lead' ? mail ?? tel ?? visit : c.goal === 'visit' ? visit ?? tel : tel ?? mail ?? visit;
  const h2 = /call/i.test(c.cta2) ? tel : c.goal === 'lead' ? tel ?? visit : null;
  return { h1, h2 };
}
/** Styles for the fuller brief's sections (group 2): logo, who it's for, services and menu, photos, visit. */
export const briefCss = () => '.pg .lg{display:inline-flex;align-items:center;gap:10px}.pg .lgi{height:32px;width:auto;max-width:120px;object-fit:contain}'
  + '.pg .hero .k{font-size:14px;letter-spacing:.06em;text-transform:uppercase;color:var(--acc);margin-bottom:12px;font-weight:650}'
  + '.pg .ab .abt{font:400 clamp(22px,2.6cqi,32px)/1.35 inherit;color:var(--ink);max-width:40ch}.pg .ab.two .abt{font-size:19px;color:var(--mute)}'
  + '.pg .mnl{list-style:none;padding:0;display:grid;gap:0;max-width:820px}.pg .mnl li{display:flex;align-items:baseline;gap:12px;padding:14px 0;border-bottom:1px solid var(--line)}'
  + '.pg .mnn{display:grid;gap:2px;font-weight:650}.pg .mnn small{font-weight:400;color:var(--mute);font-size:15px}.pg .ld{flex:1;border-bottom:1px dotted var(--line);min-width:16px;transform:translateY(-4px)}'
  + '.pg .mnl b{font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--ink)}.pg .mnl.c2l{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:48px;max-width:none}'
  + '.pg .gl{display:grid;gap:12px;grid-template-columns:repeat(3,minmax(0,1fr))}.pg .gl.k1{grid-template-columns:minmax(0,1fr)}.pg .gl.k2,.pg .gl.k4{grid-template-columns:repeat(2,minmax(0,1fr))}'
  + '.pg .ph{display:block;width:100%;height:100%;aspect-ratio:4/3;object-fit:cover;border-radius:var(--r)}.pg .gl.k1 .ph{aspect-ratio:16/9}'
  + '.pg .gl.strip{display:flex;overflow-x:auto;gap:12px;scroll-padding-inline:max(6cqi,16px);scroll-snap-type:x mandatory}.pg .gl.strip .ph{scroll-snap-align:start}.pg .gl.strip .ph{flex:0 0 min(70%,420px);aspect-ratio:3/4}'
  + '.pg .vg{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:32px}.pg .vs h3{font-size:16px;text-transform:uppercase;letter-spacing:.05em;margin-bottom:10px}'
  + '.pg .hrs{border-collapse:collapse;font-size:16px;width:100%}.pg .hrs td{padding:6px 0;border-bottom:1px solid var(--line);text-align:left;color:inherit;font-weight:400}.pg .hrs td+td{text-align:right;font-variant-numeric:tabular-nums}'
  + '.pg .vs p{margin-bottom:6px}.pg .tl{text-decoration:underline;text-underline-offset:3px;color:var(--ink)}.pg .dk .tl{color:#fff}.pg .sm{font-size:15px}'
  + '.pg .vs.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px}.pg .vs.two h3{margin-top:24px}'
  + '.pg footer{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.pg footer>div:first-child{grid-column:span 2}'
  + '@container (max-width:760px){.pg .mnl.c2l,.pg .vs.two{grid-template-columns:minmax(0,1fr)}.pg .gl{grid-template-columns:repeat(2,minmax(0,1fr))}.pg .gl.k1{grid-template-columns:minmax(0,1fr)}}'
  + '@container (max-width:520px){.pg .gl{grid-template-columns:minmax(0,1fr)}.pg footer>div:first-child{grid-column:1/-1}}';

/** fp: the page's fingerprint, for pages from the composer (group 7). */
export type Page = { css: string; tree: VNode; t: Theme; F: Family; sc: number; fam: FamilyId; dark: boolean; motion: MotionKey; fp?: Fingerprint };
/** `mk` picks the family's motion (group 6); it is CSS only. */
export function page(c: Content, cand: Candidate, fam: FamilyId, hue: number, dark: boolean, chroma: number | null, mk: MotionKey = 'clean'): Page {
  const F = FAM[fam], t = theme(hue, fam, dark, chroma), sc = fam === 'editorial' ? 1.333 : 1.25;
  const kinds = cand.secs.map(s => s[0]);
  const x: Ctx = { kinds, ...targets(c, kinds) };
  const secs = cand.secs.map(s => { const n = s[2].h(c, x), id = SEC_ID[s[0]]; if (id && n.tag === 'section') n.attrs.id = id; return n; });
  return { css: css(t, F, sc) + fillCss() + slotCss() + briefCss() + motionCss(mk), tree: h('div', { class: 'pg' }, secs), t, F, sc, fam, dark, motion: mk };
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

/** The icons are Lucide's (ISC): a page whose HTML shows them carries the notice, as a comment (also the React and Vue
 * exports' pages, part 2). */
export const iconNotice = (body: string) => (body.includes('<span class="ic"') ? `<!--\nIcons: Lucide ${LUCIDE_VERSION} (lucide.dev), ISC licence:\n${escText(LUCIDE_NOTICE).replace(/--/g, '- -')}\n-->` : '');
/** The exported HTML file. fontFaces is CSS with the self-hosted fonts embedded as data: URLs (empty in tests). */
/** `head`: the Website maker's per-page title, description and extra head markup (already escaped); without it the
 * landing page's name and subheading, as before. */
export function exportDoc(c: Content, p: Page, fontFaces = '', head?: { title: string; description: string; extra: string }): string {
  // The icons are Lucide's (ISC): a page that shows them carries the notice, as a comment.
  const body = toHtml(p.tree), notice = iconNotice(body);
  return `<!doctype html>${notice}<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escText(head?.title ?? c.name)}</title><meta name="description" content="${escAttr(head?.description ?? c.sub)}">${head?.extra ?? ''}<style>body{margin:0}${fontFaces}${p.css}</style></head><body>${body}</body></html>`;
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
  // The fuller brief (group 2): single fields always, so the file shows what can be filled in; lists as they are.
  r.push(['brand', 'type', c.type ?? ''], ['brand', 'area', c.area], ['brand', 'audience', c.audience], ['brand', 'tone', c.tone === 'auto' ? '' : c.tone],
    ['brand', 'languages', c.langs.join(', ')], ['contact', 'phone', c.phone?.show ?? ''], ['contact', 'email', c.email ?? ''], ['contact', 'address', c.address]);
  c.hours.forEach((x, i) => r.push([`hours ${i + 1}`, 'days', x[0]], [`hours ${i + 1}`, 'time', x[1]]));
  c.items.forEach((x, i) => r.push([`item ${i + 1}`, 'name', x.name], [`item ${i + 1}`, 'price', x.price], [`item ${i + 1}`, 'note', x.note]));
  c.social.forEach((x, i) => r.push([`social ${i + 1}`, 'name', x[0]], [`social ${i + 1}`, 'url', x[1]]));
  return r.map(x => x.map(csvCell).join(',')).join('\n') + '\n';
}

export type CsvContent = Partial<Pick<Content, 'name' | 'tag' | 'sub' | 'button'>> & Pick<Content, 'feats' | 'stats' | 'quotes' | 'plans' | 'faqs' | 'logos'>
  & { brief?: Partial<Record<'type' | 'area' | 'audience' | 'tone' | 'languages' | 'phone' | 'email' | 'address' | 'hours' | 'items' | 'social', string>> };
/** Reads the CSV that toCsv writes. A leading apostrophe added by csvCell is taken off again. */
export function fromCsv(rows: string[][]): CsvContent {
  const un = (t: string) => (t.startsWith("'") && FORMULA_START.test(t.slice(1)) ? t.slice(1) : t);
  const o: CsvContent = { feats: [], stats: [], quotes: [], plans: [], faqs: [], logos: [] };
  const g: Record<string, Record<string, string>[]> = {};
  for (const row of rows) {
    if (row.length < 3 || !row[0] || row[0] === 'section') continue;
    const s = row[0].replace(/^﻿/, '').trim().toLowerCase(), f = row[1]!.trim().toLowerCase(), t = un((row[2] ?? '').trim());
    const m = s.match(/^(feature|stat|quote|plan|faq|logo|hours|item|social) (\d+)$/);
    if (s === 'brand' && f === 'name') o.name = t;
    else if (s === 'hero' && f === 'headline') o.tag = t;
    else if (s === 'hero' && f === 'description') o.sub = t;
    else if (s === 'cta' && f === 'button') o.button = t;
    else if (s === 'brand' && ['type', 'area', 'audience', 'tone', 'languages'].includes(f)) (o.brief ??= {})[f as 'area'] = t;
    else if (s === 'contact' && ['phone', 'email', 'address'].includes(f)) (o.brief ??= {})[f as 'phone'] = t;
    else if (m) { const i = +m[2]! - 1; if (i < 0 || i >= 50) continue; const list = (g[m[1]!] ??= []); (list[i] ??= {})[f] = t; }
  }
  const G = <T,>(k: string, fn: (x: Record<string, string>) => T) => (g[k] ?? []).filter(Boolean).map(fn);
  o.feats = G('feature', x => [x.title ?? '', x.description ?? ''] as [string, string]);
  o.stats = G('stat', x => [x.value ?? '', x.label ?? ''] as [string, string]);
  o.quotes = G('quote', x => [x.text ?? '', x.name ?? '', x.role ?? ''] as [string, string, string]);
  o.plans = G('plan', x => [x.name ?? '', x.price ?? '', x.users ?? '', (x.includes ?? '').split(';').map(y => y.trim()).filter(Boolean)] as [string, string, string, string[]]);
  o.faqs = G('faq', x => [x.question ?? '', x.answer ?? ''] as [string, string]);
  o.logos = G('logo', x => x.name ?? '');
  // Lists of the fuller brief go back to the form as the lines it reads.
  const hrs = G('hours', x => [x.days ?? '', x.time ?? ''].filter(Boolean).join(': ')).filter(Boolean);
  const its = G('item', x => [x.name ?? '', x.price ?? '', x.note ?? ''].filter(Boolean).join(' | ')).filter(Boolean);
  const soc = G('social', x => (x.url ? (x.name ? `${x.name}: ${x.url}` : x.url) : '')).filter(Boolean);
  if (hrs.length) (o.brief ??= {}).hours = hrs.join('\n');
  if (its.length) (o.brief ??= {}).items = its.join('\n');
  if (soc.length) (o.brief ??= {}).social = soc.join('\n');
  return o;
}

// ---- The brief: form fields plus imported content. Nothing is filled in from a sample (Sebin, 2026-12-13) ----

/** The brief as typed. Text fields hold one entry per line where they are lists (hours, services, social links). */
export type Brief = {
  name: string; tag: string; sub: string; features: string; goal: Goal; button?: string; img?: Img | null; extra?: CsvContent;
  type?: TypeId | null; area?: string; hours?: string; phone?: string; email?: string; address?: string; items?: string; audience?: string;
  tone?: Tone; logo?: Img | null; photos?: Img[]; social?: string; langs?: string;
  /** blink-8M's icon picks for features no keyword fits (icons.ts iconHints), worked out ahead in the browser. */
  iconHints?: Record<string, string | null>;
};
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
  const left: string[] = [];
  const phone = parsePhone(b.phone ?? ''), email = parseEmail(b.email ?? ''), social = parseSocial(b.social ?? '');
  if ((b.phone ?? '').trim() && !phone) left.push('phone: not a phone number');
  if ((b.email ?? '').trim() && !email) left.push('email: not an email address');
  left.push(...social.notes.map(n => 'social link: ' + n));
  // "Find us" and "Book now" need somewhere to lead: with no place, hours, phone or email they fall back to the
  // lead buttons rather than point nowhere.
  const place = !!(phone || email || (b.hours ?? '').trim() || (b.address ?? '').trim() || (b.area ?? '').trim());
  const bgoal: Goal = (b.goal === 'visit' || b.goal === 'book') && !place ? 'lead' : b.goal;
  if (bgoal !== b.goal) left.push(`buttons: “${BUTTONS[b.goal][0]}” needs an address, area, hours, phone or email to lead to`);
  const [def1, def2] = BUTTONS[bgoal], cta = button || def1;
  // "Call us" only when there is a number to call.
  const cta2 = def2.toLowerCase() === cta.toLowerCase() || (/call us/i.test(def2) && !phone) ? '' : def2;
  const photos = (b.photos ?? (b.img ? [b.img] : [])).slice(0, 7);
  return {
    name, tag: clip(b.tag, 140) || name, sub: clip(b.sub), goal: b.goal, button,
    cta, cta2,
    feats: imported ?? lines, icons: pickIcons(imported ?? lines, b.type ?? null, b.iconHints),
    stats: filled(x?.stats, 4, s => s[0]),
    quotes: filled(x?.quotes, 6, q => q[0]),
    plans: filled(x?.plans, 4, pl => pl[0]),
    faqs: filled(x?.faqs, 12, q => q[0]),
    logos: (x?.logos ?? []).filter(l => l.trim()).slice(0, 12),
    img: photos[0] ?? null,
    type: b.type ?? null, area: clip(b.area ?? '', 80), hours: parseHours(b.hours ?? ''), phone, email, address: clip(b.address ?? '', 200),
    items: parseItems(b.items ?? '').map(([n, pr, no]) => item(n, pr, no)), audience: clip(b.audience ?? ''), tone: b.tone ?? 'auto', logo: b.logo ?? null,
    gallery: photos.slice(1), social: social.v, langs: parseLangs(b.langs ?? ''), left,
  };
}

export const fileBase = (name: string) => (name.trim() || 'landing').toLowerCase().replace(/[^a-z0-9]+/g, '-');
export { toHtml };
