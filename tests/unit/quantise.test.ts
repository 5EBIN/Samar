import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { unzlibSync, zlibSync } from 'fflate';
import { crc32, expand, palettePng, quantise } from '@/lib/quantise';
import { ssimPlane } from '@/lib/ssim';
import { imgcompress } from '@/tools/imgcompress/tool';
import { fakeCtx, inFile } from '../helpers-tools';

// Group 10/11 part 3: our own median-cut palette PNG (libimagequant is GPL-3.0 and not used).
const deflate = (r: Uint8Array) => zlibSync(r, { level: 9 });

/** A smooth photo-like test image: two gradients, a soft disc and a transparent corner. */
function photo(w = 96, h = 72) {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4, d = Math.hypot(x - w * 0.6, y - h * 0.5) / (h * 0.4);
    px[p] = Math.round(255 * x / (w - 1)); px[p + 1] = Math.round(200 * y / (h - 1)) + (d < 1 ? 40 : 0); px[p + 2] = Math.round(120 + 100 * Math.sin(x / 9));
    px[p + 3] = x < 12 && y < 12 ? 0 : x < 24 && y < 24 ? 128 : 255;
  }
  return px;
}
const luma = (px: Uint8Array) => { const o = new Float32Array(px.length / 4); for (let i = 0; i < o.length; i++) { const a = px[i * 4 + 3]! / 255; o[i] = (0.2126 * px[i * 4]! + 0.7152 * px[i * 4 + 1]! + 0.0722 * px[i * 4 + 2]!) * a + 255 * (1 - a); } return o; };

/** Reads a PNG with Pillow (an independent decoder) and returns its mode and RGBA bytes. */
function pillow(png: Uint8Array) {
  const dir = mkdtempSync(join(tmpdir(), 'q-')), f = join(dir, 'a.png');
  writeFileSync(f, png);
  const r = spawnSync('python3', ['-I', '-c', 'import sys;from PIL import Image;im=Image.open(sys.argv[1]);im.load();print(im.mode);sys.stdout.flush();sys.stdout.buffer.write(im.convert("RGBA").tobytes())', f]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  const nl = r.stdout.indexOf(10);
  return { mode: r.stdout.subarray(0, nl).toString(), rgba: new Uint8Array(r.stdout.subarray(nl + 1)) };
}

describe('Palette quantiser', () => {
  it('keeps every pixel when the image already has 256 colours or fewer', () => {
    const w = 16, h = 16, px = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) px.set([i % 200, (i * 7) % 256, 3, i % 3 === 0 ? 0 : 255], i * 4);
    const q = quantise(px, w, h);
    expect(q.exact).toBe(true);
    // Fully transparent pixels are one colour whatever their RGB; every other pixel is kept exactly.
    const back = expand(q);
    for (let i = 0; i < w * h; i++) {
      if (px[i * 4 + 3] === 0) expect(back[i * 4 + 3]).toBe(0);
      else expect([...back.subarray(i * 4, i * 4 + 4)]).toEqual([...px.subarray(i * 4, i * 4 + 4)]);
    }
  });

  it('reduces a smooth image to at most 256 colours, as close as Pillow\'s median cut (SSIM within 0.01 of it)', () => {
    const w = 96, h = 72, px = photo(w, h);
    const raw = join(mkdtempSync(join(tmpdir(), 'q-')), 'a.raw');
    writeFileSync(raw, px);
    // Pillow's MEDIANCUT on the same pixels (alpha on white, as luma() does) is the reference.
    const r = spawnSync('python3', ['-I', '-c', `import sys;from PIL import Image;im=Image.frombytes('RGBA',(${w},${h}),open(sys.argv[1],'rb').read());bg=Image.new('RGBA',im.size,(255,255,255,255));bg.alpha_composite(im);q=bg.convert('RGB').quantize(256,method=0,dither=0);sys.stdout.buffer.write(q.convert('RGBA').tobytes())`, raw]);
    expect(r.status).toBe(0);
    const ref = ssimPlane(luma(px), luma(new Uint8Array(r.stdout)), w, h);
    for (const dither of [false, true]) {
      const q = quantise(px, w, h, { dither });
      expect(q.exact).toBe(false);
      expect(q.colours).toBeLessThanOrEqual(256);
      // Dithering trades a little SSIM (it adds fine noise) for less banding, tested below; only the plain map is held to Pillow.
      if (!dither) expect(ssimPlane(luma(px), luma(expand(q)), w, h)).toBeGreaterThanOrEqual(ref - 0.01);
      // Transparency: the fully transparent corner stays fully transparent, the half-transparent band stays near 128.
      const back = expand(q);
      expect(back[3]).toBe(0);
      expect(Math.abs(back[(14 * w + 14) * 4 + 3]! - 128)).toBeLessThanOrEqual(16);
    }
  });

  it('dithering lowers banding: mean error on a flat-ish gradient is smaller with it', () => {
    const w = 256, h = 8, px = new Uint8Array(w * h * 4);
    // A 3-channel ramp with 768 levels squeezed to 16 colours shows banding without dithering.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([x, (x * 3) & 255, 255 - x, 255], (y * w + x) * 4);
    const avg = (b: Uint8Array) => { // error of 8×8 block means, what the eye sees from a step back
      let e = 0;
      for (let x = 0; x < w; x += 8) for (let c = 0; c < 3; c++) {
        let a = 0, o = 0;
        for (let y = 0; y < h; y++) for (let dx = 0; dx < 8; dx++) { const p = (y * w + x + dx) * 4 + c; a += b[p]!; o += px[p]!; }
        e += Math.abs(a - o) / 64;
      }
      return e;
    };
    const plain = avg(expand(quantise(px, w, h, { colours: 16 })));
    const dith = avg(expand(quantise(px, w, h, { colours: 16, dither: true })));
    expect(dith).toBeLessThan(plain);
  });

  it('is deterministic', () => {
    const px = photo();
    const a = quantise(px, 96, 72, { dither: true }), b = quantise(px, 96, 72, { dither: true });
    expect(a.palette).toEqual(b.palette); expect(a.index).toEqual(b.index);
  });

  it('writes a palette PNG that Pillow reads back as the same pixels (mode P, tRNS for transparency)', () => {
    const w = 96, h = 72, q = quantise(photo(w, h), w, h, { dither: true });
    const png = palettePng(q, w, h, deflate);
    const r = pillow(png);
    expect(r.mode).toBe('P');
    expect(r.rgba).toEqual(expand(q));
    // The CRC of an IEND chunk is the well-known AE426082; IDAT inflates to one filter byte plus w indexes per row.
    expect((crc32(new TextEncoder().encode('IEND')) ^ 0xffffffff) >>> 0).toBe(0xae426082);
    const at = Buffer.from(png).indexOf('IDAT'), len = new DataView(png.buffer).getUint32(at - 4);
    expect(unzlibSync(png.subarray(at + 4, at + 4 + len)).length).toBe((w + 1) * h);
  });

  it('an opaque image gets no tRNS chunk', () => {
    const w = 20, h = 20, px = photo(w, h);
    for (let i = 3; i < px.length; i += 4) px[i] = 255;
    const png = palettePng(quantise(px, w, h), w, h, deflate);
    expect(Buffer.from(png).includes('tRNS')).toBe(false);
    expect(pillow(png).mode).toBe('P');
  });

  it('refuses pixels that do not match the size', () => {
    expect(() => quantise(new Uint8Array(10), 2, 2)).toThrow();
  });
});

describe('Image compressor, PNG with 256 colours', () => {
  it('runs the quantiser in the fflate engine, then OxiPNG, and reports SSIM', async () => {
    const w = 96, h = 72, px = photo(w, h), seen: Record<string, unknown>[] = [];
    let n = 0;
    const ctx = fakeCtx({
      'canvas:size': () => ({ width: w, height: h }),
      'canvas:resample': () => ({ bytes: px.slice(), width: w, height: h }),
      'canvas:luma': () => ({ luma: Float32Array.of(n++ === 0 ? 0 : 3), width: 1, height: 1 }),
      'jsquash:png': i => ({ bytes: (i.png as Uint8Array).slice(0, (i.png as Uint8Array).length - 1) }), // "one byte smaller"
    }, seen);
    const r = await imgcompress.pipeline(ctx, [inFile('logo.png', new Uint8Array(50_000), 'image/png')], { quality: 72, format: 'image/png', palette: true, dither: true });
    expect(seen.map(s => s.op)).toEqual(['size', 'resample', 'png', 'luma', 'luma']);
    expect(r.files[0]).toMatchObject({ name: 'logo.png', type: 'image/png' });
    expect(r.message).toMatch(/256 colours, dithered \(SSIM /);
    expect(r.stats!.ssim).toBeDefined();
  });

  it('says every pixel was kept when the image has few colours, and skips the SSIM check', async () => {
    const w = 8, h = 8, px = new Uint8Array(w * h * 4).fill(255), seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({
      'canvas:size': () => ({ width: w, height: h }),
      'canvas:resample': () => ({ bytes: px.slice(), width: w, height: h }),
      'jsquash:png': i => ({ bytes: i.png as Uint8Array }),
    }, seen);
    const r = await imgcompress.pipeline(ctx, [inFile('dot.png', new Uint8Array(500), 'image/png')], { quality: 72, format: 'image/png', palette: true });
    expect(r.message).toMatch(/1 colour, every pixel kept/);
    expect(seen.some(s => s.op === 'luma')).toBe(false);
  });
});
