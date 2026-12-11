// Runs tool pipelines in Node with engines called directly (no worker), so tool logic is tested without a browser.
import { ENGINES } from '@/engines';
import { DOM_ENGINES } from '@/engines/dom';
import type { Ctx, InFile } from '@/tools/types';

export const nodeCtx: Ctx = {
  run: (id, input, onProgress) => (({ ...ENGINES, ...DOM_ENGINES } as Record<string, unknown>)[id] as unknown as { run(i: unknown, o: unknown, s?: AbortSignal, p?: (n: number) => void): Promise<never> }).run(input, {}, undefined, onProgress),
};
export const inFile = (name: string, bytes: Uint8Array | ArrayBuffer, type = ''): InFile => {
  const b = bytes instanceof Uint8Array ? bytes.slice().buffer : bytes;
  return { name, type, size: b.byteLength, bytes: b };
};
export async function samplePdf(title: string, pages: number) {
  const r = await nodeCtx.run('pdf-lib', { op: 'sample', title, pages, hue: [0.2, 0.3, 0.4] });
  return inFile(title + '.pdf', r.bytes!, 'application/pdf');
}

/** A valid 1×1 JPEG (a common minimal test image), for pipelines that embed JPEGs. */
export const TINY_JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), c => c.charCodeAt(0));

type Fake = (input: { op: string } & Record<string, unknown>) => unknown;
/** nodeCtx with some canvas-bound operations replaced (Node has no canvas). Keys are "engine:op". Calls are recorded in seen. */
export function fakeCtx(fakes: Record<string, Fake>, seen: unknown[] = []): Ctx {
  return {
    run: (async (id: string, input: { op: string } & Record<string, unknown>, onProgress?: (p: number) => void) => {
      const f = fakes[`${id}:${input.op}`];
      if (f) { seen.push(input); return f(input); }
      return nodeCtx.run(id as never, input as never, onProgress);
    }) as Ctx['run'],
  };
}

/** nodeCtx, except that the canvas-bound pdf.js render returns TINY_JPEG for each page (Node has no canvas). */
export function fakeRenderCtx(pageSizes: [number, number][], seen: unknown[] = []): Ctx {
  return {
    run: (async (id: string, input: { op: string }, onProgress?: (p: number) => void) => {
      if (id === 'pdfjs' && input.op === 'render') {
        seen.push(input);
        return { numPages: pageSizes.length, pages: pageSizes.map(([w, h], i) => ({ n: i + 1, bytes: TINY_JPEG.slice(), width: 1, height: 1, ptWidth: w, ptHeight: h })) };
      }
      return nodeCtx.run(id as never, input as never, onProgress);
    }) as Ctx['run'],
  };
}
