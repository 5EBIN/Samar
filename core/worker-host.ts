// Worker host: exposes run(engineId, input, opts), plus resources(), the same-origin file URLs this worker has fetched
// (read-only, for the offline status; core/offline.ts). Nothing else. Only engines in the static allow-list can run.
import * as Comlink from 'comlink';
import { ENGINES, isEngineId, type EngineId } from '@/engines';
import { EngineError, loadOnce } from '@/engines/types';
import { usedModelUrls } from './model-store';

const loaded = new Set<string>();

export async function runInHost(engineId: unknown, input: unknown, opts: unknown = {}, onProgress?: (p: number) => void) {
  if (!isEngineId(engineId)) throw new EngineError('Engine not allowed');
  const e = ENGINES[engineId as EngineId] as unknown as { load(): Promise<void>; run(i: unknown, o: unknown, s?: AbortSignal, p?: (n: number) => void): Promise<unknown> };
  await loadOnce(engineId, loaded, () => e.load());
  return e.run(input, opts, undefined, onProgress);
}

export function workerResources(): string[] {
  const seen = typeof performance === 'undefined' ? [] : performance.getEntriesByType('resource').map(e => e.name);
  const here = (globalThis as { location?: { href: string } }).location?.href;
  return [...(here ? [here] : []), ...seen, ...usedModelUrls];
}

/** The build this worker's code came from, so a page can refuse a worker from another build (core/update.ts). */
export const workerBuild = () => process.env.NEXT_PUBLIC_LK_BUILD ?? 'dev';

export const hostApi = { run: runInHost, resources: workerResources, build: workerBuild };
export type HostApi = typeof hostApi;

// Only in a worker scope (not when unit tests import this file).
declare const WorkerGlobalScope: unknown;
if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof (WorkerGlobalScope as typeof Object)) Comlink.expose(hostApi);
