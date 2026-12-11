// Gate-only page script: runs ISNet (background remover) or Whisper base (speech to text) on a sample in the browser,
// on CPU (onnxruntime-web's wasm build) or WebGPU, and reports time and output. Bundled twice by
// scripts/build-gate-harness.mjs (cpu.js and webgpu.js) and served only by scripts/serve-gate.mjs. Never part of the site.
// Models load from /gate-models/ (models/phase4, pinned in models.lock.json); nothing is fetched from anywhere else.
import { env, pipeline, RawImage } from '@huggingface/transformers';
import { iou } from './score';

declare const __DEVICE__: 'wasm' | 'webgpu';
type Task = 'bgremove' | 'stt';
export type HarnessResult = { device: string; loadSeconds: number; runSeconds: number; output: { iou?: number; text?: string } };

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

async function run(task: Task): Promise<HarnessResult> {
  const dtype = __DEVICE__ === 'wasm' ? 'q8' : 'fp32';
  let t0 = performance.now();
  if (task === 'bgremove') {
    const cut = await pipeline('background-removal', 'isnet', { device: __DEVICE__, dtype });
    const loadSeconds = secs(t0);
    const img = await RawImage.fromURL('/gate-samples/product.jpg');
    t0 = performance.now();
    const out = await cut(img) as unknown as RawImage | RawImage[];
    const runSeconds = secs(t0);
    const res = Array.isArray(out) ? out[0]! : out;
    const alpha = res.channels === 4 ? res.data.filter((_, i) => i % 4 === 3) : res.data;
    const truth = (await RawImage.fromURL('/gate-samples/product.mask.png')).grayscale();
    return { device: __DEVICE__, loadSeconds, runSeconds, output: { iou: iou(alpha as Uint8Array, truth.data as Uint8Array) } };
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
