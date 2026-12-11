// Engine adapter: tesseract.js 7.0.0 (Apache-2.0), OCR. Runtime: main thread, which starts tesseract's own worker;
// the recognising runs in that worker, in WebAssembly. The library is the self-hosted, patched ESM build in /vendor
// (never bundled), loaded here only and only when OCR first runs. In Node tests, vitest maps it to the package.
// Language data (Tesseract 4.0.0_best_int eng, ara, hin) is self-hosted under /models/v1/tesseract. This adapter
// fetches each language itself, checks its sha256 against models.lock.json and hands tesseract the checked bytes,
// so the worker never downloads anything on its own (no CDN, no IndexedDB cache).
// The worker is the patched copy from scripts/tesseract-patch.mjs (upstream bug with { code, data } languages).
import lock from '../../models.lock.json';
import MODELS from '../../.generated/models.json';
import { fetchModel, ModelError } from '@/core/model-store';
import { checkAbort, EngineError, LOAD_FAILED, type Engine } from '../types';

export const TESSERACT_VERSION = '7.0.0';
export const LANGS = ['eng', 'ara', 'hin'] as const;
export type Lang = (typeof LANGS)[number];
export const isLang = (s: unknown): s is Lang => typeof s === 'string' && (LANGS as readonly string[]).includes(s);
const HASHES = lock.tesseract.files as Record<string, string>;
export const DATA_PATH = lock.tesseract.path;

export type TesseractInput = { op: 'recognize'; image: Uint8Array; langs: Lang[] };
/** confidence is Tesseract's mean word confidence, 0 to 100 (0 when no text was found). */
export type TesseractOutput = { text: string; confidence: number };

export type TesseractConfig = {
  /** Script the worker starts with. In the browser, Localkit's worker entry (Trusted Types policy, then the patched worker). */
  workerPath: string;
  /** Folder of the self-hosted cores; the worker picks plain, SIMD or relaxed SIMD. Unused in Node. */
  corePath?: string;
  /** Raw bytes of one language's .traineddata. The sha256 check runs on whatever this returns. */
  fetchData(lang: Lang): Promise<Uint8Array>;
  /** Longest wait for the worker to start, in ms. */
  startTimeout: number;
};
const browserConfig = (): TesseractConfig => ({
  workerPath: `/vendor/tesseract.js/${TESSERACT_VERSION}/localkit-worker.js`,
  corePath: `/vendor/tesseract.js-core/${TESSERACT_VERSION}/`,
  // From the Cache API when already downloaded (core/model-store.ts), which also checks the sha256.
  fetchData(lang) {
    const url = `${DATA_PATH}${lang}.traineddata`;
    return fetchModel({ url, sha256: HASHES[`${lang}.traineddata`] ?? '', size: (MODELS as Record<string, { size: number }>)[url]?.size });
  },
  startTimeout: 120_000,
});
let config = browserConfig();
/** For Node unit tests: where the worker script and the data come from. The sha256 check still runs. */
export function configureTesseract(c: Partial<TesseractConfig>) { void closeTesseract(); config = { ...browserConfig(), ...c }; }

async function sha256Hex(b: Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', b as BufferSource);
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('');
}
/** Fetches one language and refuses it unless its sha256 matches models.lock.json. */
export async function checkedData(lang: Lang): Promise<Uint8Array> {
  const want = HASHES[`${lang}.traineddata`];
  if (!want) throw new EngineError('That language is not available.');
  let bytes: Uint8Array;
  try { bytes = await config.fetchData(lang); } catch (e) {
    if (e instanceof ModelError && /integrity/.test(e.message)) throw new EngineError('The language data did not pass its integrity check, so OCR did not run. Reload the page and try again.');
    throw new EngineError(LOAD_FAILED);
  }
  if ((await sha256Hex(bytes)) !== want) throw new EngineError('The language data did not pass its integrity check, so OCR did not run. Reload the page and try again.');
  return bytes;
}

type TessWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;
let current: { key: string; worker: Promise<TessWorker> } | null = null;
let onProgress: ((p: number) => void) | undefined;

/** Normalises a language list: known languages only, no repeats, in a fixed order. */
export function langKey(langs: Lang[]): Lang[] {
  const out = LANGS.filter(l => langs.includes(l));
  if (!out.length || out.length !== new Set(langs).size || langs.some(l => !isLang(l))) throw new EngineError('Choose at least one language.');
  return out;
}

async function start(langs: Lang[]): Promise<TessWorker> {
  const data = await Promise.all(langs.map(checkedData));
  let create: typeof import('tesseract.js')['createWorker'];
  try {
    const mod = await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/tesseract.js/7.0.0/tesseract.esm.min.js');
    create = mod.default?.createWorker ?? (mod as unknown as typeof import('tesseract.js')).createWorker;
  } catch { throw new EngineError(LOAD_FAILED); }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, no) => { timer = setTimeout(() => no(new EngineError(LOAD_FAILED)), config.startTimeout); });
  try {
    return await Promise.race([
      create(langs.map((code, i) => ({ code, data: data[i] })), 1, {
        workerPath: config.workerPath, ...(config.corePath ? { corePath: config.corePath } : {}),
        workerBlobURL: false, cacheMethod: 'none', gzip: false,
        logger: (m: { status?: string; progress?: number }) => { if (m.status === 'recognizing text' && typeof m.progress === 'number') onProgress?.(m.progress); },
        errorHandler: () => {},
      }),
      timeout,
    ]);
  } catch (e) {
    throw e instanceof EngineError ? e : new EngineError(LOAD_FAILED);
  } finally { clearTimeout(timer); }
}

/** The worker for these languages; a different set replaces the old worker. A failed start is not kept. */
function workerFor(langs: Lang[]): Promise<TessWorker> {
  const key = langs.join('+');
  if (current?.key === key) return current.worker;
  void closeTesseract();
  const worker = start(langs);
  const entry = { key, worker };
  current = entry;
  worker.catch(() => { if (current === entry) current = null; });
  return worker;
}

/** Stops the OCR worker and frees its memory (about 100 MB with three languages). */
export async function closeTesseract() {
  const c = current; current = null;
  if (c) await c.worker.then(w => w.terminate(), () => {});
}

export const tesseract: Engine<TesseractInput, TesseractOutput> = {
  id: 'tesseract',
  license: 'Apache-2.0',
  runtime: 'wasm',
  async load() {},
  async run(input, _opts, signal, progress) {
    if (input.op !== 'recognize') throw new EngineError('Unknown operation.');
    if (!(input.image instanceof Uint8Array) || !input.image.length) throw new EngineError('Could not read that image.');
    const langs = langKey(input.langs);
    checkAbort(signal);
    const worker = await workerFor(langs);
    checkAbort(signal);
    onProgress = progress;
    let stop: (() => void) | undefined;
    const aborted = new Promise<never>((_, no) => {
      stop = () => { void closeTesseract(); no(new EngineError('Stopped')); };
      signal?.addEventListener('abort', stop, { once: true });
    });
    try {
      const r = await Promise.race([worker.recognize(input.image as never, { rotateAuto: true }, { text: true }), aborted]);
      const text = (r.data.text ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      return { text, confidence: text ? Math.round(r.data.confidence ?? 0) : 0 };
    } catch (e) {
      if (e instanceof EngineError) throw e;
      throw new EngineError('Could not read that image.');
    } finally {
      onProgress = undefined;
      if (stop) signal?.removeEventListener('abort', stop);
    }
  },
};
