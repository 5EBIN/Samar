// Worker host: exposes run(engineId, input, opts) and nothing else. Only engines in the static allow-list can run.
import * as Comlink from 'comlink';
import { ENGINES, isEngineId, type EngineId } from '@/engines';
import { EngineError } from '@/engines/types';

const loaded = new Set<string>();

export async function runInHost(engineId: unknown, input: unknown, opts: unknown = {}, onProgress?: (p: number) => void) {
  if (!isEngineId(engineId)) throw new EngineError('Engine not allowed');
  const e = ENGINES[engineId as EngineId] as unknown as { load(): Promise<void>; run(i: unknown, o: unknown, s?: AbortSignal, p?: (n: number) => void): Promise<unknown> };
  if (!loaded.has(engineId)) { await e.load(); loaded.add(engineId); }
  return e.run(input, opts, undefined, onProgress);
}

export const hostApi = { run: runInHost };
export type HostApi = typeof hostApi;

// Only in a worker scope (not when unit tests import this file).
declare const WorkerGlobalScope: unknown;
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof (WorkerGlobalScope as typeof Object)) Comlink.expose(hostApi);
