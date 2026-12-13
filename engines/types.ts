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
/** The message when a model or engine file fails its sha256 check (Sebin, 2026-12-13: his wording; no automatic retry). */
export const INTEGRITY_FAILED = "This file didn't match its expected fingerprint, so it wasn't used. Reload to download it again. If this keeps happening, the copy on this device or network may be altered.";
/** A file failed its sha256 check. It was not used and is no longer cached. */
export class IntegrityError extends EngineError {
  constructor() { super(INTEGRITY_FAILED); this.name = 'IntegrityError'; }
}
/** Whether an error, possibly one that crossed a worker boundary, is a failed sha256 check. */
export const isIntegrityError = (e: unknown) => e instanceof IntegrityError || (e instanceof Error && e.message === INTEGRITY_FAILED);
/** Runs an engine's load(); a failed sha256 check keeps its own message, any other failure becomes LOAD_FAILED. The next call tries again. */
export async function loadOnce(id: string, loaded: Set<string>, load: () => Promise<void>) {
  if (loaded.has(id)) return;
  try { await load(); } catch (e) { throw isIntegrityError(e) ? new IntegrityError() : new EngineError(LOAD_FAILED); }
  loaded.add(id);
}
