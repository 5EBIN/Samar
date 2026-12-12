import { describe, expect, it } from 'vitest';
import { SAMPLE_CUST, SAMPLE_ORD } from '@/lib/csv';
import { rowsOf } from '@/lib/table';
import { csvjoin, joinRows, pickKey } from '@/tools/csvjoin/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

const C = rowsOf(SAMPLE_CUST), O = rowsOf(SAMPLE_ORD);
const enc = (s: string) => new TextEncoder().encode(s);

describe('Join two CSVs', () => {
  it('picks the shared column as the key, as the demo does', () => {
    expect(pickKey(C[0]!, O[0]!)).toBe('customer_id');
    expect(pickKey(['a', 'b'], ['x'])).toBe('a');
    expect(pickKey(['a', 'b'], ['b'], 'a')).toBe('a');
    expect(pickKey(['a', 'b'], ['b'], 'gone')).toBe('b');
  });
  it('keeps all main rows, one row per matching lookup row', () => {
    const j = joinRows(C, O, 'left', 'customer_id', 'customer_id');
    expect([j.main, j.matched, j.unmatched, j.result]).toEqual([5, 3, 2, 6]);
    expect(j.rows[0]).toEqual(['customer_id', 'name', 'email', 'phone', 'city', 'spend', 'order_id', 'item', 'amount']);
    expect(j.rows.filter(r => r[0] === 'C001').map(r => r[6])).toEqual(['O-101', 'O-103']);
    expect(j.rows.find(r => r[0] === 'C002')!.slice(6)).toEqual(['', '', '']);
  });
  it('only matches, and only unmatched (with the main header alone)', () => {
    expect(joinRows(C, O, 'inner', 'customer_id', 'customer_id').rows.map(r => r[0])).toEqual(['customer_id', 'C001', 'C001', 'C003', 'C004']);
    const a = joinRows(C, O, 'anti', 'customer_id', 'customer_id');
    expect(a.rows).toEqual([C[0], C[2], C[5]]);
  });
  it('trims keys, never matches blank to blank, and marks clashing column names', () => {
    const L = rowsOf('id,name\n 1 ,A\n,B'), R = rowsOf('id,name\n1,Lookup A\n,blank row');
    const j = joinRows(L, R, 'left', 'id', 'id');
    expect(j.rows).toEqual([['id', 'name', 'name (lookup)'], [' 1 ', 'A', 'Lookup A'], ['', 'B', '']]);
    expect(j.matched).toBe(1);
  });
  it('refuses a missing key column, a missing file and a runaway join', () => {
    expect(() => joinRows(C, O, 'left', 'nope', 'customer_id')).toThrow('main file has no column called nope');
    expect(() => joinRows(C, O, 'left', 'customer_id', 'nope')).toThrow('lookup file has no column called nope');
    expect(() => joinRows([], O, 'left', 'a', 'b')).toThrow('Add both files');
    const big = (n: number) => [['k'], ...Array.from({ length: n }, () => ['x'])];
    expect(() => joinRows(big(1001), big(1000), 'left', 'k', 'k')).toThrow('more than 1,000,000 rows');
  });
  it('pipeline: two files in, joined.csv out with formula cells neutralised', async () => {
    const r = await csvjoin.pipeline(fakeCtx({}), [inFile('c.csv', enc(SAMPLE_CUST), 'text/csv'), inFile('o.csv', enc(SAMPLE_ORD + '\nO-106,C005,=cmd(),1'), 'text/csv')], {});
    expect(r.files[0]!.name).toBe('joined.csv');
    expect(r.stats).toEqual({ main: 5, matched: 4, unmatched: 1, rows: 6 });
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toContain(",'=cmd(),1\n");
    const t = await csvjoin.pipeline(fakeCtx({}), [], { main: 'a,b\n1,x', lookup: 'b,c\nx,y', type: 'inner' });
    expect(new TextDecoder().decode(t.files[0]!.bytes)).toBe('a,b,c\n1,x,y\n');
    await expect(csvjoin.pipeline(fakeCtx({}), [], { type: 'cross' as never })).rejects.toThrow();
  });
});
