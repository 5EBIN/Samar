// Excel ↔ CSV: read a sheet of an .xlsx/.xlsm workbook as CSV, or write CSV rows into a one-sheet .xlsx.
// Unzip and zip run in the fflate engine; the XML reader and writer are in lib/xlsx.ts.
// HANDOFF §22: in the demo a library that failed to load threw an unhandled "Engine failed to load". Here an engine
// that cannot load rejects with one plain message (loadOnce and the engine client, engines/types.ts), and the page
// catches every call (open, sample, save) and shows it.
import { z } from 'zod';
import { rowsToCsv } from '@/lib/csv';
import { rowsOf } from '@/lib/table';
import { MAX_XLSX_BYTES, readXlsx, writeXlsx, XLSX_TYPE, type Workbook } from '@/lib/xlsx';
import { baseName } from '@/core/format';
import { checkInput, ToolError, type Ctx, type ToolDef, type ToolResult } from '../types';

export async function openWorkbook(ctx: Ctx, bytes: ArrayBuffer): Promise<Workbook> {
  if (bytes.byteLength > MAX_XLSX_BYTES) throw new ToolError('Over 50 MB. Split the workbook first.');
  return readXlsx(ctx, bytes);
}
export async function toXlsx(ctx: Ctx, rows: string[][]): Promise<Uint8Array> {
  if (!rows.length) throw new ToolError('Paste or load some CSV first.');
  return writeXlsx(ctx, rows);
}
export const dataRows = (rows: string[][]) => Math.max(0, rows.length - 1);

export const Options = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('x2c'), sheet: z.string().max(200).optional() }).strict(),
  z.object({ mode: z.literal('c2x'), csv: z.string().max(MAX_XLSX_BYTES).optional() }).strict(),
]);
export type Options = z.infer<typeof Options>;

export const excel: ToolDef<Options> = {
  id: 'excel',
  engines: ['fflate'],
  accepts: ['.xlsx', '.xlsm', '.csv', '.tsv', '.txt', 'text/csv', 'text/plain', XLSX_TYPE],
  limits: { maxBytes: MAX_XLSX_BYTES, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (o.mode === 'x2c') {
      if (!f || !/\.xls[xm]$/i.test(f.name)) throw new ToolError(f && /\.xls$/i.test(f.name) ? 'Old .xls files are not supported; save as .xlsx first.' : 'Add an .xlsx file.');
      const wb = await openWorkbook(ctx, f.bytes);
      const name = o.sheet ?? wb.sheets[0]!.name;
      if (!wb.sheets.some(s => s.name === name)) throw new ToolError(`There is no sheet called “${name}”.`);
      const rows = wb.rows(name);
      return {
        files: [{ name: `${name}.csv`, type: 'text/csv', bytes: new TextEncoder().encode(rowsToCsv(rows)) }],
        message: `${baseName(f.name)}: ${wb.sheets.length} sheet${wb.sheets.length === 1 ? '' : 's'}; “${name}” has ${dataRows(rows).toLocaleString('en')} rows.`,
        stats: { sheets: wb.sheets.length, rows: dataRows(rows), columns: rows[0]?.length ?? 0 },
      };
    }
    const text = f ? new TextDecoder().decode(f.bytes) : (o.csv ?? '');
    const rows = rowsOf(text);
    const bytes = await toXlsx(ctx, rows);
    return {
      files: [{ name: f ? baseName(f.name) + '.xlsx' : 'converted.xlsx', type: XLSX_TYPE, bytes }],
      message: `Saved ${dataRows(rows).toLocaleString('en')} rows and ${rows[0]?.length ?? 0} columns as .xlsx.`,
      stats: { rows: dataRows(rows), columns: rows[0]?.length ?? 0 },
    };
  },
};
