// qrcode-generator adapter (MIT, Kazuhiko Arase). Runs in the worker and returns the module grid only;
// the tool draws SVG and PNG from the grid itself, so no markup from the library reaches the page.
import { EngineError, type Engine } from '../types';

export type Ecc = 'L' | 'M' | 'Q' | 'H';
export type QrInput = { op: 'matrix'; /** UTF-8 bytes to encode, in byte mode. */ bytes: Uint8Array; ecc: Ecc };
export type QrOutput = { n: number; cells: Uint8Array; version: number };

/** Byte-mode capacity of the largest QR code (version 40) at each level. */
export const CAPACITY: Record<Ecc, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 };
type Lib = typeof import('qrcode-generator');
let qr: Lib | null = null;

export const qrcodeGenerator: Engine<QrInput, QrOutput> = {
  id: 'qrcode-generator',
  license: 'MIT',
  runtime: 'js',
  async load() { { const m = await import('qrcode-generator') as unknown as { default?: Lib } & Lib; qr ??= m.default ?? m; } },
  async run(input) {
    if (input?.op !== 'matrix' || !(input.bytes instanceof Uint8Array) || !(input.ecc in CAPACITY)) throw new EngineError('Unknown operation');
    if (input.bytes.length > CAPACITY[input.ecc]) throw new EngineError('Too much text for a QR code.');
    await qrcodeGenerator.load();
    const q = qr!(0, input.ecc);
    // Byte mode keeps the low 8 bits of each character, so one character per UTF-8 byte gives exact UTF-8.
    let s = '';
    for (const b of input.bytes) s += String.fromCharCode(b);
    try { q.addData(s, 'Byte'); q.make(); } catch { throw new EngineError('Too much text for a QR code.'); }
    const n = q.getModuleCount(), cells = new Uint8Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) cells[r * n + c] = q.isDark(r, c) ? 1 : 0;
    return { n, cells, version: (n - 17) / 4 };
  },
};
