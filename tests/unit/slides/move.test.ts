import { describe, expect, it } from 'vitest';
import { H, layoutDeck, makeLook, W } from '@/tools/slides/deck';
import { applyMoves, boxOf, clampMove, moveGroups } from '@/tools/slides/move';
import { parseMarkdown, typedSlides } from '@/tools/slides/outline';

const OUT = [
  '# Deck', 'Sub', '',
  '## Three things', '- Fast: no upload', '- Private: on device', '- Free: no account', '',
  '## A vs B', '| | A | B |', '| --- | --- | --- |', '| Cost | low | high |', '| Speed | slow | fast |', '',
  '## Spend', 'chart: bar', '| Item | Cost |', '| --- | --- |', '| Pumps | 40 |', '| Training | 10 |', '',
  '## Plain', 'One line of text.',
].join('\n');

describe('slide maker: moving text, boxes and tables by hand', () => {
  const deck = layoutDeck(typedSlides(parseMarkdown(OUT)), makeLook('minimal'));
  const of = (title: string) => deck.slides.find(s => s.items.some(i => i.kind === 'text' && i.role === 'title' && i.paras.flat().some(l => l.text.includes(title))))!;

  it('recognises the title, each card with its text, a table and a chart as groups', () => {
    const kinds = (t: string) => moveGroups(of(t)).map(g => g.kind).sort();
    const cards = moveGroups(of('Three things'));
    expect(cards.filter(g => g.kind === 'box').length).toBeGreaterThanOrEqual(1);
    for (const g of cards.filter(g => g.kind === 'box')) expect(g.idx.length).toBeGreaterThan(1);
    expect(kinds('A vs B')).toContain('table');
    expect(kinds('Spend')).toContain('chart');
    expect(kinds('Plain')).toEqual(['text', 'text']);
  });

  it('never puts one item in two groups or moves the background art, decoration or picture box', () => {
    for (const s of deck.slides) {
      const all = moveGroups(s).flatMap(g => g.idx);
      expect(new Set(all).size).toBe(all.length);
      for (const k of all) { const i = s.items[k]!; expect(i.kind === 'picture' || ((i.kind === 'rect' || i.kind === 'ellipse') && !!i.deco)).toBe(false); }
    }
  });

  it('moves every part of a group by the same offset and leaves the rest alone', () => {
    const s = of('Three things'), g = moveGroups(s).find(x => x.kind === 'box')!;
    const m = applyMoves(s, { [g.id]: { dx: 30, dy: -20 } });
    s.items.forEach((it, k) => {
      const a = boxOf(it), b = boxOf(m.items[k]!);
      if (g.idx.includes(k)) expect([b.x - a.x, b.y - a.y]).toEqual([30, -20]); else expect(b).toEqual(a);
    });
    expect(applyMoves(s, {})).toBe(s);
  });

  it('keeps a moved group on the slide', () => {
    const g = { x: 100, y: 100, w: 200, h: 100 };
    expect(clampMove(g, { dx: -500, dy: 5000 })).toEqual({ dx: -100, dy: H - 200 });
    expect(clampMove(g, { dx: 5000, dy: -500 })).toEqual({ dx: W - 300, dy: -100 });
  });

  it('gives the same ids for the same slide, so an offset stays with its text', () => {
    const s = of('A vs B');
    expect(moveGroups(s).map(g => g.id)).toEqual(moveGroups(s).map(g => g.id));
  });
});
