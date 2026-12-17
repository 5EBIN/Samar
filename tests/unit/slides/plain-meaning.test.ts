import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { parseMarkdown } from '@/tools/slides/outline';
import { plainToMarkdown } from '@/tools/slides/plain';
import { meaningHints } from '@/tools/slides/plain-meaning';

// The shipped blink-8M files, as the slide maker loads them in the browser.
const w = fs.readFileSync('public/models/v1/blink-8M/model.safetensors');
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.byteLength) as ArrayBuffer, JSON.parse(fs.readFileSync('public/models/v1/blink-8M/tokenizer.json', 'utf8')));
const embed = async (t: string[]) => model.embed(t);
const slides = async (text: string) => parseMarkdown(plainToMarkdown(text, await meaningHints(text, embed))).slides;

describe('slide maker: the meaning model reads what the rules leave open', () => {
  it('puts heading-less paragraphs on the same subject on one slide, and different subjects on their own', async () => {
    const text = ['Garden notes', '',
      'Tomatoes need six hours of sun and deep watering twice a week. Stake tomatoes early so the stems do not snap.', '',
      'Cherry tomatoes ripen faster than beefsteak tomatoes. Pick tomatoes when they are fully red.', '',
      'Compost adds nutrients to the soil. Turn the compost pile every two weeks so it heats up.', '',
      'Kitchen scraps and dry leaves make good compost. Keep meat out of the compost bin.', '',
      'Our team meeting moved to Thursday. Please bring the budget sheet.'].join('\n');
    const rules = parseMarkdown(plainToMarkdown(text)).slides, meant = await slides(text);
    expect(rules.length).toBe(5);
    expect(meant.length).toBe(3);
    expect(meant[0]!.blocks.filter(b => b.kind === 'p').length).toBe(2);
  });

  it('keeps the first sentence unless another is clearly closer to the paragraph, and never a sentence that leans on the one before', async () => {
    const [s] = await slides('Deck\n\nThanks for reading so far. Solar panels on the school roof cut the power bill for the school by a third. Solar panels paid for themselves in four years.');
    expect(s!.blocks[0]).toEqual({ kind: 'p', text: 'Solar panels on the school roof cut the power bill for the school by a third.' });
    expect(s!.notes).toEqual(['Thanks for reading so far. Solar panels paid for themselves in four years.']);
    const [t] = await slides('Deck\n\nClassifiers trained on EEG data are often tested with block-wise splits. This is called subject-level leakage and the leakage hides in the splits.');
    expect(t!.blocks[0]).toEqual({ kind: 'p', text: 'Classifiers trained on EEG data are often tested with block-wise splits.' });
  });

  it('only chooses text: with headings and no long paragraphs the outline is the rules\' outline', async () => {
    const text = 'Deck\n\nSETUP\n\n    Farms:      12\n    Sensors:    3\n    Radio:      LoRa\n\nRESULTS\n\n    Vegetables   11\n    Orchard      9\n    Grain        7\n';
    expect(plainToMarkdown(text, await meaningHints(text, embed))).toBe(plainToMarkdown(text));
  });
});
