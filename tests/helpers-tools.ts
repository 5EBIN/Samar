// Runs tool pipelines in Node with engines called directly (no worker), so tool logic is tested without a browser.
import { deflateSync as zlibDeflate, inflateSync as zlibInflate } from 'node:zlib';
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

/** A real w×h RGBA PNG, all one grey, for pipelines that embed PNGs. */
export function solidPng(w: number, h: number) {
  const crc32 = (b: Uint8Array) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 4, 0x30)])));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlibDeflate(raw)), chunk('IEND', Buffer.alloc(0))]));
}

/** Everything in a PDF file as text: the raw bytes plus every stream inflated, so a search finds text however it is stored. */
export function pdfAllText(bytes: Uint8Array) {
  const s = Buffer.from(bytes).toString('latin1'), parts = [s];
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length, end = s.indexOf('endstream', start);
    if (end < 0) continue;
    try { parts.push(zlibInflate(Buffer.from(bytes.subarray(start, end))).toString('latin1')); } catch { /* not deflated */ }
  }
  return parts.join('\n');
}
/** True if the text appears in the file as plain bytes or in the hex strings pdf-lib writes for standard fonts. */
export const pdfHasText = (bytes: Uint8Array, text: string) => {
  const all = pdfAllText(bytes), hex = Buffer.from(text, 'latin1').toString('hex');
  return all.toLowerCase().includes(text.toLowerCase()) || all.replace(/\s+/g, '').toLowerCase().includes(hex);
};
