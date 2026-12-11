// OCR: image or scanned PDF to text (HANDOFF §15). Tesseract runs in its own worker; nothing leaves the device.
// A page whose first read is poor is tried again turned a quarter, three quarters and half way round, so a page
// scanned sideways or upside down still reads; the best read by Tesseract's confidence wins.
import { z } from 'zod';
import { baseName } from '@/core/format';
import { LANGS } from '@/engines/tesseract';
import { checkInput, ToolError, type ToolDef } from '../types';

export const LANG_NAMES: Record<(typeof LANGS)[number], string> = { eng: 'English', ara: 'Arabic', hin: 'Hindi' };
export const MAX_PAGES = 50;
/** Longest side a page is read at: enough for small print on an A4 scan at 300 dpi, without stalling the tab. */
export const READ_SIDE = 4000;
/** A first read below this confidence is tried again turned; a turned read at or above GOOD stops the search. */
export const RETRY_BELOW = 60;
export const GOOD = 80;
/** Mean confidence below this gets a warning to check the text. */
export const CHECK_BELOW = 70;

export const Options = z.object({
  langs: z.array(z.enum(LANGS)).min(1).max(LANGS.length).refine(a => new Set(a).size === a.length, 'Each language once.'),
  maxPages: z.number().int().min(1).max(MAX_PAGES),
}).strict();
export type Options = z.infer<typeof Options>;
export const DEFAULTS: Options = { langs: ['eng'], maxPages: 20 };

export const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;
const isPdf = (f: { name: string; type: string }) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');

export type PageRead = { text: string; confidence: number; turn: 0 | 1 | 2 | 3 };

export const ocr: ToolDef<Options> = {
  id: 'ocr',
  engines: ['tesseract', 'canvas', 'pdfjs'],
  accepts: ['image/', 'application/pdf', '.pdf'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1, maxPages: MAX_PAGES },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an image or a scanned PDF.');
    let images: Uint8Array[], total = 1;
    if (isPdf(f)) {
      const r = await ctx.run('pdfjs', { op: 'render', pdf: f.bytes, scale: 2, type: 'image/png', maxPages: o.maxPages });
      images = (r.pages ?? []).map(p => p.bytes);
      total = r.numPages;
      if (!images.length) throw new ToolError('This PDF has no pages.');
    } else {
      const r = await ctx.run('canvas', { op: 'encode', image: f.bytes, type: 'image/png', maxSide: READ_SIDE, background: '#fff' });
      images = [r.bytes!];
    }
    const reads: PageRead[] = [];
    for (let i = 0; i < images.length; i++) {
      const step = (p: number) => onProgress?.((i + p) / images.length);
      reads.push(await readPage(ctx, images[i]!, o.langs, step));
      step(1);
    }
    const pages = reads.length, text = reads.map(r => r.text);
    const all = pages > 1 ? text.map((t, i) => `--- Page ${i + 1} ---\n\n${t || '(no text found)'}`).join('\n\n') : text[0]!;
    const found = reads.filter(r => r.text);
    const words = wordCount(text.join('\n'));
    const confidence = found.length ? Math.round(found.reduce((s, r) => s + r.confidence, 0) / found.length) : 0;
    const turned = reads.filter(r => r.turn).length;
    const stats = { pages, words, confidence, turned };
    if (!words) {
      return { files: [], kind: 'warn', stats,
        message: `No text found${pages > 1 ? ` on ${pages} pages` : ''}. Try a sharper photo, or check the language.` };
    }
    const parts = [`Read ${words} word${words === 1 ? '' : 's'}${pages > 1 ? ` from ${pages} pages` : ''}.`];
    if (turned) parts.push(pages > 1 ? `${turned} page${turned === 1 ? ' was' : 's were'} sideways or upside down and read turned.` : 'The page was sideways or upside down, so it was read turned.');
    if (total > pages) parts.push(`Only the first ${pages} of ${total} pages were read.`);
    const check = confidence < CHECK_BELOW;
    if (check) parts.push('Some of it may be wrong because the image is blurry, small or faint, so check it before you use it.');
    return {
      files: [{ name: `${baseName(f.name)}-text.txt`, type: 'text/plain', bytes: new TextEncoder().encode(all + '\n') }],
      message: parts.join(' '), kind: check || total > pages ? 'warn' : 'ok', stats,
    };
  },
};

/** Reads one page; a poor first read is tried again turned, and the most confident read is kept. */
export async function readPage(ctx: Parameters<ToolDef<Options>['pipeline']>[0], png: Uint8Array, langs: Options['langs'], onProgress?: (p: number) => void): Promise<PageRead> {
  let best: PageRead = { ...(await ctx.run('tesseract', { op: 'recognize', image: png, langs }, p => onProgress?.(p * 0.97))), turn: 0 };
  if (best.confidence >= RETRY_BELOW) return best;
  for (const turn of [1, 3, 2] as const) {
    const r = await ctx.run('canvas', { op: 'encode', image: png.slice().buffer, type: 'image/png', turn });
    const read = await ctx.run('tesseract', { op: 'recognize', image: r.bytes!, langs });
    if (read.text && read.confidence > best.confidence) best = { ...read, turn };
    if (best.confidence >= GOOD) break;
  }
  return best;
}
