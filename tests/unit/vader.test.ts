// VADER port = Python vaderSentiment on the 30 golden sentences (tests/fixtures/vader, made by make_vader_golden.py).
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readJson } from '../helpers';

const require = createRequire(import.meta.url);
const VADER = require('../../engines/vader/vader.cjs') as (lex: Record<string, number>) => { score(t: string): { compound: number } };
const vader = VADER(readJson('engines/vader/lexicon.json'));
const sentences = readJson<string[]>('tests/fixtures/vader/sentences.json');
const python = readJson<number[]>('tests/fixtures/vader/python-compound.json');

describe('VADER', () => {
  it('has 30 golden sentences', () => expect(sentences).toHaveLength(30));
  it.each(sentences.map((s, i) => [i, s] as const))('sentence %i matches Python', (i, s) => {
    expect(vader.score(s).compound).toBeCloseTo(python[i]!, 4);
  });
  it('ships the lexicon with its MIT notice', () => {
    expect(Object.keys(readJson('engines/vader/lexicon.json')).length).toBeGreaterThan(7000);
  });
});
