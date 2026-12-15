// fflate adapter: the only file that imports fflate. Runs in the worker.
// unzipSync writes each entry into a buffer of the size its header declares, so the declared sizes bound the memory
// used: entries over maxEntry, or a total over maxTotal, are refused before anything is inflated (zip-bomb guard).
import { unzipSync, zipSync, zlibSync } from 'fflate';
import { palettePng, quantise } from '@/lib/quantise';
import { EngineError, type Engine } from '../types';

export type FflateInput =
  | { op: 'unzip'; zip: ArrayBuffer; /** Only entries whose name ends with one of these are read; '*' reads every entry. */ ext: string[] | '*'; maxEntry: number; maxTotal: number; /** Most entries read (default 100,000). */ maxCount?: number }
  /** Palette PNG (group 10/11 part 3): our median-cut quantiser (lib/quantise.ts), then an 8-bit palette PNG deflated here. */
  | { op: 'palettePng'; rgba: Uint8Array; width: number; height: number; colours?: number; dither?: boolean }
  | { op: 'zip'; files: Record<string, Uint8Array>; level?: 0 | 6 | 9; /** Per-entry level, over level. */ levels?: Record<string, 0 | 6 | 9>; /** Per-entry modified time (ms since 1970), kept in the archive. */ mtimes?: Record<string, number> };
export type FflateOutput = { files?: Record<string, Uint8Array>; bytes?: Uint8Array; colours?: number; exact?: boolean };

/** Largest image quantised (about 160 MB of pixels), as the canvas engine. */
export const MAX_AREA = 40_000_000;

const DOS_MIN = Date.UTC(1980, 0, 2), DOS_MAX = Date.UTC(2099, 11, 30);

export const fflate: Engine<FflateInput, FflateOutput> = {
  id: 'fflate',
  license: 'MIT',
  runtime: 'js',
  async load() {},
  async run(input) {
    if (input.op === 'palettePng') {
      const { rgba, width: w, height: h } = input;
      if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 1 && h >= 1 && w <= 16384 && h <= 16384 && w * h <= MAX_AREA)) throw new EngineError('That image is too large for this tab.');
      if (!(rgba instanceof Uint8Array) || rgba.length !== w * h * 4) throw new EngineError('Could not read that image.');
      const q = quantise(rgba, w, h, { colours: input.colours ?? 256, dither: !!input.dither });
      return { bytes: palettePng(q, w, h, raw => zlibSync(raw, { level: 9 })), colours: q.colours, exact: q.exact };
    }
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
