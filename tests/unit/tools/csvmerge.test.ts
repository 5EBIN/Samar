import { describe, expect, it } from 'vitest';
import { addFiles, csvmerge, mergeCsv, sampleFiles } from '@/tools/csvmerge/tool';
import { sampleOrders } from '@/lib/csv';
import { fakeCtx, inFile } from '../../helpers-tools';

const enc = (s: string) => new TextEncoder().encode(s);

describe('Merge CSV files', () => {
  it('your files replace the sample files; later files are added to yours (Sebin, 2026-12-13)', () => {
    const samples = sampleFiles().map(([n]) => n);
    expect(samples).toHaveLength(3);
    expect(addFiles(samples, true, ['mine.csv'])).toEqual(['mine.csv']);
    expect(addFiles(['mine.csv'], false, ['more.csv', 'last.csv'])).toEqual(['mine.csv', 'more.csv', 'last.csv']);
    const cur = ['a'];
    expect(addFiles(cur, false, ['b'])).not.toBe(cur);
    const ui = (require('node:fs') as typeof import('node:fs')).readFileSync('tools/csvmerge/ui.tsx', 'utf8');
    expect(ui).toContain('setFiles(addFiles(files, isSample, r.keep)); setIsSample(false);');
  });
  it('matches columns by name, in first-seen order, filling gaps with blanks', () => {
    const m = mergeCsv([['a.csv', 'id,name\n1,Aisha\n2,Omar'], ['b.csv', 'name,id,city\nPriya,3,Kochi']], { source: false });
    expect(m.rows).toEqual([['id', 'name', 'city'], ['1', 'Aisha', ''], ['2', 'Omar', ''], ['3', 'Priya', 'Kochi']]);
    expect([m.files, m.columns, m.body]).toEqual([2, 3, 3]);
  });
  it('adds a source_file column by default', () => {
    const m = mergeCsv([['jan.csv', 'x\n1'], ['feb.csv', 'x\n2']]);
    expect(m.rows).toEqual([['x', 'source_file'], ['1', 'jan.csv'], ['2', 'feb.csv']]);
  });
  it('removes duplicates across files, ignoring the source column', () => {
    const m = mergeCsv([['a.csv', 'x,y\n1,2\n1,2'], ['b.csv', 'x,y\n1,2\n3,4']], { dedupe: true });
    expect(m.rows).toEqual([['x', 'y', 'source_file'], ['1', '2', 'a.csv'], ['3', '4', 'b.csv']]);
    expect(m.duplicates).toBe(2);
  });
  it('reads semicolon and tab files, skips empty files and empty lines', () => {
    const m = mergeCsv([['a.csv', 'x;y\n1;2\n\n'], ['e.csv', ''], ['t.tsv', 'y\tx\n4\t3']], { source: false });
    expect(m.rows).toEqual([['x', 'y'], ['1', '2'], ['3', '4']]);
  });
  it('the demo samples: 30 orders, a notes column from March, one repeated row', () => {
    const files = sampleFiles();
    expect(files.map(f => f[0])).toEqual(['jan.csv', 'feb.csv', 'mar.csv']);
    const all = mergeCsv(files);
    expect(all.rows[0]).toEqual(['order_id', 'date', 'region', 'item', 'amount', 'notes', 'source_file']);
    expect(all.body).toBe(31);
    expect(sampleOrders(3).split('\n')[1]).toMatch(/^O-00001,2026-\d\d-\d\d,(Dubai|Abu Dhabi|Sharjah|Mumbai|Delhi),(Plan A|Plan B|Add-on),\d+$/);
  });
  it('pipeline: needs two files, saves merged.csv with formula cells neutralised', async () => {
    await expect(csvmerge.pipeline(fakeCtx({}), [inFile('a.csv', enc('x\n1'), 'text/csv')], {})).rejects.toThrow('two or more');
    const r = await csvmerge.pipeline(fakeCtx({}), [inFile('a.csv', enc('x\n=1+1'), 'text/csv'), inFile('b.csv', enc('x\n2'), 'text/csv')], { source: false });
    expect(r.files[0]!.name).toBe('merged.csv');
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toBe("x\n'=1+1\n2\n");
    expect(r.stats).toMatchObject({ files: 2, rows: 2 });
  });
  it('pipeline: refuses other file types and files with no header at all', async () => {
    await expect(csvmerge.pipeline(fakeCtx({}), [inFile('a.pdf', enc('%PDF'), 'application/pdf'), inFile('b.csv', enc('x'), 'text/csv')], {})).rejects.toThrow('not a supported file');
    await expect(csvmerge.pipeline(fakeCtx({}), [inFile('a.csv', enc(''), 'text/csv'), inFile('b.csv', enc('\n'), 'text/csv')], {})).rejects.toThrow('header');
  });
});
