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
