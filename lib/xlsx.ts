// Reads .xlsx / .xlsm workbooks: the demo's reader (sheet list, shared strings, inline strings, booleans, cell refs),
// over the fflate engine for the unzip and lib/xml.ts for the XML. Values are returned as the text Excel stored.
import type { Ctx } from '@/tools/types';
import { all, first, parseXml, textOf, type XNode } from './xml';

export const MAX_XLSX_BYTES = 50 * 1048576;
export type Workbook = { sheets: { name: string; path: string }[]; rows(name: string): string[][] };

/** Column letters to a 0-based index: A → 0, Z → 25, AA → 26. */
export const colIndex = (ref: string) => ref.replace(/[^A-Z]/g, '').split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export function workbookFrom(files: Record<string, Uint8Array>): Workbook {
  const td = new TextDecoder();
  const get = (n: string): XNode | null => (files[n] ? parseXml(td.decode(files[n])) : null);
  const wb = get('xl/workbook.xml');
  if (!wb) throw new Error('This is not an .xlsx workbook. Old .xls files: save as .xlsx first.');
  const rels = get('xl/_rels/workbook.xml.rels'), rm: Record<string, string> = {};
  if (rels) for (const r of all(rels, 'Relationship')) rm[r.attrs.Id ?? ''] = r.attrs.Target ?? '';
  const ss = get('xl/sharedStrings.xml');
  const strs = ss ? all(ss, 'si').map(si => all(si, 't').map(textOf).join('')) : [];
  const sheets = all(wb, 'sheet').map(sh => {
    let t = rm[sh.attrs['r:id'] ?? ''] ?? '';
    t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    return { name: sh.attrs.name ?? 'Sheet', path: t };
  });
  if (!sheets.length) throw new Error('This workbook has no sheets.');
  const rows = (name: string): string[][] => {
    const sh = sheets.find(s => s.name === name);
    const d = sh ? get(sh.path) : null;
    if (!d) return [];
    const out: string[][] = [];
    all(d, 'row').forEach((r, k) => {
      const ri = (Number(r.attrs.r) || k + 1) - 1, row: string[] = [];
      if (ri < 0 || ri > 1_048_575) return;
      for (const c of all(r, 'c')) {
        const ref = c.attrs.r ?? '', ci = ref ? colIndex(ref) : row.length, t = c.attrs.t, v = first(c, 'v');
        if (ci < 0 || ci > 16383) continue;
        row[ci] = t === 's' ? (strs[Number(v ? textOf(v) : NaN)] ?? '') : t === 'inlineStr' ? all(c, 't').map(textOf).join('') : t === 'b' ? (v && textOf(v) === '1' ? 'TRUE' : 'FALSE') : (v ? textOf(v) : '');
      }
      out[ri] = Array.from(row, x => x ?? '');
    });
    const w = Math.max(0, ...out.filter(Boolean).map(r => r.length));
    return Array.from(out, r => { const x = r ?? []; while (x.length < w) x.push(''); return x; });
  };
  return { sheets, rows };
}

export async function readXlsx(ctx: Ctx, buf: ArrayBuffer): Promise<Workbook> {
  if (buf.byteLength > MAX_XLSX_BYTES) throw new Error('Over 50 MB. Split the workbook first.');
  const r = await ctx.run('fflate', { op: 'unzip', zip: buf, ext: ['.xml', '.rels'], maxEntry: 150 * 1048576, maxTotal: 400 * 1048576 });
  return workbookFrom(r.files!);
}
