import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import crypto from 'node:crypto';
import lock from '../../models.lock.json';
import { INTEGRITY_FAILED } from '../../engines/types';
import { buildStaticModel, f16, hamming, loadStaticModel, readSafetensors, staticEmbed, toBits, cosine } from '../../engines/static-embed';
import { makeTokenizer, normalize, preTokenize, specFromTokenizerJson } from '../../engines/static-embed/tokenizer';

const DIR = 'public/models/v1/blink-8M';
const tokJson = JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8'));
const tok = makeTokenizer(specFromTokenizerJson(tokJson));
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

/** A safetensors file with one tensor. */
function safetensors(dtype: string, shape: number[], data: Uint8Array, meta?: Record<string, string>) {
  const header: Record<string, unknown> = { emb: { dtype, shape, data_offsets: [0, data.length] } };
  if (meta) header.__metadata__ = meta;
  const h = Buffer.from(JSON.stringify(header));
  const len = Buffer.alloc(8); len.writeBigUInt64LE(BigInt(h.length));
  return ab(Buffer.concat([len, h, Buffer.from(data)]));
}

describe('models.lock.json', () => {
  it('pins every served blink-8M file, and the files match', () => {
    const served = fs.readdirSync(DIR).sort();
    expect(served).toEqual(Object.keys(lock['blink-8M'].files).sort());
    for (const f of served) expect(sha(fs.readFileSync(`${DIR}/${f}`)), f).toBe((lock['blink-8M'].files as Record<string, string>)[f]);
    expect(sha(fs.readFileSync('models/blink-8M.README.md'))).toBe(lock['blink-8M'].card['README.md']);
  });
  it('the model licence is on the allow-list and the config matches what the engine assumes', () => {
    expect(lock['blink-8M'].license).toBe('mit');
    const cfg = JSON.parse(fs.readFileSync(`${DIR}/config.json`, 'utf8'));
    expect(cfg.normalize).toBe(true);
    expect(cfg.hidden_dim).toBe(256);
  });
});

describe('WordPiece tokenizer', () => {
  it('reads only the tokenizer kinds it supports', () => {
    expect(() => specFromTokenizerJson({ ...tokJson, model: { ...tokJson.model, type: 'BPE' } })).toThrow('Unsupported tokenizer');
    expect(() => specFromTokenizerJson({ ...tokJson, normalizer: { type: 'NFC' } })).toThrow('Unsupported tokenizer');
    expect(specFromTokenizerJson(tokJson).stripAccents).toBe(true); // null follows lowercase
  });
  it('normalises like BertNormalizer', () => {
    const s = { cleanText: true, handleChineseChars: true, stripAccents: true, lowercase: true };
    expect(normalize('Café\u0000 Naïve\tX​', s)).toBe('cafe naive x');
    expect(normalize('中文', s)).toBe(' 中  文 ');
    expect(normalize('ÅB', { ...s, stripAccents: false, lowercase: false })).toBe('ÅB');
  });
  it('splits punctuation into its own words', () => {
    expect(preTokenize('hello,world! (a)')).toEqual(['hello', ',', 'world', '!', '(', 'a', ')']);
    expect(preTokenize('¿qué?')).toEqual(['¿', 'qué', '?']);
    expect(preTokenize('a b')).toEqual(['a', 'b']);
  });
  it('encodes words with ## continuations, and unknown or overlong words as [UNK]', () => {
    const v = tokJson.model.vocab as Record<string, number>;
    expect(tok.encode('Gift card?')).toEqual([v.gift, v.card, v['?']]);
    expect(tok.encode('a'.repeat(101))).toEqual([tok.unkId]);
    expect(tok.encode('x [UNK] y')).toEqual([v.x, tok.unkId, v.y]);
    const pieces = tok.encode('tokenizers');
    expect(pieces.length).toBeGreaterThan(1);
    const byId = Object.fromEntries(Object.entries(v).map(([k, i]) => [i, k]));
    expect(pieces.map(i => byId[i]).join('').replace(/##/g, '')).toBe('tokenizers');
  });
});

describe('safetensors', () => {
  it('reads F16 and I8 tables', () => {
    const half = new Uint16Array([0x3c00, 0xc000, 0x3800, 0]); // 1, -2, 0.5, 0
    expect(Array.from(readSafetensors(safetensors('F16', [2, 2], new Uint8Array(half.buffer))).table)).toEqual([1, -2, 0.5, 0]);
    const q = new Int8Array([127, -127]);
    const r = readSafetensors(safetensors('I8', [1, 2], new Uint8Array(q.buffer), { scale: '0.5' }));
    expect(Array.from(r.table)).toEqual([63.5, -63.5]);
    expect(f16(0x7c00)).toBe(Infinity);
  });
  it('refuses damaged or unsupported files', () => {
    expect(() => readSafetensors(new ArrayBuffer(4))).toThrow('Not a weights file');
    expect(() => readSafetensors(safetensors('F32', [2, 2], new Uint8Array(8)))).toThrow('damaged');
    expect(() => readSafetensors(safetensors('BF16', [1, 2], new Uint8Array(4)))).toThrow('Unsupported dtype');
    expect(() => readSafetensors(safetensors('F32', [4], new Uint8Array(16)))).toThrow('No 2-D tensor');
    const big = Buffer.alloc(16); big.writeBigUInt64LE(10n ** 12n);
    expect(() => readSafetensors(ab(big))).toThrow('Not a weights file');
  });
});

describe('static model', () => {
  const tiny = () => {
    // vocab: [UNK]=0, a=1, b=2 ; rows: 0 -> (9,9), a -> (1,0), b -> (0,1)
    const tj = { ...tokJson, added_tokens: [{ id: 0, content: '[UNK]' }], model: { ...tokJson.model, vocab: { '[UNK]': 0, a: 1, b: 2 } } };
    return buildStaticModel(safetensors('F32', [3, 2], new Uint8Array(new Float32Array([9, 9, 1, 0, 0, 1]).buffer)), tj);
  };
  it('mean-pools known tokens, drops [UNK], and L2-normalises', () => {
    const m = tiny();
    const [ab2, only, none] = m.embed(['a b zzz', 'a a', 'zzz']);
    expect(Array.from(ab2!).map(x => +x.toFixed(6))).toEqual([0.707107, 0.707107]);
    expect(Array.from(only!)).toEqual([1, 0]);
    expect(Array.from(none!)).toEqual([0, 0]);
  });
  it('refuses a weights or tokenizer file that does not match its hash', async () => {
    const w = fs.readFileSync(`${DIR}/model.safetensors`), t = fs.readFileSync(`${DIR}/tokenizer.json`);
    const real = globalThis.fetch;
    // Model files load through core/model-store.ts, which takes only same-origin /models/ URLs and real Responses.
    const W = '/models/v1/test/w', T = '/models/v1/test/t';
    globalThis.fetch = (async (u: string) => new Response(new Uint8Array(u === W ? w : t))) as never;
    try {
      await expect(loadStaticModel({ weightsUrl: W, tokenizerUrl: T, sha256: '0'.repeat(64) })).rejects.toThrow(INTEGRITY_FAILED);
      await expect(loadStaticModel({ weightsUrl: W, tokenizerUrl: T, sha256: sha(w), tokenizerSha256: '0'.repeat(64) })).rejects.toThrow(INTEGRITY_FAILED);
      const m = await loadStaticModel({ weightsUrl: W, tokenizerUrl: T, sha256: sha(w), tokenizerSha256: sha(t) });
      const [x, y, z] = m.embed(['How do refunds work?', 'Refunds go back to the original card.', 'Book a table for two']);
      expect(cosine(x!, y!)).toBeGreaterThan(cosine(x!, z!));
    } finally { globalThis.fetch = real; }
  });
  it('the engine refuses unknown operations and oversized input before loading anything', async () => {
    await expect(staticEmbed.run({ op: 'nope' } as never, {})).rejects.toThrow('Unknown operation');
    await expect(staticEmbed.run({ op: 'embed', texts: Array(20001).fill('a') }, {})).rejects.toThrow('Too much text');
    await expect(staticEmbed.run({ op: 'embed', texts: [{}] as never }, {})).rejects.toThrow('Too much text');
  });
  it('binary codes and Hamming distance', () => {
    const a = toBits(Float32Array.from([1, -1, 1, 0, 0, 0, 0, 0, 2]));
    expect(Array.from(a)).toEqual([0b101, 1]);
    expect(hamming(a, toBits(Float32Array.from([-1, -1, 1, 0, 0, 0, 0, 0, -2])))).toBe(2);
  });
});
