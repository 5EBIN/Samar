// fflate adapter: the only file that imports fflate. Runs in the worker.
// unzipSync writes each entry into a buffer of the size its header declares, so the declared sizes bound the memory
// used: entries over maxEntry, or a total over maxTotal, are refused before anything is inflated (zip-bomb guard).
import { unzipSync, zipSync } from 'fflate';
import { EngineError, type Engine } from '../types';

export type FflateInput =
  | { op: 'unzip'; zip: ArrayBuffer; /** Only entries whose name ends with one of these are read. */ ext: string[]; maxEntry: number; maxTotal: number }
  | { op: 'zip'; files: Record<string, Uint8Array>; level?: 0 | 6 | 9 };
export type FflateOutput = { files?: Record<string, Uint8Array>; bytes?: Uint8Array };

export const fflate: Engine<FflateInput, FflateOutput> = {
  id: 'fflate',
  license: 'MIT',
  runtime: 'js',
  async load() {},
  async run(input) {
    if (input.op === 'zip') {
      const files: Record<string, [Uint8Array, { level: 0 | 6 | 9 }]> = {};
      for (const [k, v] of Object.entries(input.files)) files[k] = [v, { level: input.level ?? 6 }];
      return { bytes: zipSync(files) };
    }
    if (input.op !== 'unzip') throw new EngineError('Unknown operation');
    let total = 0, big = false;
    try {
      const files = unzipSync(new Uint8Array(input.zip), {
        filter: f => {
          if (!input.ext.some(e => f.name.toLowerCase().endsWith(e))) return false;
          total += f.originalSize;
          if (f.originalSize > input.maxEntry || total > input.maxTotal) { big = true; return false; }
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
