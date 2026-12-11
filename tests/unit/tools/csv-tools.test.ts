import { describe, expect, it } from 'vitest';
import { rowsOf } from '@/lib/table';
import { clean, csv, jsonKeys, SAMPLE, toJson } from '@/tools/csv/tool';
import { csvToJson, flatten, jsoncsv, jsonToRows, MAX_DEPTH, SAMPLE_JSON, typed } from '@/tools/jsoncsv/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const enc = (s: string) => new TextEncoder().encode(s);

describe('CSV viewer and cleaner', () => {
  it('cleans the sample: trims, drops the blank row and the duplicate', () => {
    const r = clean(SAMPLE);
    expect(r.removed).toBe(2);
    expect(r.rows).toHaveLength(5);
    expect(r.rows[1]).toEqual(['Aisha Rahman', 'Dubai', 'Engineer', 'aisha@example.com']);
    expect(r.rows[2]![2]).toBe('Designer, UX'); // a quoted comma stays in its cell
  });
  it('each fix can be turned off', () => {
    expect(clean(SAMPLE, { trim: false, dedupe: false, empty: false }).removed).toBe(0);
    expect(clean(SAMPLE, { trim: false, empty: false }).rows[1]![0]).toBe(' Aisha Rahman '); // duplicates still found untrimmed
    expect(clean(SAMPLE, { trim: false, empty: false }).removed).toBe(1);
    expect(clean(SAMPLE, { dedupe: false }).removed).toBe(1);
  });
  it('reads tab and semicolon files and a byte-order mark', () => {
    expect(clean('a\tb\n1\t2').rows).toEqual([['a', 'b'], ['1', '2']]);
    expect(clean('﻿a;b\n1;2').rows[0]).toEqual(['a', 'b']);
  });
  it('makes JSON keys unique so no column overwrites another', () => {
    expect(jsonKeys(['id', 'name', 'id', '', ' ', 'id'])).toEqual(['id', 'name', 'id_2', 'column_4', 'column_5', 'id_3']);
    expect(JSON.parse(toJson([['a', 'a'], ['1', '2'], ['3']]))).toEqual([{ a: '1', a_2: '2' }, { a: '3', a_2: '' }]);
    expect(toJson([])).toBe('[]');
  });
  it('keeps __proto__ as a plain key', () => {
    const o = JSON.parse(toJson([['__proto__'], ['x']])) as Record<string, unknown>[];
    expect(Object.keys(o[0]!)).toEqual(['__proto__']);
  });
  it('pipeline saves .csv and .json named after the file, and refuses an empty one', async () => {
    const r = await csv.pipeline(fakeCtx({}), [inFile('people.csv', enc(SAMPLE), 'text/csv')], {});
    expect(r.files.map(f => f.name)).toEqual(['people.csv', 'people.json']);
    expect(rowsOf(text(r.files[0]!.bytes))).toHaveLength(5);
    expect(JSON.parse(text(r.files[1]!.bytes))).toHaveLength(4);
    expect(r.stats).toEqual({ rows: 4, removed: 2, columns: 4 });
    await expect(csv.pipeline(fakeCtx({}), [], { csv: ',,\n , ' })).rejects.toThrow('No rows to save.');
  });
});

describe('JSON ↔ CSV', () => {
  it('flattens nested objects to dotted columns and joins lists of values', () => {
    const rows = jsonToRows(SAMPLE_JSON);
    expect(rows[0]).toEqual(['id', 'name', 'address.city', 'address.country', 'tags', 'active']);
    expect(rows[1]).toEqual(['1', 'Aisha', 'Dubai', 'AE', 'pdf; images', 'true']);
    expect(rows[3]![4]).toBe('');
  });
  it('takes the union of keys across records, indexes lists of objects, and accepts one object', () => {
    expect(jsonToRows('[{"a":1},{"b":{"c":null}},{"items":[{"sku":"x"},{"sku":"y"}]}]')).toEqual([
      ['a', 'b.c', 'items.0.sku', 'items.1.sku'], ['1', '', '', ''], ['', '', '', ''], ['', '', 'x', 'y'],
    ]);
    expect(jsonToRows('{"x":1}')).toEqual([['x'], ['1']]);
    expect([...flatten(JSON.parse('{"__proto__":{"p":1}}')).keys()]).toEqual(['__proto__.p']);
  });
  it('says plainly when JSON is invalid or nested too deep', () => {
    expect(() => jsonToRows('{"a":')).toThrow(/That is not valid JSON/);
    const deep = '['.repeat(MAX_DEPTH + 2) + '{}' + ']'.repeat(MAX_DEPTH + 2);
    expect(() => jsonToRows(deep)).toThrow(`nested more than ${MAX_DEPTH} levels`);
  });
  it('CSV → JSON detects numbers and booleans when asked, and keeps leading zeros as text', () => {
    expect(['12', '-3.5', 'true', 'false', '007', '1e5', 'TRUE'].map(typed)).toEqual([12, -3.5, true, false, '007', '1e5', 'TRUE']);
    expect(JSON.parse(csvToJson('id,ok,zip\n1,true,007'))).toEqual([{ id: 1, ok: true, zip: '007' }]);
    expect(JSON.parse(csvToJson('id,ok\n1,true', false))).toEqual([{ id: '1', ok: 'true' }]);
    expect(csvToJson('')).toBe('[]');
  });
  it('pipeline converts both ways', async () => {
    const a = await jsoncsv.pipeline(fakeCtx({}), [inFile('p.json', enc(SAMPLE_JSON), 'application/json')], { mode: 'j2c' });
    expect(a.files[0]!.name).toBe('data.csv');
    expect(a.stats).toEqual({ rows: 3, columns: 6 });
    const b = await jsoncsv.pipeline(fakeCtx({}), [], { mode: 'c2j', text: text(a.files[0]!.bytes) });
    expect(JSON.parse(text(b.files[0]!.bytes))[0]).toEqual({ id: 1, name: 'Aisha', 'address.city': 'Dubai', 'address.country': 'AE', tags: 'pdf; images', active: true });
    await expect(jsoncsv.pipeline(fakeCtx({}), [], { mode: 'j2c', text: ' ' })).rejects.toThrow('Paste or load some JSON.');
    expect(() => jsoncsv.optionsSchema.parse({ mode: 'j2c', detect: true })).toThrow();
  });
});
