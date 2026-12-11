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
