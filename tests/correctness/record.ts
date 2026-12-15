// Collects one row per tool check and writes them when the file's tests end.
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterAll } from 'vitest';

export type Row = { tool: string; check: string; inputs: number; pass: number; fail: number; ms?: number; mb?: number; example?: string; note?: string };
export function recorder(area: string) {
  const rows: Row[] = [];
  afterAll(() => {
    mkdirSync('docs/quality/correctness', { recursive: true });
    writeFileSync(`docs/quality/correctness/${area}.json`, JSON.stringify({ area, rows }, null, 1) + '\n');
  });
  return (r: Row) => { rows.push(r); return r; };
}
/** Time and heap growth of one call. */
export async function timed<T>(f: () => Promise<T> | T): Promise<{ v: T; ms: number; mb: number }> {
  global.gc?.();
  const m0 = process.memoryUsage().heapUsed, t0 = performance.now();
  const v = await f();
  return { v, ms: Math.round(performance.now() - t0), mb: Math.max(0, Math.round((process.memoryUsage().heapUsed - m0) / 1048576)) };
}
