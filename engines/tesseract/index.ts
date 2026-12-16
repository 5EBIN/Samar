// Engine adapter: tesseract.js 7.0.0 (Apache-2.0), OCR. Runtime: main thread, which starts tesseract's own worker;
// the recognising runs in that worker, in WebAssembly. The library is the self-hosted, patched ESM build in /vendor
// (never bundled), loaded here only and only when OCR first runs. In Node tests, vitest maps it to the package.
// Language data (Tesseract 4.0.0_best_int eng, ara, hin) is self-hosted under /models/v1/tesseract. This adapter
// fetches each language itself, checks its sha256 against models.lock.json and hands tesseract the checked bytes,
// so the worker never downloads anything on its own (no CDN, no IndexedDB cache).
// The worker is the patched copy from scripts/tesseract-patch.mjs (upstream bug with { code, data } languages).
import lock from '../../models.lock.json';
import MODELS from '../../.generated/models.json';
import { fetchModel } from '@/core/model-store';
import { checkAbort, EngineError, IntegrityError, isIntegrityError, LOAD_FAILED, type Engine } from '../types';

export const TESSERACT_VERSION = '7.0.0';
export const LANGS = ['eng', 'ara', 'hin'] as const;
export type Lang = (typeof LANGS)[number];
export const isLang = (s: unknown): s is Lang => typeof s === 'string' && (LANGS as readonly string[]).includes(s);
const HASHES = lock.tesseract.files as Record<string, string>;
export const DATA_PATH = lock.tesseract.path;

/** detail: also return the page's blocks and paragraphs in Tesseract's reading order, with each word's confidence. */
/** psm: Tesseract's page segmentation mode; 3 finds columns and blocks (the site's default since group 10), 6 reads the
 *  page as one block (Tesseract's own default, what the site used before), 7 one line (a run of one script, column fix 12-16). rotate: try the four turns first (off for a
 *  page the clean-up already straightened). layout: also return every line's words with their boxes. */
/** rect: read only this part of the image (one block of a page the segmentation split, round 13 part C). */
export type TesseractInput = { op: 'recognize'; image: Uint8Array; langs: Lang[]; detail?: boolean; psm?: 3 | 6 | 7; rotate?: boolean; layout?: boolean; rect?: { left: number; top: number; width: number; height: number } };
/** One layout block; its paragraphs in order. conf holds each word's confidence, 0 to 100. */
export type OcrBlock = { paras: { text: string; conf: number[]; box?: [number, number, number, number] }[] };
/** confidence is Tesseract's mean word confidence, 0 to 100 (0 when no text was found). */
export type TesseractOutput = { text: string; confidence: number; blocks?: OcrBlock[]; lines?: OcrLine[] };
/** One line of words, in Tesseract's reading order, with its block and paragraph numbers. */
export type OcrWord = { text: string; conf: number; x0: number; y0: number; x1: number; y1: number };
export type OcrLine = { block: number; para: number; words: OcrWord[] };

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
    if (isIntegrityError(e)) throw new IntegrityError();
    throw new EngineError(LOAD_FAILED);
  }
  if ((await sha256Hex(bytes)) !== want) throw new IntegrityError();
  return bytes;
}

type TessWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;
/** A started (or starting) worker for one language set; busy while a recognize call runs on it. */
type Slot = { key: string; worker: Promise<TessWorker>; busy: boolean; progress?: (p: number) => void };
/** The pool (Sebin 12-16, OCR speed): up to POOL workers, created on first use and reused; blocks of one page are read
 *  on several at once. closeTesseract() ends them all and drops the language data kept in memory. */
let slots: Slot[] = [];
const waiting: (() => void)[] = [];
export const POOL = Math.max(1, Math.min(((globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator?.hardwareConcurrency ?? 2) - 1, 4));
/** Each language's checked bytes, fetched and sha256-checked once while the tool is open. */
const data = new Map<Lang, Promise<Uint8Array>>();
function dataOf(lang: Lang): Promise<Uint8Array> {
  let d = data.get(lang);
  if (!d) { d = checkedData(lang); data.set(lang, d); d.catch(() => { if (data.get(lang) === d) data.delete(lang); }); }
  return d;
}

/** Normalises a language list: known languages only, no repeats, in a fixed order. */
export function langKey(langs: Lang[]): Lang[] {
  const out = LANGS.filter(l => langs.includes(l));
  if (!out.length || out.length !== new Set(langs).size || langs.some(l => !isLang(l))) throw new EngineError('Choose at least one language.');
  return out;
}

async function start(langs: Lang[], slot: Slot): Promise<TessWorker> {
  const bytes = await Promise.all(langs.map(dataOf));
  let create: typeof import('tesseract.js')['createWorker'];
  try {
    const mod = await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/tesseract.js/7.0.0/tesseract.esm.min.js');
    create = mod.default?.createWorker ?? (mod as unknown as typeof import('tesseract.js')).createWorker;
  } catch { throw new EngineError(LOAD_FAILED); }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, no) => { timer = setTimeout(() => no(new EngineError(LOAD_FAILED)), config.startTimeout); });
  try {
    return await Promise.race([
      create(langs.map((code, i) => ({ code, data: bytes[i] })), 1, {
        workerPath: config.workerPath, ...(config.corePath ? { corePath: config.corePath } : {}),
        workerBlobURL: false, cacheMethod: 'none', gzip: false,
        logger: (m: { status?: string; progress?: number }) => { if (m.status === 'recognizing text' && typeof m.progress === 'number') slot.progress?.(m.progress); },
        errorHandler: () => {},
      }),
      timeout,
    ]);
  } catch (e) {
    throw e instanceof EngineError ? e : new EngineError(LOAD_FAILED);
  } finally { clearTimeout(timer); }
}

/** The page segmentation mode each worker is set to (Tesseract starts at 6). */
const psmOf = new WeakMap<TessWorker, number>();
/** A free worker for these languages, marked busy: an idle one for the same set, else a new one while the pool has
 *  room, else an idle one for another set is ended and replaced; when all are busy, waits for one to finish. A failed
 *  start is not kept. */
async function acquire(langs: Lang[]): Promise<Slot> {
  const key = langs.join('+');
  for (;;) {
    const same = slots.find(s => s.key === key && !s.busy);
    if (same) { same.busy = true; return same; }
    if (slots.length >= POOL) {
      const other = slots.find(s => !s.busy);
      if (other) { slots = slots.filter(s => s !== other); void other.worker.then(w => w.terminate(), () => {}); }
    }
    if (slots.length < POOL) {
      const slot: Slot = { key, busy: true, worker: Promise.resolve(null as never) };
      slot.worker = start(langs, slot);
      slots.push(slot);
      slot.worker.catch(() => { slots = slots.filter(s => s !== slot); });
      return slot;
    }
    await new Promise<void>(go => waiting.push(go));
  }
}
function release(slot: Slot) {
  slot.busy = false; slot.progress = undefined;
  waiting.shift()?.();
}

/** Stops every OCR worker and frees their memory (about 100 MB each with three languages) and the language data. */
export async function closeTesseract() {
  const all = slots; slots = []; data.clear();
  while (waiting.length) waiting.shift()!();
  await Promise.all(all.map(s => s.worker.then(w => w.terminate(), () => {})));
}

type RawWord = { text?: string; confidence?: number; bbox?: { x0?: number; y0?: number; x1?: number; y1?: number } };
type RawBlock = { paragraphs?: { text?: string; lines?: { words?: RawWord[] }[] }[] };
/** Every line's words with their boxes, from tesseract.js's block tree. */
export function toLines(raw: unknown): OcrLine[] {
  if (!Array.isArray(raw)) return [];
  const out: OcrLine[] = [];
  (raw as RawBlock[]).forEach((b, bi) => (b.paragraphs ?? []).forEach((p, pi) => (p.lines ?? []).forEach(l => {
    const words = (l.words ?? []).filter(w => (w.text ?? '').trim()).map(w => ({
      text: (w.text ?? '').trim(), conf: Math.round(w.confidence ?? 0),
      x0: w.bbox?.x0 ?? 0, y0: w.bbox?.y0 ?? 0, x1: w.bbox?.x1 ?? 0, y1: w.bbox?.y1 ?? 0,
    }));
    if (words.length) out.push({ block: bi, para: pi, words });
  })));
  return out;
}
/** Keeps only what the search needs from tesseract.js's block tree: paragraph text, word confidences and the
 *  paragraph's box on the image, [x, y, w, h] (the union of its word boxes). */
export function toBlocks(raw: unknown): OcrBlock[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawBlock[]).map(b => ({
    paras: (b.paragraphs ?? []).map(p => {
      const ws = (p.lines ?? []).flatMap(l => (l.words ?? []).filter(w => (w.text ?? '').trim()));
      const bb = ws.map(w => w.bbox).filter((x): x is NonNullable<RawWord['bbox']> => !!x && x.x1 !== undefined);
      const x0 = Math.min(...bb.map(x => x.x0 ?? 0)), y0 = Math.min(...bb.map(x => x.y0 ?? 0));
      return {
        text: (p.text ?? '').replace(/\s+/g, ' ').trim(),
        conf: ws.map(w => Math.round(w.confidence ?? 0)),
        ...(bb.length ? { box: [x0, y0, Math.max(...bb.map(x => x.x1 ?? 0)) - x0, Math.max(...bb.map(x => x.y1 ?? 0)) - y0] as [number, number, number, number] } : {}),
      };
    }).filter(p => p.text),
  })).filter(b => b.paras.length);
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
    const slot = await acquire(langs);
    let stop: (() => void) | undefined;
    try {
      const worker = await slot.worker;
      checkAbort(signal);
      slot.progress = progress;
      const aborted = new Promise<never>((_, no) => {
        stop = () => { void closeTesseract(); no(new EngineError('Stopped')); };
        signal?.addEventListener('abort', stop, { once: true });
      });
      const psm = input.psm === 6 || input.psm === 7 ? input.psm : 3;
      if (psmOf.get(worker) !== psm) { await Promise.race([worker.setParameters({ tessedit_pageseg_mode: String(psm) as never }), aborted]); psmOf.set(worker, psm); }
      const r = await Promise.race([worker.recognize(input.image as never, { rotateAuto: input.rotate !== false, ...(input.rect ? { rectangle: input.rect } : {}) }, { text: true, blocks: !!(input.detail || input.layout) }), aborted]);
      const text = (r.data.text ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const out: TesseractOutput = { text, confidence: text ? Math.round(r.data.confidence ?? 0) : 0 };
      if (input.detail) out.blocks = toBlocks(r.data.blocks);
      if (input.layout) out.lines = toLines(r.data.blocks);
      return out;
    } catch (e) {
      if (e instanceof EngineError) throw e;
      throw new EngineError('Could not read that image.');
    } finally {
      release(slot);
      if (stop) signal?.removeEventListener('abort', stop);
    }
  },
};
