// jSquash adapter (group 10 part 3; Apache-2.0): MozJPEG, WebP, AVIF encoders and OxiPNG, the only file that loads them.
// Runs in the worker. Each codec is loaded the first time its format is used: the glue from /vendor (hash-locked in
// vendor.lock.json) and the .wasm through core/model-store, which checks its sha256 before every use. Single-threaded.
import { fetchModel } from '@/core/model-store';
import assets from '@/lib/jsquash-assets.json';
import { checkAbort, EngineError, type Engine } from '../types';

export type Codec = keyof typeof assets;
export type JsquashInput =
  /** rgba: width × height × 4 bytes. gray: write a one-channel JPEG (the pixels must be grey). */
  | { op: 'encode'; format: 'jpeg' | 'webp' | 'avif'; rgba: Uint8Array; width: number; height: number; quality: number; gray?: boolean }
  | { op: 'png'; png: Uint8Array; level?: number };
export type JsquashOutput = { bytes: Uint8Array };

/** Largest image encoded (about 160 MB of pixels), as the canvas engine. */
export const MAX_AREA = 40_000_000;

type Emscripten = { encode(d: Uint8Array | Uint8ClampedArray, w: number, h: number, o: Record<string, unknown>): Uint8Array | null };
type Factory = (o: Record<string, unknown>) => Promise<Emscripten>;
type Oxi = { default(m: WebAssembly.Module): Promise<unknown>; optimise(d: Uint8Array, level: number, interlace: boolean, alpha: boolean): Uint8Array };

// Literal paths only (security check 2); a test checks they match lib/jsquash-assets.json.
const GLUE = {
  mozjpeg: () => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/@jsquash/jpeg/1.6.0/mozjpeg_enc.js'),
  webp: () => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/@jsquash/webp/1.5.0/webp_enc.js'),
  'webp-simd': () => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/@jsquash/webp/1.5.0/webp_enc_simd.js'),
  avif: () => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/@jsquash/avif/2.1.1/avif_enc.js'),
  oxipng: () => import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '/vendor/@jsquash/oxipng/2.3.0/squoosh_oxipng.js'),
} satisfies Record<Codec, () => Promise<unknown>>;
export const GLUE_PATHS: Record<Codec, string> = {
  mozjpeg: '/vendor/@jsquash/jpeg/1.6.0/mozjpeg_enc.js', webp: '/vendor/@jsquash/webp/1.5.0/webp_enc.js',
  'webp-simd': '/vendor/@jsquash/webp/1.5.0/webp_enc_simd.js', avif: '/vendor/@jsquash/avif/2.1.1/avif_enc.js', oxipng: '/vendor/@jsquash/oxipng/2.3.0/squoosh_oxipng.js',
};

// The smallest module using a SIMD instruction (as wasm-feature-detect checks): SIMD WebP where the engine has it.
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
const hasSimd = () => { try { return WebAssembly.validate(SIMD); } catch { return false; } };

const loaded = new Map<Codec, Promise<unknown>>();
async function wasmOf(c: Codec) { return WebAssembly.compile((await fetchModel(assets[c].wasm)) as BufferSource); }
function emscripten(c: 'mozjpeg' | 'webp' | 'webp-simd' | 'avif'): Promise<Emscripten> {
  const p = (loaded.get(c) ?? (async () => {
    const [glue, mod] = await Promise.all([GLUE[c](), wasmOf(c)]);
    const factory = (glue as { default: Factory }).default;
    return factory({
      noInitialRun: true,
      instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => { const i = new WebAssembly.Instance(mod, imports); done(i); return i.exports; },
    });
  })()) as Promise<Emscripten>;
  loaded.set(c, p.catch(e => { loaded.delete(c); throw e; }));
  return p;
}
function oxipng(): Promise<Oxi> {
  const p = (loaded.get('oxipng') ?? (async () => {
    const [glue, mod] = await Promise.all([GLUE.oxipng(), wasmOf('oxipng')]);
    const o = glue as Oxi; await o.default(mod); return o;
  })()) as Promise<Oxi>;
  loaded.set('oxipng', p.catch(e => { loaded.delete('oxipng'); throw e; }));
  return p;
}

/** The options each encoder gets (the codecs' own defaults, except quality and grey). */
export function optionsFor(format: 'jpeg' | 'webp' | 'avif', quality: number, gray = false): Record<string, unknown> {
  if (format === 'jpeg') return {
    quality, baseline: false, arithmetic: false, progressive: true, optimize_coding: true, smoothing: 0,
    color_space: gray ? 1 : 3, quant_table: 3, trellis_multipass: false, trellis_opt_zero: false, trellis_opt_table: false, trellis_loops: 1,
    auto_subsample: true, chroma_subsample: 2, separate_chroma_quality: false, chroma_quality: quality,
  };
  if (format === 'webp') return {
    quality, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1,
    partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1,
    alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0,
    near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0,
  };
  return { quality, qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, speed: 6, subsample: 1, chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless: false };
}

export const jsquash: Engine<JsquashInput, JsquashOutput> = {
  id: 'jsquash',
  license: 'Apache-2.0',
  runtime: 'wasm',
  async load() {},
  async run(input, _opts, signal) {
    checkAbort(signal);
    if (input.op === 'png') {
      if (!(input.png instanceof Uint8Array) || input.png.length < 8) throw new EngineError('Could not read that image.');
      const level = input.level ?? 2;
      if (!(Number.isInteger(level) && level >= 1 && level <= 6)) throw new EngineError('That level is not valid.');
      const o = await oxipng();
      checkAbort(signal);
      try { return { bytes: o.optimise(input.png, level, false, false) }; } catch { throw new EngineError('Could not save the image.'); }
    }
    if (input.op !== 'encode') throw new EngineError('Unknown operation.');
    const { rgba, width: w, height: h, quality: q, format } = input;
    if (!['jpeg', 'webp', 'avif'].includes(format)) throw new EngineError('That format is not available.');
    if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 1 && h >= 1 && w <= 16384 && h <= 16384 && w * h <= MAX_AREA)) throw new EngineError('That image is too large for this tab.');
    if (!(rgba instanceof Uint8Array) || rgba.length !== w * h * 4) throw new EngineError('Could not read that image.');
    if (!(Number.isFinite(q) && q >= 1 && q <= 100)) throw new EngineError('That quality is not valid.');
    const m = await emscripten(format === 'jpeg' ? 'mozjpeg' : format === 'avif' ? 'avif' : hasSimd() ? 'webp-simd' : 'webp');
    checkAbort(signal);
    let out: Uint8Array | null;
    try { out = m.encode(rgba, w, h, optionsFor(format, Math.round(q), !!input.gray && format === 'jpeg')); } catch { out = null; }
    if (!out?.length) throw new EngineError('Could not save the image.');
    return { bytes: new Uint8Array(out) };
  },
};
