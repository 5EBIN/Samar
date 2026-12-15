// Survey and review files as one table: a header row and text cells. The demo's SV.load, for CSV, TSV, Excel
// (.xlsx/.xlsm), JSON (a list of records or of strings) and text (one comment per line).
import type { Ctx, InFile } from '@/tools/types';
import { readXlsx } from './xlsx';
import { csvDelim } from './csv';

export type Table = { h: string[]; rows: string[][] };
export const TABLE_ACCEPT = ['.csv', '.tsv', '.xlsx', '.xlsm', '.json', '.txt', '.md', 'text/csv', 'text/plain', 'application/json'];
export const MAX_TABLE_BYTES = 50 * 1048576;
export const MAX_ROWS = 200_000;

/** The demo's CSV reader with any one-character delimiter (the demo turned tabs into commas, which split cells with commas in them).
 * A quote opens a quoted field only at the start of a field, as in parseCsv. */
export function parseDelimited(t: string, dl = ','): string[][] {
  const R: string[][] = [];
  let row: string[] = [], f = '', q = false, at = true;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!, was = at;
    at = false;
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && was) q = true;
    else if (c === dl) { row.push(f); f = ''; at = true; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); R.push(row); row = []; f = ''; at = true; }
    else f += c;
  }
  if (f || row.length) { row.push(f); R.push(row); }
  return R;
}

const cap = (t: Table): Table => { if (t.rows.length > MAX_ROWS) throw new Error(`More than ${MAX_ROWS.toLocaleString('en')} rows. Split the file first.`); return t; };
const named = (h: string[]) => h.map((x, i) => x.trim() || 'Column ' + (i + 1));

export function parseTable(text: string, dl = ','): Table {
  const R = parseDelimited(text.replace(/^﻿/, ''), dl).filter(r => r.some(c => c && c.trim()));
  if (R.length < 2) throw new Error('Need a header row and at least one data row');
  const h = named(R[0]!);
  return cap({ h, rows: R.slice(1).map(r => h.map((_, i) => (r[i] ?? '').trim())) });
}
export function fromRows(rows: string[][]): Table {
  const R = rows.map(r => r.map(c => (c == null ? '' : String(c).trim()))).filter(r => r.some(Boolean));
  if (!R.length) throw new Error('No rows found');
  const h = named(R[0]!);
  return cap({ h, rows: R.slice(1).map(r => h.map((_, i) => r[i] ?? '')) });
}
export const fromLines = (text: string): Table =>
  cap({ h: ['comment'], rows: text.replace(/\r/g, '').split(/\n+/).map(s => s.trim()).filter(Boolean).map(s => [s]) });

export function fromJson(text: string): Table {
  let j: unknown;
  try { j = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new Error('This JSON file could not be read.'); }
  const a = Array.isArray(j) ? j : (j && typeof j === 'object' ? Object.values(j).find(Array.isArray) : undefined) ?? [];
  if (!a.length) throw new Error('No list of records found in that JSON');
  if (typeof a[0] !== 'object' || a[0] === null) return cap({ h: ['comment'], rows: a.map(x => [String(x ?? '')]) });
  const keys = [...new Set(a.flatMap(o => (o && typeof o === 'object' ? Object.keys(o) : [])))];
  const cell = (v: unknown) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return cap({ h: keys, rows: a.map(o => keys.map(k => (o && typeof o === 'object' ? cell((o as Record<string, unknown>)[k]) : ''))) });
}

export async function loadTable(ctx: Ctx, f: InFile): Promise<Table> {
  const n = f.name.toLowerCase();
  if (f.size > MAX_TABLE_BYTES) throw new Error('Over 50 MB. Split the file first.');
  if (/\.xls[xm]$/.test(n)) { const wb = await readXlsx(ctx, f.bytes); return fromRows(wb.rows(wb.sheets[0]!.name)); }
  if (n.endsWith('.xls')) throw new Error('Old .xls files are not supported; save as .xlsx or CSV');
  const t = new TextDecoder().decode(f.bytes);
  if (n.endsWith('.json')) return fromJson(t);
  if (n.endsWith('.txt') || n.endsWith('.md')) return fromLines(t);
  return parseTable(t, n.endsWith('.tsv') ? '\t' : ',');
}

/** The demo's column guess: the first header matching re, else the first column. */
export const guessCol = (h: string[], re: RegExp) => Math.max(0, h.findIndex(x => re.test(x)));
/** The first header matching re, or -1 (for the "Split by" column). */
export const findCol = (h: string[], re: RegExp) => h.findIndex(x => re.test(x));

/** The demo's sample: 25 invented grocery-delivery responses. */
export const SURVEY_SAMPLE = "respondent,region,nps,comment\nR115,Abu Dhabi,6,Helpful support but the wait was too long\nR123,Abu Dhabi,10,Great selection of local brands\nR119,Dubai,9,\"Good value, I will order again\"\nR122,Dubai,3,The fruit was not fresh\nR117,Sharjah,8,Prices are fair for the quality\nR116,Sharjah,9,Chat support was friendly and fast\nR101,Abu Dhabi,9,Delivery was fast and the driver was polite\nR120,Abu Dhabi,3,Delivery fee is ridiculous\nR102,Dubai,3,Order arrived two days late and nobody called\nR105,Dubai,1,Late again. Third time this month.\nR108,Abu Dhabi,2,App keeps crashing when I try to pay\nR114,Abu Dhabi,2,The agent was rude and unhelpful\nR118,Dubai,4,Too expensive compared to other shops\nR104,Sharjah,10,\"Quick delivery, everything in perfect condition\"\nR124,Abu Dhabi,8,Product quality is not bad at all\nR113,Dubai,1,Support never answers the phone\nR111,Dubai,8,App works fine\nR103,Abu Dhabi,2,\"Delivery took forever, very disappointed\"\nR112,Sharjah,10,\"Support solved my issue in five minutes, great team\"\nR121,Abu Dhabi,9,Fresh products and good packaging\nR110,Abu Dhabi,3,\"Search in the app is useless, can't find anything\"\nR106,Dubai,4,The delivery slot I picked was not respected\nR107,Abu Dhabi,9,The app is easy to use and checkout is quick\nR125,Sharjah,2,Items were damaged in the box\nR109,Abu Dhabi,10,Love the new app design!\n";

/** The demo's rowsOf: CSV text with its delimiter guessed, the byte-order mark dropped and blank rows removed. */
export const rowsOf = (t: string) => parseDelimited(t.replace(/^﻿/, ''), csvDelim(t)).filter(r => r.some(c => c.trim()));
