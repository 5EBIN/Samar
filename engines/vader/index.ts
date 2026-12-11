// VADER adapter (Hutto & Gilbert 2014; MIT lexicon and rules, see LICENSE). Runs in the worker.
// The rules live in vader.cjs, which is checked against Python vaderSentiment on 30 golden sentences.
import VADER from './vader.cjs';
import LEX from './lexicon.json';
import { checkAbort, EngineError, type Engine } from '../types';

export type VaderScore = { compound: number; why: [string, number][] };
export type VaderInput = { op: 'score'; texts: string[] } | { op: 'valence'; words: string[] };
export type VaderOutput = { scores?: VaderScore[]; vals?: number[] };

const lex = LEX as Record<string, number>;
const MAX_TEXTS = 250_000;
const MAX_CHARS = 60_000_000;
let model: ReturnType<typeof VADER> | null = null;

export const vader: Engine<VaderInput, VaderOutput> = {
  id: 'vader',
  license: 'MIT',
  runtime: 'js',
  async load() { model ??= VADER(lex); },
  async run(input, _opts, signal, progress) {
    await vader.load();
    if (input.op === 'valence') {
      if (!Array.isArray(input.words) || input.words.length > MAX_TEXTS) throw new EngineError('Too many words at once.');
      return { vals: input.words.map(w => (typeof w === 'string' && Object.prototype.hasOwnProperty.call(lex, w) ? lex[w]! : 0)) };
    }
    if (input.op !== 'score' || !Array.isArray(input.texts)) throw new EngineError('Unknown operation');
    if (input.texts.length > MAX_TEXTS || input.texts.reduce((n, t) => n + (typeof t === 'string' ? t.length : Infinity), 0) > MAX_CHARS) throw new EngineError('Too much text to score at once.');
    const scores: VaderScore[] = [];
    for (let i = 0; i < input.texts.length; i++) {
      if (i % 2000 === 0) { checkAbort(signal); progress?.(i / input.texts.length); }
      scores.push(model!.score(input.texts[i]!));
    }
    return { scores };
  },
};
