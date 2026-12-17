// Engine adapter: static (Model2Vec) embeddings with minishlab blink-8M (MIT), in the worker.
// A static model is a tokenizer plus one embedding table. An embedding is the mean of the token rows, then L2-normalised.
// The model files are self-hosted under /models/v1 and checked against models.lock.json before use.
// Golden-tested against Python model2vec 0.12.1 (tests/unit/static-embed-golden.test.ts, models/golden/).
import MODELS from '../../.generated/models.json';
import { fetchModel } from '@/core/model-store';
import lock from '../../models.lock.json';
import { checkAbort, EngineError, IntegrityError, isIntegrityError, type Engine } from '../types';
import { makeTokenizer, specFromTokenizerJson } from './tokenizer';

export interface StaticModelFiles {
  tokenizerUrl: string;        // self-hosted tokenizer.json
  weightsUrl: string;          // self-hosted model.safetensors
  sha256: string;              // model.safetensors, verified before use
  tokenizerSha256?: string;    // tokenizer.json, verified before use when given
  tensor?: string;             // tensor name; default: the only 2-D tensor in the file
  maxLength?: number;          // config.json max_length (blink-8M: 8192)
}

export interface StaticEmbedder { dim: number; embed(texts: string[]): Float32Array[]; }

async function sha256Hex(buf: ArrayBuffer | Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf as BufferSource);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Minimal safetensors reader: 8-byte little-endian header length, JSON header, then raw tensor bytes. */
export function readSafetensors(buf: ArrayBuffer, name?: string) {
  if (buf.byteLength < 8) throw new Error('Not a weights file');
  const n = Number(new DataView(buf).getBigUint64(0, true));
  if (n <= 0 || n > buf.byteLength - 8 || n > 1e8) throw new Error('Not a weights file');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as Record<string, { dtype: string; shape: number[]; data_offsets: [number, number] }> & { __metadata__?: Record<string, string> };
  const key = name ?? Object.keys(header).find(k => k !== '__metadata__' && k !== 'scales' && header[k]!.shape.length === 2);
  const t = key ? header[key] : undefined;
  if (!t || t.shape.length !== 2) throw new Error('No 2-D tensor in weights file');
  const [rows, dim] = t.shape as [number, number];
  const [a, b] = t.data_offsets;
  const width = t.dtype === 'F32' ? 4 : t.dtype === 'F16' ? 2 : t.dtype === 'I8' ? 1 : 0;
  if (!width) throw new Error('Unsupported dtype ' + t.dtype);
  if (b - a !== rows * dim * width || 8 + n + b > buf.byteLength) throw new Error('Weights file is damaged');
  const bytes = buf.slice(8 + n + a, 8 + n + b);
  let table: Float32Array;
  if (t.dtype === 'F32') table = new Float32Array(bytes);
  else if (t.dtype === 'F16') { const u = new Uint16Array(bytes); table = new Float32Array(u.length); for (let i = 0; i < u.length; i++) table[i] = f16(u[i]!); }
  // int8: one scale per row from an F32 tensor named "scales" (blink-8M-lite, Sebin's interim upgrade Part 2), else
  // one scale for the table. blink-8M-lite is checked against full blink-8M by tests/unit/textheads/blink-lite.test.ts.
  else {
    const q = new Int8Array(bytes); table = new Float32Array(q.length);
    const sc = header.scales;
    if (sc) {
      if (sc.dtype !== 'F32' || sc.shape.length !== 1 || sc.shape[0] !== rows || sc.data_offsets[1] - sc.data_offsets[0] !== rows * 4 || 8 + n + sc.data_offsets[1] > buf.byteLength) throw new Error('Weights file is damaged');
      const s = new Float32Array(buf.slice(8 + n + sc.data_offsets[0], 8 + n + sc.data_offsets[1]));
      for (let r = 0; r < rows; r++) for (let j = 0; j < dim; j++) table[r * dim + j] = q[r * dim + j]! * s[r]!;
    } else { const s = Number(header.__metadata__?.scale ?? 1 / 127); for (let i = 0; i < q.length; i++) table[i] = q[i]! * s; }
  }
  return { table, rows, dim };
}
export function f16(h: number) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * 2 ** -14 * (m / 1024) : e === 31 ? (m ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + m / 1024); }

/** int(np.median(token lengths)), as Model2Vec computes it for its character pre-truncation. */
function medianTokenLength(vocab: Record<string, number>): number {
  const lens = Object.entries(vocab).sort((x, y) => x[1] - y[1]).map(([t]) => Array.from(t).length).sort((x, y) => x - y);
  const m = lens.length >> 1;
  return Math.trunc(lens.length % 2 ? lens[m]! : (lens[m - 1]! + lens[m]!) / 2);
}

export function buildStaticModel(weights: ArrayBuffer, tokenizerJson: unknown, opts: { tensor?: string; maxLength?: number } = {}): StaticEmbedder {
  const { table, rows, dim } = readSafetensors(weights, opts.tensor);
  const spec = specFromTokenizerJson(tokenizerJson);
  const tok = makeTokenizer(spec);
  const maxLen = opts.maxLength ?? 8192;
  const maxChars = maxLen * medianTokenLength(spec.vocab);
  return {
    dim,
    embed(texts) {
      return texts.map(t => {
        const chars = Array.from(t);
        const s = chars.length > maxChars ? chars.slice(0, maxChars).join('') : t;
        // Model2Vec drops the unknown token, then truncates to max_length.
        const ids = tok.encode(s).slice(0, maxLen).filter(id => id !== tok.unkId).slice(0, maxLen);
        const v = new Float32Array(dim);
        let n = 0;
        for (const id of ids) { if (id < 0 || id >= rows) continue; const o = id * dim; for (let j = 0; j < dim; j++) v[j]! += table[o + j]!; n++; }
        if (n) {
          let q = 0;
          for (let j = 0; j < dim; j++) { v[j]! /= n; q += v[j]! * v[j]!; }
          q = Math.sqrt(q) || 1;
          for (let j = 0; j < dim; j++) v[j]! /= q;
        }
        return v;
      });
    },
  };
}

export async function loadStaticModel(f: StaticModelFiles): Promise<StaticEmbedder> {
  // From the Cache API when already downloaded (core/model-store.ts), which checks each sha256 before use.
  const size = (url: string) => (MODELS as Record<string, { size: number }>)[new URL(url, 'http://x').pathname]?.size;
  const get = (url: string, sha256: string) => fetchModel({ url, sha256, size: size(url) })
    .catch(e => { throw isIntegrityError(e) ? new IntegrityError() : new Error('The search model could not be loaded.'); });
  const buf = await get(f.weightsUrl, f.sha256);
  let tj: unknown;
  if (f.tokenizerSha256) tj = JSON.parse(new TextDecoder().decode(await get(f.tokenizerUrl, f.tokenizerSha256)));
  else tj = await (await fetch(f.tokenizerUrl)).json();
  return buildStaticModel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, tj, f);
}

// Binary codes for fast search (sign bit per dimension), then rescore the top hits with the float vectors.
export const toBits = (v: Float32Array) => { const b = new Uint8Array(Math.ceil(v.length / 8)); v.forEach((x, i) => { if (x > 0) b[i >> 3]! |= 1 << (i & 7); }); return b; };
export const hamming = (a: Uint8Array, b: Uint8Array) => { let d = 0; for (let i = 0; i < a.length; i++) { let x = a[i]! ^ b[i]!; while (x) { x &= x - 1; d++; } } return d; };
export const cosine = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };

export const BLINK = lock['blink-8M'];
export const BLINK_URL = BLINK.path;

export type StaticEmbedInput = { op: 'embed'; texts: string[] };
export type StaticEmbedOutput = { vectors: Float32Array[]; dim: number };

const MAX_TEXTS = 20000;
const MAX_CHARS = 2_000_000;

type LockEntry = { path: string; files: Record<string, string> };
/** One engine per model file set, each loading its own model on first use. */
export function makeEngine(id: string, entry: LockEntry, license: string): Engine<StaticEmbedInput, StaticEmbedOutput> {
  let model: Promise<StaticEmbedder> | null = null;
  const e: Engine<StaticEmbedInput, StaticEmbedOutput> = {
    id,
    license,
    runtime: 'js',
    async load() {
      model ??= loadStaticModel({
        weightsUrl: entry.path + 'model.safetensors', sha256: entry.files['model.safetensors']!,
        tokenizerUrl: entry.path + 'tokenizer.json', tokenizerSha256: entry.files['tokenizer.json'],
      }).catch(err => { model = null; throw isIntegrityError(err) ? new IntegrityError() : new EngineError('The search model could not be loaded.'); });
      await model;
    },
    async run(input, _opts, signal, progress) {
      if (input.op !== 'embed' || !Array.isArray(input.texts)) throw new EngineError('Unknown operation');
      if (input.texts.length > MAX_TEXTS || input.texts.reduce((n, t) => n + (typeof t === 'string' ? t.length : Infinity), 0) > MAX_CHARS) throw new EngineError('Too much text to search at once.');
      await e.load();
      const m = await model!;
      const vectors: Float32Array[] = [];
      for (let i = 0; i < input.texts.length; i += 64) {
        checkAbort(signal);
        vectors.push(...m.embed(input.texts.slice(i, i + 64)));
        progress?.(Math.min(1, (i + 64) / input.texts.length));
      }
      return { vectors, dim: m.dim };
    },
  };
  return e;
}

export const staticEmbed = makeEngine('static-embed', BLINK, 'MIT (blink-8M model; tokenizer and pooling written here)');
