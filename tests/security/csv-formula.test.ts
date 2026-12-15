// Security test 7: every CSV the site writes guards formula cells (= + - @ tab CR get a leading apostrophe).
// The shared writer is lib/csv.ts; the page generator has its own csvCell. Every tool that saves text/csv must use one.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { csvCell as libCell, rowsToCsv } from '@/lib/csv';
import { csvCell } from '@/engines/sitegen/gen';
import { ROOT } from '../helpers';

const toCSV = (rows: unknown[][]) => rowsToCsv(rows).replace(/\n$/, '');

describe('CSV formula injection', () => {
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx', '=HYPERLINK("https://evil.example","x")'])('prefixes %j with an apostrophe', c => {
    const out = toCSV([[c]]);
    expect(out.replace(/^"|"$/g, '').startsWith("'")).toBe(true);
    expect(libCell(c).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
  });
  it.each(['\nx', '\uFF1D1+1', '\uFF0B1', '\uFF0D1', '\uFF20SUM(A1)'])('also prefixes %j (leading LF and full-width signs, OWASP)', c => {
    expect(libCell(c).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
    expect(csvCell(c).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
  });
  it('quotes commas, quotes and newlines, and leaves safe cells alone', () => {
    expect(toCSV([['a,b', 'say "hi"', 'x\ny', 'plain', 3]])).toBe('"a,b","say ""hi""","x\ny",plain,3');
  });
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])('the ported generator guards %j too', c => {
    expect(csvCell(c).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
  });
  it('every tool that saves a CSV file builds it with a guarded writer', () => {
    const dir = path.join(ROOT, 'tools');
    const writers = fs.readdirSync(dir).flatMap(t => ['tool.ts', 'ui.tsx'].map(f => path.join(dir, t, f)))
      .filter(f => fs.existsSync(f) && /type:\s*'text\/csv/.test(fs.readFileSync(f, 'utf8')));
    expect(writers.length).toBeGreaterThan(5);
    for (const f of writers) {
      const src = fs.readFileSync(f, 'utf8');
      const guarded = /from '@\/lib\/csv'|from '\.\/gen'|from '\.\/tool'|from '\.\.\/[a-z]+\/tool'/.test(src) && /rowsToCsv|csvCell|toCsv|Csv\(/.test(src);
      expect.soft(guarded, path.relative(ROOT, f)).toBe(true);
    }
  });
});
