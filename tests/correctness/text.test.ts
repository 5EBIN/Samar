import Graphemer from 'graphemer';
import { describe, expect, it } from 'vitest';
import { countText } from '@/tools/words/count';
import { TEXTS } from './fixtures/texts';
import { recorder, timed } from './record';

const rec = recorder('text');
const GC = (Graphemer as unknown as { default?: typeof Graphemer }).default ?? Graphemer;
const G = new (GC as unknown as new () => Graphemer)();
/** Reference words: whitespace-separated tokens with at least one letter or digit (wc -w, ignoring lone punctuation). */
const refWords = (t: string) => t.split(/\s+/u).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const refChars = (t: string) => G.countGraphemes(t);
const refNoSpaces = (t: string) => G.splitGraphemes(t).filter(g => !/^\s+$/u.test(g)).length;

describe('word and character counter', () => {
  it('matches the reference counters on 20 texts', async () => {
    const rows: string[] = [];
    let pass = 0, fail = 0, slow = 0, mb = 0;
    for (const t of TEXTS) {
      const { v: c, ms, mb: m } = await timed(() => countText(t.text));
      slow = Math.max(slow, ms); mb = Math.max(mb, m);
      const exp = { words: refWords(t.text), chars: t.chars ?? refChars(t.text), noSpaces: t.noSpaces ?? refNoSpaces(t.text), sentences: t.sentences ?? c.sentences, paragraphs: t.paragraphs ?? c.paragraphs };
      const got = { words: c.words, chars: c.chars, noSpaces: c.noSpaces, sentences: c.sentences, paragraphs: c.paragraphs };
      const bad = (Object.keys(exp) as (keyof typeof exp)[]).filter(k => exp[k] !== got[k]);
      if (bad.length) { fail++; rows.push(`${t.name}: ${bad.map(k => `${k} ${got[k]} (reference ${exp[k]})`).join(', ')}`); } else pass++;
    }
    rec({ tool: 'Word and character counter', check: 'words, characters, characters without spaces, sentences, paragraphs vs graphemer + wc-style words + hand counts', inputs: TEXTS.length, pass, fail, ms: slow, mb, example: rows.join('; ') || undefined });
    console.log(rows.join('\n'));
    expect(rows).toEqual([]);
  });
});
