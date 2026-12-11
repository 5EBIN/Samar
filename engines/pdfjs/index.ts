// pdf.js adapter (runtime: main thread, because rendering needs a canvas; pdf.js parses in its own worker).
// Every getDocument call goes through openPdf, which forces isEvalSupported:false and enableScripting:false
// after the caller's options (security check, CVE-2024-4367).
import { checkAbort, EngineError, type Engine } from '../types';
import { loadPdfjs, PDFJS_BASE, type PdfjsDoc } from './load';

export type PdfjsInput =
  | { op: 'count'; pdf: ArrayBuffer }
  | { op: 'render'; pdf: ArrayBuffer; scale: number; type: 'image/jpeg' | 'image/png'; quality?: number; maxPages?: number; pages?: number[] }
  | { op: 'text'; pdf: ArrayBuffer; maxPages?: number };
export type RenderedPage = { n: number; bytes: Uint8Array; width: number; height: number; ptWidth: number; ptHeight: number };
export type PdfjsOutput = { numPages: number; pages?: RenderedPage[]; text?: string[] };

export const MAX_RENDER_PAGES = 1000;

/** The one place getDocument is called. The safety flags come last so the caller cannot turn them off. */
export async function openPdf(data: ArrayBuffer, extra: Record<string, unknown> = {}): Promise<{ doc: PdfjsDoc; close(): Promise<void> }> {
  const pdfjs = await loadPdfjs();
  const params = Object.assign({}, extra, {
    data: new Uint8Array(data),
    wasmUrl: PDFJS_BASE + 'wasm/', iccUrl: PDFJS_BASE + 'iccs/', cMapUrl: PDFJS_BASE + 'cmaps/', cMapPacked: true,
    standardFontDataUrl: PDFJS_BASE + 'standard_fonts/',
  }, { isEvalSupported: false, enableScripting: false });
  const task = pdfjs.getDocument(params);
  try { return { doc: await task.promise, close: () => task.destroy() }; }
  catch (e) {
    void task.destroy();
    const m = e instanceof Error ? e.message : '';
    throw new EngineError(/password/i.test(m) ? 'This PDF is password-protected.' : 'This file is not a PDF that can be read.');
  }
}

/** Joins pdf.js text items into lines. */
export function joinText(items: Array<{ str?: string; hasEOL?: boolean }>): string {
  let s = '';
  for (const it of items) { s += it.str ?? ''; if (it.hasEOL) s += '\n'; }
  return s.replace(/[ \t]+\n/g, '\n').trim();
}

async function toBytes(c: HTMLCanvasElement | OffscreenCanvas, type: string, quality?: number): Promise<Uint8Array> {
  const blob = 'convertToBlob' in c ? await c.convertToBlob({ type, quality })
    : await new Promise<Blob>((ok, no) => (c as HTMLCanvasElement).toBlob(b => (b ? ok(b) : no(new EngineError('Could not draw the page.'))), type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

export const pdfjs: Engine<PdfjsInput, PdfjsOutput> = {
  id: 'pdfjs',
  license: 'Apache-2.0',
  runtime: 'js',
  async load() { await loadPdfjs(); },
  async run(input, _opts, signal, progress) {
    const { doc, close } = await openPdf(input.pdf);
    try {
      const N = doc.numPages;
      if (input.op === 'count') return { numPages: N };
      const limit = Math.min(N, input.maxPages ?? MAX_RENDER_PAGES, MAX_RENDER_PAGES);
      if (input.op === 'text') {
        const text: string[] = [];
        for (let i = 1; i <= limit; i++) {
          checkAbort(signal);
          const pg = await doc.getPage(i);
          text.push(joinText((await pg.getTextContent()).items));
          pg.cleanup(); progress?.(i / limit);
        }
        return { numPages: N, text };
      }
      if (!(input.scale > 0 && input.scale <= 4)) throw new EngineError('Scale out of range.');
      const want = input.pages ?? Array.from({ length: limit }, (_, i) => i + 1);
      const pages: RenderedPage[] = [];
      for (const [k, n] of want.entries()) {
        checkAbort(signal);
        if (!Number.isInteger(n) || n < 1 || n > N) throw new EngineError('Choose pages that are in the file.');
        const pg = await doc.getPage(n);
        const vp = pg.getViewport({ scale: input.scale }), v1 = pg.getViewport({ scale: 1 });
        const w = Math.max(1, Math.round(vp.width)), h = Math.max(1, Math.round(vp.height));
        const c = typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : new OffscreenCanvas(w, h);
        const x = c.getContext('2d') as CanvasRenderingContext2D;
        x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
        await pg.render({ canvasContext: x, viewport: vp, canvas: c }).promise;
        pages.push({ n, bytes: await toBytes(c, input.type, input.quality), width: w, height: h, ptWidth: v1.width, ptHeight: v1.height });
        pg.cleanup(); progress?.((k + 1) / want.length);
      }
      return { numPages: N, pages };
    } finally { await close(); }
  },
};
