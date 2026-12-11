// Security test 8 (grep part): pdf.js runs with isEvalSupported:false and no scripting, and the vendored build has no eval path.
// The CVE-2024-4367 proof-of-concept PDF needs a browser: tests/e2e/pdfjs-cve.spec.ts (see SKIPPED-CHECKS.md).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import { read, readJson, ROOT } from '../helpers';

type Node = { type: string; [k: string]: unknown };
function* walk(n: unknown): Generator<Node> {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const c of n) yield* walk(c); return; }
  const node = n as Node;
  if (typeof node.type === 'string') yield node;
  for (const k of Object.keys(node)) if (k !== 'type') yield* walk(node[k]);
}
const propValue = (obj: Node, key: string) => (obj.properties as Node[]).find(p => (p.key as Node)?.name === key)?.value as Node | undefined;

describe('pdf.js', () => {
  const shim = read('legacy/shims/pdfjs-shim.js');
  it('the bridge forces isEvalSupported:false and enableScripting:false on every getDocument call', () => {
    // Read the executable code (comments are not in the AST). Every getDocument method must pass the caller's
    // options through Object.assign({}, src, {...}) with both flags false in the last argument, so they win.
    const ast = acorn.parse(shim, { ecmaVersion: 'latest', sourceType: 'script' });
    const getDocs = [...walk(ast)].filter(n => n.type === 'Property' && (n.key as Node).name === 'getDocument');
    expect(getDocs.length).toBeGreaterThan(0);
    for (const g of getDocs) {
      const assigns = [...walk(g.value)].filter(n => n.type === 'CallExpression' && (n.callee as Node).type === 'MemberExpression'
        && ((n.callee as Node).object as Node).name === 'Object' && ((n.callee as Node).property as Node).name === 'assign');
      expect(assigns).toHaveLength(1);
      const args = assigns[0]!.arguments as Node[];
      const last = args[args.length - 1]!;
      expect(last.type).toBe('ObjectExpression');
      expect(args.length).toBeGreaterThanOrEqual(3);
      for (const flag of ['isEvalSupported', 'enableScripting']) {
        const v = propValue(last, flag);
        expect(v?.type, flag).toBe('Literal');
        expect(v?.value, flag).toBe(false);
        for (const earlier of args.slice(0, -1)) if (earlier.type === 'ObjectExpression') expect(propValue(earlier, flag)).toBeUndefined();
      }
      // nothing may call the real getDocument with anything but the merged params
      const inner = [...walk(g.value)].filter(n => n.type === 'CallExpression' && ((n.callee as Node).property as Node)?.name === 'getDocument');
      for (const c of inner) expect(((c.arguments as Node[])[0] as Node).name).toBe('params');
    }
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
