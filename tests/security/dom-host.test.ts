// Security check 1 for the main-thread host, and the pdf.js flags (CVE-2024-4367) on the new engine.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import * as acorn from 'acorn';
import { getDocumentCalls } from '../helpers-pdfjs';
import { runInDom } from '@/core/dom-host';
import { DOM_ENGINES, isDomEngineId } from '@/engines/dom';
import { ENGINES, isEngineId } from '@/engines';
import { openPdf } from '@/engines/pdfjs';
import { read } from '../helpers';
import { samplePdf } from '../helpers-tools';

describe('main-thread host engine allow-list', () => {
  it.each(['evil', '__proto__', 'constructor', 'toString', '', 'PDFJS', 'pdf-lib', '../pdfjs', 7, null, undefined, { id: 'pdfjs' }])('refuses %s', async id => {
    expect(isDomEngineId(id)).toBe(false);
    await expect(runInDom(id, {})).rejects.toThrow('Engine not allowed');
  });
  it('the worker host refuses main-thread engines and the main-thread host refuses worker engines', () => {
    for (const id of Object.keys(DOM_ENGINES)) expect(isEngineId(id)).toBe(false);
    for (const id of Object.keys(ENGINES)) expect(isDomEngineId(id)).toBe(false);
  });
  it('the allow-list is frozen and built from static imports only', () => {
    expect(Object.isFrozen(DOM_ENGINES)).toBe(true);
    expect(read('engines/dom.ts')).not.toMatch(/import\s*\(/);
    expect(read('core/dom-host.ts')).not.toMatch(/import\s*\(/);
  });
  it('every engine folder is in exactly one allow-list', () => {
    const dirs = fs.readdirSync('engines', { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(`engines/${d.name}/index.ts`)).map(d => d.name).sort();
    const ids = [...Object.values(ENGINES), ...Object.values(DOM_ENGINES)].map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(dirs);
  });
});

describe('pdf.js engine safety flags', () => {
  it('getDocument is called in openPdf only, and the forced flags come after the caller options', () => {
    const src = read('engines/pdfjs/index.ts');
    expect(src.match(/\.getDocument\(/g)).toHaveLength(1);
    expect(src).toMatch(/Object\.assign\(\{\}, extra, \{[\s\S]*?\}, \{ isEvalSupported: false, enableScripting: false \}\)/);
    for (const f of fs.readdirSync('engines', { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(f) || f === 'pdfjs/index.ts' || f.startsWith('embed')) continue;
      expect(read('engines/' + f), f).not.toMatch(/\.getDocument\s*\(/);
    }
    acorn.parse('0', { ecmaVersion: 'latest' }); // acorn present for the shim test
  });
  it('a caller cannot turn the flags back on', async () => {
    getDocumentCalls.length = 0;
    const f = await samplePdf('Flags', 1);
    const d = await openPdf(f.bytes, { isEvalSupported: true, enableScripting: true });
    await d.close();
    expect(getDocumentCalls).toHaveLength(1);
    expect(getDocumentCalls[0]).toMatchObject({ isEvalSupported: false, enableScripting: false });
  });
  it('runs the engine through the host and reads text', async () => {
    const f = await samplePdf('Readable', 2);
    const r = await runInDom('pdfjs', { op: 'text', pdf: f.bytes }) as { numPages: number; text: string[] };
    expect(r.numPages).toBe(2);
    expect(r.text[1]).toContain('Readable · page 2');
    expect(getDocumentCalls.every(p => p.isEvalSupported === false && p.enableScripting === false)).toBe(true);
  });
  it('refuses a file that is not a PDF', async () => {
    await expect(runInDom('pdfjs', { op: 'count', pdf: new TextEncoder().encode('hello').buffer })).rejects.toThrow('not a PDF');
  });
});
