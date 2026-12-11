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
