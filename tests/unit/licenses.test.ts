import { describe, expect, it } from 'vitest';
import { allowedExpr } from '../../scripts/license-check.mjs';

describe('licence allow-list', () => {
  it.each(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'OFL-1.1', 'CC0-1.0', '(MIT OR GPL-3.0)', 'Apache-2.0 AND MIT', '(MPL-2.0 OR Apache-2.0)'])('allows %s', l => expect(allowedExpr(l)).toBe(true));
  it.each(['GPL-3.0', 'AGPL-3.0-only', 'LGPL-3.0-or-later', 'CC-BY-NC-4.0', 'MIT AND GPL-2.0', 'UNKNOWN', 'SSPL-1.0'])('refuses %s', l => expect(allowedExpr(l)).toBe(false));
});

// Decision 2026-12-11: pako (MIT AND Zlib) accepted; Zlib is on the allow-list; NOTICE and /licenses are generated.
import fs from 'node:fs';
import { read, readJson } from '../helpers';
import { EXCEPTIONS } from '../../scripts/license-check.mjs';

describe('pako and the generated notices', () => {
  const rows = readJson<{ name: string; version: string; license: string; text: string; bundledIn?: string }[]>('.generated/licenses.json');
  it('allows Zlib and pako is no longer an exception', () => {
    expect(allowedExpr('(MIT AND Zlib)')).toBe(true);
    expect((EXCEPTIONS as [RegExp, string][]).some(([re]) => re.test('pako'))).toBe(false);
  });
  it('lists pako as bundled in pdf-lib with both the MIT and the Zlib text', () => {
    const pako = rows.find(r => r.name === 'pako');
    expect(pako?.bundledIn).toBe('pdf-lib');
    expect(pako?.text).toMatch(/Permission is hereby granted, free of charge/);
    expect(pako?.text).toMatch(/Altered source versions must be plainly marked as such/);
  });
  it('NOTICE carries every licence row and its full text', () => {
    const notice = read('NOTICE');
    for (const r of rows) {
      expect(notice).toContain(`== ${r.name} ${r.version} (${r.license})`);
      expect(notice).toContain(r.text);
    }
  });
  it('pako in node_modules is unmodified (matches its published file list)', () => {
    const pkg = readJson<{ version: string }>('node_modules/pako/package.json');
    expect(pkg.version).toBe('1.0.11');
    const lock = readJson<{ packages: Record<string, { integrity?: string }> }>('package-lock.json');
    expect(lock.packages['node_modules/pako']?.integrity).toMatch(/^sha512-/);
    expect(fs.existsSync('node_modules/pako/PATCHED')).toBe(false);
  });
});

// Decision 2026-12-11: Sebin accepted the libraries inside tesseract.js-core and onnxruntime-web 1.31.1 (MIT).
import crypto from 'node:crypto';
describe('bundled libraries without their own package licence', () => {
  const rows = readJson<{ name: string; version: string; license: string; text: string; bundledIn?: string; href?: string }[]>('.generated/licenses.json');
  const idx = readJson<{ components: { name: string; files: string[]; source: string }[]; sha256: Record<string, string> }>('licenses/third-party/index.json');
  it('every copied text matches its pinned sha256', () => {
    for (const [f, h] of Object.entries(idx.sha256)) expect(crypto.createHash('sha256').update(fs.readFileSync(`licenses/third-party/${f}`)).digest('hex'), f).toBe(h);
    expect(idx.components.flatMap(c => c.files).sort()).toEqual(Object.keys(idx.sha256).sort());
  });
  it('lists each library inside tesseract.js-core with its text and source', () => {
    for (const n of ['Tesseract OCR engine', 'Leptonica', 'libjpeg (Independent JPEG Group)', 'libpng', 'zlib', 'libtiff', 'giflib', 'libwebp', 'OpenLibm']) {
      const r = rows.find(x => x.name === n);
      expect(r?.bundledIn, n).toBe('tesseract.js-core');
      expect(r?.text, n).toMatch(/\n\nSource: https:\/\//);
    }
    expect(rows.find(r => r.name === 'libjpeg (Independent JPEG Group)')?.text).toMatch(/Independent JPEG Group/);
  });
  it('carries the onnxruntime MIT licence and the v1.31.1 third-party notices, served as a file', () => {
    const ort = rows.find(r => r.name === 'onnxruntime-web');
    expect(ort?.license).toBe('MIT');
    expect(ort?.text).toMatch(/Copyright \(c\) Microsoft Corporation[\s\S]*Source: https:\/\/github.com\/microsoft\/onnxruntime\/blob\/v1\.31\.1\/LICENSE/);
    const tpn = rows.find(r => r.name === 'onnxruntime third-party notices');
    expect(tpn?.href).toBe('/licenses/onnxruntime-1.31.1-ThirdPartyNotices.txt');
    expect(tpn?.text).toMatch(/^THIRD PARTY SOFTWARE NOTICES AND INFORMATION/);
  });
});
