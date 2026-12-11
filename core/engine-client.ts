'use client';
// Main-thread side of the worker host. Engines never load on page load (I6): the worker starts on first use.
import * as Comlink from 'comlink';
import type { EngineId, EngineInput, EngineOutput } from '@/engines';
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

export async function runEngine<K extends EngineId>(id: K, input: EngineInput<K>, onProgress?: (p: number) => void): Promise<EngineOutput<K>> {
  const h = getHost();
  const cb = onProgress ? Comlink.proxy(onProgress) : undefined;
  return (await h.run(id, Comlink.transfer(input, buffersIn(input)), {}, cb)) as EngineOutput<K>;
}
