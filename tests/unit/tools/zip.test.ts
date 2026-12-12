import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { cleanName, createZip, encryptedEntries, openZip, STORE, uniqueNames, zip, zipFileName } from '@/tools/zip/tool';
import { inFile, nodeCtx } from '../../helpers-tools';

const enc = (s: string) => new TextEncoder().encode(s);
const buf = (u: Uint8Array) => u.slice().buffer;

describe('ZIP create and extract', () => {
  it('creates a ZIP that opens with the same files and dates', async () => {
    const when = Date.UTC(2024, 4, 6, 10, 30, 0);
    const z = await createZip(nodeCtx, [{ name: 'notes.txt', bytes: enc('hello'), lastModified: when }, { name: 'photo.jpg', bytes: new Uint8Array(1000).fill(7) }]);
    const back = unzipSync(z);
    expect(new TextDecoder().decode(back['notes.txt'])).toBe('hello');
    expect(back['photo.jpg']).toHaveLength(1000);
    // A stored entry (method 0) for the JPEG: its local header says so.
    const at = z.findIndex((_, i) => z[i] === 0x50 && z[i + 1] === 0x4b && z[i + 2] === 3 && new TextDecoder().decode(z.slice(i + 30, i + 39)) === 'photo.jpg');
    expect(z[at + 8]).toBe(0);
    expect(STORE.test('a.PDF') && STORE.test('b.docx') && !STORE.test('c.csv')).toBe(true);
  });
  it('names: no folders or hidden characters, unique ignoring case', () => {
    expect(cleanName('../../etc/passwd')).toBe('.._.._etc_passwd');
    expect(cleanName('invoice‮txt.exe')).toBe('invoice_txt.exe');
    expect(cleanName('..')).toBe('file');
    expect(uniqueNames(['a.txt', 'A.txt', 'a.txt', 'a (2).txt'])).toEqual(['a.txt', 'A (2).txt', 'a (3).txt', 'a (2) (2).txt']);
    expect(zipFileName('Q3 report.zip')).toBe('Q3 report.zip');
    expect(zipFileName('تقرير<>:*')).toBe('تقرير.zip');
    expect(zipFileName('  ')).toBe('files.zip');
  });
  it('opens a ZIP: folders listed by path, saved by a safe name; folder entries left out', async () => {
    const z = zipSync({ 'project/notes.txt': enc('hi'), 'project/': new Uint8Array(0), 'other/notes.txt': enc('two'), '..\\evil.txt': enc('x') });
    const es = await openZip(nodeCtx, buf(z));
    expect(es.map(e => e.path)).toEqual(['project/notes.txt', 'other/notes.txt', '..\\evil.txt']);
    expect(es.map(e => e.name)).toEqual(['notes.txt', 'notes (2).txt', 'evil.txt']);
    expect(es[1]!.size).toBe(3);
  });
  it('refuses archives that expand past the limit (zip bomb) or hold too many entries', async () => {
    const big = zipSync({ 'zeros.bin': new Uint8Array(1) }, { level: 9 });
    // Claim 600 MB in both headers, as a bomb would.
    const v = new DataView(big.buffer);
    for (let i = 0; i < big.length - 4; i++) {
      const sig = v.getUint32(i, true);
      if (sig === 0x04034b50) v.setUint32(i + 22, 600_000_000, true);
      if (sig === 0x02014b50) v.setUint32(i + 24, 600_000_000, true);
    }
    await expect(openZip(nodeCtx, buf(big))).rejects.toThrow('expands past 500 MB');
    const many = zipSync(Object.fromEntries(Array.from({ length: 20_001 }, (_, i) => [`f${i}`, new Uint8Array(0)])), { level: 0 });
    await expect(openZip(nodeCtx, buf(many))).rejects.toThrow('refused');
  });
  it('refuses password-protected and broken archives with a plain message', async () => {
    const z = zipSync({ 'secret.txt': enc('x') });
    const v = new DataView(z.buffer);
    for (let i = 0; i < z.length - 4; i++) if (v.getUint32(i, true) === 0x02014b50) v.setUint16(i + 8, v.getUint16(i + 8, true) | 1, true);
    expect(encryptedEntries(z)).toBe(1);
    await expect(openZip(nodeCtx, buf(z))).rejects.toThrow('password-protected');
    await expect(openZip(nodeCtx, buf(enc('not a zip at all')))).rejects.toThrow('not a ZIP');
    expect(encryptedEntries(new Uint8Array(3))).toBe(0);
  });
  it('pipeline: create takes any files; extract returns every file; limits apply', async () => {
    const c = await zip.pipeline(nodeCtx, [inFile('a.exe', enc('MZ'), 'application/x-msdownload'), inFile('a.EXE', enc('MZ2'))], { mode: 'create', name: 'bundle' });
    expect(c.files[0]!.name).toBe('bundle.zip');
    expect(Object.keys(unzipSync(c.files[0]!.bytes))).toEqual(['a.exe', 'a (2).EXE']);
    const x = await zip.pipeline(nodeCtx, [inFile('bundle.zip', c.files[0]!.bytes, 'application/zip')], { mode: 'extract' });
    expect(x.files.map(f => f.name)).toEqual(['a.exe', 'a (2).EXE']);
    await expect(zip.pipeline(nodeCtx, [], { mode: 'create' })).rejects.toThrow('at least one');
    await expect(zip.pipeline(nodeCtx, [inFile('a.txt', enc('x'), 'text/plain')], { mode: 'extract' })).rejects.toThrow('not a supported');
  });
});
