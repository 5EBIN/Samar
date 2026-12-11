import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { iou, wer } from '../gate/phase4/score';
import { cspFor, resolveGateFile, createGateServer } from '../../scripts/serve-gate.mjs';
import { buildOne, ORT_URL } from '../../scripts/build-gate-harness.mjs';

describe('gate scoring', () => {
  it('word error rate ignores case and punctuation and counts edits', () => {
    expect(wer('The quick brown fox.', 'the quick brown fox')).toBe(0);
    expect(wer('the quick brown fox', 'the quick fox')).toBe(0.25);
    expect(wer('a b c d', 'a x c d e')).toBe(0.5);
    expect(wer('', '')).toBe(0);
    expect(wer('', 'noise')).toBe(1);
  });
  it('mask IoU over the union of foreground pixels', () => {
    expect(iou([255, 255, 0, 0], [255, 255, 0, 0])).toBe(1);
    expect(iou([255, 255, 255, 0], [255, 0, 0, 0])).toBe(0.333);
    expect(iou([0, 0], [0, 0])).toBe(1);
    expect(() => iou([1], [1, 2])).toThrow(/sizes differ/);
  });
});

describe('gate server', () => {
  it('maps only its mounts and refuses paths outside them', () => {
    expect(resolveGateFile('/gate-samples/bg-busy.png')).toMatch(/tests[\\/]fixtures[\\/]phase4[\\/]bg-busy\.png$/);
    expect(resolveGateFile('/gate-images/README.md')).toMatch(/tests[\\/]fixtures[\\/]images[\\/]README\.md$/);
    expect(resolveGateFile('/gate-samples/../../../package.json')).toBeNull();
    expect(resolveGateFile('/gate-samples/%2e%2e/%2e%2e/%2e%2e/package.json')).toBeNull();
    expect(resolveGateFile('/package.json')).toBeNull();
    expect(resolveGateFile('/_next/static/x.js')).toBeNull();
  });
  it('gives the CPU page the site\'s script policy and only the WebGPU page unsafe-eval', () => {
    expect(cspFor('/gate/cpu.html')).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(cspFor('/gate/cpu.html')).not.toMatch(/'unsafe-eval'/);
    expect(cspFor('/gate/webgpu.html')).toMatch(/'unsafe-eval'/);
    expect(cspFor('/gate/webgpu.html')).toContain("connect-src 'self'");
  });
  it('serves a mounted file with its headers and 404s the rest', async () => {
    const server = createGateServer();
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const get = (p: string) => new Promise<{ status: number; type: string }>((res, rej) =>
      http.get({ host: '127.0.0.1', port, path: p }, r => { r.resume(); res({ status: r.statusCode!, type: String(r.headers['content-type']) }); }).on('error', rej));
    try {
      expect(await get('/gate-samples/bg-plain.png')).toEqual({ status: 200, type: 'image/png' });
      expect((await get('/gate-images/missing.jpg')).status).toBe(404);
      expect((await get('/index.html')).status).toBe(404);
    } finally { server.close(); }
  });
});

describe('gate harness bundle', () => {
  it('builds with onnxruntime-web outside the bundle and no eval in the CPU page', async () => {
    const file = await buildOne('wasm');
    const js = fs.readFileSync(file, 'utf8');
    const imports = [...js.matchAll(/^import .* from "([^"]+)";$/gm)].map(m => m[1]);
    expect(new Set(imports)).toEqual(new Set([ORT_URL.wasm]));
    expect(js).not.toMatch(/new Function\s*\(|(?<![\w.$])eval\s*\(/);
    expect(js).toContain('device: "wasm"');
    expect(js).toContain('allowRemoteModels = false');
    expect(path.relative(process.cwd(), file)).toMatch(/^\.cache[\\/]gate[\\/]/);
  }, 60_000);
});
