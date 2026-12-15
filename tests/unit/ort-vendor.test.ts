// onnxruntime-web 1.31.1 (Sebin, 2026-12-11: WASM self-hosted, sha256 in vendor.lock.json). Group 11: the .wasm moved
// under /models so the model store checks its sha256 before every use (engines/bgmask).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const lock = JSON.parse(fs.readFileSync('vendor.lock.json', 'utf8')) as { files: Record<string, string>; gateOnly: Record<string, string> };
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const ORT = '/vendor/onnxruntime-web/1.31.1/';

describe('onnxruntime-web vendoring', () => {
  it('both packages are dev dependencies at the M0 pins, with one onnxruntime-web', () => {
    expect(pkg.devDependencies['@huggingface/transformers']).toBe('4.3.2');
    expect(pkg.devDependencies['onnxruntime-web']).toBe('1.31.1');
    expect(pkg.dependencies?.['@huggingface/transformers']).toBeUndefined();
    expect(pkg.dependencies?.['onnxruntime-web']).toBeUndefined();
    expect(pkg.overrides['onnxruntime-web']).toBe('$onnxruntime-web');
    expect(fs.existsSync('node_modules/@huggingface/transformers/node_modules/onnxruntime-web')).toBe(false);
    expect(JSON.parse(fs.readFileSync('node_modules/onnxruntime-web/package.json', 'utf8')).version).toBe('1.31.1');
  });
  it('serves the CPU build only, hashed, with no eval or new Function', () => {
    const WASM = '/models/v1/onnxruntime/onnxruntime-web-1.31.1/ort-wasm-simd-threaded.wasm';
    const served = Object.keys(lock.files).filter(k => k.startsWith(ORT) || k.includes('/onnxruntime')).sort();
    expect(served).toEqual([WASM, ORT + 'ort-wasm-simd-threaded.mjs', ORT + 'ort.wasm.min.mjs']);
    expect(fs.existsSync('public' + ORT + 'ort-wasm-simd-threaded.wasm')).toBe(false);
    for (const k of served) {
      expect(sha('public' + k), k).toBe(lock.files[k]);
      if (k.endsWith('.mjs')) {
        const t = fs.readFileSync('public' + k, 'utf8');
        expect(t, k).not.toMatch(/new Function|\beval\(/);
        expect(t, k).not.toContain('sourceMappingURL');
      }
    }
  });
  it('keeps the WebGPU build (Emscripten glue with new Function) out of public/, hashed as gate-only', () => {
    expect(Object.keys(lock.gateOnly).sort()).toEqual([ORT + 'ort-wasm-simd-threaded.asyncify.mjs', ORT + 'ort-wasm-simd-threaded.asyncify.wasm', ORT + 'ort.webgpu.min.mjs']);
    for (const k of Object.keys(lock.gateOnly)) {
      expect(fs.existsSync('public' + k), k).toBe(false);
      expect(sha('.cache/gate-vendor' + k.slice('/vendor'.length)), k).toBe(lock.gateOnly[k]);
    }
    expect(fs.readFileSync('.cache/gate-vendor/onnxruntime-web/1.31.1/ort-wasm-simd-threaded.asyncify.mjs', 'utf8')).toContain('new Function');
  });
  it('the runtime is not precached', () => {
    expect(fs.readFileSync('scripts/build-sw.mjs', 'utf8')).toContain("'vendor/onnxruntime-web/**'");
  });
});
