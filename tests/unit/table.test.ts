import { describe, expect, it } from 'vitest';
import { fromJson, fromLines, loadTable, parseDelimited, parseTable } from '@/lib/table';
import { parseCsv } from '@/lib/csv';
import { colIndex, readXlsx, workbookFrom } from '@/lib/xlsx';
import { parseXml, all, textOf, unescapeXml } from '@/lib/xml';
import { inFile, nodeCtx } from '../helpers-tools';

const enc = (s: string) => new TextEncoder().encode(s);
async function xlsx(sheetXml: string, shared = '') {
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files: Record<string, Uint8Array> = {
    'xl/workbook.xml': enc(H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Answers" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': enc(H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': enc(H + `<worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  };
  if (shared) files['xl/sharedStrings.xml'] = enc(H + `<sst>${shared}</sst>`);
  return (await nodeCtx.run('fflate', { op: 'zip', files })).bytes!;
}

describe('survey tables', () => {
  it('reads CSV and TSV with quotes, and keeps commas inside TSV cells (the demo split them)', () => {
    expect(parseDelimited('a,"b,""c"""\r\n1,2')).toEqual([['a', 'b,"c"'], ['1', '2']]);
    expect(parseTable('﻿name\tnote\nAna\tfast, kind\n', '\t')).toEqual({ h: ['name', 'note'], rows: [['Ana', 'fast, kind']] });
    expect(parseTable(',x\n1,2,3\n\n , \n')).toEqual({ h: ['Column 1', 'x'], rows: [['1', '2']] });
    expect(() => parseTable('only,a,header\n')).toThrow('Need a header row');
  });
  it('reads JSON records or strings and text with one comment per line', () => {
    expect(fromJson('[{"a":1,"b":{"c":2}},{"a":null,"d":"x"}]')).toEqual({ h: ['a', 'b', 'd'], rows: [['1', '{"c":2}', ''], ['', '', 'x']] });
    expect(fromJson('{"reviews":["good","bad"]}')).toEqual({ h: ['comment'], rows: [['good'], ['bad']] });
    expect(() => fromJson('{"a":1}')).toThrow('No list of records');
    expect(() => fromJson('{oops')).toThrow('could not be read');
    expect(fromLines(' one \r\n\n two ')).toEqual({ h: ['comment'], rows: [['one'], ['two']] });
  });
  it('reads XML safely: entities are not expanded, DOCTYPE and comments are skipped', () => {
    const x = parseXml('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e "BOOM">]><!-- c --><a k="1 &amp; 2"><b>x &lt; y &#65;&#x42;</b><b/>&e;<![CDATA[<raw>]]></a>');
    const a = x.kids[0]!;
    expect(a.attrs.k).toBe('1 & 2');
    expect(all(a, 'b').map(textOf)).toEqual(['x < y AB', '']);
    expect(a.text).toBe('&e;<raw>');
    expect(unescapeXml('&#0;&#x110000;&nope;')).toBe('&nope;');
    expect(() => parseXml('<a><b c=1></b></a>')).toThrow('bad XML');
    expect(() => parseXml('<a/>'.repeat(11), 10)).toThrow('more cells');
  });
  it('reads .xlsx: shared and inline strings, booleans, numbers, gaps by cell reference', async () => {
    expect([colIndex('A1'), colIndex('Z9'), colIndex('AA3'), colIndex('XFD1')]).toEqual([0, 25, 26, 16383]);
    const bytes = await xlsx('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>score</t></is></c></row><row r="3"><c r="A3" t="b"><v>1</v></c><c r="B3"><v>9</v></c><c r="C3" t="s"><v>1</v></c></row>', '<si><t>name</t></si><si><r><t>fa</t></r><r><t>st</t></r></si>');
    const wb = await readXlsx(nodeCtx, bytes.slice().buffer);
    expect(wb.sheets).toEqual([{ name: 'Answers', path: 'xl/worksheets/sheet1.xml' }]);
    expect(wb.rows('Answers')).toEqual([['name', '', 'score'], ['', '', ''], ['TRUE', '9', 'fast']]);
    const t = await loadTable(nodeCtx, inFile('s.xlsx', bytes));
    expect(t).toEqual({ h: ['name', 'Column 2', 'score'], rows: [['TRUE', '9', 'fast']] });
    expect(() => workbookFrom({})).toThrow('not an .xlsx workbook');
    await expect(loadTable(nodeCtx, inFile('s.xls', new Uint8Array(4)))).rejects.toThrow('Old .xls');
    await expect(loadTable(nodeCtx, inFile('s.xlsx', enc('not a zip')))).rejects.toThrow('not a ZIP-based file');
  });
  it('refuses a workbook that unpacks to more than the limit before inflating it', async () => {
    const big = await nodeCtx.run('fflate', { op: 'zip', files: { 'xl/a.xml': new Uint8Array(3 * 1048576) } });
    await expect(nodeCtx.run('fflate', { op: 'unzip', zip: big.bytes!.slice().buffer, ext: ['.xml'], maxEntry: 1048576, maxTotal: 1e9 })).rejects.toThrow('unpacks to more');
    const ok = await nodeCtx.run('fflate', { op: 'unzip', zip: big.bytes!.slice().buffer, ext: ['.rels'], maxEntry: 1, maxTotal: 1 });
    expect(Object.keys(ok.files!)).toEqual([]); // only the asked-for kinds of entry are read
  });
});

describe('quotes inside a field (group 11 part 5, found by the correctness run against Python csv)', () => {
  const cases: [string, string[][]][] = [
    ['a,b\n5" screen,ok\n', [['a', 'b'], ['5" screen', 'ok']]],
    ['=HYPERLINK("http://x","y")\n', [['=HYPERLINK("http://x"', 'y)']]],
    ['"quoted, comma","say ""hi"""\n', [['quoted, comma', 'say "hi"']]],
    ['"ab"cd,x\n', [['abcd', 'x']]],
  ];
  it.each(cases)('parseCsv and parseDelimited read %j like Python csv', (text, rows) => {
    expect(parseCsv(text)).toEqual(rows);
    expect(parseDelimited(text, ',')).toEqual(rows);
  });
});
