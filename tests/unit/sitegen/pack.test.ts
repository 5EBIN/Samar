// Website maker export (group 11, part 6F): pages, pictures inline or in images/, the zip, the products CSV.
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { content, toCsv } from '@/engines/sitegen/gen';
import { parseCsv } from '@/lib/csv';
import { generate } from '@/engines/sitegen/landing';
import { INLINE_MAX, noticeText, packSite, readContentCsv, productsCsv, readProductsCsv, siteEntries, sitePictures, tailwindTheme, withPictures } from '@/engines/sitegen/pack';
import { renderSite, siteDesigns, type ProductIn, type SiteIn } from '@/engines/sitegen/site';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';

const base = (b: typeof CLINIC) => content({ ...b.opts, extra: b.extra });
const built = (b: typeof CLINIC, more: Partial<SiteIn> = {}, pick = 0) => renderSite(siteDesigns({ brief: b.opts, ...more }, base(b)), pick);
/** A picture of n bytes (not a real WebP: the export only moves the bytes). */
const pic = (n: number, seed: number) => {
  const u = Buffer.alloc(n);
  for (let i = 0; i < n; i++) u[i] = (i * 31 + seed * 17) & 255;
  return { src: 'data:image/webp;base64,' + u.toString('base64'), w: 800, h: 600, alt: '' };
};
const prods = (n: number, img: (i: number) => ProductIn['img'] = () => null): ProductIn[] =>
  Array.from({ length: n }, (_, i) => ({ name: `Item ${i + 1}`, price: `AED ${10 + i}`, note: i % 2 ? '=SUM(A1)' : '', img: img(i), tag: '', order: '' }));
const sha = (u: Uint8Array) => createHash('sha256').update(u).digest('hex');

describe('site export (6F)', () => {
  it('the same brief gives a byte-identical zip twice', () => {
    for (const b of [CLINIC, CAFE]) {
      const one = packSite(built(b, { privacy: true }), 'x'), two = packSite(built(b, { privacy: true }), 'x');
      expect(one.kind).toBe('zip');
      expect(sha(one.bytes)).toBe(sha(two.bytes));
    }
  });
  it('the zip holds every page, robots.txt, the licence note, and sitemap.xml only with a site address', () => {
    const s = built(CAFE), z = unzipSync(packSite(s, 'cafe').bytes);
    expect(Object.keys(z).sort()).toEqual([...s.pages.map(p => `${p.slug}.html`), 'LICENSE.txt', 'README.md', 'content.csv', 'robots.txt'].sort());
    const withUrl = unzipSync(packSite(built(CAFE, { url: 'https://example.com' }), 'cafe').bytes);
    expect(Object.keys(withUrl)).toContain('sitemap.xml');
    expect(new TextDecoder().decode(z['LICENSE.txt']!)).toContain('CC0 1.0');
  });
  it('entry dates are fixed', () => {
    const u = packSite(built(CLINIC), 'c').bytes;
    // Local file headers: signature PK\x03\x04, then mod time and date at offsets 10 and 12.
    const dv = new DataView(u.buffer, u.byteOffset);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint16(12, true)).toBe(((2000 - 1980) << 9) | (1 << 5) | 1);
  });
  it('pictures stay inline up to 2 MB in all, and move to images/ past that', () => {
    const small = built(CAFE, { products: prods(5, i => pic(1000, i)) });
    const e1 = siteEntries(small);
    expect(e1.inline).toBe(true);
    expect(e1.files.some(([n]) => n.startsWith('images/'))).toBe(false);
    const big = built(CAFE, { products: prods(5, i => pic(Math.ceil(INLINE_MAX / 4), i)) });
    const e2 = siteEntries(big);
    expect(e2.inline).toBe(false);
    const names = e2.files.map(([n]) => n).filter(n => n.startsWith('images/'));
    expect(names.sort()).toEqual(['images/item-1.webp', 'images/item-2.webp', 'images/item-3.webp', 'images/item-4.webp', 'images/item-5.webp']);
    const menu = new TextDecoder().decode(e2.files.find(([n]) => n === 'menu.html')![1]);
    expect(menu).toContain('src="images/item-1.webp"');
    expect(menu).not.toContain('data:image');
    // The picture bytes in the zip are the user's own.
    const z = unzipSync(packSite(big, 'c').bytes);
    expect(sha(z['images/item-3.webp']!)).toBe(sha(Buffer.from(pic(Math.ceil(INLINE_MAX / 4), 2).src.split(',')[1]!, 'base64')));
  });
  it('exports never carry the preview drop targets', () => {
    for (const s of [built(CAFE, { products: prods(4, i => pic(500, i)) }), built(CAFE, { products: prods(4, i => pic(INLINE_MAX, i)) })]) {
      for (const [n, b] of siteEntries(s).files) if (n.endsWith('.html')) expect(new TextDecoder().decode(b), n).not.toContain('data-slot');
    }
  });
  it('a one-page site with inline pictures is a single HTML file', () => {
    const one = built({ ...CAFE, opts: { ...CAFE.opts, items: '', audience: '', hours: '', address: '', area: '', phone: '', email: '' } }, { form: null });
    expect(one.pages.length).toBe(1);
    const p = packSite(one, 'cafe');
    expect(p.kind).toBe('html');
    expect(p.name).toBe('cafe.html');
    expect(new TextDecoder().decode(p.bytes)).toMatch(/^<!doctype html>/);
  });
  it('pictures are named by slot, and the same picture twice is one file', () => {
    const same = pic(700, 9);
    const s = built(CAFE, { products: prods(3, () => same) });
    expect(sitePictures(s).map(p => p.name)).toEqual(['images/item-1.webp']);
  });
});

describe('products CSV (6F)', () => {
  it('one row per product with the picture file name; formula cells are guarded', () => {
    const s = built(CAFE, { products: prods(3, i => (i === 1 ? pic(300, i) : null)) });
    const lines = productsCsv(s).trim().split('\n');
    expect(lines[0]).toBe('name,price,note,tag,order,image');
    expect(lines).toHaveLength(4);
    expect(lines[2]).toBe("Item 2,AED 11,'=SUM(A1),,,images/item-2.webp");
    expect(lines[1]).toBe('Item 1,AED 10,,,,');
  });
});

describe('products CSV round trip (6F)', () => {
  it('export, then import, gives the same products; pictures come back by name', () => {
    const ps = prods(6, i => (i === 2 ? pic(300, i) : null)).map((x, i) => ({ ...x, tag: i < 3 ? 'Hot' : 'Cold', order: i === 0 ? 'tel:+97140000000' : '' }));
    const s = built(CAFE, { products: ps });
    const back = readProductsCsv(productsCsv(s), ps);
    expect(back.skipped).toBe(0);
    expect(back.products).toEqual(ps);
  });
  it('rows with a bad order link or no name are skipped and counted', () => {
    const r = readProductsCsv('name,price,order\nTea,5,javascript:alert(1)\n,3,\nCake,9,\n', []);
    expect(r.products.map(x => x.name)).toEqual(['Cake']);
    expect(r.skipped).toBe(2);
  });
  it('a CSV without a name column is refused', () => expect(() => readProductsCsv('a,b\n1,2\n', [])).toThrow(/name/));
});

describe('design tokens as a Tailwind theme (6F)', () => {
  it('has every colour token and the type steps, and nothing that closes the block early', () => {
    const s = built(CLINIC), t = tailwindTheme(s.pages[0]!.page);
    expect(t).toMatch(/^\/\*[^]*\*\/\n@theme \{\n/);
    for (const k of ['bg', 'alt', 'ink', 'mute', 'acc', 'on', 'deep', 'line', 'soft']) expect(t).toContain(`--color-${k}: `);
    expect(t).toContain('--text-step-4: ');
    expect(t.match(/[{}]/g)).toEqual(['{', '}']);
  });
});

describe('drop-to-replace (6E)', () => {
  const slots = (b: ReturnType<typeof built>) => b.pages.flatMap(p => JSON.stringify(p.page.tree).match(/"data-slot":"[a-z0-9-]+"/g) ?? []);
  const gal = [pic(500, 1), pic(500, 2), pic(500, 3)];
  const withGallery = (b: typeof CLINIC, pick: number) => renderSite(siteDesigns({ brief: b.opts }, { ...base(b), gallery: gal }), pick);
  it('marks only picture heroes, gallery photos and product pictures, and the landing generator gets none', () => {
    const seen = new Set<string>();
    for (const b of [CLINIC, CAFE]) for (let k = 0; k < 6; k++) for (const s of slots(withGallery(b, k))) seen.add(s.split(':')[1]!.replaceAll('"', ''));
    expect([...seen].every(s => /^(?:hero|gallery-[1-9]|item-\d+)$/.test(s))).toBe(true);
    expect(seen.has('hero')).toBe(true);
    expect(seen.has('gallery-1')).toBe(true);
    // The landing generator (no site) never marks anything, with photos or without.
    for (const b of [CLINIC, CAFE]) for (const media of [null, { photos: gal, logo: null }]) {
      const g = generate(b.opts, b.extra, media as never);
      expect(g.results.some(r => JSON.stringify(r.page.tree).includes('"data-slot"'))).toBe(false);
    }
    // A design whose hero has no picture box has no hero target.
    for (const b of [CLINIC, CAFE]) for (let k = 0; k < 6; k++) {
      const s = withGallery(b, k), hero = JSON.stringify(s.pages[0]!.page.tree).includes('"data-slot":"hero"');
      expect(hero).toBe(['split', 'art'].includes(s.home.fp.hero));
    }
  });
  it('a dropped picture replaces the hero artwork and one gallery photo in that option only; exports drop the marks', () => {
    let k = 0, s = withGallery(CAFE, 0);
    while (!JSON.stringify(s.pages[0]!.page.tree).includes('"data-slot":"hero"') && k < 5) s = withGallery(CAFE, ++k);
    const mine = pic(700, 9), photo2 = pic(600, 8);
    const out = withPictures(s, { hero: mine, 'gallery-2': photo2, 'item-1': pic(10, 1) });
    const home = JSON.stringify(out.pages[0]!.page.tree);
    expect(home).toContain(mine.src);
    expect(home).not.toMatch(/"class":"art/);
    const all = out.pages.map(p => JSON.stringify(p.page.tree)).join('');
    if (all.includes('"data-slot":"gallery-2"')) { expect(all).toContain(photo2.src); expect(all).not.toContain(gal[1]!.src); expect(all).toContain(gal[0]!.src); }
    // The original is untouched (another option, or "Use artwork again", is the plain build).
    expect(JSON.stringify(s.pages[0]!.page.tree)).not.toContain(mine.src);
    // item-N is not an option slot: a product's picture is changed on its row.
    expect(withPictures(s, { 'item-1': pic(10, 1) })).toBe(s);
    const z = unzipSync(packSite(out, 'cafe').bytes);
    const html = Object.entries(z).filter(([n]) => n.endsWith('.html')).map(([, u]) => new TextDecoder().decode(u)).join('');
    expect(html).not.toContain('data-slot');
    const files = Object.keys(z);
    expect(files.some(f => f.startsWith('images/hero.')) || html.includes(mine.src)).toBe(true);
  });
});

// Round 12 part 3: putting the site online, and changing it later through content.csv.
describe('README, content.csv and NOTICE in the HTML export (part 3)', () => {
  const dec = (u: Uint8Array | undefined) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(u!);
  it('README names every page, the four free hosts, your own domain and the update steps, and says we host nothing', () => {
    const s = built(CAFE), z = unzipSync(packSite(s, 'cafe').bytes), r = dec(z['README.md']);
    for (const p of s.pages) expect(r).toContain(`\`${p.slug}.html\``);
    for (const h of ['https://app.netlify.com/drop', 'Cloudflare Pages', 'GitHub Pages', 'Vercel', 'Use your own domain', 'Update the site later', 'Import content CSV'])
      expect(r).toContain(h);
    expect(r).toMatch(/Localkit does not host your site and never uploads anything/);
    expect(r).not.toContain('NOTICE.txt'); // none given, so none promised
  });
  it('content.csv is the Content CSV the tool exports, and NOTICE.txt comes only with notices', () => {
    const s = built(CLINIC), z = unzipSync(packSite(s, 'c', { notices: ['Font: X\n\nOFL'] }).bytes);
    expect(dec(z['content.csv'])).toBe('\uFEFF' + toCsv(s.content));
    expect(dec(z['NOTICE.txt'])).toBe(noticeText(['Font: X\n\nOFL']));
    expect(dec(z['README.md'])).toContain('NOTICE.txt');
  });
});

describe('content CSV back into the Website maker (part 3)', () => {
  const o = CAFE.opts;
  const cur: ProductIn[] = [
    { name: 'Flat white', price: 'AED 16', note: '', tag: 'Popular', order: 'tel:+97140000000', img: pic(200, 1) },
    { name: 'Banana bread', price: 'AED 14', note: 'Baked daily', tag: '', order: '', img: null },
  ];
  const csvFor = (prods: ProductIn[]) => '\uFEFF' + toCsv(built(CAFE, { products: prods }).content);
  it('round trip: same words in, same brief and products out (pictures, tags and order links kept by name)', () => {
    const r = readContentCsv(csvFor(cur), o, cur);
    expect(r.products).toEqual(cur);
    expect(r.opts.name).toBe(built(CAFE, { products: cur }).content.name);
    expect(r.skipped).toBe(0);
  });
  it('edited words come through: headline, a price, a renamed product (which loses its picture), a new product', () => {
    const rows = parseCsv(csvFor(cur).slice(1)).map(r => {
      if (r[0] === 'hero' && r[1] === 'headline') return [r[0], r[1], 'New headline'];
      if (r[0] === 'item 1' && r[1] === 'price') return [r[0], r[1], 'AED 18'];
      if (r[0] === 'item 2' && r[1] === 'name') return [r[0], r[1], 'Carrot cake'];
      return r;
    });
    rows.push(['item 3', 'name', '=HYPERLINK("x")'], ['item 3', 'price', 'AED 9']);
    const text = rows.map(r => r.map(c => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
    const r = readContentCsv(text, o, cur);
    expect(r.opts.tag).toBe('New headline');
    expect(r.products!.map(p => [p.name, p.price, !!p.img, p.order])).toEqual([
      ['Flat white', 'AED 18', true, 'tel:+97140000000'], ['Carrot cake', 'AED 14', false, ''], ['=HYPERLINK("x")', 'AED 9', false, '']]);
  });
  it('the formula guard comes off again; a CSV with no item rows leaves the products alone', () => {
    const guarded = toCsv({ ...built(CAFE, { products: [{ ...cur[1]!, name: '=1+1' }] }).content });
    expect(guarded).toContain("'=1+1");
    expect(readContentCsv(guarded, o, []).products![0]!.name).toBe('=1+1');
    const noItems = 'section,field,text\nhero,headline,Hello\n';
    expect(readContentCsv(noItems, o, cur).products).toBeNull();
  });
  it('landing-page rows the Website maker has no place for are counted, not read; other CSVs are refused', () => {
    const text = 'section,field,text\nbrand,name,Cafe\nstat 1,value,10\nstat 1,label,Years\nfaq 1,question,Q\nfaq 1,answer,A\n';
    expect(readContentCsv(text, o, cur).ignored).toBe(2);
    expect(() => readContentCsv('name,price\nTea,5\n', o, cur)).toThrow(/not a content CSV/);
  });
});
