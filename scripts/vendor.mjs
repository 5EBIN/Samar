#!/usr/bin/env node
// Copies the browser builds of the legacy engines from node_modules into public/vendor/<pkg>/<version>/,
// writes legacy/assets.json, and checks every file against vendor.lock.json (sha256).
//   node scripts/vendor.mjs            copy + verify (fails if a hash differs from the lock)
//   node scripts/vendor.mjs --update   copy + rewrite vendor.lock.json (only after a reviewed upgrade)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const nm = p => path.join(root, 'node_modules', p);
const ver = pkg => JSON.parse(fs.readFileSync(nm(`${pkg}/package.json`), 'utf8')).version;
const update = process.argv.includes('--update');

// key = legacy lib id (LIBS in the demo); files = [source in package, name in /vendor]
const pdfjsV = ver('pdfjs-dist');
const dirFiles = (pkg, dir, keep = () => true) => fs.readdirSync(nm(`${pkg}/${dir}`)).filter(keep).map(f => [`${dir}/${f}`, `${dir}/${f}`]);
export const ENGINES = {
  pdflib: { pkg: 'pdf-lib', files: [['dist/pdf-lib.min.js', 'pdf-lib.min.js'], ['LICENSE.md', 'LICENSE.md']] },
  pdfjs: { pkg: 'pdfjs-dist', entry: 'pdfjs-shim.js', files: [
    ['build/pdf.min.mjs', 'pdf.min.mjs'], ['build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'], ['LICENSE', 'LICENSE'],
    // wasm decoders (JPX, JBIG2, colour); the QuickJS scripting sandbox and the no-wasm fallbacks are left out
    ...dirFiles('pdfjs-dist', 'wasm', f => /^(jbig2|openjpeg|qcms_bg)\.wasm$|^LICENSE_/.test(f) && !/QUICKJS/.test(f)),
    ...dirFiles('pdfjs-dist', 'cmaps'), ...dirFiles('pdfjs-dist', 'standard_fonts'), ...dirFiles('pdfjs-dist', 'iccs')] },
  qr: { pkg: 'qrcode-generator', files: [['dist/qrcode.js', 'qrcode.js']] },
  marked: { pkg: 'marked', files: [['lib/marked.umd.js', 'marked.umd.js'], ['LICENSE', 'LICENSE']] },
  purify: { pkg: 'dompurify', files: [['dist/purify.min.js', 'purify.min.js'], ['LICENSE', 'LICENSE']] },
  fflate: { pkg: 'fflate', files: [['umd/index.js', 'index.js'], ['LICENSE', 'LICENSE']] },
  htmlimg: { pkg: 'html-to-image', files: [['dist/html-to-image.js', 'html-to-image.js'], ['LICENSE', 'LICENSE']] },
};

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const outRoot = path.join(root, 'public/vendor');
fs.rmSync(outRoot, { recursive: true, force: true });
const hashes = {};
const assets = {};
for (const [id, e] of Object.entries(ENGINES)) {
  const v = ver(e.pkg);
  const base = `/vendor/${e.pkg}/${v}/`;
  for (const [src, dst] of e.files) {
    const from = nm(`${e.pkg}/${src}`);
    if (!fs.existsSync(from)) throw new Error(`vendor: missing ${e.pkg}/${src}`);
    const to = path.join(outRoot, e.pkg, v, dst);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    hashes[base + dst] = sha(fs.readFileSync(to));
  }
  if (e.entry) {
    const shim = fs.readFileSync(path.join(root, 'legacy/shims', e.entry), 'utf8').replaceAll('__VERSION__', v);
    const to = path.join(outRoot, e.pkg, v, e.entry);
    fs.writeFileSync(to, shim);
    hashes[base + e.entry] = sha(Buffer.from(shim));
    assets[id] = base + e.entry;
  } else {
    assets[id] = base + e.files[0][1];
  }
}
assets.pdfjsWorker = `/vendor/pdfjs-dist/${pdfjsV}/pdf.worker.min.mjs`;

// OCR (tesseract.js): the patched library and worker (see scripts/tesseract-patch.mjs), Localkit's worker entry and the three
// LSTM cores (plain, SIMD, relaxed SIMD; the worker picks one). Not legacy engines, so they stay out of legacy/assets.json.
{
  const { patchTesseract } = await import('./tesseract-patch.mjs');
  const tv = ver('tesseract.js'), cv = ver('tesseract.js-core');
  const put = (rel, buf) => {
    const to = path.join(outRoot, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, buf);
    hashes['/vendor/' + rel] = sha(buf);
  };
  for (const f of ['worker.min.js', 'tesseract.esm.min.js']) put(`tesseract.js/${tv}/${f}`, Buffer.from(patchTesseract(fs.readFileSync(nm(`tesseract.js/dist/${f}`), 'utf8'), f)));
  put(`tesseract.js/${tv}/worker.min.js.LICENSE.txt`, fs.readFileSync(nm('tesseract.js/dist/worker.min.js.LICENSE.txt')));
  put(`tesseract.js/${tv}/LICENSE.md`, fs.readFileSync(nm('tesseract.js/LICENSE.md')));
  const shim = fs.readFileSync(path.join(root, 'scripts/vendor-shims/tesseract-worker.js'), 'utf8');
  put(`tesseract.js/${tv}/localkit-worker.js`, Buffer.from(shim.replaceAll('__VERSION__', tv).replaceAll('__CORE__', cv)));
  for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js', 'LICENSE']) {
    put(`tesseract.js-core/${cv}/${f}`, fs.readFileSync(nm(`tesseract.js-core/${f}`)));
  }
}

// Phase 4 runtime (Sebin, 2026-12-11: dev-only, WASM self-hosted under /vendor, sha256 in vendor.lock.json; the background
// remover and speech to text stay off). Served: the CPU build of onnxruntime-web, whose glue has no eval. Gate only: the
// WebGPU build, whose Emscripten glue calls new Function, which the site's CSP and the postbuild scan refuse; it is copied
// to .cache/gate-vendor/ (never public/) and served only by the gate harness. Hashed under "gateOnly" in the lock.
const gateHashes = {};
{
  const ov = ver('onnxruntime-web');
  const src = f => fs.readFileSync(nm(`onnxruntime-web/dist/${f}`));
  const noMap = buf => Buffer.from(buf.toString('utf8').replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n'));
  const served = { 'ort.wasm.min.mjs': noMap(src('ort.wasm.min.mjs')), 'ort-wasm-simd-threaded.mjs': src('ort-wasm-simd-threaded.mjs'), 'ort-wasm-simd-threaded.wasm': src('ort-wasm-simd-threaded.wasm') };
  for (const [f, buf] of Object.entries(served)) {
    const rel = `onnxruntime-web/${ov}/${f}`, to = path.join(outRoot, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, buf);
    hashes['/vendor/' + rel] = sha(buf);
  }
  const gateRoot = path.join(root, '.cache/gate-vendor');
  fs.rmSync(gateRoot, { recursive: true, force: true });
  const gate = { 'ort.webgpu.min.mjs': noMap(src('ort.webgpu.min.mjs')), 'ort-wasm-simd-threaded.asyncify.mjs': src('ort-wasm-simd-threaded.asyncify.mjs'), 'ort-wasm-simd-threaded.asyncify.wasm': src('ort-wasm-simd-threaded.asyncify.wasm') };
  for (const [f, buf] of Object.entries(gate)) {
    const rel = `onnxruntime-web/${ov}/${f}`, to = path.join(gateRoot, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, buf);
    gateHashes['/vendor/' + rel] = sha(buf);
  }
}

const lockPath = path.join(root, 'vendor.lock.json');
const sorted = Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => a.localeCompare(b)));
if (update || !fs.existsSync(lockPath)) {
  fs.writeFileSync(lockPath, JSON.stringify({ comment: 'sha256 of every file served from /vendor. Regenerate only with `node scripts/vendor.mjs --update` after a reviewed upgrade.', files: sorted, gateOnly: Object.fromEntries(Object.entries(gateHashes).sort(([a], [b]) => a.localeCompare(b))) }, null, 2) + '\n');
} else {
  const full = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
  const bad = [...diff(full.files, sorted), ...diff(full.gateOnly ?? {}, gateHashes).map(k => 'gate only: ' + k)];
  if (bad.length) { console.error('vendor: files differ from vendor.lock.json:\n  ' + bad.join('\n  ')); process.exit(1); }
}
fs.writeFileSync(path.join(root, 'legacy/assets.json'), JSON.stringify(assets, null, 2) + '\n');
// The legacy runtime and stylesheet are served from /legacy/.
fs.mkdirSync(path.join(root, 'public/legacy'), { recursive: true });
for (const f of ['legacy-runtime.js', 'legacy.css', 'regex-worker.js']) fs.copyFileSync(path.join(root, 'legacy', f), path.join(root, 'public/legacy', f));
console.log(`vendor: ${Object.keys(sorted).length} files verified for ${Object.keys(ENGINES).length} engines, ${Object.keys(gateHashes).length} gate-only`);
