import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import { clampPage, pdfsign, placement } from '@/tools/pdfsign/tool';
import { inFile, nodeCtx, samplePdf } from '../../helpers-tools';

/** A real w×h RGBA PNG, all one colour. */
function png(w: number, h: number) {
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 4, 0x30)])));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const sig = { png: png(60, 18), width: 600, height: 180 };

describe('Sign PDF', () => {
  it('places the signature as the demo did: 32% of the page width, 30 pt from the bottom and side', () => {
    expect(placement(600, 600, 180, 'br')).toEqual({ x: 600 - 192 - 30, y: 30, width: 192, height: 57.6 });
    expect(placement(600, 600, 180, 'bl').x).toBe(30);
    expect(placement(600, 600, 180, 'bc').x).toBe(204);
    expect([clampPage(0, 3), clampPage(9, 3), clampPage(2, 3), clampPage(NaN, 3)]).toEqual([1, 3, 2, 1]);
  });
  it('stamps the chosen page and keeps the rest', async () => {
    const f = await samplePdf('Agreement', 2);
    const r = await pdfsign.pipeline(nodeCtx, [f], { page: 5, position: 'bc', signature: sig });
    expect(r.message).toBe('Signed page 2.');
    expect(r.files[0]).toMatchObject({ name: 'Agreement-signed.pdf', type: 'application/pdf' });
    const out = r.files[0]!.bytes;
    const info = await nodeCtx.run('pdf-lib', { op: 'info', pdf: out.slice().buffer });
    expect(info.pageCount).toBe(2);
    expect(out.length).toBeGreaterThan(f.size);
  });
  it('accepts only a PNG signature, one PDF and known positions', async () => {
    const f = await samplePdf('A', 1);
    await expect(pdfsign.pipeline(nodeCtx, [f], { page: 1, position: 'br', signature: { ...sig, png: new Uint8Array(20) } })).rejects.toThrow('The signature must be a PNG image.');
    await expect(pdfsign.pipeline(nodeCtx, [f], { page: 1, position: 'tr' as never, signature: sig })).rejects.toThrow();
    await expect(pdfsign.pipeline(nodeCtx, [], { page: 1, position: 'br', signature: sig })).rejects.toThrow('Add a PDF.');
    await expect(pdfsign.pipeline(nodeCtx, [f, f], { page: 1, position: 'br', signature: sig })).rejects.toThrow('At most 1 files');
    await expect(pdfsign.pipeline(nodeCtx, [inFile('a.png', sig.png, 'image/png')], { page: 1, position: 'br', signature: sig })).rejects.toThrow('not a supported file');
  });
});
