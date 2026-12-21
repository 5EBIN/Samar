// The Website maker's café sample (Samar, Sebin 2026-12-21): its default six designs are the demo café's
// (A, C, D, E and F) plus one more, and its photo files match the shapes the placeholders promise.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { build, designs } from '@/tools/sitemaker/tool';
import { hasSamplePhotos, siteNotices } from '@/tools/sitemaker/notices';
import { fpText } from '@/engines/sitegen/compose';
import { DEFAULTS } from '@/engines/sitegen/landing';
import { CAFE_BRIEF, CAFE_EXTRAS, CAFE_HOME, CAFE_PRODUCTS, SAMPLE_PHOTO_NOTE, SAMPLE_SRCS, type SamplePic } from '@/tools/sitemaker/cafe-sample';
import { SAMPLE_PHOTO_CREDITS } from '@/tools/sitemaker/cafe-credits';

const img = (p: SamplePic) => ({ src: p.lqip, w: p.w, h: p.h, alt: '' });
const site = (pics: boolean) => ({
  brief: { ...DEFAULTS, ...CAFE_BRIEF, items: '' },
  products: CAFE_PRODUCTS.map(x => ({ name: x.name, price: x.price, note: x.note, tag: x.tag, order: '', img: pics ? img(x.pic) : null })),
  extras: CAFE_EXTRAS.map(x => ({ head: x.head, lines: x.text.split('\n'), page: x.page, type: x.type })),
  form: '', off: [], privacy: false, url: null,
});
const heads = (d: ReturnType<typeof designs>) => d.results.map(r => fpText(r.fp, r.order).split(' · ').slice(0, 2).join(' · '));

describe('café sample', () => {
  it('opens on the demo café designs: E, A, F, D, the extra Organic card, C', () => {
    const d = designs(site(true), { photos: [img(CAFE_HOME)], logo: null });
    expect(heads(d)).toEqual(['Menu board · Boutique-warm', 'Local card · Boutique-warm', 'Split story · Organic', 'Colour bands · Playful', 'Local card · Organic', 'Timeline · Bold']);
  });
  it('product pictures do not change the six designs, so they can arrive after the page opens', () => {
    const a = designs(site(true), { photos: [img(CAFE_HOME)], logo: null }), b = designs(site(false), { photos: [img(CAFE_HOME)], logo: null });
    expect(heads(b)).toEqual(heads(a));
  });
  it('every photo file exists, is WebP, has the placeholder shape and stays small', async () => {
    let total = 0;
    for (const p of [CAFE_HOME, ...CAFE_PRODUCTS.map(x => x.pic)]) {
      const buf = fs.readFileSync(`public/samples/cafe/${p.file}`);
      const m = await sharp(buf).metadata();
      expect([m.format, m.width, m.height], p.file).toEqual(['webp', p.w, p.h]);
      expect(p.lqip).toMatch(/^data:image\/webp;base64,/);
      total += buf.length;
    }
    expect(total).toBeLessThan(450_000);
    expect(fs.readdirSync('public/samples/cafe').length).toBe(18);
  });
  it('every product photo has a credit line', () => {
    expect(SAMPLE_PHOTO_CREDITS).toHaveLength(17);
    expect(SAMPLE_PHOTO_CREDITS.every(c => c.source.startsWith('https://commons.wikimedia.org/wiki/File:'))).toBe(true);
  });
  it('an export that still holds sample photos says so in its notices; one without them does not', () => {
    for (const p of [CAFE_HOME, ...CAFE_PRODUCTS.map(x => x.pic)]) SAMPLE_SRCS.add(p.lqip);
    const withPics = build(designs(site(true), { photos: [img(CAFE_HOME)], logo: null }), 0);
    expect(hasSamplePhotos(withPics)).toBe(true);
    expect(siteNotices(withPics, [], 'fonts/ folder').some(n => n.includes(SAMPLE_PHOTO_NOTE))).toBe(true);
    const own = { src: 'data:image/webp;base64,AAAA', w: 800, h: 600, alt: '' };
    const without = build(designs(site(false), { photos: [own], logo: null }), 0);
    expect(hasSamplePhotos(without)).toBe(false);
    expect(siteNotices(without, [], 'fonts/ folder').some(n => n.includes(SAMPLE_PHOTO_NOTE))).toBe(false);
  });
});
