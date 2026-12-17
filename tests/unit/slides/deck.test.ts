import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkDeck, checkSlide } from '@/tools/slides/checks';
import { FAMILIES, layoutDeck, makeLook, MIN, poissonDisk, type TextItem } from '@/tools/slides/deck';
import { parseMarkdown, typedSlides } from '@/tools/slides/outline';

const DOC = fs.readFileSync('docs/slide-maker.md', 'utf8');
const OUTLINE = /## 4\. Outline format[\s\S]*?```\n([\s\S]*?)```/.exec(DOC)![1]! + '\n---\n## Part two\n';
const slides = typedSlides(parseMarkdown(OUTLINE));

describe('slide layouts', () => {
  it('every family, light and dark: the example deck passes every check', () => {
    const bad: string[] = [];
    for (const f of FAMILIES) for (const dark of [false, true]) {
      const d = layoutDeck(slides, makeLook(f, { dark }));
      for (const x of checkDeck(d.slides)) bad.push(`${f}${dark ? ' dark' : ''} slide ${x.slide} (${d.slides[x.slide - 1]!.type}): ${x.check} ${x.detail}`);
    }
    expect(bad).toEqual([]);
  });

  it('one layout per type per family, and the same input always lays out the same', () => {
    for (const f of FAMILIES) {
      const a = layoutDeck(slides, makeLook(f)), b = layoutDeck(slides, makeLook(f));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      for (const s of a.slides) expect(s.layoutId).toBe(`${f}:${s.type}`);
    }
    const src = fs.readFileSync('tools/slides/deck.ts', 'utf8');
    expect(src.match(/layoutId = /g)).toHaveLength(1);
    expect(src).toContain('layoutId = `${c.look.family}:${s.type}`');
  });

  it('design-around: tenfold text keeps the layout, shrinks to the minimum, then splits with the same layout', () => {
    const one = typedSlides(parseMarkdown('## Why customers come back\n- Same-day appointments\n- Parking at the door\n- Reminders by text'))[0]!;
    const items = one.blocks[0]!.kind === 'ul' ? one.blocks[0]!.items : [];
    const big = { ...one, blocks: [{ kind: 'ul' as const, items: Array.from({ length: 10 }, () => items.map(i => `${i}, ${i.toLowerCase()} and more of the same`)).flat() }] };
    for (const f of FAMILIES) {
      const small = layoutDeck([one], makeLook(f)).slides, grown = layoutDeck([big], makeLook(f)).slides;
      expect(small).toHaveLength(1);
      expect(grown.length).toBeGreaterThan(1);
      for (const s of grown) {
        expect(s.layoutId).toBe(small[0]!.layoutId);
        const body = s.items.find((i): i is TextItem => i.kind === 'text' && i.role === 'body')!;
        expect(body.size).toBeGreaterThanOrEqual(MIN.body);
      }
      expect(grown.map(s => s.part[1])).toEqual(grown.map(() => grown.length));
      expect(checkDeck(grown).filter(x => x.check === 'overflow' || x.check === 'min-size')).toEqual([]);
    }
  });

  it('reordering slides changes no slide\'s layout', () => {
    const a = layoutDeck(slides, makeLook('swiss')).slides, b = layoutDeck([...slides].reverse(), makeLook('swiss')).slides;
    const byTitle = (xs: typeof a) => new Map(xs.map(s => [JSON.stringify(s.items.filter(i => i.kind !== 'ellipse')), s.layoutId]));
    expect([...byTitle(b).values()].sort()).toEqual([...byTitle(a).values()].sort());
  });

  it('decorations: Poisson-disk points keep their distance and stay off text boxes', () => {
    const box = { x: 300, y: 200, w: 600, h: 300 }, r = 100;
    const pts = poissonDisk('seed', r, [box]);
    expect(pts.length).toBeGreaterThan(5);
    expect(poissonDisk('seed', r, [box])).toEqual(pts);
    for (const [x, y] of pts) expect(x < box.x - 24 || x > box.x + box.w + 24 || y < box.y - 24 || y > box.y + box.h + 24).toBe(true);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1])).toBeGreaterThanOrEqual(r - 1e-6);
  });

  it('checks catch hand-made bad slides: low contrast, overflow, small type, off-balance, ragged edges', () => {
    const line = (w: number) => [{ text: 'x', width: w }];
    const t = (o: Partial<TextItem>): TextItem => ({ kind: 'text', role: 'body', x: 80, y: 80, w: 400, h: 100, face: 'DM Sans/400', size: 24, lineHeight: 1.3, colour: '#222222', align: 'left', paras: [line(200)], gap: 0, ...o });
    const slide = (items: TextItem[], type: 'text' | 'title' = 'text') => ({ layoutId: 'x', type, index: 0, part: [1, 1] as [number, number], bg: '#ffffff', items, notes: [], warnings: [] });
    const kinds = (items: TextItem[], type?: 'title') => checkSlide(slide(items, type), 1).map(f => f.check);
    expect(kinds([t({ colour: '#dddddd' })])).toContain('contrast');
    expect(kinds([t({ paras: [line(200), line(200), line(200), line(200)] })])).toContain('overflow');
    expect(kinds([t({ size: 12 })])).toContain('min-size');
    expect(kinds([t({ x: 1100, y: 600, w: 160, h: 100, paras: [line(150)] })])).toContain('balance');
    expect(kinds([t({ x: 100, align: 'center', w: 300 })], 'title')).toContain('symmetry');
    expect(kinds([80, 140, 200, 260].map(x => t({ x, y: 80 + x, paras: [line(100)] })))).toContain('alignment');
    expect(kinds([t({ x: 340, y: 300, w: 600, align: 'left', paras: [line(560)] })])).toEqual([]);
  });
});
