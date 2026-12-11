// Security check 1: the worker host runs only engines in the static allow-list.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { runInHost } from '@/core/worker-host';
import { ENGINES, isEngineId } from '@/engines';
import { read } from '../helpers';

describe('worker host engine allow-list', () => {
  it.each(['evil', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '', 'PDF-LIB', '../pdf-lib', 42, null, undefined, { id: 'pdf-lib' }])('refuses %s', async id => {
    expect(isEngineId(id)).toBe(false);
    await expect(runInHost(id, {})).rejects.toThrow('Engine not allowed');
  });
  it('runs an allowed engine', async () => {
    const r = await runInHost('pdf-lib', { op: 'sample', title: 'T', pages: 1, hue: [0, 0, 0] }) as { pageCount: number };
    expect(r.pageCount).toBe(1);
  });
  it('the allow-list is frozen and built from static imports only', () => {
    expect(Object.isFrozen(ENGINES)).toBe(true);
    const src = read('engines/index.ts');
    expect(src).not.toMatch(/import\s*\(/);
    expect(read('core/worker-host.ts')).not.toMatch(/import\s*\(/);
  });
  it('every engine folder is in the worker allow-list or the main-thread allow-list, and nothing else is', async () => {
    // Since M2 some engines need a canvas and run on the main thread (engines/dom.ts); dom-host.test.ts checks that list the same way.
    const { DOM_ENGINES } = await import('@/engines/dom');
    const dirs = fs.readdirSync('engines', { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(`engines/${d.name}/index.ts`)).map(d => d.name);
    expect([...Object.keys(ENGINES), ...Object.values(DOM_ENGINES).map(e => e.id)].sort()).toEqual(dirs.sort());
  });
});
