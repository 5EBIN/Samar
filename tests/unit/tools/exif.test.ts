import { describe, expect, it } from 'vitest';
import { exif, scanMeta } from '@/tools/exif/tool';
import { fakeCtx, inFile, solidPng, TINY_JPEG } from '../../helpers-tools';

/** A little-endian TIFF block: IFD0 with Make, Model and a GPS pointer, and a GPS IFD at 51°30'0"N 0°7'30"W. */
function tiff() {
  const b = new Uint8Array(240), v = new DataView(b.buffer);
  b.set([0x49, 0x49, 0x2a, 0]); v.setUint32(4, 8, true);
  const ent = (at: number, tag: number, type: number, cnt: number, val: number) => { v.setUint16(at, tag, true); v.setUint16(at + 2, type, true); v.setUint32(at + 4, cnt, true); v.setUint32(at + 8, val, true); };
  v.setUint16(8, 3, true);
  ent(10, 0x010f, 2, 6, 100); ent(22, 0x0110, 2, 4, 0); ent(34, 0x8825, 4, 1, 120);
  b.set([...'Pixel'].map(c => c.charCodeAt(0)), 100); // "Pixel\0"
  b.set([0x37, 0x61, 0x00, 0x00], 30); // model "7a" inline (count 4 fits in the value field)
  v.setUint16(120, 4, true);
  ent(122, 1, 2, 2, 0x4e); ent(134, 2, 5, 3, 180); ent(146, 3, 2, 2, 0x57); ent(158, 4, 5, 3, 204);
  const rat = (at: number, vals: [number, number][]) => vals.forEach(([n, d], i) => { v.setUint32(at + i * 8, n, true); v.setUint32(at + i * 8 + 4, d, true); });
  rat(180, [[51, 1], [30, 1], [0, 1]]); rat(204, [[0, 1], [7, 1], [30, 1]]);
  return b;
}
function jpegWithExif() {
  const t = tiff(), app1 = new Uint8Array(4 + 6 + t.length), v = new DataView(app1.buffer);
  v.setUint16(0, 0xffe1); v.setUint16(2, 2 + 6 + t.length); app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); app1.set(t, 10);
  return new Uint8Array([0xff, 0xd8, ...app1, ...TINY_JPEG.subarray(2)]);
}
function pngWith(chunkType: string, data: Uint8Array) {
  const p = solidPng(2, 2), iend = p.length - 12, c = new Uint8Array(12 + data.length), v = new DataView(c.buffer);
  v.setUint32(0, data.length); c.set([...chunkType].map(x => x.charCodeAt(0)), 4); c.set(data, 8);
  return new Uint8Array([...p.subarray(0, iend), ...c, ...p.subarray(iend)]);
}

describe('EXIF scan', () => {
  it('reads camera names and GPS as decimal degrees from a JPEG', () => {
    const f = scanMeta(jpegWithExif().buffer);
    expect(f.map(x => x.label)).toEqual(['EXIF', 'Camera make', 'Camera model', 'GPS location']);
    expect(f.find(x => x.label === 'Camera make')!.value).toBe('Pixel');
    expect(f.find(x => x.label === 'Camera model')!.value).toBe('7a');
    expect(f.find(x => x.where)!.value).toBe('51.50000, -0.12500');
  });
  it('finds EXIF and text chunks in a PNG', () => {
    expect(scanMeta(pngWith('eXIf', tiff()).buffer).find(x => x.where)!.value).toBe('51.50000, -0.12500');
    const t = scanMeta(pngWith('tEXt', new TextEncoder().encode('Author\0Jo Bloggs')).buffer);
    expect(t).toEqual([{ label: 'Text: Author', value: 'Jo Bloggs' }]);
  });
  it('finds nothing in a plain image', () => {
    expect(scanMeta(TINY_JPEG.slice().buffer)).toEqual([]);
    expect(scanMeta(solidPng(3, 3).slice().buffer)).toEqual([]);
    expect(scanMeta(new Uint8Array([1, 2, 3]).buffer)).toEqual([]);
  });
  it('never throws on a cut or damaged file', () => {
    const j = jpegWithExif(), p = pngWith('eXIf', tiff());
    for (const src of [j, p]) for (let n = 0; n <= src.length; n++) expect(() => scanMeta(src.slice(0, n).buffer)).not.toThrow();
    const bad = jpegWithExif(); new DataView(bad.buffer).setUint16(2 + 4 + 6 + 8, 0xffff, true); // IFD0 claims 65535 entries
    expect(() => scanMeta(bad.buffer)).not.toThrow();
    const loop = tiff(); new DataView(loop.buffer).setUint32(4, 8, true); new DataView(loop.buffer).setUint32(34 + 8, 8, true); // GPS points back at IFD0
    expect(() => scanMeta(pngWith('eXIf', loop).buffer)).not.toThrow();
  });
});

describe('Remove EXIF', () => {
  it('saves a clean JPEG at 92% and reports the GPS', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({ 'canvas:encode': () => ({ bytes: TINY_JPEG.slice(), width: 1, height: 1, type: 'image/jpeg' }) }, seen);
    const r = await exif.pipeline(ctx, [inFile('IMG_1.jpeg', jpegWithExif(), 'image/jpeg')], {});
    expect(seen.map(s => [s.type, s.quality])).toEqual([['image/jpeg', 0.92]]);
    expect(r.files[0]!.name).toBe('IMG_1-clean.jpg');
    expect(r.message).toBe('Removed 4 hidden items, including the GPS location.');
  });
  it('keeps a PNG a PNG and turns other types into JPEG', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({ 'canvas:encode': i => ({ bytes: i.type === 'image/png' ? solidPng(1, 1) : TINY_JPEG.slice(), width: 1, height: 1, type: i.type }) }, seen);
    const a = await exif.pipeline(ctx, [inFile('a.png', solidPng(2, 2), 'image/png')], {});
    const b = await exif.pipeline(ctx, [inFile('b.webp', new Uint8Array(10), 'image/webp')], {});
    expect([a.files[0]!.name, b.files[0]!.name]).toEqual(['a-clean.png', 'b-clean.jpg']);
    expect(a.message).toBe('No hidden data found. The copy is clean too.');
  });
  it('refuses to save a copy that still holds hidden data', async () => {
    const ctx = fakeCtx({ 'canvas:encode': () => ({ bytes: jpegWithExif(), width: 1, height: 1, type: 'image/jpeg' }) });
    await expect(exif.pipeline(ctx, [inFile('a.jpg', TINY_JPEG, 'image/jpeg')], {})).rejects.toThrow('still had hidden data');
  });
  it('rejects other files and unknown options', async () => {
    await expect(exif.pipeline(fakeCtx({}), [inFile('a.pdf', new Uint8Array(4), 'application/pdf')], {})).rejects.toThrow('not a supported file');
    await expect(exif.pipeline(fakeCtx({}), [inFile('a.jpg', TINY_JPEG, 'image/jpeg')], { x: 1 } as never)).rejects.toThrow();
  });
});
