// Security test 7 (legacy part): the shared toCSV writer and the survey/generator writer guard formula cells.
import { describe, expect, it } from 'vitest';
import vm from 'node:vm';
import { TO_CSV_GUARDED } from '../../kit/lib/transform.mjs';
import { csvCell } from '@/tools/uigen/gen';
import { read } from '../helpers';

const toCSV = vm.runInNewContext(`${TO_CSV_GUARDED}; toCSV`) as (rows: unknown[][]) => string;

describe('CSV formula injection', () => {
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx', '=HYPERLINK("https://evil.example","x")'])('prefixes %j with an apostrophe', c => {
    const out = toCSV([[c]]);
    expect(out.replace(/^"|"$/g, '').startsWith("'")).toBe(true);
  });
  it('quotes commas, quotes and newlines, and leaves safe cells alone', () => {
    expect(toCSV([['a,b', 'say "hi"', 'x\ny', 'plain', 3]])).toBe('"a,b","say ""hi""","x\ny",plain,3');
  });
  it('the legacy runtime uses the guarded writer', () => {
    const rt = read('legacy/legacy-runtime.js');
    expect(rt).toContain(TO_CSV_GUARDED);
    expect(rt).toMatch(/UG\.csvCell=v=>\{v=String\(v\?\?''\);if\(\/\^\[=\+\\-@\\t\\r\]\/\.test\(v\)\)v="'"\+v;/);
  });
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])('the ported generator guards %j too', c => {
    expect(csvCell(c).replace(/^"|"$/g, '').startsWith("'")).toBe(true);
  });
});
