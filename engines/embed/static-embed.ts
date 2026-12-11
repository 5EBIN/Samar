// Engine adapter: static (Model2Vec-style) embeddings, e.g. minishlab blink-8M, in the browser.
// A static model = tokenizer + one embedding table. Embedding = mean of the token rows, then L2-normalise.
// Runs in the worker host. No generative model, no network after the files are cached.
//
// Golden-tested 2026-12-11 against Python model2vec 0.12.1 on minishlab/blink-8M (see models/golden/).
// Re-run tests/unit/embed-golden.test.ts (M2; needs @huggingface/transformers and the model under public/models/v1) whenever the model, tokenizer library or this file changes.
import { PreTrainedTokenizer } from '@huggingface/transformers'; // Apache-2.0; tokenizer only, built from tokenizer.json (Model2Vec repos ship no tokenizer_config.json)

export interface StaticModelFiles {
  tokenizerUrl: string;        // self-hosted tokenizer.json
  weightsUrl: string;          // self-hosted model.safetensors
  sha256: string;              // verified before use (invariant I8)
  tensor?: string;             // tensor name; default: the only 2-D tensor in the file
  maxLength?: number;          // config.json max_length (blink-8M: 8192)
}

export interface StaticEmbedder { dim: number; embed(texts: string[]): Float32Array[]; }

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Minimal safetensors reader: 8-byte little-endian header length, JSON header, then raw tensor bytes.
function readSafetensors(buf: ArrayBuffer, name?: string) {
  const n = Number(new DataView(buf).getBigUint64(0, true));
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  const key = name ?? Object.keys(header).find(k => k !== '__metadata__' && header[k].shape.length === 2);
  if (!key) throw new Error('No 2-D tensor in weights file');
  const { dtype, shape: [rows, dim], data_offsets: [a, b] } = header[key];
  const start = 8 + n + a, bytes = buf.slice(start, 8 + n + b);
  let table: Float32Array;
  if (dtype === 'F32') table = new Float32Array(bytes);
  else if (dtype === 'F16') { const u = new Uint16Array(bytes); table = new Float32Array(u.length); for (let i = 0; i < u.length; i++) table[i] = f16(u[i]); }
  // UNTESTED: no int8 model has been checked against Python Model2Vec yet; add a golden test before shipping one.
  else if (dtype === 'I8') { const q = new Int8Array(bytes); table = new Float32Array(q.length); const s = Number(header.__metadata__?.scale ?? 1 / 127); for (let i = 0; i < q.length; i++) table[i] = q[i] * s; }
  else throw new Error('Unsupported dtype ' + dtype);
  return { table, rows, dim };
}
function f16(h: number) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * 2 ** -14 * (m / 1024) : e === 31 ? (m ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + m / 1024); }

export async function loadStaticModel(f: StaticModelFiles): Promise<StaticEmbedder> {
  const buf = await (await fetch(f.weightsUrl)).arrayBuffer();
  if ((await sha256Hex(buf)) !== f.sha256) throw new Error('Model file failed its integrity check');
  const { table, rows, dim } = readSafetensors(buf, f.tensor);
  const tj = await (await fetch(f.tokenizerUrl)).json();
  const tok = new PreTrainedTokenizer(tj, {});
  // Model2Vec drops the unknown token when pooling; match it (golden test: long unknown strings embed to zero).
  const unkId: number | undefined = tj.model?.unk_token != null ? tj.model.vocab?.[tj.model.unk_token] : undefined;
  const maxLen = f.maxLength ?? 8192;
  return {
    dim,
    embed(texts) {
      return texts.map(t => {
        const ids: number[] = (tok.encode(t, { add_special_tokens: false }) as number[]).slice(0, maxLen).filter(id => id !== unkId);
        const v = new Float32Array(dim);
        let n = 0;
        for (const id of ids) { if (id < 0 || id >= rows) continue; const o = id * dim; for (let j = 0; j < dim; j++) v[j] += table[o + j]; n++; }
        if (n) { let s = 0; for (let j = 0; j < dim; j++) { v[j] /= n; s += v[j] * v[j]; } s = Math.sqrt(s) || 1; for (let j = 0; j < dim; j++) v[j] /= s; }
        return v;
      });
    },
  };
}

// Binary codes for fast search (sign bit per dimension), then rescore the top hits with the float vectors.
export const toBits = (v: Float32Array) => { const b = new Uint8Array(Math.ceil(v.length / 8)); v.forEach((x, i) => { if (x > 0) b[i >> 3] |= 1 << (i & 7); }); return b; };
export const hamming = (a: Uint8Array, b: Uint8Array) => { let d = 0; for (let i = 0; i < a.length; i++) { let x = a[i] ^ b[i]; while (x) { x &= x - 1; d++; } } return d; };
export const cosine = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
