// The TextHeads interface (part 5): the part 1 heads implement it, and their verdicts match the heads called directly.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { loadTextHead, predictText } from '@/engines/textheads/heads';
import { hashedHeads, UNSURE, type TextHeads } from '@/engines/textheads/interface';
import { answerSpan } from '@/tools/rag/answer';
import HEADS from '@/engines/sitegen/heads.json';

const DIR = 'public/models/v1/blink-8M-lite';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const embed = (t: string[]) => model.embed(t);
const heads = { section: loadTextHead((HEADS as Record<string, unknown>).section), page: loadTextHead((HEADS as Record<string, unknown>).page) };

describe('TextHeads interface', () => {
  const th: TextHeads = hashedHeads(heads, embed, answerSpan);
  it('classify gives every task a label and p, and "unsure" under the threshold', async () => {
    for (const t of ['Fresh croissants every morning from 7am.', 'Book a check-up online in two minutes.', 'xyz']) {
      const out = await th.classify(t);
      expect(Object.keys(out).sort()).toEqual(['page', 'section']);
      for (const [task, r] of Object.entries(out)) {
        const d = predictText(heads[task as 'section'], t, embed([t])[0]!);
        expect(r.p).toBeCloseTo(d.p, 6);
        expect(r.label).toBe(d.p >= heads[task as 'section'].sure ? d.label : UNSURE);
      }
    }
    expect(Object.keys(await th.classify('Hello', ['page']))).toEqual(['page']);
  });
  it('answer copies a span or gives null', async () => {
    const passages = [{ text: 'Standard shipping takes 2 to 4 business days.', src: 'a.md', loc: 'para 1' }];
    expect(await th.answer('How long does shipping take?', passages)).toEqual({ span: '2 to 4 business days', p: 1 });
    expect(await th.answer('Do you sell printers?', passages)).toEqual({ span: null, p: 0 });
  });
});
