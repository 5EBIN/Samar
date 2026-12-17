import { describe, expect, it } from 'vitest';
import { ART_KINDS } from '@/engines/sitegen/art';
import { FAMILY_SPECS } from '@/engines/sitegen/look';
import { textWidth } from '@/engines/text-layout/layout';
import { artShapes, heroShapes, shapePath, type ArtColours } from '@/tools/slides/art';
import { artColours, contrast, FAMILIES, layoutDeck, makeLook, paletteOf, type ArtItem, type TextItem } from '@/tools/slides/deck';
import { parseMarkdown, typedSlides } from '@/tools/slides/outline';

const HERO_FX = ['bold', 'playful', 'organic', 'retro'];
const COL = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`a${i}`, '#123456'])) as ArtColours;
const deck = typedSlides(parseMarkdown('# Northside Clinic\nCare close to home\n\n## Why customers come back\n- Same-day visits\n\n---\n## Part two\n'));

describe('landing-page artwork on slides (Sebin, 12-17)', () => {
  it('every kind, cropped into wide and tall boxes, stays inside its box and draws the same twice', () => {
    for (const kind of ART_KINDS) for (const box of [{ x: 768, y: 0, w: 512, h: 720 }, { x: 0, y: 504, w: 1280, h: 216 }]) {
      const a = artShapes(kind, 'seed', box, COL), b = artShapes(kind, 'seed', box, COL);
      expect(a.length, kind).toBeGreaterThan(0);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      for (const sh of a) for (const r of sh.rings) for (const [x, y] of r) {
        expect(x).toBeGreaterThanOrEqual(box.x - 0.06); expect(x).toBeLessThanOrEqual(box.x + box.w + 0.06);
        expect(y).toBeGreaterThanOrEqual(box.y - 0.06); expect(y).toBeLessThanOrEqual(box.y + box.h + 0.06);
      }
      expect(shapePath(a[0]!)).toMatch(/^M[\d. L-]+Z?/);
    }
  });

  it('another seed draws another picture', () => {
    const box = { x: 0, y: 0, w: 400, h: 300 };
    expect(JSON.stringify(artShapes('blobs', 'a', box, COL))).not.toBe(JSON.stringify(artShapes('blobs', 'b', box, COL)));
  });

  it('title and section slides in every family carry their family\'s artwork, clear of every text box; colours are hex', () => {
    for (const f of FAMILIES) for (const dark of [false, true]) {
      const look = makeLook(f, { dark }), d = layoutDeck(deck, look);
      expect(Object.values(artColours(look)).every(c => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
      for (const s of d.slides.filter(s => s.type === 'title' || s.type === 'section')) {
        // The artwork panel is the last art item; a title slide of a family with a hero effect has that effect first
        // (behind the text, by design), and no other slide has one (12-17 "Add backgrounds").
        const art = s.items.filter((i): i is ArtItem => i.kind === 'art');
        expect(art, `${f} ${s.type}`).toHaveLength(s.type === 'title' && HERO_FX.includes(f) ? 2 : 1);
        for (const t of s.items.filter((i): i is TextItem => i.kind === 'text')) {
          const a = art[art.length - 1]!, overlap = t.x < a.x + a.w && a.x < t.x + t.w && t.y < a.y + a.h && a.y < t.y + t.h;
          expect(overlap, `${f} ${s.type}: text over artwork`).toBe(false);
        }
      }
      // Card icons (12-17) are drawn as art items marked icon; the landing page's artwork stays on title and section slides.
      for (const s of d.slides.filter(s => s.type !== 'title' && s.type !== 'section')) expect(s.items.some(i => i.kind === 'art' && !i.icon)).toBe(false);
    }
    expect(Object.values(FAMILY_SPECS).every(s => s.art.every(k => (ART_KINDS as readonly string[]).includes(k)))).toBe(true);
  });

  it('headline letter spacing: width grows by the tracking once per character, and titles carry it', () => {
    const base = textWidth('Northside', 'DM Sans/700', 100), tracked = textWidth('Northside', 'DM Sans/700', 100, -0.03);
    expect(tracked).toBeCloseTo(base - 9 * 3, 6);
    const d = layoutDeck(deck, makeLook('swiss'));
    const title = d.slides[0]!.items.find((i): i is TextItem => i.kind === 'text' && i.role === 'title')!;
    expect(title.track).toBeLessThan(0);
  });
  it('backgrounds as on the landing page: hero tint on the title, deep colour on sections, content slides alternate', () => {
    const long = typedSlides(parseMarkdown('# Northside Clinic\nCare close to home\n\n## One\n- a\n\n## Two\n- b\n\n## Three\n- c\n\n---\n## Part two\n'));
    for (const f of FAMILIES) for (const dark of [false, true]) {
      const look = makeLook(f, { dark }), pal = paletteOf(look), d = layoutDeck(long, look);
      for (const s of d.slides) {
        const want = s.type === 'title' ? (f === 'organic' ? pal.bg : pal.soft) : s.type === 'section' ? pal.deep : s.index % 2 ? pal.alt : pal.bg;
        expect(s.bg, `${f} ${dark} ${s.index} ${s.type}`).toBe(want);
      }
      const sec = d.slides.find(s => s.type === 'section')!, t = sec.items.find((i): i is TextItem => i.kind === 'text' && i.role === 'title')!;
      expect(t.colour).toBe('#ffffff');
      expect(contrast(t.colour, sec.bg), `${f} ${dark}`).toBeGreaterThanOrEqual(3);
      // a cached layout that moves to another position takes the colour of its new position
      const m = new Map<string, ReturnType<typeof layoutDeck>['slides']>(), cache = { getSync: (k: string) => m.get(k), setSync: (k: string, v: ReturnType<typeof layoutDeck>['slides']) => void m.set(k, v) };
      expect(layoutDeck(long, look, cache).slides[2]!.bg).toBe(pal.bg);
      const moved = layoutDeck([long[0]!, long[2]!], look, cache);
      expect(moved.reused).toBe(2);
      expect(moved.slides[1]!.bg).toBe(pal.alt);
    }
  });

  it('hero effects stay inside their box, draw the same twice, and only the four landing-page families have one', () => {
    const box = { x: 0, y: 0, w: 768, h: 720 }, col = { acc: '#112233', sec: '#445566', soft: '#778899' };
    for (const f of FAMILIES) {
      const a = heroShapes(f, box, col);
      expect(a.length > 0, f).toBe(HERO_FX.includes(f));
      expect(JSON.stringify(a)).toBe(JSON.stringify(heroShapes(f, box, col)));
      for (const sh of a) {
        expect(sh.opacity ?? 1).toBeLessThanOrEqual(0.35);
        for (const r of sh.rings) for (const [x, y] of r) { expect(x).toBeGreaterThanOrEqual(-0.06); expect(x).toBeLessThanOrEqual(768.06); expect(y).toBeGreaterThanOrEqual(-0.06); expect(y).toBeLessThanOrEqual(720.06); }
      }
    }
  });
});
