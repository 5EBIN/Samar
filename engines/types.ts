// Engine contract (HANDOFF §4.2). An engine wraps exactly one library and is the only place that library is imported.
export interface Engine<I = unknown, O = unknown, Opts = Record<string, never>> {
  id: string;
  license: string;
  runtime: 'js' | 'wasm' | 'webgpu';
  load(): Promise<void>;
  run(input: I, opts: Opts, signal?: AbortSignal, progress?: (p: number) => void): Promise<O>;
}

export class EngineError extends Error {
  constructor(message: string) { super(message); this.name = 'EngineError'; }
}

export const checkAbort = (signal?: AbortSignal) => { if (signal?.aborted) throw new EngineError('Stopped'); };

/** The message when an engine's code cannot be loaded (handoff §22: the demo threw "Engine failed to load" unhandled). */
export const LOAD_FAILED = 'This tool could not load its engine. Check your connection, then reload the page and try again.';
/** Runs an engine's load(); any failure becomes one plain EngineError, and the next call tries again. */
export async function loadOnce(id: string, loaded: Set<string>, load: () => Promise<void>) {
  if (loaded.has(id)) return;
  try { await load(); } catch { throw new EngineError(LOAD_FAILED); }
  loaded.add(id);
}
