// Background remover (group 11 part 3): our wrapper (engines/bgmask) on u2netp, run in Node through onnxruntime-web's
// own Node build, on the three synthetic scenes whose true masks are exact (tests/fixtures/phase4/make.py).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { bgmask, configureBgmask, FACTORY_PATH, GLUE_PATH, MODEL, RUNTIME, SIDE } from '@/engines/bgmask';
import { cutOut, finalMask, iou, keptShare, paint, resizeRgb, soften, toAlpha, toTensor, MEAN, STD } from '@/engines/bgmask/prep';
import { IntegrityError } from '@/engines/types';
import lock from '@/models.lock.json';
import ort from '@/lib/ort-assets.json';
import { bgremove, BUSY, MAX_STROKES, unclear } from '@/tools/bgremove/tool';

const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
const pkgWasm = () => new Uint8Array(fs.readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'));
const fromDisk = async (f: { url: string }) => f.url === MODEL.url ? new Uint8Array(fs.readFileSync('public' + f.url)) : pkgWasm();

/** Decodes a fixture PNG with sharp (a devDependency, tests only). */
async function png(file: string, gray = false) {
  const sharp = (await import('sharp')).default;
  const s = gray ? sharp(file).greyscale() : sharp(file).ensureAlpha();
  const { data, info } = await s.raw().toBuffer({ resolveWithObject: true });
  return { px: new Uint8Array(data), w: info.width, h: info.height };
}

describe('model and runtime files', () => {
  it('serves the u2netp file Sebin sent, pinned in models.lock.json with both licences', () => {
    const b = new Uint8Array(fs.readFileSync('public/models/v1/u2netp/u2netp.onnx'));
    expect(b.length).toBe(4_574_861);
    expect(sha(b)).toBe('309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8');
    expect(lock.u2netp.files['u2netp.onnx']).toBe(sha(b));
    expect(MODEL).toEqual({ url: '/models/v1/u2netp/u2netp.onnx', sha256: sha(b), size: b.length });
    expect(lock.u2netp.license).toBe('apache-2.0 AND mit');
    const notice = fs.readFileSync('models/u2netp.NOTICE.md', 'utf8');
    expect(notice).toContain('Apache License 2.0');
    expect(notice).toContain('MIT License');
    expect(fs.readFileSync('licenses/third-party/u2net-ac7e1c8-LICENSE.txt', 'utf8')).toContain('Apache License');
    expect(fs.readFileSync('licenses/third-party/rembg-525eb54-LICENSE.txt', 'utf8')).toMatch(/^MIT License/);
  });
  it('silueta is recorded for the comparison only and never served', () => {
    expect((lock as Record<string, unknown>)['silueta']).toBeUndefined();
    expect(lock._compared.silueta.enabled).toBe(false);
    expect(fs.existsSync('public/models/v1/silueta')).toBe(false);
  });
  it('loads the runtime glue from /vendor and its .wasm through the model store, at the paths vendor.mjs writes', () => {
    expect(GLUE_PATH).toBe(ort.glue);
    expect(FACTORY_PATH).toBe(ort.factory);
    expect(RUNTIME).toEqual(ort.wasm);
    expect(RUNTIME.url).toMatch(/^\/models\/v1\/onnxruntime\//);
    expect(sha(pkgWasm())).toBe(RUNTIME.sha256);
    const src = fs.readFileSync('engines/bgmask/index.ts', 'utf8');
    expect(src).toContain(`import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '${ort.glue}')`);
    expect(src).toContain('numThreads = 1');
    expect(src).not.toMatch(/https?:\/\//);
  });
});

describe('pre- and post-processing', () => {
  it('area-averages when shrinking and keeps a flat colour flat', () => {
    const w = 64, h = 48, px = new Uint8Array(w * h * 4).fill(200);
    const r = resizeRgb(px, w, h, 16, 12);
    expect(r.length).toBe(16 * 12 * 3);
    expect([...r].every(v => Math.abs(v - 200) < 1e-3)).toBe(true);
    const half = new Uint8Array(4 * 1 * 4); [0, 255, 0, 255].forEach((v, i) => half.fill(v, i * 4, i * 4 + 3));
    expect([...resizeRgb(half, 4, 1, 2, 1)].map(Math.round)).toEqual([128, 128, 128, 128, 128, 128]);
  });
  it('scales by the brightest value, then the ImageNet mean and spread, channel planes first', () => {
    const px = new Uint8Array(2 * 2 * 4).fill(255);
    const t = toTensor(px, 2, 2, 2);
    for (let c = 0; c < 3; c++) for (let i = 0; i < 4; i++) expect(t[c * 4 + i]).toBeCloseTo((1 - MEAN[c]!) / STD[c]!, 5);
  });
  it('stretches the mask to 0..255 and enlarges it, and never makes a transparent pixel opaque', () => {
    const pred = new Float32Array([0.2, 0.2, 0.9, 0.9]);
    const a = toAlpha(pred, 2, 4, 2);
    expect([...a.slice(0, 4)]).toEqual([0, 0, 0, 0]); expect([...a.slice(4)]).toEqual([255, 255, 255, 255]);
    const px = new Uint8Array(4 * 2 * 4).fill(255); px[3] = 0;
    const out = cutOut(px, new Uint8Array(8).fill(255));
    expect(out[3]).toBe(0); expect(out[7]).toBe(255);
    expect(iou(new Uint8Array([255, 0]), new Uint8Array([255, 255]))).toBe(0.5);
  });
});

describe('cut-outs (u2netp in Node)', () => {
  beforeAll(() => configureBgmask({ fetchFile: fromDisk, factory: null }));
  it.each([['bg-plain', 0.97], ['bg-gradient', 0.97], ['bg-busy', 0.93]] as const)('%s: mask IoU at least %s', async (n, min) => {
    const { px, w, h } = await png(`tests/fixtures/phase4/${n}.png`);
    const truth = (await png(`tests/fixtures/phase4/${n}.mask.png`, true)).px;
    let last = 0;
    const r = await bgmask.run({ rgba: px, width: w, height: h }, {}, undefined, p => { last = p; });
    expect(last).toBe(1);
    expect(r.rgba.length).toBe(px.length);
    expect(iou(r.alpha, truth)).toBeGreaterThanOrEqual(min);
    for (let i = 0; i < r.alpha.length; i += 997) expect(r.rgba[i * 4 + 3]).toBe(Math.min(px[i * 4 + 3]!, r.alpha[i]!));
  }, 60_000);
  it('refuses a file that fails its sha256 check, and a bad size', async () => {
    configureBgmask({ fetchFile: async f => { const b = await fromDisk(f); if (f.url === MODEL.url) b[100] = (b[100] ?? 0) ^ 1; return b; }, factory: null });
    await expect(bgmask.run({ rgba: new Uint8Array(16), width: 2, height: 2 }, {})).rejects.toBeInstanceOf(IntegrityError);
    configureBgmask({ fetchFile: fromDisk, factory: null });
    await expect(bgmask.run({ rgba: new Uint8Array(15), width: 2, height: 2 }, {})).rejects.toThrow('Could not read that image.');
    await expect(bgmask.run({ rgba: new Uint8Array(4), width: 0, height: 1 }, {})).rejects.toThrow('too large');
    expect(SIDE).toBe(320);
  });
});

describe('the tool', () => {
  it('cuts out through canvas, bgmask, canvas and names the file; output is PNG or JPEG on white only', async () => {
    const calls: string[] = [];
    const ctx = {
      async run(id: string, input: Record<string, unknown>) {
        calls.push(`${id}:${(input.op as string) ?? ''}`);
        if (id === 'canvas' && input.op === 'size') return { width: 2, height: 1 };
        if (id === 'canvas' && input.op === 'resample') return { bytes: new Uint8Array(8).fill(255), width: 2, height: 1 };
        if (id === 'bgmask') return { rgba: new Uint8Array(8), alpha: new Uint8Array([255, 0]), kept: 0.5 };
        return { bytes: new Uint8Array([1, 2, 3]), width: 2, height: 1, type: input.type };
      },
    };
    const f = { name: 'cat.jpg', type: 'image/jpeg', size: 3, bytes: new ArrayBuffer(3) };
    const r = await bgremove.pipeline(ctx as never, [f], { output: 'png' } as never);
    expect(calls).toEqual(['canvas:size', 'canvas:resample', 'bgmask:', 'canvas:fromRgba']);
    expect(r.files[0]).toMatchObject({ name: 'cat-cutout.png', type: 'image/png' });
    expect(r.kind).toBe('ok');
    const j = await bgremove.pipeline(ctx as never, [f], { output: 'jpeg-white' } as never);
    expect(j.files[0]).toMatchObject({ name: 'cat-cutout.jpg', type: 'image/jpeg' });
    expect(() => bgremove.optionsSchema.parse({ output: 'webp' })).toThrow();
    expect(bgremove.engines).toEqual(['canvas', 'bgmask']);
  });
  it('warns when under 5% or over 90% is kept (Sebin, item 2; was under 1% or over 97%)', () => {
    expect(unclear(0.005)).toBe(true); expect(unclear(0.99)).toBe(true); expect(unclear(0.4)).toBe(false);
    expect(unclear(0.049)).toBe(true); expect(unclear(0.05)).toBe(false); expect(unclear(0.9)).toBe(false); expect(unclear(0.901)).toBe(true);
  });
  it('applies the brush and softness to the saved file and says when the photo may be too busy', async () => {
    let saved: Uint8Array | null = null;
    const ctx = {
      async run(id: string, input: Record<string, unknown>) {
        if (id === 'canvas' && input.op === 'size') return { width: 10, height: 10 };
        if (id === 'canvas' && input.op === 'resample') return { bytes: new Uint8Array(400).fill(255), width: 10, height: 10 };
        if (id === 'bgmask') { const a = new Uint8Array(100); a.fill(255, 0, 50); return { rgba: new Uint8Array(400), alpha: a, kept: 0.5 }; }
        saved = input.rgba as Uint8Array; return { bytes: new Uint8Array([1]) };
      },
    };
    const f = { name: 'mug.jpg', type: 'image/jpeg', size: 3, bytes: new ArrayBuffer(3) };
    const r = await bgremove.pipeline(ctx as never, [f], bgremove.optionsSchema.parse({ strokes: [{ x: 5, y: 8, r: 1.2, keep: true }, { x: 5, y: 2, r: 1.2, keep: false }] }));
    const a = (p: number) => saved![p * 4 + 3];
    expect(a(8 * 10 + 5)).toBe(255);   // kept by the brush in the erased half
    expect(a(2 * 10 + 5)).toBe(0);     // erased in the kept half
    expect(a(0)).toBe(255); expect(a(99)).toBe(0);
    expect(r.kind).toBe('ok');
    const all = await bgremove.pipeline(ctx as never, [f], bgremove.optionsSchema.parse({ strokes: [{ x: 5, y: 5, r: 20, keep: true }] }));
    expect(all.kind).toBe('warn');
    expect(all.message.startsWith(BUSY)).toBe(true);
    expect(BUSY).toBe('This photo may be too busy.');
    expect(() => bgremove.optionsSchema.parse({ soft: 11 })).toThrow();
    expect(() => bgremove.optionsSchema.parse({ soft: 1.5 })).toThrow();
    expect(() => bgremove.optionsSchema.parse({ strokes: [{ x: NaN, y: 0, r: 1, keep: true }] })).toThrow();
    expect(() => bgremove.optionsSchema.parse({ strokes: Array.from({ length: MAX_STROKES + 1 }, () => ({ x: 0, y: 0, r: 1, keep: true })) })).toThrow();
  });
});

describe('touch-ups', () => {
  it('paints round dabs, later ones winning, clipped to the image', () => {
    const a = paint(new Uint8Array(25), 5, 5, [{ x: 2.5, y: 2.5, r: 1.1, keep: true }, { x: 2.5, y: 2.5, r: 0.6, keep: false }, { x: -10, y: -10, r: 3, keep: true }]);
    expect([...a]).toEqual([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255, 0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
  });
  it('softness: 1 leaves the mask, 0 makes it crisp, more blurs it and keeps flat areas flat', () => {
    const m = new Uint8Array(20 * 20); for (let y = 0; y < 20; y++) m.fill(255, y * 20, y * 20 + 10);
    m[0] = 100; m[1] = 200;
    expect(soften(m, 20, 20, 1)).toEqual(m);
    const c = soften(m, 20, 20, 0);
    expect([c[0], c[1], c[2], c[15]]).toEqual([72, 255, 255, 0]);
    const b = soften(m, 20, 20, 4);
    expect(b[5 * 20 + 9]).toBeGreaterThan(127); expect(b[5 * 20 + 9]).toBeLessThan(255);
    expect(b[5 * 20 + 10]).toBeGreaterThan(0); expect(b[5 * 20 + 10]).toBeLessThan(128);
    expect(b[10 * 20 + 2]).toBe(255); expect(b[10 * 20 + 18]).toBe(0);
    expect(keptShare(soften(m, 20, 20, 10))).toBeCloseTo(0.5, 1);
  });
  it('applies the brush before the softness, so painted edges are softened too', () => {
    const z = new Uint8Array(100);
    const f = finalMask(z, 10, 10, [{ x: 5, y: 5, r: 2, keep: true }], 3);
    expect(f[5 * 10 + 5]).toBeGreaterThan(0); expect(f[5 * 10 + 5]).toBeLessThan(255);
    expect(keptShare(new Uint8Array([0, 128, 127, 255]))).toBe(0.5);
  });
});
