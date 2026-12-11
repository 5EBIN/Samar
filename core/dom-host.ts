// Main-thread host for DOM engines. Like the worker host, it runs only engines in its static allow-list.
import { DOM_ENGINES, isDomEngineId, type DomEngineId } from '@/engines/dom';
import { EngineError, loadOnce } from '@/engines/types';

const loaded = new Set<string>();

export async function runInDom(engineId: unknown, input: unknown, onProgress?: (p: number) => void, signal?: AbortSignal) {
  if (!isDomEngineId(engineId)) throw new EngineError('Engine not allowed');
  const e = DOM_ENGINES[engineId as DomEngineId] as unknown as { load(): Promise<void>; run(i: unknown, o: unknown, s?: AbortSignal, p?: (n: number) => void): Promise<unknown> };
  await loadOnce(engineId, loaded, () => e.load());
  return e.run(input, {}, signal, onProgress);
}
