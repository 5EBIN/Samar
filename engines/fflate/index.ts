// fflate adapter: the only file that imports fflate. Runs in the worker.
// unzipSync writes each entry into a buffer of the size its header declares, so the declared sizes bound the memory
// used: entries over maxEntry, or a total over maxTotal, are refused before anything is inflated (zip-bomb guard).
import { unzipSync, zipSync } from 'fflate';
import { EngineError, type Engine } from '../types';

export type FflateInput =
  | { op: 'unzip'; zip: ArrayBuffer; /** Only entries whose name ends with one of these are read; '*' reads every entry. */ ext: string[] | '*'; maxEntry: number; maxTotal: number; /** Most entries read (default 100,000). */ maxCount?: number }
  | { op: 'zip'; files: Record<string, Uint8Array>; level?: 0 | 6 | 9; /** Per-entry level, over level. */ levels?: Record<string, 0 | 6 | 9>; /** Per-entry modified time (ms since 1970), kept in the archive. */ mtimes?: Record<string, number> };
export type FflateOutput = { files?: Record<string, Uint8Array>; bytes?: Uint8Array };

const DOS_MIN = Date.UTC(1980, 0, 2), DOS_MAX = Date.UTC(2099, 11, 30);

export const fflate: Engine<FflateInput, FflateOutput> = {
  id: 'fflate',
  license: 'MIT',
  runtime: 'js',
  async load() {},
  async run(input) {
    if (input.op === 'zip') {
      const files: Record<string, [Uint8Array, { level: 0 | 6 | 9; mtime?: Date }]> = {};
      for (const [k, v] of Object.entries(input.files)) {
        const t = input.mtimes?.[k];
        // ZIP stores DOS dates (1980–2099); fflate throws outside that, so a time out of range is clamped.
        const mtime = typeof t === 'number' && Number.isFinite(t) ? new Date(Math.min(Math.max(t, DOS_MIN), DOS_MAX)) : undefined;
        files[k] = [v, { level: input.levels?.[k] ?? input.level ?? 6, ...(mtime ? { mtime } : {}) }];
      }
      return { bytes: zipSync(files) };
    }
    if (input.op !== 'unzip') throw new EngineError('Unknown operation');
    let total = 0, count = 0, big = false;
    const maxCount = input.maxCount ?? 100_000;
    try {
      const files = unzipSync(new Uint8Array(input.zip), {
        filter: f => {
          if (input.ext !== '*' && !input.ext.some(e => f.name.toLowerCase().endsWith(e))) return false;
          total += f.originalSize;
          if (f.originalSize > input.maxEntry || total > input.maxTotal || ++count > maxCount) { big = true; return false; }
          return true;
        },
      });
      if (big) throw new EngineError('This file unpacks to more than this tool can open.');
      return { files };
    } catch (e) {
      if (e instanceof EngineError) throw e;
      throw new EngineError('This file is not a ZIP-based file that can be read.');
    }
  },
};
