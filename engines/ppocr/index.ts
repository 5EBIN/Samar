// PaddleOCR engine (Sebin 12-16, OCR Part 3; shipped 12-17 as the router's reader for cards): PP-OCR's finder (DBNet)
// and readers (English, Devanagari; CRNN/SVTR with CTC) in our own onnxruntime-web (the runtime the background remover
// loads), with our own pre- and post-processing (./prep.ts). Boxes inside the page plan's QR and photo regions are
// dropped before reading. Files come from /models/v1/ppocr through core/model-store (sha256 from models.lock.json);
// free() lets the sessions go when the tool closes.
//
// STANDING RULE (Sebin, 2026-12-15): no model ever scores, ranks or compares layouts. These models only read text.
import { fetchModel, sha256Hex } from '@/core/model-store';
import { loadRuntime } from '../bgmask';
import { checkAbort, EngineError, IntegrityError, type Engine } from '../types';
import { PP_FILES } from './files';
import { ctcDecode, dbBoxes, detTensor, dictionary, recTensor, type DetBox, type PBox } from './prep';

export type PpScript = 'latin' | 'deva';
export type PpModel = { url: string; sha256: string; size: number };
export type PpFiles = { det: PpModel; rec: Record<PpScript, PpModel>; dict: Record<PpScript, PpModel> };
export type PpLine = { box: PBox; text: string; conf: number; script: PpScript; words: { text: string; conf: number }[]; det: number };
export type PpInput = { rgba: Uint8Array; w: number; h: number; skip?: PBox[]; scripts?: PpScript[]; letter?: number };
export type PpOutput = { lines: PpLine[]; timing: { det: number; rec: number; load: number } };

type Tensor = { data: Float32Array; dims: readonly number[] };
type Session = { inputNames: string[]; outputNames: string[]; run(f: Record<string, unknown>): Promise<Record<string, Tensor>>; release?(): Promise<void> };
type Ort = { Tensor: new (t: 'float32', d: Float32Array, dims: number[]) => unknown; InferenceSession: { create(m: Uint8Array, o?: Record<string, unknown>): Promise<Session> } };

export type PpConfig = { ort: () => Promise<Ort>; fetchFile(f: PpModel): Promise<Uint8Array>; files: PpFiles; sha256(b: Uint8Array): Promise<string> };
const browserConfig = (): PpConfig => ({ ort: () => loadRuntime() as unknown as Promise<Ort>, fetchFile: f => fetchModel(f), files: PP_FILES, sha256: sha256Hex });
let config: PpConfig | null = typeof window === 'undefined' && typeof self === 'undefined' ? null : browserConfig();
/** For Node (the eval and tests): where the runtime and the files come from. The sha256 checks still run. */
export function configurePpocr(c: PpConfig) { void free(); config = c; }

const sessions = new Map<string, Promise<Session>>();
const dicts = new Map<PpScript, Promise<string>>();
async function bytes(f: PpModel) {
  if (!config) throw new EngineError('Better reading is not set up.');
  const b = await config.fetchFile(f);
  if ((await config.sha256(b)) !== f.sha256) throw new IntegrityError();
  return b;
}
function session(key: string, f: PpModel): Promise<Session> {
  let p = sessions.get(key);
  if (!p) {
    p = (async () => { const o = await config!.ort(); return o.InferenceSession.create(await bytes(f), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); })();
    sessions.set(key, p); p.catch(() => sessions.delete(key));
  }
  return p;
}
function dict(s: PpScript): Promise<string> {
  let p = dicts.get(s);
  if (!p) { p = bytes(config!.files.dict[s]).then(b => new TextDecoder().decode(b)); dicts.set(s, p); p.catch(() => dicts.delete(s)); }
  return p;
}
/** Lets the sessions go (the tool closed). */
export async function free() {
  const all = [...sessions.values()]; sessions.clear(); dicts.clear();
  for (const p of all) { try { await (await p).release?.(); } catch { /* already gone */ } }
}

/** The finder's scale: letters about 24 px tall in its input when the letter height is known, else the long side to
 *  960 px (PaddleOCR's default), never over 2560 px on a side. */
export function detScale(w: number, h: number, letter?: number): number {
  let s = letter && letter > 0 ? 24 / letter : 960 / Math.max(w, h);
  s = Math.min(s, 2560 / Math.max(w, h), 4);
  return Math.max(s, 32 / Math.min(w, h));
}

/** How much less sure a Devanagari read may be and still win over a Latin read of the same line. */
export const MIXED_MARGIN = 0.15;
const inside = (b: PBox, r: PBox) => { const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return cx >= r.x0 && cx < r.x1 && cy >= r.y0 && cy < r.y1; };

export const ppocr: Engine<PpInput, PpOutput> = {
  id: 'ppocr',
  license: 'MIT (onnxruntime-web); models Apache-2.0 (PaddleOCR PP-OCR)',
  runtime: 'wasm',
  async load() {},
  async run(input, _opts, signal) {
    if (!config) throw new EngineError('Better reading is not set up.');
    const { rgba, w, h } = input, scripts = input.scripts?.length ? input.scripts : ['latin' as const];
    if (!(rgba instanceof Uint8Array) || rgba.length !== w * h * 4) throw new EngineError('Could not read that image.');
    const o = await config.ort();
    let t = performance.now();
    const det = await session('det', config.files.det);
    const recs = await Promise.all(scripts.map(s => session('rec-' + s, config!.files.rec[s])));
    const ds = await Promise.all(scripts.map(dict));
    const load = performance.now() - t;
    checkAbort(signal);
    t = performance.now();
    const x = detTensor(rgba, w, h, detScale(w, h, input.letter));
    const out = await det.run({ [det.inputNames[0]!]: new o.Tensor('float32', x.data, [1, 3, x.H, x.W]) });
    const prob = out[det.outputNames[0]!]!.data;
    // Boxes in QR and photo regions are dropped (their labels come from the page plan).
    const boxes: DetBox[] = dbBoxes(prob, x.W, x.H, x.rw, x.rh, w, h).filter(b => !(input.skip ?? []).some(r => inside(b, r)));
    const tDet = performance.now() - t;
    t = performance.now();
    const lines: PpLine[] = [];
    for (const b of boxes) {
      checkAbort(signal);
      const r = recTensor(rgba, w, h, b);
      // Each script's reader reads the line; the higher CTC confidence wins (Sebin: "try both and keep the higher"),
      // except that a Devanagari read with Devanagari letters in it wins unless it is clearly less sure (MIXED_MARGIN):
      // the Devanagari reader also knows Latin letters, the Latin one drops Devanagari (a bilingual "महिला/ FEMALE").
      let best: PpLine | null = null;
      for (let k = 0; k < recs.length; k++) {
        const s = recs[k]!, res = await s.run({ [s.inputNames[0]!]: new o.Tensor('float32', r.data, [1, 3, 48, r.W]) });
        const p = res[s.outputNames[0]!]!, [, T, C] = p.dims as [number, number, number];
        const d = ctcDecode(p.data, T, C, dictionary(await ds[k]!, C));
        const deva = scripts[k] === 'deva' && /[\u0900-\u097f]/.test(d.text), wasDeva = best?.script === 'deva' && /[\u0900-\u097f]/.test(best.text);
        const wins = !best || (deva && !wasDeva ? d.conf >= best.conf - MIXED_MARGIN : wasDeva && !deva ? d.conf > best.conf + MIXED_MARGIN : d.conf > best.conf);
        if (wins) best = { box: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }, text: d.text, conf: d.conf, script: scripts[k]!, words: d.words, det: b.score };
      }
      if (best && best.text) lines.push(best);
    }
    return { lines, timing: { det: tDet, rec: performance.now() - t, load } };
  },
};
