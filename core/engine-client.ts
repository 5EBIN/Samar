'use client';
// Main-thread side of the worker host. Engines never load on page load (I6): the worker starts on first use.
import * as Comlink from 'comlink';
import { isEngineId } from '@/engines';
import type { AnyEngineId, AnyInput, AnyOutput } from '@/engines/all';
import { EngineError } from '@/engines/types';
import { runInDom } from './dom-host';
import type { HostApi } from './worker-host';

let host: Comlink.Remote<HostApi> | null = null;
function getHost() {
  if (!host) host = Comlink.wrap<HostApi>(new Worker(new URL('./worker-host.ts', import.meta.url), { type: 'module', name: 'localkit-engines' }));
  return host;
}

const buffersIn = (v: unknown, out: Transferable[] = []): Transferable[] => {
  if (v instanceof ArrayBuffer) out.push(v);
  else if (Array.isArray(v)) v.forEach(x => buffersIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach(x => buffersIn(x, out));
  return out;
};

export async function runEngine<K extends AnyEngineId>(id: K, input: AnyInput<K>, onProgress?: (p: number) => void): Promise<AnyOutput<K>> {
  if (!isEngineId(id)) return (await runInDom(id, input, onProgress)) as AnyOutput<K>;
  if (typeof Worker === 'undefined') throw new EngineError('This browser cannot run workers.');
  const h = getHost();
  const cb = onProgress ? Comlink.proxy(onProgress) : undefined;
  return (await h.run(id, Comlink.transfer(input, buffersIn(input)), {}, cb)) as AnyOutput<K>;
}
