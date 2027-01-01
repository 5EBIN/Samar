#!/usr/bin/env node
// Serves the static export with the same headers and clean URLs that vercel.json gives production,
// so the header, Trusted Types and zero-network tests run against what visitors will get.
//   node scripts/serve-with-headers.mjs [outDir] [port] [--test-pages dir]   (default out, 4173; PORT env also works)
// --test-pages serves a folder of test-only pages and scripts at /tests/ with the same headers. Only the Playwright
// config passes it; the folder is not part of the build, and Vercel never serves it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/vnd.iccprofile',
  '.md': 'text/plain; charset=utf-8', '.safetensors': 'application/octet-stream' };

// Vercel compresses text responses (gzip or Brotli) for any client that accepts it, so this server gzips the same
// kinds of file; the throttled-network vitals test would otherwise measure raw bytes no visitor downloads (12-14).
const COMPRESS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.txt', '.xml', '.svg', '.md']);
/** @type {Map<string, Buffer>} */
const gzCache = new Map();
function gzipped(file) {
  const st = fs.statSync(file), key = `${file}:${st.mtimeMs}:${st.size}`;
  let b = gzCache.get(key);
  if (!b) { b = zlib.gzipSync(fs.readFileSync(file), { level: 6 }); gzCache.set(key, b); }
  return b;
}

/** vercel.json "source" patterns used here: literal text plus (regex) groups. */
export function sourceToRegExp(source) {
  let re = '';
  for (let i = 0; i < source.length;) {
    if (source[i] === '(') {
      let depth = 0, j = i;
      for (; j < source.length; j++) { if (source[j] === '(') depth++; else if (source[j] === ')' && --depth === 0) break; }
      re += source.slice(i, j + 1); i = j + 1;
    } else { re += source[i].replace(/[.*+?^${}|[\]\\/]/g, '\\$&'); i++; }
  }
  return new RegExp(`^${re}$`);
}

/** @returns {Record<string, string>} */
export function headersFor(config, pathname) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const rule of config.headers ?? []) if (sourceToRegExp(rule.source).test(pathname)) for (const h of rule.headers) out[h.key] = h.value;
  return out;
}

/** Maps a URL path to a file in the export, following cleanUrls; null if none. Refuses anything outside the folder. */
export function resolveFile(dir, pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  if (p.includes('\0') || p.split('/').includes('..')) return null;
  const tries = p.endsWith('/') ? [p + 'index.html'] : [p, p + '.html', p + '/index.html'];
  for (const t of tries) {
    const f = path.join(dir, t);
    if (!f.startsWith(dir + path.sep) && f !== dir) continue;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
}

/** The vercel.json redirect for a path (exact sources only, as the file uses), or null. */
export function redirectFor(config, pathname) {
  const r = (config.redirects ?? []).find(x => sourceToRegExp(x.source).test(pathname));
  return r ? { status: r.permanent === false ? 307 : 308, location: r.destination } : null;
}

/** @param {string} dir @param {any} config @param {string | null} [testPages] */
export function createServer(dir, config, testPages = null) {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    // With --test-pages this server also stands in for Vercel Web Analytics on our origin: the script path serves a
    // test-only stub (tests/fixtures/pages/vercel-insights-stub.js) and the intake answers 204. Without it, as on
    // Vercel with Analytics off, the script path is a 404.
    if (testPages && url.pathname.startsWith('/_vercel/insights/')) {
      if (req.method === 'POST' && /^\/_vercel\/insights\/(?:view|event|session)$/.test(url.pathname)) { req.resume(); req.on('end', () => { res.writeHead(204); res.end(); }); return; }
      if (url.pathname === '/_vercel/insights/script.js') {
        const stub = resolveFile(testPages, '/vercel-insights-stub.js');
        if (stub) { for (const [k, v] of Object.entries(headersFor(config, url.pathname))) res.setHeader(k, v); res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return fs.createReadStream(stub).pipe(res); }
      }
    }
    const testFile = testPages && url.pathname.startsWith('/tests/') ? resolveFile(testPages, url.pathname.slice('/tests'.length)) : null;
    const redirect = redirectFor(config, url.pathname); // vercel.json "redirects", e.g. /index -> / (2027-01-01)
    if (redirect) { res.writeHead(redirect.status, { Location: redirect.location }); return res.end(); }
    if (url.pathname.endsWith('.html') && url.pathname !== '/404.html') { // cleanUrls: /x.html -> /x
      res.writeHead(308, { Location: url.pathname.replace(/(?:index)?\.html$/, '') || '/' }); return res.end();
    }
    for (const [k, v] of Object.entries(headersFor(config, url.pathname))) res.setHeader(k, v);
    const f = testFile ?? resolveFile(dir, url.pathname);
    const file = f ?? path.join(dir, '404.html');
    res.statusCode = f ? 200 : 404;
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    // Byte ranges, as Vercel serves them: the model store downloads large files in parallel parts.
    const size = fs.statSync(file).size;
    res.setHeader('Accept-Ranges', 'bytes');
    const m = f ? /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '') : null;
    if (m) {
      const a = Number(m[1]), b = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (a > b || a >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start: a, end: b }).pipe(res);
    }
    if (COMPRESS.has(path.extname(file)) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
      const gz = gzipped(file);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', gz.length);
      return res.end(req.method === 'HEAD' ? undefined : gz);
    }
    res.setHeader('Content-Length', size);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const t = args.indexOf('--test-pages');
  const testPages = t >= 0 ? path.resolve(args.splice(t, 2)[1]) : null;
  const dir = path.resolve(args[0] || 'out');
  const port = Number(args[1] || process.env.PORT || 4173);
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  createServer(dir, config, testPages).listen(port, '127.0.0.1', () => console.log(`serving ${dir} with vercel.json headers on http://127.0.0.1:${port}${testPages ? ` (test pages from ${testPages} at /tests/)` : ''}`));
}
