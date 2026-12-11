#!/usr/bin/env node
// Builds the Phase 4 gate page (tests/gate/phase4) into .cache/gate/: cpu.js runs on onnxruntime-web's wasm build,
// webgpu.js on its WebGPU build. Both ORT builds stay outside the bundle and load from /vendor/onnxruntime-web/<v>/,
// and transformers' separate "onnxruntime-common" import points at the same ORT module, so tensors are one class.
// Gate only: nothing here is copied into public/ or out/.
import fs from 'node:fs';
import path from 'node:path';
import { rolldown } from 'rolldown';

const root = path.resolve(import.meta.dirname, '..');
const ORT = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/onnxruntime-web/package.json'), 'utf8')).version;
export const OUT = path.join(root, '.cache/gate');
export const ORT_URL = { wasm: `/vendor/onnxruntime-web/${ORT}/ort.wasm.min.mjs`, webgpu: `/vendor/onnxruntime-web/${ORT}/ort.webgpu.min.mjs` };

/** @param {'wasm'|'webgpu'} device */
export async function buildOne(device) {
  const bundle = await rolldown({
    input: path.join(root, 'tests/gate/phase4/harness.ts'),
    platform: 'browser',
    transform: { define: { __DEVICE__: JSON.stringify(device) } },
    plugins: [{
      name: 'ort-external',
      resolveId(id) {
        if (id === 'onnxruntime-web/webgpu' || id === 'onnxruntime-web' || id === 'onnxruntime-common') return { id: ORT_URL[device], external: 'absolute' };
        return null;
      },
    }],
  });
  const file = device === 'wasm' ? 'cpu.js' : 'webgpu.js';
  await bundle.write({ file: path.join(OUT, file), format: 'esm', minify: false });
  await bundle.close();
  return path.join(OUT, file);
}

export const HTML = (file) => `<!doctype html><meta charset="utf-8"><title>Localkit gate</title><script type="module" src="/gate/${file}"></script>`;

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const d of /** @type {const} */ (['wasm', 'webgpu'])) {
    const f = await buildOne(d);
    fs.writeFileSync(path.join(OUT, d === 'wasm' ? 'cpu.html' : 'webgpu.html'), HTML(path.basename(f)));
    console.log(`gate harness: ${path.relative(root, f)} (${(fs.statSync(f).size / 1e6).toFixed(1)} MB)`);
  }
}
