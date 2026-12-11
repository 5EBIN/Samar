// A small CSV reader (RFC 4180 quoting; CRLF, LF or CR line ends). Shared by the tools that read CSV.
/** The demo's small CSV reader: quotes, doubled quotes, CRLF. */
export function parseCsv(t: string): string[][] {
  const R: string[][] = [];
  let row: string[] = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); R.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); R.push(row); }
  return R;
}

/** One CSV cell, guarded against formula injection: a cell starting with = + - @ tab or CR gets a leading apostrophe. */
export const csvCell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
/** Rows to CSV text with every cell guarded, ending in a newline. */
export const rowsToCsv = (rows: unknown[][]) => rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';

/** The demo's delimiter guess from the first line: tab, then semicolon if it outnumbers commas, else comma. */
export const csvDelim = (t: string) => {
  const l = t.split('\n')[0] ?? '';
  return l.includes('\t') ? '\t' : (l.match(/;/g) ?? []).length > (l.match(/,/g) ?? []).length ? ';' : ',';
};

/** The demo's sample customer list, used by the data tools. */
export const SAMPLE_CUST = 'customer_id,name,email,phone,city,spend\nC001,Aisha Rahman,aisha@example.com,+971 50 111 2233,Dubai,1240\nC002,Omar Khan,omar@example.com,+971 55 444 1122,Abu Dhabi,860\nC003,Priya Nair,priya@example.com,+91 98470 12345,Kochi,2310\nC004,Li Wei,li@example.com,+65 8123 4567,Singapore,450\nC005,Sara Haddad,sara@example.com,+971 52 777 8899,Sharjah,0';
