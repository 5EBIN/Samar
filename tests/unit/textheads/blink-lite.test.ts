// blink-8M-lite (Sebin, interim upgrade Part 2): pruned vs full blink-8M must agree on at least 99% of labels on the
// eval sets (section type and page, "unsure" counted as a label), otherwise it ships nothing.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { buildStaticModel, cosine } from '@/engines/static-embed';
import { loadTextHead } from '@/engines/textheads/heads';
import { placeBlock, type Heads } from '@/engines/sitegen/place';
import { PAGE_SETS, type PageKind } from '@/engines/sitegen/route';
import HEADS from '@/engines/sitegen/heads.json';

const load = (dir: string) => {
  const w = fs.readFileSync(`${dir}/model.safetensors`);
  return buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${dir}/tokenizer.json`, 'utf8')));
};
const full = load('public/models/v1/blink-8M'), lite = load('public/models/v1/blink-8M-lite');
const heads: Heads = { section: loadTextHead(HEADS.section), page: loadTextHead(HEADS.page) };
const FILES = fs.readdirSync('tests/fixtures/sitemaker').filter(f => /^(sections|routing)-(dev|test.*)\.json$/.test(f));

it('blink-8M-lite agrees with blink-8M on ≥ 99% of labels on the eval sets', () => {
  let n = 0, same = 0, minCos = 1, sumCos = 0; const diff: string[] = [];
  for (const f of FILES) {
    const xs = (JSON.parse(fs.readFileSync(`tests/fixtures/sitemaker/${f}`, 'utf8')) as { items: { text: string; set?: keyof typeof PAGE_SETS }[] }).items;
    const a = full.embed(xs.map(x => x.text)), b = lite.embed(xs.map(x => x.text));
    xs.forEach((x, i) => {
      const set: readonly PageKind[] = x.set ? PAGE_SETS[x.set] : ['home'];
      const p = placeBlock(x.text, a[i]!, set, heads), q = placeBlock(x.text, b[i]!, set, heads);
      const c = cosine(a[i]!, b[i]!); minCos = Math.min(minCos, c); sumCos += c;
      for (const [u, v] of [[p.type, q.type], [p.page, q.page]] as const) { n++; if (u === v) same++; else diff.push(`${f}: ${u}→${v}: ${x.text}`); }
    });
  }
  console.log(`agreement ${same}/${n} = ${((same / n) * 100).toFixed(2)}%; cosine full vs lite: mean ${(sumCos / (n / 2)).toFixed(4)}, min ${minCos.toFixed(4)}${diff.length ? '\n  ' + diff.join('\n  ') : ''}`);
  expect(same / n).toBeGreaterThanOrEqual(0.99);
});
