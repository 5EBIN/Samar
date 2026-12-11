// Canvas adapter (runtime: main thread). Wraps the browser's own image decoder and canvas encoder; no library.
// Decoding goes through createImageBitmap, so an image file is only ever decoded, never run.
import { EngineError, type Engine } from '../types';

export type CanvasInput =
  | { op: 'encode'; image: ArrayBuffer; type: 'image/jpeg' | 'image/png' | 'image/webp'; quality?: number; width?: number; height?: number; maxSide?: number; background?: string }
  | { op: 'size'; image: ArrayBuffer }
  | { op: 'sampleImage' };
export type CanvasOutput = { bytes?: Uint8Array; width: number; height: number; type?: string };

export const MAX_SIDE = 16384;

const canvas = (w: number, h: number) => {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (w > MAX_SIDE || h > MAX_SIDE) throw new EngineError('That image is too large for this tab.');
  return Object.assign(document.createElement('canvas'), { width: w, height: h });
};
const toBytes = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Uint8Array>((ok, no) =>
  c.toBlob(b => (b ? b.arrayBuffer().then(a => ok(new Uint8Array(a)), no) : no(new EngineError('Could not save the image.'))), type, q));
async function decode(buf: ArrayBuffer): Promise<ImageBitmap> {
  try { return await createImageBitmap(new Blob([buf])); } catch { throw new EngineError('Could not read that image.'); }
}

/** Target size: explicit width/height win; otherwise fit inside maxSide; never upscale past the given size. */
export function fitSize(w: number, h: number, o: { width?: number; height?: number; maxSide?: number }): [number, number] {
  if (o.width && o.height) return [o.width, o.height];
  if (o.width) return [o.width, Math.round(h * o.width / w)];
  if (o.height) return [Math.round(w * o.height / h), o.height];
  if (o.maxSide && Math.max(w, h) > o.maxSide) { const k = o.maxSide / Math.max(w, h); return [Math.round(w * k), Math.round(h * k)]; }
  return [w, h];
}

export const canvasEngine: Engine<CanvasInput, CanvasOutput> = {
  id: 'canvas',
  license: 'n/a (browser API)',
  runtime: 'js',
  async load() {},
  async run(input) {
    switch (input.op) {
      case 'size': { const b = await decode(input.image); const r = { width: b.width, height: b.height }; b.close(); return r; }
      case 'encode': {
        const b = await decode(input.image);
        const [w, h] = fitSize(b.width, b.height, input);
        const c = canvas(w, h), x = c.getContext('2d')!;
        const bg = input.background ?? (input.type === 'image/jpeg' ? '#fff' : '');
        if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
        x.drawImage(b, 0, 0, c.width, c.height); b.close();
        return { bytes: await toBytes(c, input.type, input.quality), width: c.width, height: c.height, type: input.type };
      }
      case 'sampleImage': {
        // Same picture as the demo's sampleImage().
        const c = canvas(1400, 900), x = c.getContext('2d')!, gr = x.createLinearGradient(0, 0, 1400, 900);
        gr.addColorStop(0, '#1D4ED8'); gr.addColorStop(1, '#93C5FD'); x.fillStyle = gr; x.fillRect(0, 0, 1400, 900);
        let s = 11;
        for (let i = 0; i < 260; i++) { s = s * 16807 % 2147483647; x.fillStyle = `hsla(${190 + s % 70},75%,${45 + s % 35}%,.5)`; x.beginPath(); x.arc(s % 1400, (s >> 5) % 900, 8 + s % 70, 0, 7); x.fill(); }
        x.fillStyle = '#fff'; x.font = 'bold 64px sans-serif'; x.fillText('sample.png', 60, 820);
        return { bytes: await toBytes(c, 'image/png'), width: 1400, height: 900, type: 'image/png' };
      }
      default: throw new EngineError('Unknown operation');
    }
  },
};
