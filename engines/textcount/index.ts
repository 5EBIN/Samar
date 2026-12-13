// Text counting for the word counter, run in the worker so a large paste never blocks the page (Sebin, 2026-12-13).
// Localkit's own code (tools/words/count.ts) over the browser's Intl.Segmenter; no library.
import { countText, type Counts } from '@/tools/words/count';
import { checkAbort, EngineError, type Engine } from '../types';

export type TextCountInput = { op: 'count'; text: string };
export const MAX_CHARS = 25_000_000;

export const textcount: Engine<TextCountInput, Counts> = {
  id: 'textcount',
  license: 'MIT',
  runtime: 'js',
  async load() {},
  async run(input, _opts, signal) {
    if (input?.op !== 'count' || typeof input.text !== 'string') throw new EngineError('Unknown operation');
    if (input.text.length > MAX_CHARS) throw new EngineError('Too much text to count at once.');
    checkAbort(signal);
    return countText(input.text);
  },
};
