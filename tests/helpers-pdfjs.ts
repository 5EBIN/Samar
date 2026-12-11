// Swaps the browser loader for pdf.js's Node build, and records every getDocument call so tests can check the flags.
import { vi } from 'vitest';

export const getDocumentCalls: Record<string, unknown>[] = [];
vi.mock('@/engines/pdfjs/load', async () => {
  const real = await import('pdfjs-dist/legacy/build/pdf.mjs') as unknown as { getDocument(p: Record<string, unknown>): unknown };
  const mod = {
    GlobalWorkerOptions: { workerSrc: '' },
    getDocument(p: Record<string, unknown>) {
      getDocumentCalls.push(p);
      // Node has no fetch for the /vendor paths, so drop them; the flags stay as given.
      const { wasmUrl: _w, iccUrl: _i, cMapUrl: _c, standardFontDataUrl: _s, ...rest } = p;
      return real.getDocument({ ...rest, useWorkerFetch: false, disableFontFace: true });
    },
  };
  return { PDFJS_VERSION: '6.5.438', PDFJS_BASE: '/vendor/pdfjs-dist/6.5.438/', loadPdfjs: async () => mod };
});
