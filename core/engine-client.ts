'use client';
// Main-thread side of the worker host. Engines never load on page load (I6): the worker starts on first use.
import * as Comlink from 'comlink';
import { isEngineId } from '@/engines';
import type { AnyEngineId, AnyInput, AnyOutput } from '@/engines/all';
import { EngineError, LOAD_FAILED } from '@/engines/types';
import { runInDom } from './dom-host';
import { noteEngineUse } from './offline';
import { BUILD, engineMismatch, isUnknownOperation, startJob } from './update';
import type { HostApi } from './worker-host';

let host: { api: Comlink.Remote<HostApi>; dead: Promise<never>; worker: Worker; checked?: Promise<boolean> } | null = null;
function getHost() {
  if (!host) {
    const w = new Worker(new URL('./worker-host.ts', import.meta.url), { type: 'module', name: 'localkit-engines' });
    // If the worker script itself cannot load, Comlink would wait for ever: fail the call instead, and start afresh next time.
    const dead = new Promise<never>((_, no) => w.addEventListener('error', e => {
      e.preventDefault(); w.terminate(); host = null; no(new EngineError(LOAD_FAILED));
    }, { once: true }));
    dead.catch(() => {});
    host = { api: Comlink.wrap<HostApi>(w), dead, worker: w };
  }
  return host;
}

const buffersIn = (v: unknown, out: Transferable[] = []): Transferable[] => {
  if (v instanceof ArrayBuffer) out.push(v);
  else if (Array.isArray(v)) v.forEach(x => buffersIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach(x => buffersIn(x, out));
  return out;
};

export async function runEngine<K extends AnyEngineId>(id: K, input: AnyInput<K>, onProgress?: (p: number) => void): Promise<AnyOutput<K>> {
  const end = await startJob(); // inside a tool's job this only counts; a new job never starts on an older build's code
  try { return await runEngineNow(id, input, onProgress); } catch (e) {
    // An engine that doesn't know the operation is from another build than this page (Sebin 12-16): say so, not the raw error.
    throw isUnknownOperation(e) ? engineMismatch() : e;
  } finally { end(); }
}

async function runEngineNow<K extends AnyEngineId>(id: K, input: AnyInput<K>, onProgress?: (p: number) => void): Promise<AnyOutput<K>> {
  if (!isEngineId(id)) { const out = (await runInDom(id, input, onProgress)) as AnyOutput<K>; noteEngineUse(); return out; }
  if (typeof Worker === 'undefined') throw new EngineError('This browser cannot run workers.');
  const h = getHost();
  // The worker must be from this page's build; one from another build is ended, and the page asks for a reload.
  h.checked ??= Promise.race([h.api.build().then(b => b === BUILD, () => false), h.dead.then(() => true, () => true)]);
  if (!(await h.checked)) { h.worker.terminate(); if (host === h) host = null; throw engineMismatch(); }
  const cb = onProgress ? Comlink.proxy(onProgress) : undefined;
  const out = (await Promise.race([h.api.run(id, Comlink.transfer(input, buffersIn(input)), {}, cb), h.dead])) as AnyOutput<K>;
  // Remember what this page and the worker fetched, for "Works offline" (core/offline.ts). Never fails the run.
  h.api.resources().then(noteEngineUse, () => noteEngineUse());
  return out;
}
