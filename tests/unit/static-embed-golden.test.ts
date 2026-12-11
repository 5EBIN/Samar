// The browser adapter must reproduce the official Python Model2Vec vectors (Sebin's golden test, models/golden/).
// Changed from the uploaded version only in where the files live: the model is self-hosted under public/models/v1/blink-8M,
// and the lock file pins its sha256. The pass bar is unchanged: cosine > 0.999, and a zero vector stays zero.
import { test, expect } from 'vitest';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { loadStaticModel, cosine } from '../../engines/static-embed';

test('blink-8M matches Python model2vec', async () => {
  const dir = 'public/models/v1/blink-8M';
  const w = fs.readFileSync(`${dir}/model.safetensors`);
  const realFetch = globalThis.fetch;
  // Model files load through core/model-store.ts, which takes only same-origin /models/ URLs and real Responses.
  globalThis.fetch = (async (u: string) => u === '/models/v1/test/tok'
    ? new Response(fs.readFileSync(`${dir}/tokenizer.json`, 'utf8'))
    : new Response(new Uint8Array(w))) as never;
  try {
    const m = await loadStaticModel({ tokenizerUrl: '/models/v1/test/tok', weightsUrl: '/models/v1/test/w', sha256: crypto.createHash('sha256').update(w).digest('hex') });
    const g = JSON.parse(fs.readFileSync('models/golden/blink-8M.golden.json', 'utf8'));
    const out = m.embed(g.s);
    g.v.forEach((ref: number[], i: number) => {
      const r = Float32Array.from(ref), norm = Math.hypot(...ref);
      if (norm === 0) expect(Math.hypot(...out[i]!)).toBe(0);
      else expect(cosine(out[i]!, r)).toBeGreaterThan(0.999);
    });
  } finally { globalThis.fetch = realFetch; }
});
