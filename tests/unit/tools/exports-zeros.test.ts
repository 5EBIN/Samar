// Sebin's 2026-12-13 ruling: in every CSV and Excel export, leading zeros stay text and the formula guard stays on.
// One test per export. "007" must come out as 007 (never 7); "=1+1" must come out as '=1+1 in CSV and as text in .xlsx.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseCsv, rowsToCsv } from '@/lib/csv';
import { readXlsx, workbookFrom, writeXlsx, zeroPad } from '@/lib/xlsx';
import { csv } from '@/tools/csv/tool';
import { csvanon } from '@/tools/csvanon/tool';
import { csvjoin } from '@/tools/csvjoin/tool';
import { csvmerge } from '@/tools/csvmerge/tool';
import { csvsplit } from '@/tools/csvsplit/tool';
import { excel } from '@/tools/excel/tool';
import { jsoncsv } from '@/tools/jsoncsv/tool';
import { nps } from '@/tools/nps/tool';
import { forRag, toCsv as survCsv, type Comment } from '@/tools/survtext/tool';
import { content, toCsv as pageCsv } from '@/engines/sitegen/gen';
import { fakeCtx, inFile, nodeCtx } from '../../helpers-tools';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b).replace(/^﻿/, '');
const IN = 'id,zip,note\n007,01234,=1+1\n008,00099,ok\n';
const checkCsv = (t: string) => {
  const rows = parseCsv(t);
  expect(rows.flat()).toEqual(expect.arrayContaining(['007', '01234']));
  expect(rows.flat()).toContain("'=1+1");
  expect(rows.flat()).not.toContain('=1+1');
  expect(rows.flat()).not.toContain('7');
};

describe('exports keep leading zeros as text and guard formulas', () => {
  it('CSV cleaner', async () => {
    const r = await csv.pipeline(fakeCtx({}), [inFile('a.csv', enc(IN), 'text/csv')], {});
    checkCsv(dec(r.files.find(f => f.name.endsWith('.csv'))!.bytes));
    expect(dec(r.files.find(f => f.name.endsWith('.json'))!.bytes)).toContain('"007"');
  });
  it('JSON to CSV, and CSV to JSON keeps 007 a string', async () => {
    const a = await jsoncsv.pipeline(fakeCtx({}), [], { mode: 'j2c', text: '[{"id":"007","zip":"01234","note":"=1+1"}]' });
    checkCsv(dec(a.files[0]!.bytes));
    const b = await jsoncsv.pipeline(fakeCtx({}), [], { mode: 'c2j', text: IN });
    expect(JSON.parse(dec(b.files[0]!.bytes))[0]).toMatchObject({ id: '007', zip: '01234' });
  });
  it('Merge CSV', async () => {
    const r = await csvmerge.pipeline(fakeCtx({}), [inFile('a.csv', enc(IN), 'text/csv'), inFile('b.csv', enc('id,zip,note\n009,00001,x\n'), 'text/csv')], { source: false });
    checkCsv(dec(r.files[0]!.bytes));
    expect(dec(r.files[0]!.bytes)).toContain('009,00001,x');
  });
  it('Join CSV', async () => {
    const r = await csvjoin.pipeline(fakeCtx({}), [], { main: IN, lookup: 'id,city\n007,Dubai\n', type: 'left' });
    checkCsv(dec(r.files[0]!.bytes));
  });
  it('Split CSV (every part)', async () => {
    const r = await csvsplit.pipeline(fakeCtx({}), [inFile('a.csv', enc(IN), 'text/csv')], { mode: 'n', n: 1 });
    const parts = Object.values(unzipSync(r.files[0]!.bytes)).map(b => strFromU8(b));
    checkCsv(parts[0]!);
    expect(parts[1]).toContain('008,00099,ok');
  });
  it('Anonymise CSV (kept columns)', async () => {
    const r = await csvanon.pipeline(fakeCtx({}), [], { text: IN, columns: { id: 'keep', zip: 'keep', note: 'keep' }, salt: 'a'.repeat(32) });
    checkCsv(dec(r.files[0]!.bytes));
  });
  it('Excel to CSV, including a number cell shown through a 00000 format', async () => {
    const xml = (s: string) => strToU8('<?xml version="1.0"?>' + s);
    const wb = zipSync({
      'xl/workbook.xml': xml('<workbook xmlns:r="r"><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': xml('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/styles.xml': xml('<styleSheet><numFmts><numFmt numFmtId="164" formatCode="00000"/></numFmts><cellStyleXfs><xf numFmtId="164"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>'),
      'xl/worksheets/sheet1.xml': xml('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>id</t></is></c><c r="B1" t="inlineStr"><is><t>zip</t></is></c><c r="C1" t="inlineStr"><is><t>note</t></is></c></row>'
        + '<row r="2"><c r="A2" t="inlineStr"><is><t>007</t></is></c><c r="B2" s="1"><v>1234</v></c><c r="C2" t="inlineStr"><is><t>=1+1</t></is></c></row>'
        + '<row r="3"><c r="A3"><v>42</v></c><c r="B3" s="1"><v>99</v></c></row></sheetData></worksheet>'),
    });
    const r = await excel.pipeline(nodeCtx, [inFile('w.xlsx', wb)], { mode: 'x2c' });
    const t = dec(r.files[0]!.bytes);
    checkCsv(t);
    expect(parseCsv(t)[2]).toEqual(['42', '00099', '']);
    expect([zeroPad('00000'), zeroPad('"00000";@'), zeroPad('0'), zeroPad('#,##0'), zeroPad('0.00')]).toEqual([5, 5, 1, 0, 0]);
  });
  it('CSV to Excel: 007 and 01234 are text cells, =1+1 is text and never a formula', async () => {
    const r = await excel.pipeline(nodeCtx, [], { mode: 'c2x', csv: IN });
    const sheet = strFromU8(unzipSync(r.files[0]!.bytes)['xl/worksheets/sheet1.xml']!);
    expect(sheet).not.toContain('<f');
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">007</t>');
    expect(sheet).toContain('<c r="B2" t="inlineStr"><is><t xml:space="preserve">01234</t>');
    expect(sheet).toContain('<c r="C2" t="inlineStr"><is><t xml:space="preserve">=1+1</t>');
    expect((await readXlsx(nodeCtx, r.files[0]!.bytes.slice().buffer)).rows('Sheet1')[1]).toEqual(['007', '01234', '=1+1']);
    expect(workbookFrom(unzipSync(await writeXlsx(nodeCtx, [['0'], ['-5'], ['0.5']]))).rows('Sheet1')).toEqual([['0'], ['-5'], ['0.5']]);
  });
  it('NPS segment table', async () => {
    const r = await nps.pipeline(nodeCtx, [inFile('s.csv', enc('who,score,branch\na,10,007\nb,3,=1+1\n'), 'text/csv')], { metric: 'nps', col: 1, seg: 2 });
    const cells = parseCsv(dec(r.files[0]!.bytes)).flat();
    expect(cells).toContain('007');
    expect(cells).toContain("'=1+1");
  });
  it('Survey comments export and the hand-off to Search your files', () => {
    const cs = [{ i: 0, t: '=1+1 great', seg: '007', c: 0.5, why: [], m: null, theme: '01234', label: 'Positive' }] as unknown as Comment[];
    for (const t of [survCsv(cs), forRag(cs)]) {
      const cells = parseCsv(t.replace(/^﻿/, '')).flat();
      expect(cells).toEqual(expect.arrayContaining(['007', '01234', "'=1+1 great"]));
    }
  });
  it('Landing page generator content CSV', () => {
    // Built with content() (was a hand-made partial Content), so the fuller brief's fields are checked too.
    const c = content({ name: '007 Café', tag: '=1+1', sub: '', features: '01234: x', goal: 'lead', area: '007', address: '0042 Lane', items: '0012 | 05' });
    const cells = parseCsv(pageCsv(c)).flat();
    expect(cells).toEqual(expect.arrayContaining(['007 Café', '01234', "'=1+1", '007', '0042 Lane', '0012', '05']));
  });
  it('the shared writer guards negative numbers too (DUET check 7), so -5 is written as text', () => {
    expect(rowsToCsv([['-5', '007']])).toBe("'-5,007\n");
  });
});
