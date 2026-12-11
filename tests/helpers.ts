import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
export const readJson = <T = unknown>(p: string): T => JSON.parse(read(p)) as T;

/** A jsdom window with DOMPurify loaded from the vendored copy (the same file the site serves). */
export function windowWithPurify() {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'outside-only', url: 'https://localkit.test/' });
  const purify = fs.readdirSync(path.join(ROOT, 'public/vendor/dompurify'))[0];
  dom.window.eval(read(`public/vendor/dompurify/${purify}/purify.min.js`));
  return dom;
}

/** Runs public/tt-policy.js against a fake trustedTypes object and returns the policy rules it registered. */
export function loadTrustedTypesPolicy(win: Record<string, unknown> = {}) {
  type Rules = { createHTML(s: string): string; createScriptURL(s: string): string; createScript(s: string): string };
  const holder: { rules: Rules | null } = { rules: null };
  const sandbox: Record<string, unknown> = {
    location: { href: 'https://localkit.test/pdf/compress-pdf', origin: 'https://localkit.test' },
    URL,
    trustedTypes: { createPolicy: (name: string, r: Rules) => { if (name !== 'default') throw new Error('unexpected policy ' + name); holder.rules = r; return r; } },
    ...win,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('public/tt-policy.js'), sandbox);
  const rules = holder.rules;
  if (!rules) throw new Error('tt-policy.js registered no default policy');
  return { rules, sandbox };
}
