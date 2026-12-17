// Makes blink-8M-lite (Sebin, interim upgrade Part 2, 2026-12-16): a pruned blink-8M for the Website maker and other
// text tools. File search keeps the full blink-8M.
//   npx vitest run -c scripts/sitegen/vitest.config.ts scripts/sitegen/blink-lite.train.ts
// Rows kept, in their original order: every single-character token (ids 0 to 1630, so any word can still be spelled),
// the next 15,000 tokens of the vocabulary (a WordPiece vocabulary lists its tokens roughly by frequency, so these
// stand in for the 15k most common English tokens; no word-frequency list is downloaded), the special token [UNK], and
// every token the training text uses (scripts/sitegen/out/rows.json, written by rows.train.ts; no test set is read).
// Stored int8 with one scale per row (max |value| / 127). Licence: MIT, as blink-8M (models/blink-8M.LICENSE).
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { it } from 'vitest';
import { readSafetensors } from '@/engines/static-embed';
import { makeTokenizer, specFromTokenizerJson } from '@/engines/static-embed/tokenizer';

const SRC = 'public/models/v1/blink-8M', OUT = 'public/models/v1/blink-8M-lite';
const CHARS = 1631, COMMON = 15000;

it('writes blink-8M-lite', () => {
  const wb = fs.readFileSync(`${SRC}/model.safetensors`);
  const { table, rows, dim } = readSafetensors(wb.buffer.slice(wb.byteOffset, wb.byteOffset + wb.length) as ArrayBuffer);
  const tj = JSON.parse(fs.readFileSync(`${SRC}/tokenizer.json`, 'utf8')) as { model: { vocab: Record<string, number> }; added_tokens: { id: number }[] };
  const tok = makeTokenizer(specFromTokenizerJson(tj));
  const keep = new Set<number>();
  for (let i = 0; i < Math.min(rows, CHARS + COMMON); i++) keep.add(i);
  for (const a of tj.added_tokens) keep.add(a.id);
  const texts = (JSON.parse(fs.readFileSync('scripts/sitegen/out/rows.json', 'utf8')) as { rows: { text: string }[] }).rows.map(r => r.text);
  let fromData = 0;
  for (const t of texts) for (const id of tok.encode(t)) if (!keep.has(id)) { keep.add(id); fromData++; }
  const ids = [...keep].sort((a, b) => a - b), newId = new Map(ids.map((id, i) => [id, i]));
  // Tokenizer: same settings, vocabulary cut to the kept tokens and renumbered in the same order.
  const vocab: Record<string, number> = {};
  for (const [t, id] of Object.entries(tj.model.vocab)) { const n = newId.get(id); if (n !== undefined) vocab[t] = n; }
  const tj2 = { ...tj, model: { ...tj.model, vocab }, added_tokens: tj.added_tokens.map(a => ({ ...a, id: newId.get(a.id)! })) };
  // Weights: int8 rows, one F32 scale per row.
  const q = new Int8Array(ids.length * dim), sc = new Float32Array(ids.length);
  ids.forEach((id, r) => {
    let m = 0; for (let j = 0; j < dim; j++) m = Math.max(m, Math.abs(table[id * dim + j]!));
    const s = m > 0 ? m / 127 : 1; sc[r] = s;
    for (let j = 0; j < dim; j++) q[r * dim + j] = Math.max(-127, Math.min(127, Math.round(table[id * dim + j]! / s)));
  });
  const eBytes = q.byteLength, header = {
    __metadata__: { source: 'minishlab/blink-8M (MIT), pruned and int8 by scripts/sitegen/blink-lite.train.ts' },
    embeddings: { dtype: 'I8', shape: [ids.length, dim], data_offsets: [0, eBytes] },
    scales: { dtype: 'F32', shape: [ids.length], data_offsets: [eBytes, eBytes + sc.byteLength] },
  };
  let h = Buffer.from(JSON.stringify(header)); const pad = (8 - (h.length % 8)) % 8; h = Buffer.concat([h, Buffer.alloc(pad, 0x20)]);
  const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(h.length));
  const bin = Buffer.concat([len, h, Buffer.from(q.buffer), Buffer.from(sc.buffer)]);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/model.safetensors`, bin);
  fs.writeFileSync(`${OUT}/tokenizer.json`, JSON.stringify(tj2));
  for (const f of ['config.json', 'modules.json']) fs.copyFileSync(`${SRC}/${f}`, `${OUT}/${f}`);
  const sha = (f: string) => createHash('sha256').update(fs.readFileSync(`${OUT}/${f}`)).digest('hex');
  console.log('rows', ids.length, 'from data', fromData, 'bytes', bin.length, fs.statSync(`${OUT}/tokenizer.json`).size,
    JSON.stringify(Object.fromEntries(['config.json', 'model.safetensors', 'modules.json', 'tokenizer.json'].map(f => [f, sha(f)]))));
});
