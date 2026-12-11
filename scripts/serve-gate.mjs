#!/usr/bin/env node
// Serves the Phase 4 gate page for tests/gate/models.spec.ts. Never the site: it maps only these folders.
//   /gate/                     .cache/gate (built by scripts/build-gate-harness.mjs)
//   /gate-models/<model>/...   models/phase4 (fetched at the revisions pinned in models.lock.json)
//   /gate-samples/...          tests/fixtures/phase4
//   /gate-images/...           tests/fixtures/images (Sebin's real photo, person.jpg)
//   /vendor/onnxruntime-web/   public/vendor first (the CPU build the site would ship), then .cache/gate-vendor (WebGPU build)
// cpu.html gets the site's script policy. webgpu.html adds 'unsafe-eval', because onnxruntime-web's WebGPU build
// builds functions with new Function; that is why the WebGPU build is gate-only (see docs/DECISIONS.md).
//   node scripts/serve-gate.mjs [port]   (default 4174)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

export const MOUNTS = [
  ['/gate/', ['.cache/gate']],
  ['/gate-models/', ['models/phase4']],
  ['/gate-samples/', ['tests/fixtures/phase4']],
  ['/gate-images/', ['tests/fixtures/images']],
  ['/vendor/onnxruntime-web/', ['public/vendor/onnxruntime-web', '.cache/gate-vendor/onnxruntime-web']],
];

const BASE_CSP = "default-src 'self'; object-src 'none'; base-uri 'none'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:";
/** @param {string} pathname */
export function cspFor(pathname) {
  const script = pathname.endsWith('/webgpu.html') ? "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'" : "script-src 'self' 'wasm-unsafe-eval'";
  return `${BASE_CSP}; ${script}`;
}

/** Maps a URL path to a file under one of the mounts; null if none. Refuses anything outside the mounted folders. */
export function resolveGateFile(pathname, base = root) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  if (p.includes('\0')) return null;
  for (const [prefix, dirs] of MOUNTS) {
    if (!p.startsWith(prefix)) continue;
    const rest = p.slice(prefix.length);
    for (const d of dirs) {
      const dir = path.join(base, d);
      const file = path.resolve(dir, rest);
      if (!file.startsWith(dir + path.sep)) return null;
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    }
  }
  return null;
}

export function createGateServer(base = root) {
  return http.createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://x');
    const file = req.method === 'GET' || req.method === 'HEAD' ? resolveGateFile(pathname, base) : null;
    if (!file) { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found'); return; }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'content-length': fs.statSync(file).size,
      'content-security-policy': cspFor(pathname),
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 4174);
  createGateServer().listen(port, '127.0.0.1', () => console.log(`gate server on http://127.0.0.1:${port}`));
}
