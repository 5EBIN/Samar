// The fuller brief (Sebin, 2026-12-13, group 2): every field optional; an empty field adds nothing to the page;
// phone, email and social links become links only when they are what they say.
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '@/lib/csv';
import { andList, parseEmail, parseHours, parseItems, parseLangs, parsePhone, parseSocial } from '@/engines/sitegen/brief';
import { available, build, L, content, exportDoc, famFor, fromCsv, page, targets, toCsv, toHtml, type Content, type Img } from '@/engines/sitegen/gen';
import { applyCsv, DEFAULTS, EMPTY, generate, isSample, sampleFields } from '@/tools/uigen/tool';
import { SAMPLES, TYPE_IDS } from '@/engines/sitegen/types';
import { h, HREF } from '@/engines/sitegen/vdom';

const px: Img = { src: 'data:image/png;base64,iVBORw0KGgo=', w: 800, h: 600, alt: '' };
const BASE = { name: 'Corner Bean', tag: 'Coffee and bakes', sub: 'A small café.', features: 'Coffee: From small roasters.\nBakery: Baked each morning.', goal: 'visit' as const };
const FULLB = {
  ...BASE, type: 'cafe' as const, area: 'Old Town', hours: 'Mon–Fri: 7 am – 6 pm\nSat | 8:00–16:00\nSunday — closed',
  phone: '+971 4 123 4567', email: 'hello@cornerbean.example', address: '12 Market Lane, Old Town',
  items: 'Flat white | 14\nCold brew — 16 — oat milk free\nCroissant: 12', audience: 'Neighbours and students.', langs: 'English, Arabic and Hindi',
  social: 'instagram.com/cornerbean\nFacebook page: https://www.facebook.com/cornerbean', photos: [px, px, px], logo: px,
};
const docOf = (c: Content, i = 0) => { const x = build('clean', c, 7)[i]!; return new JSDOM(toHtml(page(c, x, 'clean', 40, false, null).tree)).window.document; };

describe('brief parsers', () => {
  it('opening hours: colon with a space, bar, dash or tab splits; 8:00 stays whole; at most 10 lines', () => {
    expect(parseHours('Mon–Fri: 7 am – 6 pm\nSat | 8:00–16:00\nSunday — closed\nHolidays')).toEqual([
      ['Mon–Fri', '7 am – 6 pm'], ['Sat', '8:00–16:00'], ['Sunday', 'closed'], ['Holidays', '']]);
    expect(parseHours(Array.from({ length: 14 }, (_, i) => `Day ${i}: 9–5`).join('\n'))).toHaveLength(10);
    expect(parseHours('  \n\n')).toEqual([]);
  });
  it('items: the name first, the first part with a digit or "free" is the price, the rest a note', () => {
    expect(parseItems('Flat white | 14\nCold brew — 16 — oat milk\nCroissant: 12\nWi-Fi | free\nTasting menu')).toEqual([
      ['Flat white', '14', ''], ['Cold brew', '16', 'oat milk'], ['Croissant', '12', ''], ['Wi-Fi', 'free', ''], ['Tasting menu', '', '']]);
    expect(parseItems(Array.from({ length: 30 }, (_, i) => `Item ${i} | ${i}`).join('\n'))).toHaveLength(24);
  });
  it('phone: digits for the link, the number as typed for the text; anything else is no phone', () => {
    expect(parsePhone('+971 4 123 4567')).toEqual({ show: '+971 4 123 4567', tel: '+97141234567' });
    expect(parsePhone('(04) 555-0100')).toEqual({ show: '(04) 555-0100', tel: '045550100' });
    for (const bad of ['', 'call me', '123', 'javascript:alert(1)', '+1 2345 6789 0123 4567 89']) expect(parsePhone(bad)).toBeNull();
  });
  it('email: a plain address or nothing', () => {
    expect(parseEmail(' hello@cornerbean.example ')).toBe('hello@cornerbean.example');
    for (const bad of ['hello', 'a@b', 'x@y.z', '"a"@b.com', 'a b@c.com', 'mailto:a@b.com']) expect(parseEmail(bad)).toBeNull();
  });
  it('social: https only, named by site, a label kept; http, javascript and data left out with a note', () => {
    const r = parseSocial('instagram.com/cornerbean\nFacebook page: https://www.facebook.com/cornerbean\nhttps://shop.example.com/x\nhttp://x.com/a\njavascript:alert(1)\ndata:text/html,x\nhttps://user:pw@x.com');
    expect(r.v).toEqual([['Instagram', 'https://instagram.com/cornerbean'], ['Facebook page', 'https://www.facebook.com/cornerbean'], ['shop.example.com', 'https://shop.example.com/x']]);
    expect(r.notes).toHaveLength(4);
    for (const [, u] of r.v) expect(u).toMatch(HREF);
  });
  it('languages', () => {
    expect(parseLangs('English, Arabic and Hindi')).toEqual(['English', 'Arabic', 'Hindi']);
    expect(andList(['English', 'Arabic', 'Hindi'])).toBe('English, Arabic and Hindi');
    expect(andList(['English'])).toBe('English');
  });
});

describe('empty fields add nothing', () => {
  it('a brief with only the basics has no about, services, photos or visit section, and no link but in-page ones', () => {
    const c = content(BASE);
    expect([...available(c)].sort()).toEqual(['feat']);
    for (const x of build('clean', c, 7)) for (const k of ['about', 'items', 'gallery', 'visit']) expect(x.key.some(s => s.startsWith(k + ':'))).toBe(false);
    const d = docOf(c);
    expect(d.querySelectorAll('.k, .ab, .mnl, .gl, .vg, .hrs, .lgi, [href^="tel:"], [href^="mailto:"], [href^="https:"]')).toHaveLength(0);
    expect(d.body.textContent).not.toMatch(/Opening hours|Find us|We speak|Follow/);
    // With nowhere to lead, "Find us" falls back to the lead button, and the info line says why.
    expect([c.cta, c.cta2]).toEqual(['Contact us', 'Book a call']);
    expect(c.left).toEqual(['buttons: “Find us” needs an address, area, hours, phone or email to lead to']);
  });
  it('each field brings its own section, and nothing else', () => {
    const only = (extra: object) => [...available(content({ ...BASE, ...extra }))].filter(k => k !== 'feat').sort();
    expect(only({ audience: 'Students' })).toEqual(['about']);
    expect(only({ items: 'Tea | 8' })).toEqual(['items']);
    expect(only({ photos: [px] })).toEqual([]); // one photo leads the page; the photo section needs a second
    expect(only({ photos: [px, px] })).toEqual(['gallery']);
    for (const f of [{ hours: 'Daily: 8–5' }, { area: 'Old Town' }, { address: '1 Lane' }, { phone: '+971 4 123 4567' }, { email: 'a@b.co' }]) expect(only(f)).toEqual(['visit']);
    expect(only({ phone: 'not a phone' })).toEqual([]);
    expect(content({ ...BASE, phone: 'not a phone', email: 'nope', social: 'http://x.com' }).left).toEqual([
      'phone: not a phone number', 'email: not an email address', 'social link: “http://x.com” is not an https web address',
      'buttons: “Find us” needs an address, area, hours, phone or email to lead to']);
  });
});

describe('the full brief on the page', () => {
  const c = content(FULLB);
  it('every section, the area above the headline, the logo by the name', () => {
    expect([...available(c)].sort()).toEqual(['about', 'feat', 'gallery', 'items', 'visit']);
    const cs = build('clean', c, 7);
    expect(cs).toHaveLength(6);
    for (const x of cs) expect(x.key.at(-3)).toMatch(/^visit:/); // visit last, before the call to action and footer
    const d = docOf(c);
    expect(d.querySelector('.hero .k')!.textContent).toBe('Old Town');
    // Every hero shows the area above the headline.
    for (const [v, hero] of Object.entries(L.hero)) expect(toHtml(hero.h(c, { kinds: [], h1: null, h2: null })), v).toContain('<p class="k">Old Town</p>');
    expect(d.querySelectorAll('.lg .lgi').length).toBeGreaterThan(0);
    expect(d.querySelector('#visit')!.textContent).toContain('We speak English, Arabic and Hindi.');
    expect([...d.querySelectorAll('.hrs tr')].map(r => r.textContent)).toEqual(['Mon–Fri7 am – 6 pm', 'Sat8:00–16:00', 'Sundayclosed']);
    expect(d.querySelectorAll('#photos .ph')).toHaveLength(2);
    expect(d.querySelector('#services')!.textContent).toContain('Cold brew');
  });
  it('links: tel and mailto from what was typed, social https, in-page links to sections that exist', () => {
    const doc = new JSDOM(exportDoc(c, page(c, build('clean', c, 7)[0]!, 'clean', 40, false, null))).window.document;
    const hrefs = [...doc.querySelectorAll('[href]')].map(e => e.getAttribute('href')!);
    expect(hrefs).toContain('tel:+97141234567');
    expect(hrefs).toContain('mailto:hello@cornerbean.example');
    expect(hrefs).toContain('https://instagram.com/cornerbean');
    for (const u of hrefs) {
      expect(u).toMatch(HREF);
      if (u.startsWith('#')) expect(doc.querySelector(u)).not.toBeNull();
    }
    expect(hrefs.some(u => /^(javascript|data|http):/i.test(u))).toBe(false);
  });
  it('buttons by goal: visit finds the place, book calls, lead mails, sell goes to pricing', () => {
    const k = ['visit' as const];
    expect(targets(content({ ...FULLB, goal: 'visit' }), k)).toEqual({ h1: '#visit', h2: 'tel:+97141234567' });
    expect(targets(content({ ...FULLB, goal: 'book' }), k)).toEqual({ h1: 'tel:+97141234567', h2: 'tel:+97141234567' });
    expect(targets(content({ ...FULLB, goal: 'lead' }), k)).toMatchObject({ h1: 'mailto:hello@cornerbean.example' });
    expect(targets(content({ ...FULLB, goal: 'sell' }), ['price'])).toMatchObject({ h1: '#pricing' });
    expect(targets(content({ ...BASE, goal: 'book' }), [])).toEqual({ h1: null, h2: null });
    // "Call us" only with a number to call.
    expect(content({ ...BASE, goal: 'book', address: '1 Lane' }).cta2).toBe('');
    expect(content({ ...FULLB, goal: 'book' }).cta2).toBe('Call us');
  });
  it('the link guard refuses javascript:, data:, http: and links on anything but <a>', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,x', 'http://x.com', 'https://x.com/"onmouseover=x', '//x.com', 'tel:abc', '#Bad id'])
      expect(() => toHtml(h('a', { href: u }, 'x'))).toThrow('Link not allowed');
    expect(() => toHtml(h('div', { href: '#visit' }, 'x'))).toThrow('Link not allowed');
    expect(() => toHtml(h('section', { id: '1x' }))).toThrow('Bad id');
  });
});

describe('the brief in the tool', () => {
  it('tone decides the style when set; Match the brief keeps the mood words', () => {
    expect(['playful', 'bold'].map(t => famFor('trust', 'x', t as never))).toEqual(['bold', 'bold']);
    expect(['elegant', 'calm'].map(t => famFor('trust', 'x', t as never))).toEqual(['editorial', 'editorial']);
    expect(['friendly', 'professional'].map(t => famFor('energy', 'x', t as never))).toEqual(['clean', 'clean']);
    expect(famFor('energy', 'x', 'auto')).toBe('bold');
    expect(generate({ ...EMPTY, ...BASE, tone: 'elegant' }).fam).toBe('editorial');
  });
  it('samples set goals that fit the business, and only ever pass for samples', () => {
    expect([SAMPLES.cafe.goal, SAMPLES.restaurant.goal, SAMPLES.clinic.goal, SAMPLES.salon.goal]).toEqual(['visit', 'book', 'book', 'book']);
    expect(DEFAULTS.goal).toBe('visit');
    for (const t of TYPE_IDS) { const f = sampleFields(t); expect(isSample({ ...f })).toBe(true); expect(isSample({ ...f, hours: f.hours + 'x' })).toBe(false); }
  });
  it('the content CSV round-trips the brief; the import fills the form and keeps the formula guard', () => {
    const c = content(FULLB);
    const csv = toCsv(c);
    expect(csv).toContain('brand,area,Old Town');
    expect(csv).toContain("contact,phone,'+971 4 123 4567"); // the formula guard: a cell starting with + gets '
    const back = fromCsv(parseCsv(csv));
    expect(back.brief).toMatchObject({ type: 'cafe', area: 'Old Town', audience: 'Neighbours and students.', phone: '+971 4 123 4567', email: 'hello@cornerbean.example' });
    const { opts } = applyCsv(EMPTY, csv);
    expect(opts).toMatchObject({ type: 'cafe', area: 'Old Town', phone: '+971 4 123 4567', email: 'hello@cornerbean.example', address: '12 Market Lane, Old Town' });
    expect(content({ ...BASE, ...opts }).items).toEqual(c.items);
    expect(content({ ...BASE, ...opts }).hours).toEqual(c.hours);
    expect(content({ ...BASE, ...opts }).social).toEqual(c.social);
    // A cell that starts like a formula is written guarded and read back as typed.
    const evil = toCsv(content({ ...BASE, area: '=HYPERLINK("x")', items: '=1+1 | 5' }));
    expect(evil).toContain(`brand,area,"'=HYPERLINK(""x"")"`);
    expect(applyCsv(EMPTY, evil).opts.area).toBe('=HYPERLINK("x")');
  });
  it('an empty brief still makes pages, with no placeholder section', () => {
    const g = generate(EMPTY);
    expect(g.results.length).toBeGreaterThan(0);
    for (const r of g.results) expect(r.cand.key.map(s => s.split(':')[0])).toEqual(expect.arrayContaining(['nav', 'hero', 'cta', 'foot']));
    for (const r of g.results) expect(r.cand.key.every(s => /^(nav|hero|cta|foot):/.test(s))).toBe(true);
  });
});
