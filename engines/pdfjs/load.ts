// Loads the self-hosted pdf.js module (public/vendor/pdfjs-dist). Kept apart from index.ts so unit tests can swap in
// the Node build. getDocument is never called from here: index.ts forces the safety flags on every call.
export const PDFJS_VERSION = '6.5.438';
export const PDFJS_BASE = `/vendor/pdfjs-dist/${PDFJS_VERSION}/`;

export type TextItem = { str?: string; hasEOL?: boolean; width?: number; transform?: number[] };
export type PdfjsViewport = { width: number; height: number; convertToViewportPoint(x: number, y: number): number[] };
export type PdfjsPage = {
  getViewport(o: { scale: number }): PdfjsViewport;
  render(o: { canvasContext: unknown; viewport: unknown; canvas?: unknown }): { promise: Promise<void> };
  getTextContent(): Promise<{ items: TextItem[] }>;
  cleanup(): void;
};
export type PdfjsDoc = { numPages: number; getPage(n: number): Promise<PdfjsPage> };
export type PdfjsModule = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(p: Record<string, unknown>): { promise: Promise<PdfjsDoc>; destroy(): Promise<void> };
};

let mod: Promise<PdfjsModule> | null = null;
export function loadPdfjs(): Promise<PdfjsModule> {
  // A failed load is not cached, so the next try (after the network comes back) loads again.
  return mod ??= import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/pdfjs-dist/6.5.438/pdf.min.mjs').then(m => {
    const p = ((m as { default?: PdfjsModule }).default ?? m) as PdfjsModule;
    p.GlobalWorkerOptions.workerSrc = PDFJS_BASE + 'pdf.worker.min.mjs';
    return p;
  }, (e: unknown) => { mod = null; throw e; });
}
