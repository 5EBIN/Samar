// Shared harness for the group 10 quality runs (parts 3 and 4): a local static server for test files, jSquash's ES modules
// and our own SSIM (lib/ssim.ts, transpiled), and a Chromium page to run them in. Test-only; nothing here ships.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { chromium } from '@playwright/test';

export const root = path.resolve(import.meta.dirname, '../..');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.json': 'application/json' };

/** Serves /jsquash/* (node_modules/@jsquash), /wfd/* (wasm-feature-detect), /files/* (the quality corpus), /ssim.js and /. */
export function serve(extra = {}) {
  const ssim = stripTypeScriptTypes(fs.readFileSync(path.join(root, 'lib/ssim.ts'), 'utf8'));
  const map = { '/jsquash/': 'node_modules/@jsquash/', '/wfd/': 'node_modules/wasm-feature-detect/dist/esm/', '/files/': '.cache/quality/', ...extra };
  const page = `<!doctype html><meta charset=utf-8><script type=importmap>{"imports":{"wasm-feature-detect":"/wfd/index.js"}}</script><body>`;
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    if (u === '/ssim.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(ssim); }
    const pre = Object.keys(map).find(p => u.startsWith(p));
    if (!pre) { res.writeHead(404); return res.end(); }
    const base = path.join(root, map[pre]), file = path.resolve(base, u.slice(pre.length));
    if (!file.startsWith(base) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

export async function browser() {
  return chromium.launch({ args: ['--js-flags=--max-old-space-size=4096'] });
}
