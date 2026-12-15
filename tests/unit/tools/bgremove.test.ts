// Background remover (group 11 part 3): our wrapper (engines/bgmask) on u2netp, run in Node through onnxruntime-web's
// own Node build, on the three synthetic scenes whose true masks are exact (tests/fixtures/phase4/make.py).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { bgmask, configureBgmask, FACTORY_PATH, GLUE_PATH, MODEL, RUNTIME, SIDE } from '@/engines/bgmask';
import { cutOut, iou, resizeRgb, toAlpha, toTensor, MEAN, STD } from '@/engines/bgmask/prep';
import { IntegrityError } from '@/engines/types';
import lock from '@/models.lock.json';
import ort from '@/lib/ort-assets.json';
import { bgremove, unclear } from '@/tools/bgremove/tool';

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
    const r = await bgremove.pipeline(ctx as never, [f], { output: 'png' });
    expect(calls).toEqual(['canvas:size', 'canvas:resample', 'bgmask:', 'canvas:fromRgba']);
    expect(r.files[0]).toMatchObject({ name: 'cat-cutout.png', type: 'image/png' });
    expect(r.kind).toBe('ok');
    const j = await bgremove.pipeline(ctx as never, [f], { output: 'jpeg-white' });
    expect(j.files[0]).toMatchObject({ name: 'cat-cutout.jpg', type: 'image/jpeg' });
    expect(() => bgremove.optionsSchema.parse({ output: 'webp' })).toThrow();
    expect(bgremove.engines).toEqual(['canvas', 'bgmask']);
  });
  it('warns when almost nothing or almost everything is kept', () => {
    expect(unclear(0.005)).toBe(true); expect(unclear(0.99)).toBe(true); expect(unclear(0.4)).toBe(false);
  });
});
