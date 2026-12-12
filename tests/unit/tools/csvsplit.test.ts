import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { CsvRecords, textChunks } from '@/lib/csv-stream';
import { parseDelimited } from '@/lib/table';
import { sampleOrders } from '@/lib/csv';
import { csvsplit, MAX_GROUPS, partNames, splitCsv } from '@/tools/csvsplit/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

const enc = (s: string) => new TextEncoder().encode(s);
const text = async (b: Blob) => await b.text();
/** Every way of cutting the text into two chunks gives the same records as reading it whole. */
function allCuts(t: string, dl = ',') {
  const whole = parseDelimited(t, dl);
  for (let i = 0; i <= t.length; i++) {
    const r = new CsvRecords(dl);
    const got = [...r.push(t.slice(0, i)), ...r.push(t.slice(i)), ...r.end()];
    expect(got, `cut at ${i}`).toEqual(whole);
  }
}

describe('streaming CSV reader', () => {
  it('matches the whole-text reader wherever a chunk ends: quotes, doubled quotes, CRLF, CR, newlines in quotes', () => {
    allCuts('a,b\r\n"x, y","say ""hi"""\r\n"line\nbreak",2\r3,4\n');
    allCuts('id;note\n1;"semi;colon"\n2;\n', ';');
    allCuts('a\tb\n1\t"q\t"\n', '\t');
    allCuts('a,b\n1,"ends in quote"""\n');
    allCuts('no newline at end,"q"');
  });
  it('one character at a time', () => {
    const t = 'a,b\r\n"x\r\ny","""z"""\r\n1,2';
    const r = new CsvRecords();
    const got = [...[...t].flatMap(c => r.push(c)), ...r.end()];
    expect(got).toEqual(parseDelimited(t));
  });
  it('decodes UTF-8 split across byte chunks', async () => {
    const bytes = enc('name\nشكرا\nकोच्चि\n');
    const stream = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3)); c.close(); } });
    let s = '';
    for await (const t of textChunks(stream)) s += t;
    expect(s).toBe('name\nشكرا\nकोच्चि\n');
  });
});

describe('Split a large CSV', () => {
  it('every N rows, with the header in every part', async () => {
    const s = await splitCsv([sampleOrders(25)], { mode: 'n', n: 10 });
    expect(s.rows).toBe(25);
    expect(s.parts.map(p => [p.key, p.rows])).toEqual([['part-1', 10], ['part-2', 10], ['part-3', 5]]);
    for (const p of s.parts) expect((await text(p.blob)).split('\n')[0]).toBe('order_id,date,region,item,amount');
    expect((await text(s.parts[2]!.blob)).trim().split('\n')).toHaveLength(6);
  });
  it('the parts put back together are the original rows, whatever the chunking', async () => {
    const src = sampleOrders(1234);
    const chunks = src.match(/[\s\S]{1,777}/g)!;
    const s = await splitCsv(chunks, { mode: 'n', n: 100 });
    const body = (await Promise.all(s.parts.map(p => text(p.blob)))).flatMap(t => t.trim().split('\n').slice(1));
    expect(body).toEqual(src.split('\n').slice(1));
  });
  it('by column value, with blank values in a "blank" part', async () => {
    const s = await splitCsv(['id,region\n1,Dubai\n2, Kochi \n3,\n4,Dubai\n'], { mode: 'col', col: 'region' });
    expect(s.parts.map(p => [p.key, p.rows])).toEqual([['Dubai', 2], ['Kochi', 1], ['blank', 1]]);
    expect(await text(s.parts[0]!.blob)).toBe('id,region\n1,Dubai\n4,Dubai\n');
  });
  it('with no column picked yet, splits by the first column (a new file before its columns are known)', async () => {
    const s = await splitCsv(['a,b\n1,x\n2,y\n1,z\n'], { mode: 'col', col: '' });
    expect(s.header).toEqual(['a', 'b']);
    expect(s.parts.map(p => p.key)).toEqual(['1', '2']);
  });
  it('refuses an unknown column and a column with too many values', async () => {
    await expect(splitCsv(['a,b\n1,2'], { mode: 'col', col: 'c' })).rejects.toThrow('no column called c');
    const many = 'id\n' + Array.from({ length: MAX_GROUPS + 1 }, (_, i) => i).join('\n');
    await expect(splitCsv([many], { mode: 'col', col: 'id' })).rejects.toThrow('different values');
  });
  it('keeps quoted cells, skips blank lines, strips a BOM and guards formula cells', async () => {
    const s = await splitCsv(['﻿name,note\n\n"Khan, Omar","=HYPERLINK(""x"")"\n,\n'], { mode: 'n', n: 5 });
    expect(s.rows).toBe(1);
    expect(await text(s.parts[0]!.blob)).toBe('name,note\n"Khan, Omar","\'=HYPERLINK(""x"")"\n');
  });
  it('names parts from the file and the key, safely and without clashes', () => {
    expect(partNames('orders.csv', [{ key: 'Abu Dhabi' }, { key: 'Abu/Dhabi' }, { key: '../etc' }, { key: '' }]))
      .toEqual(['orders-Abu-Dhabi.csv', 'orders-Abu-Dhabi-2.csv', 'orders-etc.csv', 'orders-blank.csv']);
  });
  it('pipeline: returns every part in one ZIP', async () => {
    const r = await csvsplit.pipeline(fakeCtx({}), [inFile('orders.csv', enc(sampleOrders(30)), 'text/csv')], { mode: 'n', n: 12 });
    expect(r.files[0]!.name).toBe('orders-parts.zip');
    const z = unzipSync(r.files[0]!.bytes);
    expect(Object.keys(z).sort()).toEqual(['orders-part-1.csv', 'orders-part-2.csv', 'orders-part-3.csv']);
    expect(r.stats).toMatchObject({ rows: 30, parts: 3, columns: 5 });
    await expect(csvsplit.pipeline(fakeCtx({}), [inFile('e.csv', enc(''), 'text/csv')], { mode: 'n', n: 2 })).rejects.toThrow('empty');
  });
});
