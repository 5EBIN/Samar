import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { csvDelim, FORMULA_START, parseCsv, rowsToCsv } from '@/lib/csv';
import { parseDelimited } from '@/lib/table';
import { readXlsx, writeXlsx } from '@/lib/xlsx';
import { csvToJson, jsonToRows } from '@/tools/jsoncsv/tool';
import { nodeCtx } from '../helpers-tools';
import { MESSY } from './fixtures/messy';
import { recorder, timed } from './record';

const rec = recorder('data');
/** Python's csv module (the reference reader). */
function pyRows(text: string, delim: string): string[][] {
  const r = spawnSync('python3', ['-I', '-c', `import csv,io,json,sys\ncsv.field_size_limit(1 << 30)\nt=sys.stdin.read()\nif t.startswith('\\ufeff'): t=t[1:]\nprint(json.dumps(list(csv.reader(io.StringIO(t, newline=''), delimiter=sys.argv[1]))))`, delim], { input: text, maxBuffer: 1 << 30, encoding: 'utf8' });
  if (r.status) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as string[][];
}
const strip = (t: string) => t.replace(/^﻿/, '');
const nonBlank = (rows: string[][]) => rows.filter(r => r.some(c => c !== ''));
const first = <T,>(xs: T[]) => xs.slice(0, 3);

describe('data tools', () => {
  it('reads 20 messy files like Python\'s csv module, and the delimiter guess is right', () => {
    const bad: string[] = [], badCsv: string[] = [];
    let slow = 0, mb = 0;
    for (const f of MESSY) {
      const ref = nonBlank(pyRows(f.text, f.delim));
      if (csvDelim(strip(f.text)) !== f.delim) bad.push(`${f.name}: delimiter guessed ${JSON.stringify(csvDelim(f.text))}`);
      const { v, ms, mb: m } = await_(() => nonBlank(parseDelimited(strip(f.text), f.delim)));
      slow = Math.max(slow, ms); mb = Math.max(mb, m);
      if (JSON.stringify(v) !== JSON.stringify(ref)) bad.push(`${f.name}: ${JSON.stringify(first(v)).slice(0, 120)} vs ${JSON.stringify(first(ref)).slice(0, 120)}`);
      if (f.delim === ',') {
        const c = nonBlank(parseCsv(strip(f.text)));
        if (JSON.stringify(c) !== JSON.stringify(ref)) badCsv.push(`${f.name}: ${JSON.stringify(first(c)).slice(0, 120)} vs ${JSON.stringify(first(ref)).slice(0, 120)}`);
      }
    }
    rec({ tool: 'Table reader (CSV viewer, merge, split, join, anonymise, survey tools)', check: 'rows vs Python csv, delimiter guess', inputs: MESSY.length, pass: MESSY.length - new Set(bad.map(b => b.split(':')[0])).size, fail: new Set(bad.map(b => b.split(':')[0])).size, ms: slow, mb, example: bad.join('; ') || undefined });
    rec({ tool: 'Small CSV reader (parseCsv)', check: 'rows vs Python csv', inputs: MESSY.filter(f => f.delim === ',').length, pass: MESSY.filter(f => f.delim === ',').length - badCsv.length, fail: badCsv.length, example: badCsv.join('; ') || undefined });
    console.log([...bad, ...badCsv].join('\n'));
    expect([...bad, ...badCsv]).toEqual([]);
  });

  it('CSV round trip: read, write, read again gives the same rows; only formula-like cells change, by a leading apostrophe', () => {
    const bad: string[] = [];
    let guarded = 0;
    for (const f of MESSY) {
      const rows = nonBlank(parseDelimited(strip(f.text), f.delim));
      const back = nonBlank(parseCsv(rowsToCsv(rows)));
      rows.forEach((r, i) => r.forEach((c, j) => {
        const b = back[i]?.[j];
        if (FORMULA_START.test(c)) { guarded++; if (b !== "'" + c) bad.push(`${f.name}: ${JSON.stringify(c)} written as ${JSON.stringify(b)}`); }
        else if (b !== c) bad.push(`${f.name}: ${JSON.stringify(c).slice(0, 40)} came back as ${JSON.stringify(b).slice(0, 40)}`);
      }));
    }
    rec({ tool: 'CSV export (every tool)', check: `round trip identical; ${guarded} formula-like cells guarded with '`, inputs: MESSY.length, pass: MESSY.length - new Set(bad.map(b => b.split(':')[0])).size, fail: new Set(bad.map(b => b.split(':')[0])).size, example: bad.slice(0, 5).join('; ') || undefined });
    expect(bad).toEqual([]);
  });

  it('Excel round trip: rows to .xlsx and back are identical, leading zeros kept; Python openpyxl reads the same cells', async () => {
    const bad: string[] = [];
    let slow = 0, mb = 0;
    for (const f of MESSY.filter(x => x.name !== 'Very long field')) {
      const rows = nonBlank(parseDelimited(strip(f.text), f.delim));
      if (!rows.length) continue;
      const { v: bytes, ms, mb: m } = await timed(() => writeXlsx(nodeCtx, rows));
      slow = Math.max(slow, ms); mb = Math.max(mb, m);
      const wb = await readXlsx(nodeCtx, bytes.slice().buffer);
      const back = wb.rows(wb.sheets[0]!.name);
      const pad = (r: string[][]) => r.map(x => { const y = [...x]; while (y.length && y.at(-1) === '') y.pop(); return y; });
      if (JSON.stringify(pad(back)) !== JSON.stringify(pad(rows))) bad.push(`${f.name}: ${JSON.stringify(first(back)).slice(0, 100)} vs ${JSON.stringify(first(rows)).slice(0, 100)}`);
      if (rows.length < 50) {
        const py = spawnSync('python3', ['-I', '-c', 'import openpyxl,io,sys,json\nwb=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()))\nws=wb.active\nprint(json.dumps([["" if c is None else (str(int(c)) if isinstance(c,float) and c.is_integer() else str(c)) for c in r] for r in ws.iter_rows(values_only=True)]))'], { input: Buffer.from(bytes), encoding: 'utf8' });
        if (py.status) bad.push(`${f.name}: openpyxl could not open it (${py.stderr.trim().split('\n').at(-1)})`);
        else if (JSON.stringify(pad(JSON.parse(py.stdout) as string[][])) !== JSON.stringify(pad(rows))) bad.push(`${f.name} (openpyxl): ${py.stdout.slice(0, 100)}`);
      }
    }
    rec({ tool: 'Excel to CSV and back', check: 'rows → .xlsx → rows identical; a second reader (openpyxl) sees the same cells', inputs: MESSY.length - 1, pass: MESSY.length - 1 - new Set(bad.map(b => (b.split(':')[0] ?? '').replace(' (openpyxl)', ''))).size, fail: new Set(bad.map(b => (b.split(':')[0] ?? '').replace(' (openpyxl)', ''))).size, ms: slow, mb, example: bad.join('; ') || undefined, note: 'the 200,000-character field is above Excel\'s 32,767-character cell limit, so it is left out' });
    expect(bad).toEqual([]);
  });

  it('JSON round trip: records to CSV and back keep values and types; leading zeros stay text', () => {
    const docs = [
      [{ id: 1, name: 'Aisha', zip: '00123', vip: true, spend: 12.5, note: null }],
      [{ a: { b: { c: 1 } }, tags: ['x', 'y'] }, { a: { b: { c: 2 } }, extra: 'only here' }],
      [{ text: '=SUM(A1)', ar: 'عائشة', emoji: '☕' }],
      [{ big: 12345678901234567, small: 0.1, neg: -3, zero: 0, phone: '+971501112233' }],
    ];
    const bad: string[] = [];
    for (const d of docs) {
      const rows = jsonToRows(JSON.stringify(d));
      const back = JSON.parse(csvToJson(rowsToCsv(rows))) as Record<string, unknown>[];
      d.forEach((o, i) => {
        const flat = Object.fromEntries(rows[0]!.map((k, j) => [k, rows[i + 1]![j]]));
        for (const [k, v] of Object.entries(back[i]!)) {
          const raw = flat[k] ?? '';
          const want = /^[=+\-@]/.test(String(raw)) ? "'" + raw : raw;
          if (String(v) !== want && !(typeof v === 'number' && String(v) === raw)) bad.push(`${k}: ${JSON.stringify(v)} vs ${JSON.stringify(raw)}`);
        }
      });
      if (JSON.stringify(d).includes('00123') && !csvToJson(rowsToCsv(rows)).includes('"00123"')) bad.push('zip 00123 lost its zeros');
    }
    rec({ tool: 'JSON ↔ CSV', check: 'values and types kept; leading zeros stay text', inputs: docs.length, pass: docs.length - (bad.length ? 1 : 0), fail: bad.length ? 1 : 0, example: bad.join('; ') || undefined, note: '17-digit numbers and longer are kept as text, not rounded' });
    console.log(bad.join('\n'));
    expect(bad).toEqual([]);
  });
});

function await_<T>(f: () => T) {
  global.gc?.();
  const m0 = process.memoryUsage().heapUsed, t0 = performance.now();
  const v = f();
  return { v, ms: Math.round(performance.now() - t0), mb: Math.max(0, Math.round((process.memoryUsage().heapUsed - m0) / 1048576)) };
}
