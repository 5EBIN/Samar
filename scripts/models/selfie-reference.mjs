// MediaPipe's own output for the Person-mode parity fixtures (round 13). Not part of the build or the tests: it runs
// once, outside the repo, to make tests/fixtures/phase4/person-drawn-*.mediapipe.png, which the unit test compares
// with Localkit's converted ONNX model. Setup, in a scratch folder:
//   npm install @mediapipe/tasks-vision@1.4.0          (Apache-2.0)
//   copy node_modules/@mediapipe/tasks-vision/{vision_bundle.mjs,wasm/} and selfie_segmenter.tflite into ./www,
//   with the 256 x 256 PNGs from tests/fixtures/phase4/make_person.py
//   node selfie-reference.mjs ./www out.json            (needs Playwright's Chromium)
// The page runs MediaPipe's ImageSegmenter on the CPU delegate with confidence masks, on each picture at its own size
// (256 x 256, so nothing is resized), and writes the masks as JSON arrays of floats 0..1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const [www, out] = process.argv.slice(2);
if (!www || !out) throw new Error('usage: node selfie-reference.mjs <www-dir> <out.json>');
const names = fs.readdirSync(www).filter(f => f.endsWith('.png'));
fs.writeFileSync(path.join(www, 'index.html'), `<!doctype html><script type="module">
import { FilesetResolver, ImageSegmenter } from './vision_bundle.mjs';
window.run = async (names) => {
  const fs = await FilesetResolver.forVisionTasks('/wasm');
  const seg = await ImageSegmenter.createFromOptions(fs, { baseOptions: { modelAssetPath: '/selfie_segmenter.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
  const out = {};
  for (const n of names) {
    const img = new Image(); img.src = '/' + n; await img.decode();
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const r = seg.segment(x.getImageData(0, 0, 256, 256));
    out[n] = Array.from(r.confidenceMasks[0].getAsFloat32Array()); r.close();
  }
  return out;
};
window.ready = true;
</script>`);
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png' };
const srv = http.createServer((q, s) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(www, u === '/' ? 'index.html' : u);
  if (!f.startsWith(path.resolve(www)) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(4321, '127.0.0.1');
const b = await chromium.launch();
const p = await b.newPage();
await p.goto('http://127.0.0.1:4321/');
await p.waitForFunction(() => window.ready);
fs.writeFileSync(out, JSON.stringify(await p.evaluate(n => window.run(n), names)));
await b.close(); srv.close();
