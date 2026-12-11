// html-to-image adapter (runtime: main thread, because it reads computed styles and draws to a canvas).
// The only place html-to-image is imported. It copies a laid-out element into an SVG image and draws that
// to a canvas; the copy is never run. Fonts come from the caller as CSS with data: URLs, so the library
// does not walk the page's style sheets or fetch anything.
import { EngineError, type Engine } from '../types';

export type HtmlImageInput = { op: 'png'; node: HTMLElement; width: number; background: string; fontCss?: string; pixelRatio?: number };
export type HtmlImageOutput = { bytes: Uint8Array; width: number; height: number };

export const MAX_WIDTH = 4096;
type Lib = typeof import('html-to-image');
let lib: Lib | null = null;

export const htmlToImage: Engine<HtmlImageInput, HtmlImageOutput> = {
  id: 'html-to-image',
  license: 'MIT',
  runtime: 'js',
  async load() { lib ??= await import('html-to-image'); },
  async run(input) {
    if (input.op !== 'png') throw new EngineError('Unknown operation');
    if (typeof HTMLElement === 'undefined' || !(input.node instanceof HTMLElement) || !input.node.isConnected) throw new EngineError('Nothing to render.');
    if (!(input.width > 0 && input.width <= MAX_WIDTH)) throw new EngineError('That image is too wide.');
    const ratio = Math.min(Math.max(input.pixelRatio ?? 1, 0.25), 3);
    try {
      const blob = await lib!.toBlob(input.node, {
        width: input.width, pixelRatio: ratio, backgroundColor: input.background,
        fontEmbedCSS: input.fontCss ?? '', cacheBust: false,
      });
      if (!blob) throw new Error('empty');
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width: Math.round(input.width * ratio), height: Math.round(input.node.offsetHeight * ratio) };
    } catch { throw new EngineError('Could not render the image here.'); }
  },
};
