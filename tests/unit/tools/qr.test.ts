import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import { makeQr, pngScale, qr, qrPath, qrSvg, wifiText } from '@/tools/qr/tool';
import { fakeCtx, nodeCtx } from '../../helpers-tools';

const finder = (q: { n: number; cells: Uint8Array }, r0: number, c0: number) =>
  [0, 1, 2, 3, 4, 5, 6].every(i => q.cells[(r0) * q.n + c0 + i] === 1 && q.cells[(r0 + 6) * q.n + c0 + i] === 1 && q.cells[(r0 + i) * q.n + c0] === 1 && q.cells[(r0 + i) * q.n + c0 + 6] === 1);

describe('QR code generator', () => {
  it('the sample link: version 2 at Medium, finder patterns in three corners, same grid as the library', async () => {
    const q = await makeQr(nodeCtx, { kind: 'text', text: 'https://example.com' }, 'M');
    expect([q.n, q.version]).toEqual([25, 2]);
    expect(finder(q, 0, 0) && finder(q, 0, q.n - 7) && finder(q, q.n - 7, 0)).toBe(true);
    const ref = qrcode(0, 'M'); ref.addData('https://example.com', 'Byte'); ref.make();
    for (let r = 0; r < q.n; r++) for (let c = 0; c < q.n; c++) expect(q.cells[r * q.n + c]).toBe(ref.isDark(r, c) ? 1 : 0);
  });
  it('text is encoded as UTF-8 bytes', async () => {
    const q = await makeQr(nodeCtx, { kind: 'text', text: 'مرحبا 👋' }, 'L');
    expect(q.bytes).toBe(new TextEncoder().encode('مرحبا 👋').length);
    const ref = qrcode(0, 'L'); ref.addData(String.fromCharCode(...new TextEncoder().encode('مرحبا 👋')), 'Byte'); ref.make();
    expect(q.n).toBe(ref.getModuleCount());
    expect(q.cells[q.n * 9 + 9]).toBe(ref.isDark(9, 9) ? 1 : 0);
  });
  it('Wi-Fi: escapes special characters; open and hidden networks', () => {
    expect(wifiText({ ssid: 'Office-Guest', password: 'sample-password', security: 'WPA' })).toBe('WIFI:T:WPA;S:Office-Guest;P:sample-password;;');
    expect(wifiText({ ssid: 'a;b', password: 'p:"q\\', security: 'WPA' })).toBe(String.raw`WIFI:T:WPA;S:a\;b;P:p\:\"q\\;;`);
    expect(wifiText({ ssid: 'Cafe', password: 'ignored', security: 'nopass', hidden: true })).toBe('WIFI:T:nopass;S:Cafe;H:true;;');
    expect(() => wifiText({ ssid: '', password: 'x', security: 'WPA' })).toThrow('network name');
  });
  it('refuses empty text and text past the capacity, naming the limit', async () => {
    await expect(makeQr(nodeCtx, { kind: 'text', text: '' }, 'M')).rejects.toThrow('Add a link');
    await expect(makeQr(nodeCtx, { kind: 'text', text: 'x'.repeat(1274) }, 'H')).rejects.toThrow('1,274 bytes, and 1,273 fit');
    expect((await makeQr(nodeCtx, { kind: 'text', text: 'x'.repeat(2953) }, 'L')).n).toBe(177);
  });
  it('SVG: one path of row runs, a 4-module quiet zone, white background, no script', async () => {
    const g = { n: 3, cells: Uint8Array.from([1, 1, 0, 0, 0, 0, 1, 0, 1]) };
    expect(qrPath(g)).toBe('M4 4h2v1h-2zM4 6h1v1h-1zM6 6h1v1h-1z');
    const svg = qrSvg(g);
    expect(svg).toContain('viewBox="0 0 11 11"');
    expect(svg).toContain('<rect width="11" height="11" fill="#fff"/>');
    expect(svg).not.toMatch(/<script|on\w+=/i);
    expect(pngScale(25)).toBe(31);
    expect(pngScale(177)).toBe(5);
  });
  it('pipeline: SVG by default, PNG through the canvas engine', async () => {
    const s = await qr.pipeline(nodeCtx, [], { text: 'hello' });
    expect(s.files[0]!.name).toBe('qr-code.svg');
    const seen: unknown[] = [];
    const p = await qr.pipeline(fakeCtx({ 'canvas:grid': () => ({ bytes: new Uint8Array([137, 80]) }) }, seen), [], { format: 'png', wifi: { ssid: 'Home', password: 'pass1234', security: 'WPA' } });
    expect(p.files[0]!.name).toBe('qr-code.png');
    expect(seen[0]).toMatchObject({ op: 'grid', margin: 4 });
  });
});
