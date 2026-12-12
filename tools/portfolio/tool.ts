import { z } from 'zod';
import { baseName } from '@/core/format';
import type { PortfolioItem } from '@/engines/pdf-lib';
import { checkInput, ToolError, type ToolDef } from '../types';

/** Page sizes in points, as in the demo. */
export const PAGES = { a3l: [1191, 842], a4l: [842, 595], a4p: [595, 842] } as const satisfies Record<string, readonly [number, number]>;
/** Portals count a "10 MB" limit in either decimal or binary megabytes; decimal is the smaller, so a file under it fits both. */
export const MB = 1_000_000;
export const MAX_PASSES = 7;
/** Sizes in the same decimal units as the limit, so "9.80 MB" never reads as fitting a 10 MB limit it is over. */
export const size = (b: number) => b < 1e6 ? `${(b / 1e3).toFixed(1)} KB` : `${(b / 1e6).toFixed(2)} MB`;
export const CAPTION = 14;

export const Options = z.object({
  page: z.enum(['a3l', 'a4l', 'a4p']).default('a3l'),
  perPage: z.union([z.literal(1), z.literal(2), z.literal(4)]).default(2),
  title: z.string().max(200).default('Architecture Portfolio'),
  author: z.string().max(200).default(''),
  limitMb: z.number().min(0.5).max(1000).default(10),
  captions: z.boolean().default(true),
}).strict();
export type Options = z.input<typeof Options>;

export type Cell = { x: number; y: number; w: number; h: number };
/** The demo's grid: 36 pt margins, 18 pt gutters; two images sit side by side on a landscape page and stacked on a portrait one. */
export function cells(W: number, H: number, n: 1 | 2 | 4): Cell[] {
  const m = 36, g = 18, [c, r] = n === 1 ? [1, 1] : n === 2 ? (W > H ? [2, 1] : [1, 2]) : [2, 2];
  const cw = (W - 2 * m - (c - 1) * g) / c, ch = (H - 2 * m - (r - 1) * g) / r;
  return Array.from({ length: n }, (_, i) => ({ x: m + (i % c) * (cw + g), y: m + Math.floor(i / c) * (ch + g), w: cw, h: ch }));
}

/** Where an image of w×h pixels sits in a cell (top-left origin, points), leaving room for a caption under it. */
export function fit(w: number, h: number, c: Cell, cap: number) {
  const k = Math.min(c.w / w, (c.h - cap) / h), dw = w * k, dh = h * k;
  return { x: c.x + (c.w - dw) / 2, y: c.y + (c.h - cap - dh) / 2, w: dw, h: dh };
}

export const pageCount = (images: number, perPage: number) => images ? 1 + Math.ceil(images / perPage) : 0;

/** The demo's next pass: drop quality and pixels harder when the file is far over the limit. */
export function nextPass(q: number, sc: number, ratio: number) {
  return { q: Math.max(0.3, q * (ratio > 0.6 ? 0.85 : 0.7)), sc: Math.max(0.6, sc * (ratio > 0.6 ? 0.92 : 0.8)) };
}

export const pdfName = (title: string) => (title.replace(/[^\p{L}\p{N} -]+/gu, '').trim().replace(/\s+/g, '-') || 'portfolio') + '.pdf';

export const portfolio: ToolDef<Options> = {
  id: 'portfolio',
  engines: ['canvas', 'pdf-lib'],
  accepts: ['image/'],
  limits: { maxBytes: 1000 * 1048576, maxFiles: 400 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    if (!files.length) throw new ToolError('Add at least one image.');
    const [W, H] = PAGES[o.page], grid = cells(W, H, o.perPage), cap = o.captions ? CAPTION : 0, lim = o.limitMb * MB;
    const sizes = [];
    for (const f of files) sizes.push(await ctx.run('canvas', { op: 'size', image: f.bytes.slice(0) }));
    let q = 0.82, sc = 1.6, passes = 0, bytes: Uint8Array, dropped = 0;
    for (;;) {
      passes++;
      const pages: PortfolioItem[][] = [];
      for (const [i, f] of files.entries()) {
        const { width: w, height: h } = sizes[i]!, c = grid[i % o.perPage]!, b = fit(w, h, c, cap);
        // Pixels per point: 1.6 at first (about 115 dpi), less on each pass. Never larger than the original.
        const px = Math.max(1, Math.round(Math.min(w, b.w * sc))), py = Math.max(1, Math.round(px * h / w));
        const j = await ctx.run('canvas', { op: 'encode', image: f.bytes.slice(0), type: 'image/jpeg', quality: q, width: px, height: py, background: '#fff' });
        if (i % o.perPage === 0) pages.push([]);
        pages[pages.length - 1]!.push({
          image: j.bytes!.slice().buffer, box: { x: b.x, y: H - b.y - b.h, width: b.w, height: b.h },
          ...(cap ? { caption: { text: baseName(f.name), x: c.x, y: H - c.y - c.h + 2 } } : {}),
        });
        onProgress?.(Math.min(0.99, (passes - 1 + (i + 1) / files.length) / MAX_PASSES));
      }
      const r = await ctx.run('pdf-lib', { op: 'portfolio', size: [W, H], title: o.title, author: o.author, pages });
      bytes = r.bytes!; dropped = r.dropped ?? 0;
      if (bytes.length <= lim || passes >= MAX_PASSES) break;
      ({ q, sc } = nextPass(q, sc, lim / bytes.length));
    }
    const fits = bytes.length <= lim, quality = Math.round(q * 100), limit = `${o.limitMb} MB`;
    let message = fits
      ? `Fits under ${limit} (${passes} ${passes === 1 ? 'pass' : 'passes'}, ${quality}% quality).`
      : `Smallest reachable is ${size(bytes.length)}. Use fewer images per page or a higher limit.`;
    if (dropped) message += ` ${dropped} ${dropped === 1 ? 'character' : 'characters'} in the cover or captions can't be drawn with the PDF's built-in fonts and ${dropped === 1 ? 'was' : 'were'} left out.`;
    return {
      files: [{ name: pdfName(o.title), type: 'application/pdf', bytes }],
      message, kind: fits && !dropped ? 'ok' : 'warn',
      stats: { bytes: bytes.length, passes, quality, fits: fits ? 1 : 0, images: files.length, pages: pageCount(files.length, o.perPage), dropped },
    };
  },
};
