// Group 10 part 3.3: qpdf 12.2.0 (WASM build @neslinesli93/qpdf-wasm 0.3.1, ISC wrapper; qpdf Apache-2.0) for lossless
// clean-up, against what the site does today (pdf-lib load + save with object streams). Node, test data only.
//   node scripts/quality/qpdf.eval.mjs → docs/quality/qpdf.json
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { PDFDocument } from 'pdf-lib';

const root = path.resolve(import.meta.dirname, '../..'), require = createRequire(import.meta.url);
const corpus = JSON.parse(fs.readFileSync(path.join(root, 'docs/quality/corpus.json'), 'utf8')).files;
const wasmPath = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const qpdfFactory = require('@neslinesli93/qpdf-wasm');
const out = {};
const pages = f => { try { return Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[1]); } catch { return null; } };
const text = f => { try { return execFileSync('pdftotext', ['-q', f, '-'], { encoding: 'utf8', maxBuffer: 1 << 28 }).replace(/\s+/g, ' ').trim(); } catch { return null; } };
for (const k of Object.keys(corpus).filter(k => k.startsWith('pdf/'))) {
  const src = path.join(root, '.cache/quality', k), bytes = fs.readFileSync(src), r = { file: k, before: bytes.length, pages: pages(src) };
  // pdf-lib (today's lossless mode)
  let t = performance.now();
  try { const d = await PDFDocument.load(bytes, { ignoreEncryption: true }); d.setProducer(''); d.setCreator(''); const b = await d.save({ useObjectStreams: true }); r.pdflib = { after: b.length, ms: Math.round(performance.now() - t) }; fs.writeFileSync('/tmp/q-pdflib.pdf', b); r.pdflib.pages = pages('/tmp/q-pdflib.pdf'); r.pdflib.textSame = text('/tmp/q-pdflib.pdf') === text(src); }
  catch (e) { r.pdflib = { error: String(e).slice(0, 120) }; }
  // qpdf: object streams, recompress Flate at level 9, unreferenced objects dropped (qpdf's default on rewrite)
  t = performance.now();
  try {
    const q = await qpdfFactory({ locateFile: () => wasmPath, print: () => {}, printErr: () => {} });
    q.FS.writeFile('/in.pdf', bytes);
    const code = q.callMain(['--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--compression-level=9', '--remove-unreferenced-resources=yes', '/in.pdf', '/out.pdf']);
    const b = q.FS.readFile('/out.pdf');
    r.qpdf = { after: b.length, ms: Math.round(performance.now() - t), exit: code };
    fs.writeFileSync('/tmp/q-qpdf.pdf', b); r.qpdf.pages = pages('/tmp/q-qpdf.pdf'); r.qpdf.textSame = text('/tmp/q-qpdf.pdf') === text(src);
  } catch (e) { r.qpdf = { error: String(e).slice(0, 120), ms: Math.round(performance.now() - t) }; }
  out[k] = r; console.log(JSON.stringify(r));
}
fs.writeFileSync(path.join(root, 'docs/quality/qpdf.json'), JSON.stringify({ qpdf: '12.2.0', wasm: { file: 'qpdf.wasm', bytes: fs.statSync(wasmPath).size }, files: out }, null, 1));
