// The stored int8 heads give the same probabilities in JS (engines/textheads/heads.ts) as in the Python trainer
// (scripts/sitegen/heads_train.py), on dev rows embedded here with blink-8M.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { loadTextHead, predictText } from '@/engines/textheads/heads';
import HEADS from '@/engines/sitegen/heads.json';

const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
type P = { task: 'section' | 'page'; text: string; allow: string[] | null; probs: number[] };
const items = (JSON.parse(fs.readFileSync('tests/fixtures/sitemaker/heads-parity.json', 'utf8')) as { items: P[] }).items;

it('JS heads match the Python trainer on 40 dev rows (within 1e-4)', () => {
  expect(items.length).toBe(40);
  const heads = { section: loadTextHead(HEADS.section), page: loadTextHead(HEADS.page) };
  const vs = model.embed(items.map(x => x.text));
  items.forEach((x, i) => {
    const r = predictText(heads[x.task], x.text, vs[i]!, x.allow ?? undefined);
    heads[x.task].classes.forEach((c, k) => expect(Math.abs(r.probs[c]! - x.probs[k]!), `${x.task} ${c}: ${x.text}`).toBeLessThan(1e-4));
  });
});
