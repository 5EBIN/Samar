// A CSV record reader that takes text in chunks, so a file of any size can be read through File.stream() without
// holding it whole. Same rules as lib/table.ts parseDelimited: RFC 4180 quoting (a quote opens a quoted field only at
// the start of a field), doubled quotes, CRLF, LF or CR line ends. A chunk may end anywhere, even inside a quote.
export class CsvRecords {
  private row: string[] = [];
  private f = '';
  private q = false;
  private quoteAtEnd = false; // a quote inside a quoted field was the last character of the previous chunk
  private crAtEnd = false;    // a CR ended a record at the end of the previous chunk; a following LF belongs to it
  private started = false;
  constructor(private dl = ',') {}

  push(t: string): string[][] {
    const out: string[][] = [];
    let i = 0;
    if (this.crAtEnd) { this.crAtEnd = false; if (t[0] === '\n') i = 1; }
    if (this.quoteAtEnd) {
      this.quoteAtEnd = false;
      if (t[i] === '"') { this.f += '"'; i++; } else this.q = false;
    }
    for (; i < t.length; i++) {
      const c = t[i]!;
      if (this.q) {
        if (c === '"') {
          if (i + 1 === t.length) { this.quoteAtEnd = true; break; }
          if (t[i + 1] === '"') { this.f += '"'; i++; } else this.q = false;
        } else this.f += c;
      } else if (c === '"' && this.f === '') this.q = true;
      else if (c === this.dl) { this.row.push(this.f); this.f = ''; this.started = true; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r') { if (i + 1 === t.length) this.crAtEnd = true; else if (t[i + 1] === '\n') i++; }
        this.row.push(this.f); out.push(this.row); this.row = []; this.f = ''; this.started = false;
      } else { this.f += c; this.started = true; }
    }
    return out;
  }

  end(): string[][] {
    if (this.quoteAtEnd) { this.quoteAtEnd = false; this.q = false; }
    if (this.f || this.row.length || this.started) { this.row.push(this.f); const r = this.row; this.row = []; this.f = ''; this.started = false; return [r]; }
    return [];
  }
}

/** Text chunks of a byte stream, decoded as UTF-8 (a character split across chunks is kept whole). */
export async function* textChunks(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<string> {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  try {
    for (;;) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError');
      const { done, value } = await reader.read();
      if (done) break;
      const s = dec.decode(value, { stream: true });
      if (s) yield s;
    }
    const tail = dec.decode();
    if (tail) yield tail;
  } finally { reader.releaseLock(); }
}
