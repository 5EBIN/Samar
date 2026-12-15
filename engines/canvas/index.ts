// Canvas adapter (runtime: main thread). Wraps the browser's own image decoder and canvas encoder; no library.
// Decoding goes through createImageBitmap, so an image file is only ever decoded, never run.
import { closeFactor, lumaPlane } from '@/lib/ssim';
import { EngineError, type Engine } from '../types';

export type CanvasInput =
  | { op: 'encode'; image: ArrayBuffer; type: EncodeType; quality?: number; width?: number; height?: number; maxSide?: number; background?: string; /** Source rectangle [x, y, w, h] in image pixels; default the whole image. */ crop?: [number, number, number, number]; /** Quarter turns clockwise after scaling (OCR tries a page that was scanned sideways). */ turn?: 0 | 1 | 2 | 3 }
  | { op: 'size'; image: ArrayBuffer }
  | { op: 'redact'; image: ArrayBuffer; boxes: Box[]; type: 'image/png' | 'image/jpeg'; quality?: number }
  | { op: 'grid'; /** n×n cells, 1 = dark, row by row. */ cells: Uint8Array; n: number; scale: number; margin: number }
  | { op: 'sampleImage' }
  | { op: 'pixels'; image: ArrayBuffer; /** Shrink so the longer side is at most this (never enlarge). */ maxSide: number }
  | { op: 'ink'; /** w×h, 1 = ink, row by row. */ ink: Uint8Array; w: number; h: number }
  | { op: 'sampleSketch' }
  | { op: 'sampleArt'; /** 0 to 5: which of the six sample project boards. */ i: number }
  | { op: 'sampleShot' }
  /** The image's luma, alpha on white, near full size (lib/ssim.ts closeFactor): for comparing an encode with its original. */
  | { op: 'luma'; image: ArrayBuffer; /** Down-sampling factor (1–64); default closeFactor of the image's own size. A sample cut from a large
   *  image passes the large image's factor, so the sample is judged at the same scale. */ factor?: number }
  /** RGBA pixels of an image scaled to width × height (high-quality resampling, no colour conversion): from an image file,
   *  or from raw 8-bit samples (1 channel grey or 3 channels RGB, as a PDF stores them). For PDF image downsampling. */
  /** RGBA pixels at width × height. Colours are kept as stored (a PDF image's colour space is the PDF's business) unless
   *  srgb is set, which applies the image's own colour profile as display does; background fills under transparent pixels. */
  /** An image file from RGBA pixels (the background remover's cut-out): PNG keeps the transparency; JPEG lays it on background. */
  | { op: 'fromRgba'; rgba: Uint8Array; width: number; height: number; type: 'image/png' | 'image/jpeg' | 'image/webp'; quality?: number; background?: string }
  | { op: 'resample'; image?: ArrayBuffer; raw?: { data: Uint8Array; width: number; height: number; channels: 1 | 3 }; width: number; height: number; srgb?: boolean; background?: string };
/** A box to hide, in image pixels: x, y, width, height and how it is hidden. */
export type Box = [number, number, number, number, BoxMode];
export type BoxMode = 'black' | 'pix' | 'blur';
export const MAX_BOXES = 500;
export type EncodeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';
/** type is the format the browser actually wrote: a browser that cannot encode the one asked for writes PNG. */
export type CanvasOutput = { bytes?: Uint8Array; width: number; height: number; type?: string; /** op 'luma': the down-sampled plane, width × height. */ luma?: Float32Array };

export const MAX_SIDE = 16384;
/** Largest canvas area drawn (about 160 MB of pixels); a larger target is refused instead of crashing the tab. */
export const MAX_AREA = 40_000_000;

const canvas = (w: number, h: number) => {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_AREA) throw new EngineError('That image is too large for this tab.');
  return Object.assign(document.createElement('canvas'), { width: w, height: h });
};
const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((ok, no) =>
  c.toBlob(b => (b ? ok(b) : no(new EngineError('Could not save the image.'))), type, q));
const toBytes = async (c: HTMLCanvasElement, type: string, q?: number) => new Uint8Array(await (await toBlob(c, type, q)).arrayBuffer());

/** Clamps a source rectangle to the image; a rectangle with no area is refused. */
export function clampCrop(W: number, H: number, r?: [number, number, number, number]): [number, number, number, number] {
  if (!r) return [0, 0, W, H];
  const x = Math.max(0, Math.min(W, r[0])), y = Math.max(0, Math.min(H, r[1]));
  const w = Math.min(W - x, Math.max(0, r[2])), h = Math.min(H - y, Math.max(0, r[3]));
  if (!(w >= 1 && h >= 1)) throw new EngineError('That crop is outside the image.');
  return [x, y, w, h];
}
async function decode(buf: ArrayBuffer): Promise<ImageBitmap> {
  try { return await createImageBitmap(new Blob([buf])); } catch { throw new EngineError('Could not read that image.'); }
}

/** Block size of a pixelated box, and the shrink factor of a blurred one: both grow with the box, so a large box is hidden as well as a small one. */
export const pixBlock = (w: number, h: number) => Math.max(8, Math.round(Math.min(w, h) / 6));
export const blurShrink = (w: number, h: number) => Math.max(12, Math.round(Math.min(w, h) / 4));

/** Hides one box on a 2D context, reading the pixels already there. Blur shrinks the area and stretches it back with smoothing,
 *  so it works where the context's filter property is ignored (older Safari drew such a box unblurred). */
export function paintBox(x: CanvasRenderingContext2D, b: Box) {
  const [bx, by, bw, bh, m] = b;
  if (bw < 2 || bh < 2) return;
  if (m === 'black') { x.fillStyle = '#000'; x.fillRect(bx, by, bw, bh); return; }
  const k = m === 'pix' ? pixBlock(bw, bh) : blurShrink(bw, bh);
  const t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(bw / k)); t.height = Math.max(1, Math.round(bh / k));
  const tx = t.getContext('2d')!;
  tx.imageSmoothingEnabled = true; tx.imageSmoothingQuality = 'high';
  tx.drawImage(x.canvas, bx, by, bw, bh, 0, 0, t.width, t.height);
  x.save();
  x.beginPath(); x.rect(bx, by, bw, bh); x.clip();
  x.imageSmoothingEnabled = m === 'blur'; x.imageSmoothingQuality = 'high';
  x.drawImage(t, 0, 0, t.width, t.height, bx, by, bw, bh);
  x.restore();
}

/** Keeps the boxes that are real numbers, clamped to the image; tiny boxes are dropped. */
export function cleanBoxes(W: number, H: number, boxes: Box[]): Box[] {
  if (boxes.length > MAX_BOXES) throw new EngineError(`At most ${MAX_BOXES} boxes.`);
  const out: Box[] = [];
  for (const b of boxes) {
    if (!b.slice(0, 4).every(n => Number.isFinite(n)) || !['black', 'pix', 'blur'].includes(b[4])) throw new EngineError('A box is not valid.');
    const x = Math.max(0, Math.min(W, b[0])), y = Math.max(0, Math.min(H, b[1]));
    const w = Math.min(W - x, Math.max(0, b[2] - (x - b[0]))), h = Math.min(H - y, Math.max(0, b[3] - (y - b[1])));
    if (w >= 2 && h >= 2) out.push([x, y, w, h, b[4]]);
  }
  return out;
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
        let src: [number, number, number, number];
        try { src = clampCrop(b.width, b.height, input.crop); } catch (e) { b.close(); throw e; }
        const [w, h] = fitSize(src[2], src[3], input);
        const turn = input.turn ?? 0;
        if (![0, 1, 2, 3].includes(turn)) { b.close(); throw new EngineError('That turn is not valid.'); }
        let c: HTMLCanvasElement;
        try { c = turn % 2 ? canvas(h, w) : canvas(w, h); } catch (e) { b.close(); throw e; }
        const x = c.getContext('2d')!;
        const bg = input.background ?? (input.type === 'image/jpeg' ? '#fff' : '');
        if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
        x.translate(c.width / 2, c.height / 2); x.rotate(turn * Math.PI / 2);
        x.drawImage(b, src[0], src[1], src[2], src[3], -w / 2, -h / 2, w, h); b.close();
        const blob = await toBlob(c, input.type, input.quality);
        return { bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height, type: blob.type || input.type };
      }
      case 'redact': {
        const b = await decode(input.image);
        let c: HTMLCanvasElement, boxes: Box[];
        try { boxes = cleanBoxes(b.width, b.height, input.boxes); c = canvas(b.width, b.height); } catch (e) { b.close(); throw e; }
        const x = c.getContext('2d')!;
        if (input.type === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
        x.drawImage(b, 0, 0); b.close();
        for (const box of boxes) paintBox(x, box);
        return { bytes: await toBytes(c, input.type, input.quality), width: c.width, height: c.height, type: input.type };
      }
      case 'grid': {
        // A QR code (or any black-and-white grid) as a PNG, whole pixels per cell so the edges stay sharp.
        const { cells, n, margin } = input, scale = Math.floor(input.scale);
        if (!(cells instanceof Uint8Array) || !(n > 0 && n <= 1000) || cells.length !== n * n || !(scale >= 1 && scale <= 64) || !(margin >= 0 && margin <= 20)) throw new EngineError('Bad grid');
        const side = (n + 2 * margin) * scale, c = canvas(side, side), x = c.getContext('2d')!;
        x.fillStyle = '#fff'; x.fillRect(0, 0, side, side); x.fillStyle = '#000';
        for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (cells[r * n + q]) x.fillRect((q + margin) * scale, (r + margin) * scale, scale, scale);
        return { bytes: await toBytes(c, 'image/png'), width: side, height: side, type: 'image/png' };
      }
      case 'sampleShot': {
        // Same picture as the demo's sampleShot(): a screenshot with fake personal details.
        const c = canvas(1200, 760), x = c.getContext('2d')!;
        x.fillStyle = '#F1F5F9'; x.fillRect(0, 0, 1200, 760); x.fillStyle = '#fff'; x.fillRect(80, 70, 1040, 620);
        x.fillStyle = '#2563EB'; x.beginPath(); x.arc(220, 220, 80, 0, 7); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.arc(195, 205, 11, 0, 7); x.arc(245, 205, 11, 0, 7); x.fill();
        x.fillStyle = '#0B1220'; x.font = 'bold 44px sans-serif'; x.fillText('Aisha Rahman', 340, 200);
        x.font = '30px sans-serif'; x.fillStyle = '#475569'; x.fillText('aisha@example.com', 340, 250); x.fillText('+971 50 111 2233', 340, 295);
        x.fillStyle = '#0B1220'; x.font = '28px sans-serif';
        ['Order #10482 · Delivered', 'Address: Villa 12, Street 4, Al Barsha', 'Card ending 4242'].forEach((t, i) => x.fillText(t, 140, 420 + i * 60));
        x.font = '20px sans-serif'; x.fillStyle = '#64748B'; x.fillText('Sample screenshot with fake details', 140, 650);
        return { bytes: await toBytes(c, 'image/png'), width: 1200, height: 760, type: 'image/png' };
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
      case 'pixels': {
        // RGBA pixels of the image drawn on white (transparent areas count as paper), for tools that work pixel by pixel.
        if (!(input.maxSide >= 16 && input.maxSide <= 4096)) throw new EngineError('Bad size');
        const b = await decode(input.image), [w, h] = fitSize(b.width, b.height, { maxSide: input.maxSide });
        let c: HTMLCanvasElement;
        try { c = canvas(w, h); } catch (e) { b.close(); throw e; }
        const x = c.getContext('2d', { willReadFrequently: true })!;
        x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(b, 0, 0, w, h); b.close();
        return { bytes: new Uint8Array(x.getImageData(0, 0, w, h).data.buffer), width: w, height: h, type: 'raw/rgba' };
      }
      case 'luma': {
        const b = await decode(input.image);
        let c: HTMLCanvasElement;
        try { c = canvas(b.width, b.height); } catch (e) { b.close(); throw e; }
        const x = c.getContext('2d', { willReadFrequently: true })!;
        x.drawImage(b, 0, 0); b.close();
        const d = x.getImageData(0, 0, c.width, c.height);
        c.width = c.height = 1;
        const f = input.factor ?? closeFactor(d.width, d.height);
        if (!(Number.isInteger(f) && f >= 1 && f <= 64)) throw new EngineError('That factor is not valid.');
        const p = lumaPlane({ width: d.width, height: d.height, data: d.data }, f);
        return { luma: p.plane, width: p.width, height: p.height, type: 'raw/luma' };
      }
      case 'resample': {
        const { width: w, height: h } = input;
        if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_AREA)) throw new EngineError('That size is not valid.');
        const resize = { colorSpaceConversion: input.srgb ? 'default' : 'none', premultiplyAlpha: 'none', resizeWidth: w, resizeHeight: h, resizeQuality: 'high' } as const;
        let b: ImageBitmap;
        if (input.raw) {
          const { data, width: W, height: H, channels: n } = input.raw;
          if (!(data instanceof Uint8Array) || ![1, 3].includes(n) || !(W >= 1 && H >= 1 && W * H <= MAX_AREA) || data.length < W * H * n) throw new EngineError('Could not read that image.');
          const d = new Uint8ClampedArray(W * H * 4);
          for (let i = 0, j = 0; i < W * H; i++, j += n) { d[i * 4] = data[j]!; d[i * 4 + 1] = data[j + (n === 3 ? 1 : 0)]!; d[i * 4 + 2] = data[j + (n === 3 ? 2 : 0)]!; d[i * 4 + 3] = 255; }
          b = await createImageBitmap(new ImageData(d, W, H), resize);
        } else if (input.image) {
          try { b = await createImageBitmap(new Blob([input.image]), resize); } catch { throw new EngineError('Could not read that image.'); }
        } else throw new EngineError('Could not read that image.');
        const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true })!;
        if (input.background) { x.fillStyle = input.background; x.fillRect(0, 0, w, h); }
        x.drawImage(b, 0, 0); b.close();
        const bytes = new Uint8Array(x.getImageData(0, 0, w, h).data.buffer);
        c.width = c.height = 1;
        return { bytes, width: w, height: h, type: 'raw/rgba' };
      }
      case 'fromRgba': {
        const { rgba, width: w, height: h } = input;
        if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 1 && h >= 1) || !(rgba instanceof Uint8Array) || rgba.length !== w * h * 4) throw new EngineError('Could not read that image.');
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(input.type)) throw new EngineError('That format is not available.');
        if (input.background != null && !/^#[0-9a-f]{6}$/i.test(input.background)) throw new EngineError('That colour is not valid.');
        const c = canvas(w, h), x = c.getContext('2d')!;
        const layer = canvas(w, h), lx = layer.getContext('2d')!;
        lx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
        if (input.type === 'image/jpeg' || input.background) { x.fillStyle = input.background ?? '#ffffff'; x.fillRect(0, 0, w, h); }
        x.drawImage(layer, 0, 0); layer.width = layer.height = 1;
        const bytes = await toBytes(c, input.type, input.quality);
        c.width = c.height = 1;
        return { bytes, width: w, height: h, type: input.type };
      }
      case 'ink': {
        // Clean line art as a PNG: ink in near-black (#111), everything else white, as the demo drew it.
        const { ink, w, h } = input;
        if (!(ink instanceof Uint8Array) || !(w >= 1 && h >= 1) || ink.length !== w * h) throw new EngineError('Bad line art');
        const c = canvas(w, h), x = c.getContext('2d')!, id = x.createImageData(w, h), d = id.data;
        for (let i = 0; i < ink.length; i++) { const v = ink[i] ? 17 : 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
        x.putImageData(id, 0, 0);
        return { bytes: await toBytes(c, 'image/png'), width: w, height: h, type: 'image/png' };
      }
      case 'sampleSketch': {
        // Same picture as the demo's sampleSketch(): a phone photo of a pen sketch on warm, unevenly lit paper.
        const c = canvas(1400, 1000), x = c.getContext('2d')!, g = x.createRadialGradient(500, 400, 100, 700, 500, 900);
        g.addColorStop(0, '#f4efe3'); g.addColorStop(1, '#b9b2a2'); x.fillStyle = g; x.fillRect(0, 0, 1400, 1000);
        let s = 3;
        for (let i = 0; i < 9000; i++) { s = s * 16807 % 2147483647; x.fillStyle = `rgba(90,80,70,${(s % 20) / 200})`; x.fillRect(s % 1400, (s >> 5) % 1000, 2, 2); }
        x.strokeStyle = 'rgba(40,38,45,.85)'; x.lineCap = 'round';
        const ln = (a: number, b: number, c2: number, d: number, w?: number) => {
          x.lineWidth = w || 4; x.beginPath(); x.moveTo(a, b); x.lineTo(c2 + (s % 5) - 2, d + (s % 3) - 1); x.stroke(); s = s * 16807 % 2147483647;
        };
        ln(250, 800, 1150, 800, 5); ln(350, 800, 350, 450); ln(1050, 800, 1050, 450); ln(300, 470, 700, 230); ln(700, 230, 1100, 470); ln(350, 450, 1050, 450, 3);
        for (const [a, b] of [[420, 520], [600, 520], [880, 520]] as const) { ln(a, b, a + 110, b, 3); ln(a, b, a, b + 110, 3); ln(a + 110, b, a + 110, b + 110, 3); ln(a, b + 110, a + 110, b + 110, 3); }
        ln(700, 650, 700, 800, 4); ln(780, 650, 780, 800, 4); ln(700, 650, 780, 650, 4);
        for (let i = 0; i < 14; i++) ln(160 + i * 80, 860, 190 + i * 80, 830, 2);
        x.font = 'italic 44px Georgia'; x.fillStyle = 'rgba(40,38,45,.8)'; x.fillText('House study', 260, 940);
        return { bytes: await toBytes(c, 'image/jpeg', 0.9), width: 1400, height: 1000, type: 'image/jpeg' };
      }
      case 'sampleArt': {
        // Same pictures as the demo's sampleArt(i): six project boards for the portfolio maker.
        const i = Math.trunc(input.i);
        if (!(i >= 0 && i < 6)) throw new EngineError('Bad sample');
        const c = canvas(1600, 1100), x = c.getContext('2d')!, hue = [210, 150, 30, 280, 0, 190][i]!;
        x.fillStyle = `hsl(${hue},35%,92%)`; x.fillRect(0, 0, 1600, 1100);
        let s = 7 + i;
        for (let k = 0; k < 160; k++) { s = s * 16807 % 2147483647; x.fillStyle = `hsla(${hue + s % 40},55%,${35 + s % 40}%,.55)`; x.fillRect(s % 1600, (s >> 4) % 1100, 20 + s % 220, 20 + (s >> 3) % 160); }
        x.strokeStyle = '#0B1220'; x.lineWidth = 6; x.strokeRect(300, 250, 1000, 600);
        x.beginPath(); x.moveTo(300, 250); x.lineTo(800, 80); x.lineTo(1300, 250); x.stroke();
        x.fillStyle = '#0B1220'; x.font = 'bold 60px sans-serif';
        x.fillText(['Site plan', 'Ground floor', 'Section A-A', 'Elevation', 'Model photo', 'Detail'][i]!, 80, 1040);
        return { bytes: await toBytes(c, 'image/jpeg', 0.92), width: 1600, height: 1100, type: 'image/jpeg' };
      }
      default: throw new EngineError('Unknown operation');
    }
  },
};
