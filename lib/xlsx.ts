// Reads .xlsx / .xlsm workbooks: the demo's reader (sheet list, shared strings, inline strings, booleans, cell refs),
// over the fflate engine for the unzip and lib/xml.ts for the XML. Values are returned as the text Excel stored.
import type { Ctx } from '@/tools/types';
import { all, first, parseXml, textOf, type XNode } from './xml';

export const MAX_XLSX_BYTES = 50 * 1048576;
export type Workbook = { sheets: { name: string; path: string }[]; rows(name: string): string[][] };

/** Column letters to a 0-based index: A → 0, Z → 25, AA → 26. */
export const colIndex = (ref: string) => ref.replace(/[^A-Z]/g, '').split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** The width of a zeros-only number format ("00000", "\"\"00000", "00000;@"), else 0. */
export const zeroPad = (code: string) => { const m = code.split(';')[0]!.replace(/\\|"/g, '').match(/^0+$/); return m ? m[0].length : 0; };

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
  // Leading zeros: a number cell shown through a zeros-only format such as 00000 (ZIP codes, IDs) reads as Excel shows
  // it, "00123", not as the stored 123 (Sebin's 2026-12-13 ruling: leading zeros stay text in every export).
  const st = get('xl/styles.xml'), fmts: Record<string, string> = {};
  if (st) for (const f of all(st, 'numFmt')) fmts[f.attrs.numFmtId ?? ''] = f.attrs.formatCode ?? '';
  const cx = st ? first(st, 'cellXfs') : undefined, xfs = cx ? all(cx, 'xf').map(x => zeroPad(fmts[x.attrs.numFmtId ?? ''] ?? '')) : [];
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
        if ((!t || t === 'n') && v) { const pad = xfs[Number(c.attrs.s ?? 0)] ?? 0, x = textOf(v); if (pad > 1 && /^\d+$/.test(x)) { row[ci] = x.padStart(pad, '0'); continue; } }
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

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
/** Text for an XML text node or attribute: control characters XML cannot hold are dropped, markup characters escaped. */
export const xmlText = (s: unknown) => String(s ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** 0-based column index to letters: 0 → A, 25 → Z, 26 → AA. */
export const colName = (i: number) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
/** A cell is stored as a number when it is a plain decimal under 16 characters with no leading zero (so IDs like 007 stay text). */
export const isPlainNumber = (s: string) => s.length < 16 && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(s);

/** The parts of a one-sheet workbook (the demo's writer). Everything that is not a plain number is an inline string, never a formula. */
export function xlsxParts(rows: string[][], sheetName = 'Sheet1'): Record<string, Uint8Array> {
  if (rows.length > 1_048_576) throw new Error('More than 1,048,576 rows: Excel cannot open that many.');
  if (rows.some(r => r.length > 16384)) throw new Error('More than 16,384 columns: Excel cannot open that many.');
  const e = (s: string) => new TextEncoder().encode(s);
  const sheet = XML_HEAD + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = colName(ci) + (ri + 1), s = String(v ?? '').trim();
    return isPlainNumber(s) ? `<c r="${ref}"><v>${s}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(v)}</t></is></c>`;
  }).join('')}</row>`).join('') + '</sheetData></worksheet>';
  return {
    '[Content_Types].xml': e(XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels': e(XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': e(XML_HEAD + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlText(sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1')}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': e(XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': e(sheet),
  };
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Rows to .xlsx bytes, zipped by the fflate engine. */
export async function writeXlsx(ctx: Ctx, rows: string[][], sheetName?: string): Promise<Uint8Array> {
  const r = await ctx.run('fflate', { op: 'zip', files: xlsxParts(rows, sheetName), level: 6 });
  return r.bytes!;
}
