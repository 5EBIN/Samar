// The engine allow-list (HANDOFF §4.3, security check 1). Static imports only: the worker host runs nothing else.
import { bgmask } from './bgmask';
import { fflate } from './fflate';
import { jsquash } from './jsquash';
import { marked } from './marked';
import { ocrprep } from './ocrprep';
import { pdfLib } from './pdf-lib';
import { ppocr } from './ppocr';
import { qrcodeGenerator } from './qrcode-generator';
import { staticEmbed } from './static-embed';
import { staticEmbedLite } from './static-embed-lite';
import { textcount } from './textcount';
import { vader } from './vader';
import type { Engine } from './types';

export const ENGINES = Object.freeze({
  bgmask,
  fflate,
  jsquash,
  marked,
  ocrprep,
  'pdf-lib': pdfLib,
  ppocr,
  'qrcode-generator': qrcodeGenerator,
  'static-embed': staticEmbed,
  'static-embed-lite': staticEmbedLite,
  textcount,
  vader,
} satisfies Record<string, Engine<never, unknown, never>>);
export type EngineId = keyof typeof ENGINES;
export type EngineInput<K extends EngineId> = Parameters<(typeof ENGINES)[K]['run']>[0];
export type EngineOutput<K extends EngineId> = Awaited<ReturnType<(typeof ENGINES)[K]['run']>>;

export const isEngineId = (id: unknown): id is EngineId => typeof id === 'string' && Object.prototype.hasOwnProperty.call(ENGINES, id);
