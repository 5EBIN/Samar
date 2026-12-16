// Round 13 answer 4 (Sebin): the CommonMark spec (CC-BY-SA-4.0) is test data only. It comes from the pinned
// devDependency commonmark-spec, is read by tests/correctness/markdown.test.ts at test time, and never reaches the build.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
  e.name === 'node_modules' || e.name.startsWith('.') ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

describe('CommonMark spec stays out of the app', () => {
  it('is a pinned devDependency, not a dependency', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.devDependencies['commonmark-spec']).toBe('0.31.2');
    expect(pkg.dependencies?.['commonmark-spec']).toBeUndefined();
  });
  it('is imported only by tests, and no spec file is committed', () => {
    const dirs = ['app', 'components', 'core', 'engines', 'i18n', 'kit', 'lib', 'sw', 'tools', 'types', 'public', 'scripts', 'content'];
    const hits = dirs.flatMap(d => fs.existsSync(path.join(ROOT, d)) ? walk(path.join(ROOT, d)) : [])
      .filter(f => /\.(m?[jt]sx?|json|mdx?)$/.test(f) && /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]commonmark-spec['"]/.test(fs.readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
    const spec = walk(ROOT).filter(f => /(^|\/)spec\.txt$/.test(f));
    expect(spec).toEqual([]);
  });
  it('is not in the license check as an allowed licence, only as a listed exception', async () => {
    const { ALLOWED, EXCEPTIONS } = await import('../../scripts/license-check.mjs');
    expect(ALLOWED.has('CC-BY-SA-4.0')).toBe(false);
    expect(EXCEPTIONS.some((e: unknown[]) => (e[0] as RegExp).test('commonmark-spec'))).toBe(true);
  });
});
