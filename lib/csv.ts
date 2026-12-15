// A small CSV reader (RFC 4180 quoting; CRLF, LF or CR line ends). Shared by the tools that read CSV.
/** The demo's small CSV reader: quotes, doubled quotes, CRLF. A quote opens a quoted field only at the start of a field;
 * anywhere else it is kept as text, as Python's csv module and spreadsheets read it (group 11 part 5). */
export function parseCsv(t: string): string[][] {
  const R: string[][] = [];
  let row: string[] = [], f = '', q = false, at = true;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!, was = at;
    at = false;
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && was) q = true;
    else if (c === ',') { row.push(f); f = ''; at = true; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); R.push(row); row = []; f = ''; at = true; }
    else f += c;
  }
  if (f || row.length) { row.push(f); R.push(row); }
  return R;
}

/** Leading characters a spreadsheet may read as the start of a formula: = + - @ tab CR (DUET check 7), plus LF and the
 * full-width ＝ ＋ － ＠ that some locales also treat as formulas (OWASP CSV Injection). */
export const FORMULA_START = /^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;
/** One CSV cell, guarded against formula injection: a cell starting with one of FORMULA_START gets a leading apostrophe. */
export const csvCell = (v: unknown) => { let s = String(v ?? ''); if (FORMULA_START.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
/** Rows to CSV text with every cell guarded, ending in a newline. */
export const rowsToCsv = (rows: unknown[][]) => rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';

/** The demo's delimiter guess from the first line: tab, then semicolon if it outnumbers commas, else comma. */
export const csvDelim = (t: string) => {
  const l = t.split('\n')[0] ?? '';
  return l.includes('\t') ? '\t' : (l.match(/;/g) ?? []).length > (l.match(/,/g) ?? []).length ? ';' : ',';
};

/** The demo's sample customer list, used by the data tools. */
export const SAMPLE_CUST = 'customer_id,name,email,phone,city,spend\nC001,Aisha Rahman,aisha@example.com,+971 50 111 2233,Dubai,1240\nC002,Omar Khan,omar@example.com,+971 55 444 1122,Abu Dhabi,860\nC003,Priya Nair,priya@example.com,+91 98470 12345,Kochi,2310\nC004,Li Wei,li@example.com,+65 8123 4567,Singapore,450\nC005,Sara Haddad,sara@example.com,+971 52 777 8899,Sharjah,0';
export const SAMPLE_ORD = 'order_id,customer_id,item,amount\nO-101,C001,Compress PDF Pro,49\nO-102,C003,Team plan,199\nO-103,C001,Add-on,19\nO-104,C009,Gift card,25\nO-105,C004,Team plan,199';

/** The demo's generated order list (seeded, so the same every time): sample data for Merge and Split. */
export function sampleOrders(n: number): string {
  const reg = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Mumbai', 'Delhi'], it = ['Plan A', 'Plan B', 'Add-on'];
  let s = 11;
  const r = ['order_id,date,region,item,amount'];
  for (let i = 1; i <= n; i++) {
    s = (s * 16807) % 2147483647;
    r.push(`O-${String(i).padStart(5, '0')},2026-${String(1 + (s % 12)).padStart(2, '0')}-${String(1 + (s % 28)).padStart(2, '0')},${reg[s % 5]},${it[s % 3]},${20 + (s % 480)}`);
  }
  return r.join('\n');
}
