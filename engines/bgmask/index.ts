// Background remover engine (group 11 part 3): our own wrapper around onnxruntime-web (MIT) running u2netp (U-2-Net
// weights, Apache-2.0; ONNX file from rembg, MIT) for "Product / object", or, for "Person" (Sebin, round 13 answer 2),
// MediaPipe's Selfie Segmentation (Apache-2.0), converted to ONNX here (scripts/models/selfie-tflite-to-onnx.py). Each
// model loads only when its mode is first used; the runtime is shared. Runs in the worker, on the CPU (wasm, one thread: the site is not
// cross-origin isolated). Load, resize, run, apply the mask: the steps are in ./prep.ts.
// The runtime's glue comes from /vendor (hash-locked in vendor.lock.json); its .wasm and the model come through
// core/model-store, which checks each sha256 against the lock before every use.
//
// STANDING RULE (Sebin, 2026-12-15): no model, this one included, ever scores, ranks or compares layouts or design
// candidates. This model only reads the pixels of the user's own photo to find the subject.
import { fetchModel, sha256Hex, type ModelFile } from '@/core/model-store';
import lock from '@/models.lock.json';
import ort from '@/lib/ort-assets.json';
import { checkAbort, EngineError, IntegrityError, type Engine } from '../types';
import { cutOut, toAlpha, toTensor, toTensorPerson } from './prep';

/** The object model's square input side. */
export const SIDE = 320;
/** The person model's square input side. */
export const PERSON_SIDE = 256;
/** Largest photo cut out (about 160 MB of pixels), as the canvas engine. */
export const MAX_AREA = 40_000_000;
export const MODEL = { url: `${lock.u2netp.path}u2netp.onnx`, sha256: lock.u2netp.files['u2netp.onnx'], size: 4_574_861 };
export const PERSON_MODEL = { url: `${lock.selfie.path}selfie_segmenter.onnx`, sha256: lock.selfie.files['selfie_segmenter.onnx'], size: 440_321 };
export const RUNTIME = ort.wasm;
/** Bytes a first use downloads (runtime and model), for the page to show before it starts. */
export const DOWNLOAD_BYTES = RUNTIME.size + MODEL.size;
export const PERSON_DOWNLOAD_BYTES = RUNTIME.size + PERSON_MODEL.size;

export type Mode = 'object' | 'person';
const MODES: Record<Mode, { file: ModelFile & { size: number }; side: number; tensor: typeof toTensor; dims: (s: number) => number[]; stretch: boolean }> = {
  object: { file: MODEL, side: SIDE, tensor: toTensor, dims: s => [1, 3, s, s], stretch: true },
  person: { file: PERSON_MODEL, side: PERSON_SIDE, tensor: toTensorPerson, dims: s => [1, s, s, 3], stretch: false },
};

export type BgmaskInput = { rgba: Uint8Array; width: number; height: number; mode?: Mode };
/** rgba: the photo with the mask as its alpha. alpha: the mask alone, 0..255. kept: share of pixels mostly kept. */
export type BgmaskOutput = { rgba: Uint8Array; alpha: Uint8Array; kept: number };

type Tensor = { data: Float32Array };
type Session = { inputNames: string[]; outputNames: string[]; run(f: Record<string, unknown>): Promise<Record<string, Tensor>> };
type Ort = {
  env: { wasm: { numThreads?: number; proxy?: boolean; wasmPaths?: unknown; wasmBinary?: Uint8Array } };
  Tensor: new (t: 'float32', d: Float32Array, dims: number[]) => unknown;
  InferenceSession: { create(m: Uint8Array, o?: Record<string, unknown>): Promise<Session> };
};
// Literal paths only (security check 2); a test checks they match lib/ort-assets.json.
const GLUE = () => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/onnxruntime-web/1.31.1/ort.wasm.min.mjs');
export const GLUE_PATH = '/vendor/onnxruntime-web/1.31.1/ort.wasm.min.mjs';
export const FACTORY_PATH = '/vendor/onnxruntime-web/1.31.1/ort-wasm-simd-threaded.mjs';

export type BgmaskConfig = {
  /** Bytes of the runtime's .wasm or the model. The sha256 check runs again on whatever this returns. */
  fetchFile(f: ModelFile, onProgress: (done: number) => void): Promise<Uint8Array>;
  /** Where the runtime's Emscripten factory is served; null in Node, where the package finds its own. */
  factory: string | null;
};
const browserConfig = (): BgmaskConfig => ({ fetchFile: (f, onProgress) => fetchModel(f, { onProgress }), factory: FACTORY_PATH });
let config = browserConfig();
/** For Node tests: where the files come from. The sha256 checks still run. */
export function configureBgmask(c: Partial<BgmaskConfig>) { runtime = null; sessions.object = sessions.person = null; config = { ...browserConfig(), ...c }; }
async function checked(f: ModelFile, onProgress: (d: number) => void) {
  const b = await config.fetchFile(f, onProgress);
  if ((await sha256Hex(b)) !== f.sha256) throw new IntegrityError();
  return b;
}

let runtime: Promise<Ort> | null = null;
const sessions: Record<Mode, Promise<{ o: Ort; s: Session }> | null> = { object: null, person: null };
/** Retries after a failure: a failed load is tried again next time. */
function keep<T>(get: () => Promise<T> | null, set: (p: Promise<T> | null) => void, make: () => Promise<T>): Promise<T> {
  const p = get() ?? make();
  if (get() !== p) { set(p); p.catch(() => { if (get() === p) set(null); }); }
  return p;
}
/** The shared runtime (glue and .wasm), without any model. */
export function loadRuntime(onProgress?: (d: number) => void): Promise<Ort> {
  return keep(() => runtime, p => { runtime = p; }, async () => {
    const [glue, wasm] = await Promise.all([GLUE(), checked(RUNTIME, d => onProgress?.(d))]);
    const o = ((glue as { default?: Ort }).default ?? glue) as Ort;
    o.env.wasm.numThreads = 1;
    o.env.wasm.proxy = false;
    if (config.factory) o.env.wasm.wasmPaths = { mjs: config.factory };
    o.env.wasm.wasmBinary = wasm;
    return o;
  });
}
function load(mode: Mode, progress?: (p: number) => void): Promise<{ o: Ort; s: Session }> {
  const m = MODES[mode];
  return keep(() => sessions[mode], p => { sessions[mode] = p; }, async () => {
    let a = 0, b = 0;
    const total = RUNTIME.size + m.file.size;
    const tell = () => progress?.(Math.min(0.99, (a + b) / total) * 0.5);
    const [o, model] = await Promise.all([loadRuntime(d => { a = d; tell(); }), checked(m.file, d => { b = d; tell(); })]);
    const s = await o.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return { o, s };
  });
}

export const bgmask: Engine<BgmaskInput, BgmaskOutput> = {
  id: 'bgmask',
  license: 'MIT (onnxruntime-web); models Apache-2.0 (U-2-Net, MediaPipe Selfie Segmentation) and MIT (rembg conversion)',
  runtime: 'wasm',
  // The host calls load() before every run; it loads only the runtime, so each model is fetched only by its own mode.
  async load() { await loadRuntime(); },
  async run(input, _opts, signal, progress) {
    checkAbort(signal);
    const { rgba, width: w, height: h } = input;
    if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 1 && h >= 1 && w <= 16384 && h <= 16384 && w * h <= MAX_AREA)) throw new EngineError('That image is too large for this tab.');
    if (!(rgba instanceof Uint8Array) || rgba.length !== w * h * 4) throw new EngineError('Could not read that image.');
    const mode: Mode = input.mode === 'person' ? 'person' : 'object', m = MODES[mode], S = m.side;
    const { o, s } = await load(mode, progress);
    checkAbort(signal);
    progress?.(0.55);
    const x = m.tensor(rgba, w, h, S);
    let out: Record<string, Tensor>;
    try { out = await s.run({ [s.inputNames[0]!]: new o.Tensor('float32', x, m.dims(S)) }); }
    catch { throw new EngineError(mode === 'person' ? 'Could not find a person in that image.' : 'Could not find the subject in that image.'); }
    checkAbort(signal);
    progress?.(0.85);
    const pred = out[s.outputNames[0]!]?.data;
    if (!(pred instanceof Float32Array) || pred.length !== S * S) throw new EngineError('Could not find the subject in that image.');
    const alpha = toAlpha(pred, S, w, h, m.stretch);
    let kept = 0;
    for (let i = 0; i < alpha.length; i++) if (alpha[i]! > 127) kept++;
    progress?.(1);
    return { rgba: cutOut(rgba, alpha), alpha, kept: kept / alpha.length };
  },
};
