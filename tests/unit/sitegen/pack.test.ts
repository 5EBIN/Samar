// Website maker export (group 11, part 6F): pages, pictures inline or in images/, the zip, the products CSV.
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { content } from '@/engines/sitegen/gen';
import { INLINE_MAX, packSite, productsCsv, readProductsCsv, siteEntries, sitePictures, tailwindTheme } from '@/engines/sitegen/pack';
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
    expect(Object.keys(z).sort()).toEqual([...s.pages.map(p => `${p.slug}.html`), 'LICENSE.txt', 'robots.txt'].sort());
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
