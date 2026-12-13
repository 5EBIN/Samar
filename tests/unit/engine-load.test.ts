// Handoff §22: in the demo, Redact PDF and Excel↔CSV threw an unhandled "Engine failed to load" when a library could
// not load. Here a load failure becomes one plain message the tool shows, and the next try loads again.
import { describe, expect, it } from 'vitest';
import { loadPdfjs } from '@/engines/pdfjs/load';
import { EngineError, INTEGRITY_FAILED, IntegrityError, LOAD_FAILED, loadOnce } from '@/engines/types';

describe('engine load failures', () => {
  it('turn into one plain EngineError and are retried on the next call', async () => {
    const loaded = new Set<string>();
    let calls = 0, fail = true;
    const load = async () => { calls++; if (fail) throw new TypeError('Failed to fetch dynamically imported module: /vendor/x.mjs'); };
    const e = await loadOnce('x', loaded, load).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(EngineError);
    expect((e as Error).message).toBe(LOAD_FAILED);
    expect(loaded.has('x')).toBe(false);
    fail = false;
    await loadOnce('x', loaded, load);
    await loadOnce('x', loaded, load);
    expect([calls, loaded.has('x')]).toEqual([2, true]);
  });
  it('a failed sha256 check keeps the fingerprint message, also after crossing a worker boundary, and is not kept', async () => {
    const loaded = new Set<string>();
    for (const thrown of [new IntegrityError(), Object.assign(new Error(INTEGRITY_FAILED), { name: 'IntegrityError' })]) {
      const e = await loadOnce('m', loaded, async () => { throw thrown; }).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(IntegrityError);
      expect((e as Error).message).toBe(INTEGRITY_FAILED);
      expect(loaded.has('m')).toBe(false);
    }
    const net = await loadOnce('m', loaded, async () => { throw new TypeError('Failed to fetch'); }).catch((x: unknown) => x);
    expect((net as Error).message).toBe(LOAD_FAILED);
    expect(INTEGRITY_FAILED).toBe("This file didn't match its expected fingerprint, so it wasn't used. Reload to download it again. If this keeps happening, the copy on this device or network may be altered.");
  });
  it('pdf.js does not keep a failed load', async () => {
    // In Vitest the /vendor path resolves from public/, so the failure path is checked in the source.
    expect((await import('node:fs')).readFileSync('engines/pdfjs/load.ts', 'utf8')).toMatch(/\(e: unknown\) => \{ mod = null; throw e; \}/);
    expect(typeof loadPdfjs).toBe('function');
  });
  it('both hosts load engines through loadOnce', async () => {
    const fs = await import('node:fs');
    for (const f of ['core/worker-host.ts', 'core/dom-host.ts']) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, f).toMatch(/await loadOnce\(engineId, loaded, \(\) => e\.load\(\)\)/);
      expect(src, f).not.toMatch(/await e\.load\(\)/);
    }
    expect(fs.readFileSync('core/engine-client.ts', 'utf8')).toMatch(/Promise\.race\(\[h\.api\.run\(.*h\.dead\]\)/);
  });
});
