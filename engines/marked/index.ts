// marked adapter (MIT). Runs in the worker, so a slow or hostile document never blocks the page.
// marked does not clean HTML: its output always goes through the dompurify engine before it is shown or saved.
import { EngineError, type Engine } from '../types';

export type MarkedInput = { op: 'parse'; text: string };
export type MarkedOutput = { html: string };

/** Largest document parsed (characters). */
export const MAX_CHARS = 10_000_000;
type Lib = typeof import('marked');
let parser: InstanceType<Lib['Marked']> | null = null;

export const marked: Engine<MarkedInput, MarkedOutput> = {
  id: 'marked',
  license: 'MIT',
  runtime: 'js',
  async load() {
    if (!parser) { const m = await import('marked'); parser = new m.Marked({ gfm: true, breaks: false, async: false }); }
  },
  async run(input) {
    if (input?.op !== 'parse' || typeof input.text !== 'string') throw new EngineError('Unknown operation');
    if (input.text.length > MAX_CHARS) throw new EngineError('That document is too long for this tab.');
    await marked.load();
    return { html: parser!.parse(input.text) as string };
  },
};
