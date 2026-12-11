// Changes Localkit makes to the vendored tesseract.js 7.0.0 files. Each one must match an exact number of times, or
// it throws, so an upgrade that changes the code stops the build instead of shipping an unpatched file.
//  1. Bug fix: when languages are passed as { code, data } objects (how Localkit hands over sha256-checked data), the
//     worker joins each object's *data* instead of its *code* into the language string, so Tesseract cannot start and
//     createWorker never settles. Fixed in the browser worker and in the Node worker the unit tests use.
//  2. No CDN: the library falls back to cdn.jsdelivr.net when no path is given. Localkit always gives its own paths,
//     but the fallbacks are also pointed at a same-origin path that does not exist, so no code path can reach a CDN.
//  3. No dynamic code: webpack's globalThis fallback in the worker calls new Function; every browser that can run
//     the worker has globalThis, so that branch is removed.
import fs from 'node:fs';
import path from 'node:path';

export const TESSERACT_VERSION = '7.0.0';
export const NO_CDN = '/vendor/no-cdn/';
const CDN = 'https://cdn.jsdelivr.net/npm/';
const PATCHES = {
  'worker.min.js': [
    ['return"string"==typeof t?t:t.data}', 'return"string"==typeof t?t:t.code}', 1],
    [`"${CDN}`, `"${NO_CDN}`, 2],
    ['try{return this||new Function("return this")()}', 'try{return this||void 0}', 1],
  ],
  'tesseract.esm.min.js': [[`"${CDN}`, `"${NO_CDN}`, 1]],
  'src/worker-script/index.js': [["((typeof l === 'string') ? l : l.data)", "((typeof l === 'string') ? l : l.code)", 1]],
};

/** Applies Localkit's changes to one tesseract.js file (a key of PATCHES) and drops its source map comment. */
export function patchTesseract(text, file) {
  const list = PATCHES[file];
  if (!list) throw new Error(`tesseract patch: no patches for ${file}`);
  for (const [from, to, times] of list) {
    const n = text.split(from).length - 1;
    if (n !== times) throw new Error(`tesseract patch (${file}): expected the code ${times} time(s), found it ${n} times. Check the tesseract.js version.`);
    text = text.replaceAll(from, to);
  }
  return text.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');
}

/** Copies tesseract.js's Node sources to .cache/tesseract-js/<version>/ with the bug fix, and returns the worker script path. */
export function patchedNodeWorker(root) {
  const pkg = path.join(root, 'node_modules/tesseract.js');
  const v = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  if (v !== TESSERACT_VERSION) throw new Error(`tesseract patch: written for ${TESSERACT_VERSION}, found ${v}`);
  const out = path.join(root, '.cache/tesseract-js', v);
  const worker = path.join(out, 'src/worker-script/node/index.js');
  const index = path.join(out, 'src/worker-script/index.js');
  if (!fs.existsSync(worker) || !fs.readFileSync(index, 'utf8').includes(PATCHES['src/worker-script/index.js'][0][1])) {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    fs.cpSync(path.join(pkg, 'src'), path.join(out, 'src'), { recursive: true });
    fs.copyFileSync(path.join(pkg, 'package.json'), path.join(out, 'package.json'));
    fs.writeFileSync(index, patchTesseract(fs.readFileSync(index, 'utf8'), 'src/worker-script/index.js'));
  }
  return worker;
}
