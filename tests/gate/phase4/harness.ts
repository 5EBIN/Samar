// Gate-only page script: runs ISNet (background remover) or Whisper base (speech to text) on a sample in the browser,
// on CPU (onnxruntime-web's wasm build) or WebGPU, and reports time and output. Bundled twice by
// scripts/build-gate-harness.mjs (cpu.js and webgpu.js) and served only by scripts/serve-gate.mjs. Never part of the site.
// Models load from /gate-models/ (models/phase4, pinned in models.lock.json); nothing is fetched from anywhere else.
import { env, pipeline, RawImage } from '@huggingface/transformers';
import { iou } from './score';

declare const __DEVICE__: 'wasm' | 'webgpu';
type Task = 'bgremove' | 'stt';
export type HarnessResult = { device: string; loadSeconds: number; runSeconds: number; output: { iou?: number; coverage?: number; text?: string } };
/** Background-remover samples: the synthetic ones (exact masks, made by tests/fixtures/phase4/make.py) and Sebin's real photo. */
export const BG_SAMPLES = { 'bg-plain': '/gate-samples/bg-plain.png', 'bg-gradient': '/gate-samples/bg-gradient.png', 'bg-busy': '/gate-samples/bg-busy.png', person: '/gate-images/person.jpg' } as const;
export type BgSample = keyof typeof BG_SAMPLES;
const maskUrl = (img: string) => img.replace(/\.(png|jpg)$/, '.mask.png');

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/gate-models/';
env.useBrowserCache = false;
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: string; numThreads?: number; proxy?: boolean } };
onnx.wasm = { ...onnx.wasm, wasmPaths: '/vendor/onnxruntime-web/1.31.1/', numThreads: 1, proxy: false }; // the site is not cross-origin isolated

const secs = (t0: number) => Math.round(performance.now() - t0) / 1000;

async function decodeWav16k(url: string): Promise<Float32Array> {
  const buf = await (await fetch(url)).arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const audio = await ctx.decodeAudioData(buf);
  if (audio.sampleRate === 16000 && audio.numberOfChannels === 1) return audio.getChannelData(0);
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
  const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

async function run(task: Task, sample: BgSample = 'bg-plain', hasMask = true): Promise<HarnessResult> {
  const dtype = __DEVICE__ === 'wasm' ? 'q8' : 'fp32';
  let t0 = performance.now();
  if (task === 'bgremove') {
    const cut = await pipeline('background-removal', 'isnet', { device: __DEVICE__, dtype });
    const loadSeconds = secs(t0);
    const img = await RawImage.fromURL(BG_SAMPLES[sample]);
    t0 = performance.now();
    const out = await cut(img) as unknown as RawImage | RawImage[];
    const runSeconds = secs(t0);
    const res = Array.isArray(out) ? out[0]! : out;
    const alpha = (res.channels === 4 ? res.data.filter((_, i) => i % 4 === 3) : res.data) as Uint8Array;
    const coverage = Math.round(alpha.reduce((n, a) => n + (a > 127 ? 1 : 0), 0) / alpha.length * 1000) / 1000;
    // A real photo may have no true mask (the spec checks the file): then only speed, memory and the share of pixels kept are reported.
    if (!hasMask) return { device: __DEVICE__, loadSeconds, runSeconds, output: { coverage } };
    const truth = (await RawImage.fromURL(maskUrl(BG_SAMPLES[sample]))).grayscale();
    return { device: __DEVICE__, loadSeconds, runSeconds, output: { iou: iou(alpha, truth.data as Uint8Array), coverage } };
  }
  const asr = await pipeline('automatic-speech-recognition', 'whisper-base', { device: __DEVICE__, dtype });
  const loadSeconds = secs(t0);
  const audio = await decodeWav16k('/gate-samples/speech-en.wav');
  t0 = performance.now();
  const out = await asr(audio, { language: 'english', task: 'transcribe', chunk_length_s: 30 }) as { text: string } | { text: string }[];
  const runSeconds = secs(t0);
  return { device: __DEVICE__, loadSeconds, runSeconds, output: { text: (Array.isArray(out) ? out[0]!.text : out.text).trim() } };
}

(window as unknown as { __run: typeof run; __ready: boolean }).__run = run;
(window as unknown as { __ready: boolean }).__ready = true;
