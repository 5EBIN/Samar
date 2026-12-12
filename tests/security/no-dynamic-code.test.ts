// Security test 2: ESLint bans eval, new Function, import(variable) and string timers; the build grep finds none in out/.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { DYNAMIC_CODE, scan } from '../../scripts/postbuild-check.mjs';
import { read, ROOT } from '../helpers';

describe('ESLint no-dynamic-code rules', () => {
  const eslint = new ESLint({ cwd: ROOT });
  const lint = async (code: string) => (await eslint.lintText(code, { filePath: path.join(ROOT, 'scripts/probe.mjs') }))[0]!.messages.map(m => m.ruleId);
  it.each([
    ['eval("1")', 'no-eval'],
    ['new Function("return 1")', 'no-new-func'],
    ['setTimeout("alert(1)", 1)', 'no-implied-eval'],
    ['setInterval(`x`, 1)', 'no-implied-eval'],
    ['const p = "x"; import(p)', 'no-restricted-syntax'],
    ['new Worker(URL.createObjectURL(new Blob(["x"])))', 'no-restricted-syntax'],
    ['location.href = "javascript:void 0"', 'no-script-url'],
  ])('flags %s', async (code, rule) => expect(await lint(code)).toContain(rule));
  it('allows a literal import and a literal worker path', async () => {
    expect(await lint('import("./x.js"); new Worker("/vendor/tesseract.js/7.0.0/localkit-worker.js"); setTimeout(() => 1, 1);')).toEqual([]);
  });
});

describe('build grep (postbuild-check)', () => {
  it('flags dynamic code and third-party hosts in fixtures', () => {
    const files: Record<string, string> = {
      '/a.js': 'eval(x)', '/b.js': 'new Function("a")', '/c.js': "setTimeout('x',1)", '/d.html': '<script>alert(1)</script>',
      '/e.css': '@import url(https://fonts.googleapis.com/css2)', '/f.js': 'fetch("https://www.google-analytics.com/collect")', '/ok.js': 'setTimeout(()=>1)',
    };
    const out = path.resolve(ROOT, 'out');
    const probs = scan(Object.keys(files).map(f => path.join(out, f)), (f: string) => files['/' + path.relative(out, f)]!);
    expect(probs.map((p: string) => p.split(':')[0])).toEqual(['/a.js', '/b.js', '/c.js', '/d.html', '/e.css', '/f.js']);
  });
  it.skipIf(!fs.existsSync(path.join(ROOT, 'out/index.html')))('the built site has no dynamic code', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    const js = walk(path.join(ROOT, 'out')).filter(f => /\.m?js$/.test(f));
    const hits = js.filter(f => DYNAMIC_CODE.some((re: RegExp) => re.test(fs.readFileSync(f, 'utf8'))));
    expect(hits).toEqual([]);
  });
  it('the boot scripts have none', () => {
    for (const f of ['public/tt-policy.js', 'public/theme-init.js', 'scripts/vendor-shims/tesseract-worker.js', 'scripts/vendor-shims/next-worker.js'])
      for (const re of DYNAMIC_CODE) expect(re.test(read(f)), `${f} ${re}`).toBe(false);
  });
});
