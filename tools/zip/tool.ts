// ZIP create and extract, with fflate in the worker. Creating takes files of any type; opening refuses
// archives that would expand past 500 MB, hold too many entries, or are password-protected.
import { z } from 'zod';
import { checkInput, ToolError, type Ctx, type InFile, type ToolDef, type ToolResult } from '../types';

export const MAX_INPUT = 500 * 1024 * 1024;
export const MAX_EXPANDED = 500_000_000;
export const MAX_FILES = 10_000;
export const MAX_ENTRIES = 20_000;
/** Already compressed: stored as they are, which is faster and no bigger. */
export const STORE = /\.(?:jpe?g|png|gif|webp|avif|heic|mp4|mov|m4a|mp3|ogg|webm|zip|gz|7z|rar|xz|bz2|pdf|docx|xlsx|pptx|odt|ods|epub|woff2?)$/i;

// Control and direction-override characters can disguise a name ("invoice‮txt.exe"): replaced with _.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f؜​-‏‪-‮⁦-⁩﻿]/g;
const ext = (n: string) => n.match(/(\.[^.]+)$/)?.[1] ?? '';
const base = (n: string) => n.slice(0, n.length - ext(n).length);

/** A file name safe to use as a ZIP entry or a download: no folders, no hidden characters. */
export function cleanName(n: string): string {
  const c = n.replace(HIDDEN, '_').replace(/[\\/]/g, '_').trim();
  return c === '' || c === '.' || c === '..' ? 'file' : c;
}
/** Entry names for files dropped together: cleaned, and made unique ignoring case ("a (2).txt"). */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map(n => {
    let c = cleanName(n), k = 1;
    while (used.has(c.toLowerCase())) c = `${base(cleanName(n))} (${++k})${ext(cleanName(n))}`;
    used.add(c.toLowerCase());
    return c;
  });
}
/** The archive's own name, from what the person typed. */
export const zipFileName = (typed: string) => (typed.replace(HIDDEN, '').replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\.zip$/i, '').trim() || 'files') + '.zip';

export type ToZip = { name: string; bytes: Uint8Array; lastModified?: number };
export async function createZip(ctx: Ctx, files: ToZip[]): Promise<Uint8Array> {
  if (!files.length) throw new ToolError('Add at least one file.');
  if (files.length > MAX_FILES) throw new ToolError(`At most ${MAX_FILES.toLocaleString('en')} files in one ZIP.`);
  if (files.reduce((s, f) => s + f.bytes.length, 0) > MAX_INPUT) throw new ToolError('Files over 500 MB in total are too large for this tab.');
  const names = uniqueNames(files.map(f => f.name));
  const r = await ctx.run('fflate', {
    op: 'zip',
    files: Object.fromEntries(files.map((f, i) => [names[i]!, f.bytes])),
    levels: Object.fromEntries(names.map(n => [n, STORE.test(n) ? 0 : 6] as const)),
    mtimes: Object.fromEntries(files.flatMap((f, i) => f.lastModified ? [[names[i]!, f.lastModified]] : [])),
  });
  return r.bytes!;
}

/**
 * Counts entries with the "encrypted" flag, from the central directory. Best effort: an archive whose directory
 * cannot be read here returns 0 and is left to fflate.
 */
export function encryptedEntries(u: Uint8Array): number {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) {
    if (v.getUint32(i, true) !== 0x06054b50) continue;
    const count = v.getUint16(i + 10, true);
    let p = v.getUint32(i + 16, true), n = 0;
    if (p === 0xffffffff) return 0;
    for (let k = 0; k < count && p + 46 <= u.length; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) return n;
      if (v.getUint16(p + 8, true) & 1) n++;
      p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return n;
  }
  return 0;
}

export type Entry = { path: string; name: string; size: number; data: Uint8Array };
/** The files in an archive (folders left out), with their full path for display and a safe name for saving. */
export async function openZip(ctx: Ctx, buf: ArrayBuffer): Promise<Entry[]> {
  if (buf.byteLength > MAX_INPUT) throw new ToolError('Over 500 MB: too large for this tab.');
  if (encryptedEntries(new Uint8Array(buf))) throw new ToolError('This ZIP is password-protected. This tool cannot open password-protected archives.');
  let files: Record<string, Uint8Array>;
  try {
    files = (await ctx.run('fflate', { op: 'unzip', zip: buf, ext: '*', maxEntry: MAX_EXPANDED, maxTotal: MAX_EXPANDED, maxCount: MAX_ENTRIES })).files!;
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    if (/unpacks to more/.test(m)) throw new ToolError(`This archive expands past 500 MB or holds over ${MAX_ENTRIES.toLocaleString('en')} files; refused to protect your browser.`);
    if (/not a ZIP/.test(m)) throw new ToolError('This file is not a ZIP this tool can open. It may be damaged or use an unsupported method.');
    throw e;
  }
  const keys = Object.keys(files).filter(k => !k.endsWith('/') && !k.endsWith('\\'));
  const names = uniqueNames(keys.map(k => k.split(/[\\/]/).pop() ?? ''));
  return keys.map((k, i) => ({ path: k.replace(HIDDEN, '_'), name: names[i]!, size: files[k]!.length, data: files[k]! }));
}

const Options = z.object({ mode: z.enum(['create', 'extract']).default('create'), name: z.string().max(200).optional() }).strict();
type Options = z.input<typeof Options>;

export const zip: ToolDef<Options> = {
  id: 'zip',
  engines: ['fflate'],
  // Opening takes a .zip; creating takes any file (checked by count and size in the pipeline).
  accepts: ['.zip', 'application/zip', 'application/x-zip-compressed'],
  limits: { maxBytes: MAX_INPUT, maxFiles: MAX_FILES },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(ctx, files: InFile[], opts): Promise<ToolResult> {
    const o = Options.parse(opts);
    if (o.mode === 'create') {
      const bytes = await createZip(ctx, files.map(f => ({ name: f.name, bytes: new Uint8Array(f.bytes) })));
      return { files: [{ name: zipFileName(o.name ?? 'files'), type: 'application/zip', bytes }], message: `Zipped ${files.length} ${files.length === 1 ? 'file' : 'files'}.`, stats: { files: files.length, bytes: bytes.length } };
    }
    checkInput({ ...this, limits: { maxBytes: MAX_INPUT, maxFiles: 1 } }, files);
    if (!files[0]) throw new ToolError('Add a .zip file.');
    const es = await openZip(ctx, files[0].bytes);
    return { files: es.map(e => ({ name: e.name, type: 'application/octet-stream', bytes: e.data })), message: `${es.length} ${es.length === 1 ? 'file' : 'files'} in ${files[0].name}.`, stats: { files: es.length } };
  },
};
