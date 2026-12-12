// Security test 8 (source part): pdf.js runs with isEvalSupported:false and no scripting, and the vendored build has no eval path.
// The CVE-2024-4367 proof-of-concept PDF needs a browser: tests/e2e/pdfjs-cve.spec.ts (see SKIPPED-CHECKS.md).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { read, readJson, ROOT } from '../helpers';

const srcFiles = (d: string): string[] => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? srcFiles(path.join(d, e.name)) : /\.(tsx?|m?js)$/.test(e.name) ? [path.join(d, e.name)] : []);
const SOURCE = ['app', 'components', 'core', 'engines', 'lib', 'tools', 'sw'].flatMap(srcFiles);

describe('pdf.js', () => {
  // The flags themselves (and that a caller cannot turn them off) are tested on openPdf in tests/security/dom-host.test.ts.
  it('openPdf is the only getDocument call, and it passes the flags last', () => {
    const calls = SOURCE.filter(f => /\.getDocument\(/.test(read(f)));
    expect(calls).toEqual([path.join('engines', 'pdfjs', 'index.ts')]);
    expect(read('engines/pdfjs/index.ts')).toMatch(/Object\.assign\(\{\}, extra, \{[\s\S]*?\}, \{ isEvalSupported: false, enableScripting: false \}\);\s*const task = pdfjs\.getDocument\(params\);/);
  });
  it('only engines/pdfjs/load.ts imports the pdf.js module, and nothing turns eval or scripting on', () => {
    expect(SOURCE.filter(f => /pdf\.min\.mjs/.test(read(f)))).toEqual([path.join('engines', 'pdfjs', 'load.ts')]);
    for (const f of SOURCE) expect(read(f), f).not.toMatch(/isEvalSupported:\s*true|enableScripting:\s*true/);
  });
  it('the worker path can only point at the vendored worker', () => {
    expect(read('engines/pdfjs/load.ts')).toMatch(/p\.GlobalWorkerOptions\.workerSrc = PDFJS_BASE \+ 'pdf\.worker\.min\.mjs';/);
    expect(read('engines/pdfjs/load.ts')).toMatch(/export const PDFJS_BASE = `\/vendor\/pdfjs-dist\/\$\{PDFJS_VERSION\}\/`;/);
    expect(SOURCE.filter(f => /workerSrc\s*=/.test(read(f)))).toEqual([path.join('engines', 'pdfjs', 'load.ts')]);
  });
  it('is at least 4.2.67 and the vendored build contains no eval or new Function', () => {
    const v = readJson<{ version: string }>('node_modules/pdfjs-dist/package.json').version;
    const [maj, min, pat] = v.split('.').map(Number) as [number, number, number];
    expect(maj > 4 || (maj === 4 && (min > 2 || (min === 2 && pat >= 67)))).toBe(true);
    const dir = path.join(ROOT, 'public/vendor/pdfjs-dist', v);
    for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      expect(src).not.toMatch(/\bnew Function\s*\(|\beval\s*\(/);
    }
  });
});
