#!/usr/bin/env node
// Copies the files the site loads at runtime from node_modules into public/vendor/<pkg>/<version>/,
// writes lib/vendor-assets.json, and checks every file against vendor.lock.json (sha256).
// Everything else (pdf-lib, fflate, marked, qrcode-generator, html-to-image) is bundled from npm by Next.
//   node scripts/vendor.mjs            copy + verify (fails if a hash differs from the lock)
//   node scripts/vendor.mjs --update   copy + rewrite vendor.lock.json (only after a reviewed upgrade)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const nm = p => path.join(root, 'node_modules', p);
const ver = pkg => JSON.parse(fs.readFileSync(nm(`${pkg}/package.json`), 'utf8')).version;
const update = process.argv.includes('--update');

// pdfjs-dist loads as an ES module from /vendor (engines/pdfjs/load.ts); DOMPurify is the page's one HTML cleaner,
// loaded first by app/layout.tsx and used by the dompurify engine and core/trusted-html.ts.
const pdfjsV = ver('pdfjs-dist');
const dirFiles = (pkg, dir, keep = () => true) => fs.readdirSync(nm(`${pkg}/${dir}`)).filter(keep).map(f => [`${dir}/${f}`, `${dir}/${f}`]);
export const ENGINES = {
  pdfjs: { pkg: 'pdfjs-dist', files: [
    ['build/pdf.min.mjs', 'pdf.min.mjs'], ['build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'], ['LICENSE', 'LICENSE'],
    // wasm decoders (JPX, JBIG2, colour); the QuickJS scripting sandbox and the no-wasm fallbacks are left out
    ...dirFiles('pdfjs-dist', 'wasm', f => /^(jbig2|openjpeg|qcms_bg)\.wasm$|^LICENSE_/.test(f) && !/QUICKJS/.test(f)),
    ...dirFiles('pdfjs-dist', 'cmaps'), ...dirFiles('pdfjs-dist', 'standard_fonts'), ...dirFiles('pdfjs-dist', 'iccs')] },
  purify: { pkg: 'dompurify', files: [['dist/purify.min.js', 'purify.min.js'], ['LICENSE', 'LICENSE']] },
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
  assets[id] = base + e.files[0][1];
}
assets.pdfjsWorker = `/vendor/pdfjs-dist/${pdfjsV}/pdf.worker.min.mjs`;

// OCR (tesseract.js): the patched library and worker (see scripts/tesseract-patch.mjs), Localkit's worker entry and the three
// LSTM cores (plain, SIMD, relaxed SIMD; the worker picks one). They load by path from the engine, so they stay out of lib/vendor-assets.json.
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

// Localkit's entry for Next's bundled workers: creates the worker's Trusted Types policy, then runs Turbopack's bootstrap
// (scripts/vendor-shims/next-worker.js; public/tt-policy.js sends the worker here). Versioned by hand: bump 1.0.0 on change.
{
  const rel = 'localkit/1.0.0/worker-boot.js';
  const to = path.join(outRoot, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(root, 'scripts/vendor-shims/next-worker.js'), to);
  hashes['/vendor/' + rel] = sha(fs.readFileSync(to));
}

// Phase 4 runtime (Sebin, 2026-12-11: WASM self-hosted, sha256 in vendor.lock.json; 2026-12-15, group 11: the background
// remover runs on it, speech to text stays off). Served: the CPU build of onnxruntime-web, whose glue has no eval. Gate only: the
// WebGPU build, whose Emscripten glue calls new Function, which the site's CSP and the postbuild scan refuse; it is copied
// to .cache/gate-vendor/ (never public/) and served only by the gate harness. Hashed under "gateOnly" in the lock.
const gateHashes = {};
const ortAssets = {};
{
  const ov = ver('onnxruntime-web');
  const src = f => fs.readFileSync(nm(`onnxruntime-web/dist/${f}`));
  const noMap = buf => Buffer.from(buf.toString('utf8').replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n'));
  const served = { 'ort.wasm.min.mjs': noMap(src('ort.wasm.min.mjs')), 'ort-wasm-simd-threaded.mjs': src('ort-wasm-simd-threaded.mjs') };
  for (const [f, buf] of Object.entries(served)) {
    const rel = `onnxruntime-web/${ov}/${f}`, to = path.join(outRoot, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, buf);
    hashes['/vendor/' + rel] = sha(buf);
  }
  // The .wasm (group 11 part 3, background remover): under /models like the jSquash codecs, so core/model-store checks
  // its sha256 before every use and keeps it for offline use. The engine hands the bytes to the runtime (wasmBinary).
  const wasm = src('ort-wasm-simd-threaded.wasm'), w = `onnxruntime-web-${ov}/ort-wasm-simd-threaded.wasm`;
  const wroot = path.join(root, 'public/models/v1/onnxruntime');
  fs.rmSync(wroot, { recursive: true, force: true });
  fs.mkdirSync(path.join(wroot, path.dirname(w)), { recursive: true });
  fs.writeFileSync(path.join(wroot, w), wasm);
  hashes['/models/v1/onnxruntime/' + w] = sha(wasm);
  ortAssets.glue = `/vendor/onnxruntime-web/${ov}/ort.wasm.min.mjs`;
  ortAssets.factory = `/vendor/onnxruntime-web/${ov}/ort-wasm-simd-threaded.mjs`;
  ortAssets.wasm = { url: '/models/v1/onnxruntime/' + w, sha256: sha(wasm), size: wasm.length };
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

// jSquash codecs (group 10 part 3, Apache-2.0): the Emscripten / wasm-bindgen glue is served from /vendor and loaded
// by engines/jsquash only when its format is used; each .wasm goes under /models/v1/jsquash/ so it is fetched through
// core/model-store (sha256 checked before every use, kept in the Cache API for offline use). Single-threaded builds only:
// the site is not cross-origin isolated, so the threaded builds could not run.
const jsquashAssets = {};
{
  const codecs = {
    mozjpeg: ['@jsquash/jpeg', 'codec/enc/mozjpeg_enc.js', 'codec/enc/mozjpeg_enc.wasm'],
    webp: ['@jsquash/webp', 'codec/enc/webp_enc.js', 'codec/enc/webp_enc.wasm'],
    'webp-simd': ['@jsquash/webp', 'codec/enc/webp_enc_simd.js', 'codec/enc/webp_enc_simd.wasm'],
    avif: ['@jsquash/avif', 'codec/enc/avif_enc.js', 'codec/enc/avif_enc.wasm'],
    oxipng: ['@jsquash/oxipng', 'codec/pkg/squoosh_oxipng.js', 'codec/pkg/squoosh_oxipng_bg.wasm'],
  };
  const modelsRoot = path.join(root, 'public/models/v1/jsquash');
  fs.rmSync(modelsRoot, { recursive: true, force: true });
  for (const [id, [pkg, glue, wasm]] of Object.entries(codecs)) {
    const v = ver(pkg), short = pkg.split('/')[1];
    const g = `@jsquash/${short}/${v}/${path.basename(glue)}`, gto = path.join(outRoot, g);
    fs.mkdirSync(path.dirname(gto), { recursive: true });
    fs.copyFileSync(nm(`${pkg}/${glue}`), gto);
    hashes['/vendor/' + g] = sha(fs.readFileSync(gto));
    const lic = `@jsquash/${short}/${v}/LICENSE`;
    fs.copyFileSync(nm(`${pkg}/LICENSE`), path.join(outRoot, lic));
    hashes['/vendor/' + lic] = sha(fs.readFileSync(path.join(outRoot, lic)));
    const w = `${short}-${v}/${path.basename(wasm)}`, wto = path.join(modelsRoot, w), buf = fs.readFileSync(nm(`${pkg}/${wasm}`));
    fs.mkdirSync(path.dirname(wto), { recursive: true });
    fs.writeFileSync(wto, buf);
    hashes['/models/v1/jsquash/' + w] = sha(buf);
    jsquashAssets[id] = { glue: '/vendor/' + g, wasm: { url: '/models/v1/jsquash/' + w, sha256: sha(buf), size: buf.length } };
  }
}

// React and Vue for the Website maker's "Ready to deploy" exports (round 12, part 2; Sebin, 12-15: pinned runtimes vendored
// like other engines). Never loaded by the site's pages: the export reads them from /vendor and puts them in the zip.
// React has no browser build since 19, so rolldown bundles the pinned react, react-dom and scheduler into one classic
// script (scripts/vendor-shims/react-runtime.js); the output is the same bytes for the same versions. Vue ships one.
const exportRuntimes = {};
{
  const { build } = await import('rolldown');
  const rv = ver('react'), vv = ver('vue');
  const put = (rel, buf) => {
    const to = path.join(outRoot, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, buf);
    hashes['/vendor/' + rel] = sha(buf);
  };
  const r = await build({ input: path.join(root, 'scripts/vendor-shims/react-runtime.js'), cwd: root, write: false, logLevel: 'warn',
    transform: { define: { 'process.env.NODE_ENV': '"production"' } }, output: { format: 'iife', minify: true, comments: { legal: true } } });
  put(`react/${rv}/react-runtime.min.js`, Buffer.from(r.output[0].code));
  put(`react/${rv}/LICENSE`, fs.readFileSync(nm('react/LICENSE')));
  put(`vue/${vv}/vue.runtime.global.prod.js`, fs.readFileSync(nm('vue/dist/vue.runtime.global.prod.js')));
  put(`vue/${vv}/LICENSE`, fs.readFileSync(nm('vue/LICENSE')));
  // Kept out of lib/vendor-assets.json (the page-script allow-list): these are read as data, never run by the site.
  exportRuntimes.react = { file: `/vendor/react/${rv}/react-runtime.min.js`, licence: `/vendor/react/${rv}/LICENSE`, version: rv };
  exportRuntimes.vue = { file: `/vendor/vue/${vv}/vue.runtime.global.prod.js`, licence: `/vendor/vue/${vv}/LICENSE`, version: vv };
}

// Slide maker exports (2026-12-17): the WOFF (v1) files of the four hosted families, read as data when a deck is
// exported to PDF or .pptx (fonts embedded in the PDF, installable TTFs beside the .pptx). Never loaded as page fonts.
const slideFonts = { faces: {}, licences: {} };
{
  const FACES = { 'DM Sans': ['dm-sans', [400, 500, 700]], 'DM Serif Display': ['dm-serif-display', [400]],
    'Space Grotesk': ['space-grotesk', [400, 500, 700]], 'IBM Plex Mono': ['ibm-plex-mono', [400, 500]] };
  for (const [family, [pkg, weights]] of Object.entries(FACES)) {
    const v = ver(`@fontsource/${pkg}`);
    const lic = `fonts/${pkg}/${v}/LICENSE`;
    fs.mkdirSync(path.join(outRoot, `fonts/${pkg}/${v}`), { recursive: true });
    fs.copyFileSync(nm(`@fontsource/${pkg}/LICENSE`), path.join(outRoot, lic));
    hashes['/vendor/' + lic] = sha(fs.readFileSync(path.join(outRoot, lic)));
    slideFonts.licences[family] = '/vendor/' + lic;
    for (const w of weights) {
      slideFonts.faces[`${family}/${w}`] = ['latin', 'latin-ext'].map(sub => {
        const f = `${pkg}-${sub}-${w}-normal.woff`, rel = `fonts/${pkg}/${v}/${f}`;
        fs.copyFileSync(nm(`@fontsource/${pkg}/files/${f}`), path.join(outRoot, rel));
        const h = sha(fs.readFileSync(path.join(outRoot, rel)));
        hashes['/vendor/' + rel] = h;
        return { subset: sub, file: '/vendor/' + rel, sha256: h };
      });
    }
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
fs.writeFileSync(path.join(root, 'lib/vendor-assets.json'), JSON.stringify(assets, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'lib/jsquash-assets.json'), JSON.stringify(jsquashAssets, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'lib/export-runtimes.json'), JSON.stringify(exportRuntimes, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'lib/slide-fonts.json'), JSON.stringify(slideFonts, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'lib/ort-assets.json'), JSON.stringify(ortAssets, null, 2) + '\n');
console.log(`vendor: ${Object.keys(sorted).length} files verified for ${Object.keys(ENGINES).length} engines, ${Object.keys(gateHashes).length} gate-only`);
