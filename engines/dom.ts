// Main-thread engine allow-list: engines that need the DOM (a canvas) and so cannot run in the worker host.
// Same rules as ENGINES: static imports only, frozen, checked by id before anything runs.
import { canvasEngine } from './canvas';
import { dompurify } from './dompurify';
import { htmlToImage } from './html-to-image';
import { pdfjs } from './pdfjs';
import { tesseract } from './tesseract';
import type { Engine } from './types';

export const DOM_ENGINES = Object.freeze({
  pdfjs,
  canvas: canvasEngine,
  'html-to-image': htmlToImage,
  tesseract,
  dompurify,
} satisfies Record<string, Engine<never, unknown, never>>);
export type DomEngineId = keyof typeof DOM_ENGINES;
export type DomEngineInput<K extends DomEngineId> = Parameters<(typeof DOM_ENGINES)[K]['run']>[0];
export type DomEngineOutput<K extends DomEngineId> = Awaited<ReturnType<(typeof DOM_ENGINES)[K]['run']>>;

export const isDomEngineId = (id: unknown): id is DomEngineId => typeof id === 'string' && Object.prototype.hasOwnProperty.call(DOM_ENGINES, id);
