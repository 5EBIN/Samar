// Security test 8 (grep part): pdf.js runs with isEvalSupported:false and no scripting, and the vendored build has no eval path.
// The CVE-2024-4367 proof-of-concept PDF needs a browser: tests/e2e/pdfjs-cve.spec.ts (see SKIPPED-CHECKS.md).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { read, readJson, ROOT } from '../helpers';

describe('pdf.js', () => {
  const shim = read('legacy/shims/pdfjs-shim.js');
  it('the bridge forces isEvalSupported:false and enableScripting:false on every getDocument call', () => {
    expect(shim).toMatch(/isEvalSupported:\s*false/);
    expect(shim).toMatch(/enableScripting:\s*false/);
    expect(shim.indexOf('isEvalSupported')).toBeGreaterThan(shim.indexOf('Object.assign({}, src'));
  });
  it('no code calls getDocument without the bridge', () => {
    const rt = read('legacy/legacy-runtime.js');
    expect(rt).not.toMatch(/import\(['"][^'"]*pdf\.min\.mjs/);
    expect(rt).not.toMatch(/isEvalSupported:\s*true/);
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
  it('the worker path can only point at the vendored worker', () => {
    expect(shim).toContain("WORKER_RE = /^\\/vendor\\/pdfjs-dist\\/[\\w.-]+\\/pdf\\.worker\\.min\\.mjs$/");
  });
});
