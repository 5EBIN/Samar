// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text (brief matching, icons, content routing, section-type matching). Layout choice
// stays with hand-written rules, the energy score, fingerprint diversity and the gates.
//
// Website maker (group 11, part 6): a site tree (site → pages → sections → content), checked with zod, and the pages
// drawn from it. The home page is the landing page generator's design for the home content (same six options, same
// variety rules); every other page takes the home page's look (nav, family, scheme, grid, closing band, footer) and
// the composer's rules for its sections. Typed brief fields go to fixed pages by rule; free-text extras go where the
// text match put them (route.ts) or where the user put them.
import { z } from 'zod';
import { arrange, compose, innerPage, type SiteNav } from './compose';
import { h, type VNode } from './vdom';
import { exportDoc, item, p, sec, a, type Content, type Img, type Item, type Page } from './gen';
import { designsFor, Options, type Result } from './landing';
import { PAGE_KINDS, PAGE_SETS, pageName, TEXT_TYPES, textHead, type PageKind, type TextType } from './route';
import type { Part } from './recipes';
import { COPY, TYPE_IDS, type TypeId } from './types';
import { parsePrice, priceLabel } from './price';
import { ldJson, localBusiness, pageDescription, pageTitle, robots, sitemap } from './seo';
import { escAttr } from './vdom';

export const MAX_ITEMS = 100;
/** More than this many products are grouped by tag on the products page (Sebin, 12-15, part 6D). */
export const GROUP_OVER = 12;
/** The home page shows at most this many products when a products page holds the full list. */
export const TEASER = 6;

const Slug = z.string().regex(/^[a-z][a-z0-9-]{0,30}$/);
const Line = (n: number) => z.string().max(n);
/** A picture the user added, already resized in the browser (≤ 800 px, WebP or JPEG). */
export const ImgIn = z.object({ src: z.string().regex(/^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/).max(3_000_000), w: z.number().int().min(1).max(4000), h: z.number().int().min(1).max(4000), alt: Line(120) }).strict();
/** Where an item's order link may go: a phone, an email address or a WhatsApp chat (part 6D). No cart, no payments. */
export const ORDER = /^(?:tel:\+?[0-9]{3,20}|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|https:\/\/wa\.me\/[0-9]{6,20}(?:\?text=[A-Za-z0-9%._~+-]{0,300})?)$/;
export const ProductIn = z.object({
  name: Line(80).refine(s => s.trim().length > 0, 'A product needs a name'), price: Line(40), note: Line(300),
  img: ImgIn.nullable().default(null), tag: Line(30).default(''), order: z.string().max(400).refine(s => !s || ORDER.test(s), 'Order links: tel:, mailto: or https://wa.me/').default(''),
}).strict();
export type ProductIn = z.infer<typeof ProductIn>;
/** A piece of extra text with the page and section type the match (or the user) gave it. */
export const ExtraIn = z.object({ head: Line(60), lines: z.array(Line(400)).min(1).max(20), page: z.enum(PAGE_KINDS), type: z.enum(TEXT_TYPES) }).strict();
export const SiteIn = z.object({
  brief: Options,
  products: z.array(ProductIn).max(MAX_ITEMS).default([]),
  extras: z.array(ExtraIn).max(12).default([]),
  /** Where the contact form sends: '' for the brief's email (mailto), else an https endpoint the user typed; null: no form. */
  form: z.string().max(300).nullable().default(''),
  /** Pages the user switched off. Home cannot be. */
  off: z.array(z.enum(PAGE_KINDS)).max(7).default([]),
  /** The optional privacy-notice page (a template, marked as not legal advice). */
  privacy: z.boolean().default(false),
  /** The site's own address, when the user has one: for the sitemap, canonical links and the schema.org record. */
  url: z.string().max(200).regex(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[a-z0-9._~\/-]*)?$/i).nullable().default(null),
}).strict();
export type SiteIn = z.input<typeof SiteIn>;

// ---- The site tree.
export const Section = z.discriminatedUnion('kind', [
  /** One of the composer's sections, from the content's own field. */
  z.object({ kind: z.literal('part'), part: z.enum(['logos', 'about', 'stats', 'feat', 'items', 'gallery', 'quote', 'price', 'faq', 'visit']) }).strict(),
  /** The user's own text as a section of a type (steps, reasons, ...). */
  z.object({ kind: z.literal('text'), type: z.enum(TEXT_TYPES), id: Slug, head: Line(80), lines: z.array(Line(400)).min(1).max(20) }).strict(),
  /** The full product list. */
  z.object({ kind: z.literal('products'), head: Line(80), grouped: z.boolean(), pictures: z.boolean() }).strict(),
  /** The contact form. */
  z.object({ kind: z.literal('form'), to: z.string().regex(/^(?:https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d{2,5})?(?:\/[^\s"'<>\\]*)?|mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})$/i) }).strict(),
  /** The privacy-notice template. */
  z.object({ kind: z.literal('privacy') }).strict(),
]);
export type Section = z.infer<typeof Section>;
export const SitePage = z.object({ kind: z.enum([...PAGE_KINDS, 'privacy']), slug: Slug, title: Line(60), lead: Line(300), sections: z.array(Section).max(16) }).strict();
export type SitePage = z.infer<typeof SitePage>;
export const SiteTree = z.object({ type: z.enum(TYPE_IDS), name: Line(60), pages: z.array(SitePage).min(1).max(9) }).strict()
  .refine(t => t.pages[0]!.kind === 'home' && t.pages[0]!.slug === 'index', 'The first page is the home page')
  .refine(t => new Set(t.pages.map(p0 => p0.slug)).size === t.pages.length, 'Page file names are unique');
export type SiteTree = z.infer<typeof SiteTree>;

/** The content with the user's products in place of the brief's item lines. */
export function siteContent(c: Content, products: ProductIn[]): Content {
  if (!products.length) return c;
  return { ...c, items: products.map(x => ({ ...item(x.name.trim(), x.price.trim(), x.note.trim()), img: x.img ? { ...x.img, alt: x.name.trim() } : null, tag: x.tag.trim() || undefined, order: x.order || undefined })) };
}

/** Which typed fields go to which page (part 6B, by rule): products to the products page, plans to pricing (or the
 * products page when there is no pricing page), who it's for and numbers to About, questions to FAQ, photos to Work,
 * hours and address to Visit with the form. The rest stays on the home page. */
const HOME_PARTS: Part[] = ['logos', 'feat', 'quote'];
const lead = (k: PageKind | 'privacy', c: Content): string => {
  const t = c.type;
  switch (k) {
    case 'offer': return t === 'cafe' || t === 'restaurant' ? `What we serve at ${c.name}.` : `What ${c.name} offers.`;
    case 'pricing': return 'Plans and prices.';
    case 'about': return `About ${c.name}.`;
    case 'work': return 'Recent work.';
    case 'faq': return 'Answers to common questions.';
    case 'visit': return `How to find and contact ${c.name}.`;
    case 'privacy': return 'How this site handles your information.';
    default: return c.sub;
  }
};

/** Builds the site tree from the input and the content (part 6B): the type's page set in its fixed order, each page
 * only when it has something to show. */
export function planSite(input: z.infer<typeof SiteIn>, c: Content): SiteTree {
  const t = input.brief.type as TypeId;
  const set = (PAGE_SETS[t] ?? ['home', 'offer', 'about', 'visit']).filter(k => k === 'home' || !input.off.includes(k));
  const has = (k: PageKind) => set.includes(k);
  const extrasOn = (k: PageKind) => input.extras.filter(x => (has(x.page) ? x.page : 'home') === k);
  const formTo = input.form == null ? null : input.form ? input.form : c.email ? 'mailto:' + c.email : null;
  const plansPage: PageKind | null = has('pricing') ? 'pricing' : has('offer') ? 'offer' : null;
  const parts: Record<PageKind, Section[]> = { home: [], offer: [], pricing: [], about: [], work: [], faq: [], visit: [] };
  const part = (k: PageKind, x: Part) => parts[k].push({ kind: 'part', part: x });
  for (const x of HOME_PARTS) part('home', x);
  if (c.items.length) {
    if (has('offer')) parts.offer.push({ kind: 'products', head: COPY.itemsHead(c.type), grouped: c.items.length > GROUP_OVER && c.items.some(i => i.tag), pictures: c.items.every(i => !!i.img) });
    part('home', 'items');
  }
  if (c.plans.length && c.goal === 'sell') part(plansPage ?? 'home', 'price');
  if (c.audience) part(has('about') ? 'about' : 'home', 'about');
  if (c.stats.length) part(has('about') ? 'about' : 'home', 'stats');
  if (c.gallery.length) part(has('work') ? 'work' : 'home', 'gallery');
  if (c.faqs.length) part(has('faq') ? 'faq' : 'home', 'faq');
  const visit = !!(c.hours.length || c.address || c.area || c.phone || c.email);
  if (visit) { part('home', 'visit'); if (has('visit')) part('visit', 'visit'); }
  for (const k of set) {
    extrasOn(k).forEach((x, i) => parts[k].push({ kind: 'text', type: x.type, id: `${x.type}-${k}-${i + 1}`.slice(0, 31), head: x.head || textHead(x.type, c.type), lines: x.lines }));
  }
  if (formTo && has('visit')) parts.visit.push({ kind: 'form', to: formTo });
  else if (formTo) parts.home.push({ kind: 'form', to: formTo });
  const pages: SitePage[] = set.filter(k => k === 'home' || parts[k].length > 0)
    .map(k => ({ kind: k, ...pageName(k, c.type), lead: lead(k, c).slice(0, 300), sections: parts[k] }));
  if (input.privacy) pages.push({ kind: 'privacy', slug: 'privacy', title: 'Privacy notice', lead: lead('privacy', c), sections: [{ kind: 'privacy' }] });
  return SiteTree.parse({ type: t, name: c.name.slice(0, 60), pages });
}

// ---- Drawing the pages.
/** A product price (part 6D): formatted where price.ts is sure, else the user's own text; a sale shows the old price
 * struck through, read out as "was". */
const priceText = (x: Item): (VNode | string)[] | null => {
  if (!x.price) return null;
  const { now, was } = priceLabel(parsePrice(x.price));
  return was ? [now, ' ', h('s', null, h('span', { class: 'vh' }, 'was '), was)] : [now];
};
const orderLabel = (u: string) => (u.startsWith('tel:') ? 'Call to order' : u.startsWith('mailto:') ? 'Email to order' : 'Order on WhatsApp');
const prodRow = (x: Item, i: number) => h('li', null, h('span', { class: 'mnn' }, x.name, x.note ? h('small', null, x.note) : null), h('i', { class: 'ld' }),
  x.price ? h('b', null, priceText(x)) : null, x.order ? a('ord', orderLabel(x.order), x.order) : null);
const prodCard = (x: Item, i: number, ratio: string) => h('div', { class: 'pc' },
  x.img ? h('img', { class: ratio, src: x.img.src, alt: x.name, width: x.img.w, height: x.img.h, 'data-slot': `item-${i + 1}` }) : null,
  h('h3', null, x.name), x.price ? h('p', { class: 'pr' }, priceText(x)) : null, p(null, x.note), x.order ? a('ord', orderLabel(x.order), x.order) : null);
/** One picture ratio per page (part 6D): the most common among the pictures, as a class. */
export function pageRatio(items: Item[]): 'r11' | 'r43' | 'r34' {
  const n = { r11: 0, r43: 0, r34: 0 };
  for (const x of items) if (x.img) { const r = x.img.w / x.img.h; n[r > 1.15 ? 'r43' : r < 0.87 ? 'r34' : 'r11']++; }
  return (Object.entries(n) as ['r11' | 'r43' | 'r34', number][]).sort((p0, q) => q[1] - p0[1])[0]![0];
}
export function productsNode(c: Content, s: Extract<Section, { kind: 'products' }>): VNode {
  const items = c.items, ratio = pageRatio(items);
  // item-N is the product's place in the list (its row in the editor), also when the list is grouped by tag.
  const block = (xs: Item[]) => (s.pictures ? h('div', { class: 'pgr' }, xs.map(x => prodCard(x, items.indexOf(x), ratio))) : h('ul', { class: 'mnl' }, xs.map(x => prodRow(x, items.indexOf(x)))));
  if (!s.grouped) return sec('mn prod', h('h2', null, s.head), block(items));
  const tags = [...new Set(items.map(x => x.tag || 'Other'))];
  return sec('mn prod', h('h2', null, s.head), tags.map(t => h('div', { class: 'tg' }, h('h3', null, t), block(items.filter(x => (x.tag || 'Other') === t)))));
}
const NUM_LINE = /^(?:\d+[.):]\s*|step\s*\d+[.:)]?\s*|first,?\s|then,?\s|next,?\s|finally,?\s)/i;
export function textNode(s: Extract<Section, { kind: 'text' }>): VNode {
  const head = h('h2', null, s.head);
  switch (s.type) {
    case 'steps': return sec('tx', head, h('ol', { class: `st${s.lines.length % 3 && s.lines.length % 2 === 0 ? ' s2' : ''}` }, s.lines.map((l, i) => h('li', null, h('b', null, i + 1), p(null, l.replace(NUM_LINE, '') || l)))));
    case 'reasons': return sec('tx two', head, h('dl', null, s.lines.map(l => { const k = l.indexOf(':'); return h('div', null, h('dt', null, k > 0 ? l.slice(0, k) : l), k > 0 ? h('dd', null, l.slice(k + 1).trim()) : null); })));
    case 'faq': {
      const qa: [string, string][] = [];
      for (const l of s.lines) { if (/\?$/.test(l) || !qa.length) qa.push([l, '']); else qa[qa.length - 1]![1] += (qa[qa.length - 1]![1] ? ' ' : '') + l; }
      return sec('tx two', head, h('dl', null, qa.map(([q, an]) => h('div', null, h('dt', null, q), an ? h('dd', null, an) : null))));
    }
    default: return sec('tx', head, h('div', null, s.lines.map(l => h('p', null, l))));
  }
}
export function formNode(c: Content, to: string): VNode {
  const mail = to.startsWith('mailto:');
  const where = mail ? `Your message opens in your email app, addressed to ${to.slice(7)}. Nothing is sent until you press send there.`
    : `Your message is sent to ${new URL(to).host}, the address ${c.name} chose for this form.`;
  const fld = (id: string, label: string, el: VNode) => h('p', { class: 'ff' }, h('label', { for: id }, label), el);
  return sec('fm', h('h2', null, 'Send a message'),
    h('form', { action: to, method: 'post', enctype: mail ? 'text/plain' : null },
      fld('f-name', 'Your name', h('input', { id: 'f-name', name: 'name', type: 'text', autocomplete: 'name', required: true })),
      fld('f-email', 'Your email', h('input', { id: 'f-email', name: 'email', type: 'email', autocomplete: 'email', required: true })),
      fld('f-msg', 'Message', h('textarea', { id: 'f-msg', name: 'message', rows: 5, required: true })),
      h('button', { class: 'b1', type: 'submit' }, 'Send')),
    h('p', { class: 'fmn' }, where));
}
/** The privacy-notice template (part 6H): marked as a template and not legal advice. */
export function privacyNode(c: Content, form: boolean): VNode {
  return sec('tx pv', h('p', { class: 'tpl' }, 'Template — not legal advice. Check it fits your business and local law before you publish.'),
    h('h2', null, 'What this site collects'),
    h('p', null, `This site has no cookies, no analytics and no tracking. It loads nothing from other websites.`),
    form ? h('p', null, `If you send a message with the form, ${c.name} receives your name, email address and message, and uses them only to reply.`) : null,
    h('h2', null, 'Your choices'),
    h('p', null, c.email ? `To ask what ${c.name} holds about you, or to have it deleted, email ${c.email}.` : `To ask what ${c.name} holds about you, or to have it deleted, contact ${c.name}.`));
}
export const siteCss = () => '.pg .phd{padding-block:clamp(40px,7cqi,88px) clamp(24px,4cqi,48px)}.pg .phd h1{font-size:clamp(34px,5cqi,60px)}.pg .phd .lead{margin-bottom:0}'
  + '.pg .pgr{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:24px}.pg .pc img{display:block;width:100%;height:auto;object-fit:cover;border-radius:var(--r);margin-bottom:12px}'
  + '.pg .pc .r11{aspect-ratio:1}.pg .pc .r43{aspect-ratio:4/3}.pg .pc .r34{aspect-ratio:3/4}.pg .pc .pr{color:var(--ink);font-weight:650;margin-bottom:4px}'
  + '.pg .ord{display:inline-flex;align-items:center;min-height:44px;color:var(--acc);font-weight:650;text-decoration:underline;text-underline-offset:3px}.pg .mnl .ord{margin-left:12px;white-space:nowrap}'
  + '.pg .vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.pg s{color:var(--mute);font-weight:400}'
  + '.pg .more{margin-top:20px}.pg .more a{color:var(--acc);font-weight:650;text-decoration:underline;text-underline-offset:3px;display:inline-flex;align-items:center;min-height:44px}'
  + '.pg .tg+.tg{margin-top:clamp(28px,4cqi,48px)}.pg .tg h3{font-size:22px;margin-bottom:12px}'
  + '.pg .tx p+p{margin-top:12px}.pg footer small+small{border-top:0;padding-top:0}.pg [aria-current=page]{color:var(--ink);font-weight:650}.pg .tx h2+p{margin-top:0}.pg .tx p+h2{margin-top:clamp(28px,4cqi,48px)}.pg .tpl{font-weight:650;color:var(--ink);border:1px solid var(--line);border-radius:var(--r);padding:12px 16px;margin-bottom:24px}'
  + '.pg .fm form{display:grid;gap:16px;max-width:560px}.pg .ff{display:grid;gap:6px;max-width:none}.pg .ff label{color:var(--ink);font-weight:650}'
  + '.pg .ff input,.pg .ff textarea{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:min(var(--r),12px);padding:12px 14px;min-height:46px;width:100%}'
  + '.pg .ff input:focus-visible,.pg .ff textarea:focus-visible,.pg .fm button:focus-visible{outline:3px solid var(--acc);outline-offset:2px}.pg .fm button{border:0;font:inherit;justify-self:start;cursor:pointer}.pg .fmn{margin-top:16px;font-size:15px}'
  + '.pg .mnav{display:none;position:relative;border:0;padding:0}.pg .mnav summary{list-style:none;cursor:pointer;min-height:44px;display:flex;align-items:center;padding:0 14px;border:1px solid var(--line);border-radius:999px;color:var(--ink)}.pg .mnav summary::-webkit-details-marker{display:none}'
  + '.pg .mnav summary:focus-visible,.pg .mnav a:focus-visible{outline:3px solid var(--acc);outline-offset:2px}.pg .mnav[open]>div{position:absolute;right:0;top:calc(100% + 8px);z-index:5;display:grid;min-width:210px;padding:6px 16px;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:min(var(--r),14px);box-shadow:0 8px 24px rgb(0 0 0/.12)}.pg .mnav a{display:flex;align-items:center;min-height:44px}'
  + '@container (max-width:760px){.pg .mnav{display:block;flex-shrink:0}.pg .nv .lg{flex:1 1 auto}}@container (max-width:520px){.pg .nv{gap:10px}.pg .nv .nl.r a.lk:first-child{display:none}.pg .nv .b1,.pg .nv .b2{padding:0 14px;font-size:15px}.pg .mnav summary{padding:0 12px}}'
  + '@container (min-width:761px){.pg .st.s2{grid-template-columns:repeat(2,minmax(0,1fr))}}@container (max-width:600px){.pg .mnl .ord{margin-left:0}}';

export type BuiltPage = { slug: string; title: string; kind: SitePage['kind']; page: Page; meta: { title: string; description: string } };
export type Built = { tree: SiteTree; content: Content; home: Result; pages: BuiltPage[]; url: string | null };
/** Home content: the products page keeps the full list, the home page a teaser of the first few. */
export function homeContent(c: Content, tree: SiteTree): Content {
  const home = tree.pages[0]!, on = (x: Part) => home.sections.some(s => s.kind === 'part' && s.part === x);
  const products = tree.pages.some(p0 => p0.sections.some(s => s.kind === 'products'));
  return { ...c, items: on('items') ? (products ? c.items.slice(0, TEASER) : c.items) : [], plans: on('price') ? c.plans : [], audience: on('about') ? c.audience : '',
    stats: on('stats') ? c.stats : [], gallery: on('gallery') ? c.gallery : [], faqs: on('faq') ? c.faqs : [] };
}
/** The six home page options for a site (the landing page generator's rules on the home content). */
export function siteDesigns(input: SiteIn, c0: Content, avoid?: ReadonlySet<string>) {
  const inp = SiteIn.parse(input), c = siteContent(c0, inp.products), tree = planSite(inp, c);
  return { inp, tree, content: c, home: homeContent(c, tree), ...designsFor(homeContent(c, tree), inp.brief, avoid) };
}
/** A page's own texts, in the order they show, for its description (part 6G: the user's sentences only). */
function pageTexts(c: Content, p0: SitePage): string[] {
  return p0.sections.flatMap(s => {
    if (s.kind === 'text') return s.lines;
    if (s.kind === 'products') return c.items.map(x => x.note).filter(Boolean);
    if (s.kind !== 'part') return [];
    switch (s.part) {
      case 'about': return [c.audience];
      case 'feat': return c.feats.map(f => f[1]);
      case 'faq': return c.faqs.map(f => f[1]);
      case 'items': return c.items.map(x => x.note).filter(Boolean);
      case 'visit': return [c.address, c.area].filter(Boolean);
      default: return [];
    }
  });
}
export function pageMeta(c: Content, p0: SitePage) {
  return { title: pageTitle(c, p0.kind === 'home' ? null : p0.title), description: p0.kind === 'home' ? pageDescription(c, [c.sub, ...pageTexts(c, p0)]) : pageDescription(c, pageTexts(c, p0)) };
}
/** One page as a file: its own title and description, canonical link and (home page) the schema.org record. */
/** A page's extra head markup: its canonical link when the site has an address, and the business's JSON-LD on the home
 * page. Shared by the HTML export and the React and Vue exports (part 2). */
export function siteHead(b: Built, pg: BuiltPage): string {
  const canon = b.url ? `<link rel="canonical" href="${escAttr(b.url.replace(/\/+$/, '') + '/' + (pg.slug === 'index' ? '' : pg.slug + '.html'))}">` : '';
  const ld = pg.kind === 'home' ? `<script type="application/ld+json">${ldJson(localBusiness(b.content, b.url))}</script>` : '';
  return canon + ld;
}
export function siteDoc(b: Built, pg: BuiltPage, fontFaces = ''): string {
  return exportDoc(b.content, pg.page, fontFaces, { ...pg.meta, extra: siteHead(b, pg) });
}
/** The site's extra files: robots.txt always, sitemap.xml with the site's address. */
export const siteFiles = (b: Built): Record<string, string> => ({ 'robots.txt': robots(b.url), ...(b.url ? { 'sitemap.xml': sitemap(b.url, b.pages.map(p0 => `${p0.slug}.html`)) } : {}) });
/** The home page's list of products links to the products page when that page holds more (part 6D). */
function withTeaserLink(t: VNode, c: Content, tree: SiteTree): VNode {
  const pp = tree.pages.find(p0 => p0.sections.some(s => s.kind === 'products'));
  if (!pp || c.items.length <= TEASER) return t;
  const label = c.type === 'cafe' || c.type === 'restaurant' ? 'See the full menu' : `See all ${c.items.length}`;
  return { ...t, children: t.children.map(n => (n && typeof n === 'object' && !Array.isArray(n) && n.attrs['data-f'] === 'items'
    ? { ...n, children: [...n.children, h('p', { class: 'more' }, a(null, label, `${pp.slug}.html`))] } : n)) };
}
/** Draws every page of the site for one home option. */
export function renderSite(d: ReturnType<typeof siteDesigns>, pick: number): Built {
  const r = d.results[pick];
  if (!r) throw new Error('No such design');
  const { tree, content: c } = d, seed = d.inp.brief.seed;
  const nav: [string, string][] = tree.pages.filter(p0 => p0.kind !== 'privacy').map(p0 => [p0.title, `${p0.slug}.html`]);
  const at: Partial<Record<string, string>> = {};
  for (const p0 of tree.pages) for (const s of p0.sections) if (s.kind === 'part') { const id = { visit: 'visit', price: 'pricing' }[s.part as string]; if (id && !at[id]) at[id] = `${p0.slug}.html`; }
  const priv = tree.pages.find(p0 => p0.kind === 'privacy');
  const site = (slug: string): SiteNav => ({ nav, here: `${slug}.html`, at, legal: priv ? [priv.title, `${priv.slug}.html`] : undefined });
  const ar = { plan: r.a.middle.map(m => m.kind) as never, picks: r.a.middle.map(m => [m.kind, m.v]) as never, cta: r.a.cta.v, a: r.a };
  const own = (p0: SitePage) => p0.sections.flatMap((s, i) => s.kind === 'products' ? [{ at: i, n: productsNode(c, s), f: 'items', t: 'products' }]
    : s.kind === 'text' ? [{ at: i, n: textNode(s), f: 'extras', t: s.type }]
    : s.kind === 'form' ? [{ at: i, n: formNode(c, s.to), f: 'form', t: 'form' }]
    : s.kind === 'privacy' ? [{ at: i, n: privacyNode(c, tree.pages.some(q => q.sections.some(t => t.kind === 'form'))), f: 'privacy', t: 'privacy' }] : []);
  // The home page's own sections (extras, a form when there is no Visit page) go before a closing visit section, else
  // last; the composer's marks (rail, bands, strips) apply to them as to its own.
  const mids = r.a.middle.map(m => m.kind), endVisit = mids.at(-1) === 'visit' ? mids.length - 1 : mids.length;
  const homeOwn = own(tree.pages[0]!).map((x, i) => ({ ...x, at: endVisit + i }));
  const home = compose(r.fp, d.home, seed, r.hue, d.chroma, ar, site('index'), homeOwn);
  if (!home) throw new Error('Home page could not be drawn');
  const css = home.page.css + siteCss();
  const homeV: Partial<Record<string, string>> = Object.fromEntries(r.a.middle.map(m => [m.kind, m.v]));
  const pages: BuiltPage[] = tree.pages.map(p0 => {
    const meta = pageMeta(c, p0);
    if (p0.kind === 'home') return { slug: p0.slug, title: p0.title, kind: p0.kind, meta, page: { ...home.page, css, tree: withTeaserLink(home.page.tree, c, tree) } };
    const parts = p0.sections.flatMap(s => (s.kind === 'part' ? [s.part as Part] : []));
    const pg = innerPage(r.fp, home.page, r.a.cta.v, c, seed, site(p0.slug), p0.title, p0.lead, parts, homeV, own(p0));
    return { slug: p0.slug, title: p0.title, kind: p0.kind, meta, page: { ...pg, css } };
  });
  return { tree, content: c, home: r, pages, url: d.inp.url };
}
export type { Img };
