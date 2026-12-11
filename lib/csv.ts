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
