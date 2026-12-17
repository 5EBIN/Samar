import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectType, parseMarkdown, parseOutline, SLIDE_TYPES, typedSlides, type SlideType } from '@/tools/slides/outline';

const SET = JSON.parse(fs.readFileSync('tests/fixtures/slides/types.json', 'utf8')) as Record<string, string[]>;
const DOC = fs.readFileSync('docs/slide-maker.md', 'utf8');
const DOC_OUTLINE = /## 4\. Outline format[\s\S]*?```\n([\s\S]*?)```/.exec(DOC)![1]!;

describe('slide maker outline', () => {
  it('reads the example outline in docs/slide-maker.md §4 with the expected types', () => {
    const deck = parseMarkdown(DOC_OUTLINE);
    expect(deck.title).toBe('Deck title');
    expect(deck.subtitle).toBe('Subtitle line (optional)');
    expect(typedSlides(deck).map(s => s.type)).toEqual(['title', 'text', 'list', 'quote', 'number', 'steps', 'comparison', 'chart', 'image']);
  });

  it('slide-type rules reach precision ≥ 95% per type on the labelled set', () => {
    const pred: [SlideType, SlideType][] = [];
    for (const [label, snippets] of Object.entries(SET)) {
      if (label.startsWith('_')) continue;
      for (const s of snippets) { const d = parseMarkdown(s); expect(d.slides).toHaveLength(1); pred.push([label as SlideType, detectType(d.slides[0]!)]); }
    }
    for (const t of SLIDE_TYPES.filter(t => t !== 'title')) {
      const said = pred.filter(p => p[1] === t), right = said.filter(p => p[0] === t);
      expect.soft(said.length ? right.length / said.length : 1, `${t}: ${said.filter(p => p[0] !== t).map(p => p[0]).join(',')}`).toBeGreaterThanOrEqual(0.95);
      expect.soft(right.length / pred.filter(p => p[0] === t).length, `${t} recall`).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('a forced type always wins, and type never depends on length or count', () => {
    expect(detectType(parseMarkdown('## Why\ntype: quote\n- a\n- b').slides[0]!)).toBe('quote');
    const list = (n: number, w: number) => parseMarkdown(`## T\n${Array.from({ length: n }, () => '- ' + 'word '.repeat(w)).join('\n')}`).slides[0]!;
    for (const [n, w] of [[1, 1], [3, 5], [30, 50]] as const) expect(detectType(list(n, w))).toBe('list');
    const text = (w: number) => parseMarkdown(`## T\n${'word '.repeat(w)}`).slides[0]!;
    expect(detectType(text(2))).toBe('text'); expect(detectType(text(2000))).toBe('text');
  });

  it('speaker notes, sub-headings and plain-text / CSV outlines', () => {
    const s = parseMarkdown('# D\n\n## A\n### Sub\nBody\n> say this\n> and this').slides[0]!;
    expect(s.notes).toEqual(['say this', 'and this']);
    expect(s.blocks).toEqual([{ kind: 'h3', text: 'Sub' }, { kind: 'p', text: 'Body' }]);
    const plain = parseOutline('My deck\nA subtitle\n\nFirst slide\nhello\n\nSecond\n- a\n- b', 'text');
    expect([plain.title, plain.subtitle, plain.slides.map(x => x.title)]).toEqual(['My deck', 'A subtitle', ['First slide', 'Second']]);
    const csv = parseOutline('slide,type,title,body\n0,title,Deck,Sub\n1,,Steps,"1. a\n2. b"\n2,quote,Said,=cmd()', 'csv');
    expect(csv.title).toBe('Deck');
    expect(typedSlides(csv).map(x => x.type)).toEqual(['title', 'steps', 'quote']);
    expect(csv.slides[1]!.blocks).toEqual([{ kind: 'p', text: '=cmd()' }]); // stays text
  });
});
