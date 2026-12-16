// Update reload (Sebin 12-16): build ids, per-build caches, and when a tab reloads itself or shows the banner.
// The real two-build run (tab on build A, deploy B) is tests/e2e/update-reload.spec.ts.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { carriesOver, routeFor, staleCaches, VERSION_URL } from '@/sw/rules';
import { clean, computeBuildId } from '../../scripts/build-id.mjs';

const O = 'https://localkit.test';

describe('build id', () => {
  it('uses LK_BUILD_ID, then the Vercel commit, and keeps only safe characters', () => {
    expect(computeBuildId({ LK_BUILD_ID: 'E2E B/1' })).toBe('e2e-b-1');
    expect(computeBuildId({ VERCEL_GIT_COMMIT_SHA: 'ABCDEF0123456789abcdef' })).toBe('abcdef012345');
    expect(clean('x'.repeat(60))).toHaveLength(40);
  });
  it('is the git commit locally', () => expect(computeBuildId({})).toMatch(/^[0-9a-f]{12}(-[0-9a-f]{8})?$/));
});

describe('per-build caches', () => {
  it('drops pages and code caches of every other build, keeps this build and the models', () => {
    const names = ['lk-pages-v1', 'lk-static-v1', 'lk-pages-aaa', 'lk-static-aaa', 'lk-pages-bbb', 'lk-static-bbb', 'lk-models-v1', 'serwist-precache-v2-x', 'other'];
    expect(staleCaches(names, 'bbb')).toEqual(['lk-pages-v1', 'lk-static-v1', 'lk-pages-aaa', 'lk-static-aaa']);
  });
  it('moves only /vendor/ files (versioned paths) into the new build cache', () => {
    expect(carriesOver(O + '/vendor/onnxruntime-web/1.24.1/ort-wasm-simd-threaded.wasm')).toBe(true);
    expect(carriesOver(O + '/_next/static/chunks/abc.js')).toBe(false);
    expect(carriesOver(O + '/pdf/merge-pdf')).toBe(false);
  });
  it('never caches /version.json', () => {
    expect(routeFor({ url: O + VERSION_URL, mode: 'cors', headers: { get: () => null } }, O)).toBe('none');
    expect(routeFor({ url: O + VERSION_URL, mode: 'navigate' }, O)).toBe('none');
  });
});

describe('reload or banner', () => {
  beforeEach(() => { vi.resetModules(); vi.stubEnv('NEXT_PUBLIC_LK_BUILD', 'aaa'); sessionStorage.clear(); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const load = () => import('@/core/update');
  const version = (build: string) => vi.fn(async () => new Response(JSON.stringify({ build }), { status: 200 })) as unknown as typeof fetch;

  it('decides: reload only when idle and not already reloaded for that build', async () => {
    const { decide } = await load();
    expect(decide({ work: false, jobs: 0, guard: null, latest: 'b' })).toBe('reload');
    expect(decide({ work: true, jobs: 0, guard: null, latest: 'b' })).toBe('banner');
    expect(decide({ work: false, jobs: 1, guard: null, latest: 'b' })).toBe('banner');
    expect(decide({ work: false, jobs: 0, guard: 'b', latest: 'b' })).toBe('banner');
    expect(decide({ work: false, jobs: 0, guard: 'b', latest: 'c' })).toBe('reload');
  });

  it('same build: nothing happens', async () => {
    const u = await load(), reload = vi.fn();
    vi.stubGlobal('location', { ...location, reload });
    expect(await u.checkVersion(version('aaa'))).toBe('aaa');
    expect(u.isStale()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('idle tab on an older build reloads itself once; a second time for the same build it shows the banner', async () => {
    let u = await load(); const reload = vi.fn(), banner = vi.fn();
    vi.stubGlobal('location', { ...location, reload });
    window.addEventListener(u.UPDATE_EVENT, banner);
    await u.checkVersion(version('bbb'));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(sessionStorage.getItem('lk-auto-reload')).toBe('bbb');
    // After the reload the tab still runs build aaa (say a cached page): no second reload, the banner instead.
    vi.resetModules(); u = await load();
    await u.checkVersion(version('bbb'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(banner).toHaveBeenCalled();
    window.removeEventListener(u.UPDATE_EVENT, banner);
  });

  it('a tab holding a file shows the banner, never reloads, and refuses a NEW job until reloaded', async () => {
    const u = await load(), reload = vi.fn(), banner = vi.fn();
    vi.stubGlobal('location', { ...location, reload });
    window.addEventListener(u.UPDATE_EVENT, banner);
    u.markWork();
    await u.checkVersion(version('bbb'));
    expect(reload).not.toHaveBeenCalled();
    expect(banner).toHaveBeenCalled();
    await expect(u.startJob()).rejects.toThrow(u.UPDATED);
    window.removeEventListener(u.UPDATE_EVENT, banner);
  });

  it('a running job is not stopped by an update; the tab with a job never reloads itself', async () => {
    const u = await load(), reload = vi.fn();
    vi.stubGlobal('location', { ...location, reload });
    vi.stubGlobal('fetch', version('aaa'));
    const end = await u.startJob();
    await u.checkVersion(version('bbb'));
    const inner = await u.startJob(); inner(); // a step inside the running job still runs
    end();
    expect(reload).not.toHaveBeenCalled();
  });

  it('"Unknown operation" from an engine becomes the update message', async () => {
    const u = await load();
    expect(u.isUnknownOperation(new Error('Unknown operation.'))).toBe(true);
    expect(u.isUnknownOperation(new Error('Unknown operation'))).toBe(true);
    expect(u.isUnknownOperation(new Error('Stopped'))).toBe(false);
    const e = u.engineMismatch();
    expect(e.message).toBe(u.UPDATED);
    expect(u.isStale()).toBe(true);
  });

  it('the message is Sebin’s wording', async () => {
    expect((await load()).UPDATED).toBe('Localkit was updated — reload to keep using it');
  });
});
