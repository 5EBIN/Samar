import { z } from 'zod';
import { baseName, kb } from '@/core/format';
import { checkInput, ToolError, type ToolDef } from '../types';

export const Options = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('lossless') }).strict(),
  z.object({ mode: z.literal('strong'), quality: z.number().int().min(25).max(90), scale: z.union([z.literal(1), z.literal(1.5), z.literal(2)]) }).strict(),
]);
export type Options = z.infer<typeof Options>;

/** Percent saved, never below 0 (the demo shows 0% when the output is larger). */
export const savedPercent = (before: number, after: number) => Math.max(0, Math.round((1 - after / before) * 100));

export const pdfcompress: ToolDef<Options> = {
  id: 'pdfcompress',
  engines: ['pdf-lib', 'pdfjs'],
  accepts: ['.pdf', 'application/pdf'],
  limits: { maxBytes: 500 * 1048576, maxFiles: 1, maxPages: 1000 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress?: (p: number) => void) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a PDF.');
    let bytes: Uint8Array;
    if (o.mode === 'lossless') bytes = (await ctx.run('pdf-lib', { op: 'clean', pdf: f.bytes.slice(0) })).bytes!;
    else {
      // Strong: each page becomes a JPEG at the chosen resolution, placed on a page of the original size.
      const r = await ctx.run('pdfjs', { op: 'render', pdf: f.bytes.slice(0), scale: o.scale, type: 'image/jpeg', quality: o.quality / 100, maxPages: this.limits.maxPages }, p => onProgress?.(p * 0.9));
      if (r.numPages > this.limits.maxPages!) throw new ToolError(`Strong mode handles up to ${this.limits.maxPages} pages.`);
      bytes = (await ctx.run('pdf-lib', { op: 'compose', pages: r.pages!.map(p => ({ size: [p.ptWidth, p.ptHeight], image: p.bytes.slice().buffer, kind: 'jpg', box: { x: 0, y: 0, width: p.ptWidth, height: p.ptHeight } })) })).bytes!;
    }
    // Never hand back a bigger file (Sebin, 2026-12-13): when the result is not smaller, the original is kept.
    if (bytes.length >= f.size) {
      return {
        files: [{ name: f.name, type: 'application/pdf', bytes: new Uint8Array(f.bytes) }],
        message: o.mode === 'strong'
          ? `Already optimised: Strong mode came out at ${kb(bytes.length)}, not below the original ${kb(f.size)}, so your original file is kept.`
          : 'Already optimised: your original file is kept. Strong mode may still shrink a scanned PDF.',
        kind: 'warn',
        stats: { before: f.size, after: f.size, saved: 0, tried: bytes.length },
      };
    }
    const p = savedPercent(f.size, bytes.length);
    return {
      files: [{ name: baseName(f.name) + '-compressed.pdf', type: 'application/pdf', bytes }],
      message: p > 0 ? `${p}% smaller.` : `Less than 1% smaller (${kb(f.size)} to ${kb(bytes.length)}).`,
      kind: 'ok',
      stats: { before: f.size, after: bytes.length, saved: p, tried: bytes.length },
    };
  },
};
