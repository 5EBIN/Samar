import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { EngineError, LOAD_FAILED } from '@/engines/types';
import { csvDelim, rowsToCsv, SAMPLE_CUST } from '@/lib/csv';
import { rowsOf } from '@/lib/table';
import { colName, isPlainNumber, readXlsx, writeXlsx, xlsxParts, xmlText } from '@/lib/xlsx';
import { excel, openWorkbook, toXlsx } from '@/tools/excel/tool';
import type { Ctx } from '@/tools/types';
import { inFile, nodeCtx } from '../../helpers-tools';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** A ctx whose fflate engine cannot load, as when its code fails to download (HANDOFF §22). */
const brokenCtx: Ctx = { run: (async () => { throw new EngineError(LOAD_FAILED); }) as Ctx['run'] };

describe('CSV helpers shared by the data tools', () => {
  it('guesses the delimiter from the first line, as the demo did', () => {
    expect(csvDelim('a,b;c')).toBe(',');
    expect(csvDelim('a;b;c,d\n1,2,3')).toBe(';');
    expect(csvDelim('a\tb,c')).toBe('\t');
    expect(csvDelim('')).toBe(',');
  });
  it('reads rows with the byte-order mark and blank rows dropped', () => {
    expect(rowsOf('﻿a;b\n\n1;"x;y"\n ; \n')).toEqual([['a', 'b'], ['1', 'x;y']]);
    expect(rowsOf(SAMPLE_CUST)).toHaveLength(6);
  });
});

describe('xlsx writer', () => {
  it('names columns past Z and escapes XML', () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
    expect(xmlText('a<b>&"c"\u0001\u0008')).toBe('a&lt;b&gt;&amp;&quot;c&quot;');
  });
  it('stores plain numbers as numbers and keeps leading zeros, phone numbers and formulas as text', () => {
    expect(['0', '12', '-3.5', '1240', '0.25'].every(isPlainNumber)).toBe(true);
    expect(['007', '+971 50', '1e5', '12345678901234567', '', '1.', '=1+1'].some(isPlainNumber)).toBe(false);
    const sheet = strFromU8(xlsxParts([['id', 'n', 'f'], ['007', '42', '=SUM(A1:A9)']])['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">007</t></is></c>');
    expect(sheet).toContain('<c r="B2"><v>42</v></c>');
    expect(sheet).toContain('<c r="C2" t="inlineStr"><is><t xml:space="preserve">=SUM(A1:A9)</t></is></c>');
    expect(sheet).not.toContain('<f>');
  });
  it('round-trips through the reader', async () => {
    const rows = [['name', 'note', 'n'], ['Aïsha', 'a, "quoted" <tag> & more', '3'], ['Omar', '', '-1.5']];
    const bytes = await writeXlsx(nodeCtx, rows, 'My/Sheet?');
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
    const wb = await readXlsx(nodeCtx, bytes.slice().buffer);
    expect(wb.sheets.map(s => s.name)).toEqual(['My Sheet ']);
    expect(wb.rows('My Sheet ')).toEqual(rows);
  });
  it('refuses more rows or columns than Excel opens', () => {
    expect(() => xlsxParts([Array(16385).fill('x')])).toThrow(/16,384 columns/);
  });
});

describe('Excel ↔ CSV', () => {
  const sampleXlsx = async () => inFile('customers.xlsx', await writeXlsx(nodeCtx, rowsOf(SAMPLE_CUST)), XLSX);

  it('turns the first sheet of a workbook into guarded CSV', async () => {
    const r = await excel.pipeline(nodeCtx, [await sampleXlsx()], { mode: 'x2c' });
    expect(r.files[0]).toMatchObject({ name: 'Sheet1.csv', type: 'text/csv' });
    const csv = new TextDecoder().decode(r.files[0]!.bytes);
    expect(csv).toBe(rowsToCsv(rowsOf(SAMPLE_CUST)));
    expect(csv.split('\n')[1]).toBe('C001,Aisha Rahman,aisha@example.com,+971 50 111 2233,Dubai,1240'.replace('+971', "'+971"));
    expect(r.message).toBe('customers: 1 sheet; “Sheet1” has 5 rows.');
    expect(r.stats).toEqual({ sheets: 1, rows: 5, columns: 6 });
    await expect(excel.pipeline(nodeCtx, [await sampleXlsx()], { mode: 'x2c', sheet: 'Nope' })).rejects.toThrow('There is no sheet called “Nope”.');
  });

  it('turns CSV text or a CSV file into an .xlsx that reads back the same', async () => {
    const r = await excel.pipeline(nodeCtx, [], { mode: 'c2x', csv: 'a;b\n007;2\n' });
    expect(r.files[0]).toMatchObject({ name: 'converted.xlsx', type: XLSX });
    expect(r.message).toBe('Saved 1 rows and 2 columns as .xlsx.');
    const wb = await readXlsx(nodeCtx, r.files[0]!.bytes.slice().buffer);
    expect(wb.rows('Sheet1')).toEqual([['a', 'b'], ['007', '2']]);
    const f = await excel.pipeline(nodeCtx, [inFile('list.csv', new TextEncoder().encode(SAMPLE_CUST), 'text/csv')], { mode: 'c2x' });
    expect(f.files[0]!.name).toBe('list.xlsx');
  });

  it('refuses old .xls files, other files, an empty CSV and bad options', async () => {
    await expect(excel.pipeline(nodeCtx, [inFile('old.xls', new Uint8Array(8))], { mode: 'x2c' })).rejects.toThrow(/not a supported file/);
    await expect(excel.pipeline(nodeCtx, [inFile('a.csv', new Uint8Array(8), 'text/csv')], { mode: 'x2c' })).rejects.toThrow('Add an .xlsx file.');
    await expect(excel.pipeline(nodeCtx, [inFile('fake.xlsx', new TextEncoder().encode('not a zip'), XLSX)], { mode: 'x2c' })).rejects.toThrow('This file is not a ZIP-based file that can be read.');
    await expect(excel.pipeline(nodeCtx, [], { mode: 'c2x', csv: ' \n ' })).rejects.toThrow('Paste or load some CSV first.');
    await expect(excel.pipeline(nodeCtx, [], { mode: 'zip' } as never)).rejects.toThrow();
  });

  it('when the zip engine cannot load, every step rejects with the plain message instead of an unhandled error (HANDOFF §22)', async () => {
    const bytes = (await sampleXlsx()).bytes;
    await expect(openWorkbook(brokenCtx, bytes)).rejects.toThrow(LOAD_FAILED);
    await expect(toXlsx(brokenCtx, [['a']])).rejects.toThrow(LOAD_FAILED);
    await expect(excel.pipeline(brokenCtx, [inFile('x.xlsx', bytes, XLSX)], { mode: 'x2c' })).rejects.toThrow(LOAD_FAILED);
    await expect(excel.pipeline(brokenCtx, [], { mode: 'c2x', csv: 'a,b\n1,2' })).rejects.toThrow(LOAD_FAILED);
  });
});
