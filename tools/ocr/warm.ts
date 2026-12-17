// Background download of PaddleOCR's files (Sebin 12-17: "keep paddle downloaded for users for no delay; lazy
// download even before a card is recognised, but not at start, and not hindering other OCR"). It starts when a file
// is dropped on the OCR tool, waits until Tesseract's language data is in the cache (so it never competes with the
// read the user is waiting for), then fetches one file at a time. Files already cached are skipped; each goes through
// core/model-store, which checks its sha256 against models.lock.json. A failure is silent: a card page then reads as
// before (the router falls back to Tesseract), and the next drop tries again.
import { fetchModel, modelsCached, type ModelFile } from '@/core/model-store';
import { DATA_PATH, type Lang } from '@/engines/tesseract';
import { PP_FILES } from '@/engines/ppocr/files';
import ort from '@/lib/ort-assets.json';

/** The files a card read needs for these languages, or none when PaddleOCR doesn't read them all (Arabic). */
export function paddleFiles(langs: readonly Lang[]): ModelFile[] {
  if (!langs.length || !langs.every(l => l === 'eng' || l === 'hin')) return [];
  const out: ModelFile[] = [ort.wasm, PP_FILES.det, PP_FILES.rec.latin, PP_FILES.dict.latin];
  if (langs.includes('hin')) out.push(PP_FILES.rec.deva, PP_FILES.dict.deva);
  return out;
}

let running: Promise<void> | null = null;
/** Starts the background download if it isn't running; returns at once. */
export function warmPaddle(langs: readonly Lang[], until: () => boolean = () => false): void {
  if (running || typeof caches === 'undefined') return;
  const files = paddleFiles(langs);
  if (!files.length) return;
  const tess = langs.map(l => ({ url: `${DATA_PATH}${l}.traineddata` }));
  running = (async () => {
    // Tesseract first: wait (up to 2 minutes) until its data is cached or the caller says to go ahead.
    for (let i = 0; i < 240 && !until() && !(await modelsCached(tess)); i++) await new Promise(r => setTimeout(r, 500));
    for (const f of files) if (!(await modelsCached([f]))) await fetchModel(f);
  })().catch(() => { /* silent: retried on the next drop */ }).finally(() => { running = null; });
}
