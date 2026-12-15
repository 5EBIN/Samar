// Website maker site tree and pages (group 11, part 6B, 6D, 6H).
import { describe, expect, it } from 'vitest';
import { content, exportDoc, toHtml } from '@/engines/sitegen/gen';
import { planSite, renderSite, SiteIn, siteContent, siteDesigns, TEASER, type ProductIn } from '@/engines/sitegen/site';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';

const base = (b: typeof CLINIC) => content({ ...b.opts, extra: b.extra });
const plan = (b: typeof CLINIC, more: Partial<SiteIn> = {}) => { const inp = SiteIn.parse({ brief: b.opts, ...more }); return planSite(inp, siteContent(base(b), inp.products)); };
const prods = (n: number, f: (i: number) => Partial<ProductIn> = () => ({})): ProductIn[] =>
  Array.from({ length: n }, (_, i) => ({ name: `Item ${i + 1}`, price: `AED ${10 + i}`, note: '', img: null, tag: '', order: '', ...f(i) }));
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const html = (b: typeof CLINIC, more: Partial<SiteIn> = {}, pick = 0) => {
  const d = siteDesigns({ brief: b.opts, ...more }, base(b));
  const s = renderSite(d, pick);
  return { s, pages: Object.fromEntries(s.pages.map(p => [p.slug, exportDoc(s.content, p.page)])) };
};

describe('page sets and nav order (6B)', () => {
  it('clinic: Home, Services and prices, FAQ, Visit', () => expect(plan(CLINIC).pages.map(p => p.title)).toEqual(['Home', 'Services and prices', 'FAQ', 'Visit']));
  it('café: Home, Menu, About, Visit', () => expect(plan(CAFE).pages.map(p => p.title)).toEqual(['Home', 'Menu', 'About', 'Visit']));
  it('a page exists only when it has content', () => {
    const t = plan({ ...CAFE, opts: { ...CAFE.opts, items: '', audience: '' } });
    expect(t.pages.map(p => p.slug)).toEqual(['index', 'visit']);
  });
  it('a page the user switched off is left out; home cannot be', () => {
    expect(plan(CLINIC, { off: ['faq'] }).pages.map(p => p.slug)).toEqual(['index', 'services-and-prices', 'visit']);
    expect(() => SiteIn.parse({ brief: CLINIC.opts, off: ['home'] })).not.toThrow();
    expect(plan(CLINIC, { off: ['home'] as never }).pages[0]!.slug).toBe('index');
  });
  it('typed fields go to fixed pages by rule', () => {
    const t = plan(CAFE), on = (slug: string) => t.pages.find(p => p.slug === slug)!.sections.map(s => (s.kind === 'part' ? s.part : s.kind));
    expect(on('menu')).toContain('products');
    expect(on('about')).toContain('about');
    expect(on('index')).not.toContain('about');
    expect(on('visit')).toContain('visit');
  });
  it('extras go to their page, or home when that page is not in the set', () => {
    const t = plan(CAFE, { extras: [{ head: 'Our story', lines: ['Started in 2019.'], page: 'about', type: 'story' }, { head: 'Insurance', lines: ['Cards accepted.'], page: 'faq', type: 'policy' }] });
    expect(t.pages.find(p => p.slug === 'about')!.sections.some(s => s.kind === 'text' && s.head === 'Our story')).toBe(true);
    expect(t.pages[0]!.sections.some(s => s.kind === 'text' && s.head === 'Insurance')).toBe(true);
  });
  it('privacy notice page only when asked for, and outside the nav', () => {
    expect(plan(CLINIC).pages.some(p => p.kind === 'privacy')).toBe(false);
    const { pages } = html(CLINIC, { privacy: true });
    expect(pages.privacy).toContain('Template — not legal advice');
    expect(pages.index).toContain('href="privacy.html"');
    expect(pages.index!.match(/<nav[\s\S]*?<\/nav>/)![0]).not.toContain('privacy.html');
  });
});

describe('links work offline (6B)', () => {
  for (const [name, b] of [['clinic', CLINIC], ['café', CAFE]] as const) for (const pick of [0, 1, 2, 3, 4, 5]) it(`${name} option ${pick + 1}: every link resolves`, () => {
    const { pages } = html(b, { privacy: true, extras: [{ head: 'Steps', lines: ['1. Book', '2. Come in'], page: 'home', type: 'steps' }] }, pick);
    for (const [slug, doc] of Object.entries(pages)) {
      for (const [, href] of doc.matchAll(/href="([^"]+)"/g)) {
        if (/^(?:tel:|mailto:|https:\/\/)/.test(href!)) continue;
        const m = /^([a-z0-9-]+)\.html(?:#([a-z0-9-]+))?$|^#([a-z0-9-]+)$/.exec(href!);
        expect(m, `${slug}: ${href}`).not.toBeNull();
        const target = m![1] ?? slug, id = m![2] ?? m![3];
        expect(pages[target], `${slug}: ${href}`).toBeDefined();
        if (id) expect(pages[target], `${slug}: ${href}`).toContain(`id="${id}"`);
      }
      expect(doc.match(/aria-current="page"/g)?.length ?? 0, slug).toBe(slug === 'privacy' ? 0 : 3); // bar, phone menu, footer
    }
  });
});

describe('products (6D)', () => {
  it('more than 12 with tags are grouped; the home page shows a teaser with a link', () => {
    const { s, pages } = html(CAFE, { products: prods(20, i => ({ tag: i % 2 ? 'Drinks' : 'Food' })) });
    expect(pages.menu!.match(/<div class="tg"><h3>/g)).toHaveLength(2);
    expect(s.tree.pages[1]!.sections.find(x => x.kind === 'products')).toMatchObject({ grouped: true, pictures: false });
    expect(pages.menu!.match(/<li>/g)!.length).toBeGreaterThanOrEqual(20);
    expect(pages.index).toContain('<p class="more"><a href="menu.html">See the full menu</a></p>');
    expect(pages.index).not.toContain('Item 7<');
  });
  it(`${TEASER} or fewer: no link`, () => expect(html(CAFE, { products: prods(TEASER) }).pages.index).not.toContain('class="more"'));
  it('picture grid only when every item has a picture; alt is the name', () => {
    const img = { src: PNG, w: 800, h: 600, alt: '' };
    const all = html(CAFE, { products: prods(3, () => ({ img })) }).pages.menu!;
    expect(all).toContain('class="pgr"');
    expect(all).toContain('alt="Item 2"');
    expect(html(CAFE, { products: prods(3, i => ({ img: i ? img : null })) }).pages.menu).not.toContain('class="pgr"');
  });
  it('prices are read by rule, sale prices struck through, unsure text kept', () => {
    const m = html(CAFE, { products: [...prods(1, () => ({ price: '18 dhs' })), ...prods(1, () => ({ name: 'B', price: 'AED 15 (was AED 20)' })), ...prods(1, () => ({ name: 'C', price: 'ask us' }))] }).pages.menu!;
    expect(m).toContain('<b>AED 18</b>');
    expect(m).toContain('<b>AED 15 <s><span class="vh">was </span>AED 20</s></b>');
    expect(m).toContain('<b>ask us</b>');
  });
  it('order links: tel, mailto and wa.me only', () => {
    expect(html(CAFE, { products: prods(1, () => ({ order: 'https://wa.me/97145550199' })) }).pages.menu).toContain('href="https://wa.me/97145550199">Order on WhatsApp');
    for (const bad of ['javascript:alert(1)', 'https://example.com/buy', 'http://wa.me/1234567'])
      expect(() => SiteIn.parse({ brief: CAFE.opts, products: prods(1, () => ({ order: bad })) }), bad).toThrow();
  });
  it('0 to 100 items', () => {
    expect(() => SiteIn.parse({ brief: CAFE.opts, products: prods(100) })).not.toThrow();
    expect(() => SiteIn.parse({ brief: CAFE.opts, products: prods(101) })).toThrow();
    expect(() => SiteIn.parse({ brief: CAFE.opts, products: prods(1, () => ({ name: '  ' })) })).toThrow();
  });
  it('injection strings render as text', () => {
    const x = '<script>alert(1)</script><img src=x onerror=alert(1)>';
    const { pages } = html(CAFE, { products: prods(2, () => ({ name: x, note: x, tag: x.slice(0, 30) })), extras: [{ head: x, lines: [x], page: 'about', type: 'story' }] });
    for (const doc of Object.values(pages)) { expect(doc).not.toMatch(/<script|<img src=x|<[^>]*\sonerror=/); }
    expect(pages.menu).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

describe('forms (6H)', () => {
  it('mailto by default, with a note saying where the message goes', () => {
    const v = html(CLINIC).pages.visit!;
    expect(v).toContain('action="mailto:hello@palmgrove.example" method="post" enctype="text/plain"');
    expect(v).toContain('addressed to hello@palmgrove.example');
  });
  it('a user-supplied https endpoint', () => {
    const v = html(CLINIC, { form: 'https://forms.example.org/f/abc' }).pages.visit!;
    expect(v).toContain('action="https://forms.example.org/f/abc" method="post">');
    expect(v).toContain('sent to forms.example.org');
  });
  it('no form when switched off, or with no email and no endpoint', () => {
    expect(html(CLINIC, { form: null }).pages.visit).not.toContain('<form');
    expect(Object.values(html({ ...CAFE, opts: { ...CAFE.opts, email: '' } }).pages).join('')).not.toContain('<form');
  });
  it('other endpoints are refused', () => {
    for (const bad of ['http://x.example/f', 'javascript:alert(1)', 'data:text/html,x'])
      expect(() => renderSite(siteDesigns({ brief: CLINIC.opts, form: bad }, base(CLINIC)), 0), bad).toThrow();
  });
  it('labels belong to their fields', () => {
    const v = html(CLINIC).pages.visit!;
    for (const id of ['f-name', 'f-email', 'f-msg']) { expect(v).toContain(`for="${id}"`); expect(v).toContain(`id="${id}"`); }
  });
});
it('site tree is checked: unique file names, home first', () => {
  const t = plan(CLINIC);
  expect(t.pages[0]!.slug).toBe('index');
  expect(new Set(t.pages.map(p => p.slug)).size).toBe(t.pages.length);
  expect(toHtml(renderSite(siteDesigns({ brief: CLINIC.opts }, base(CLINIC)), 0).pages[0]!.page.tree)).toContain('href="index.html"');
});
