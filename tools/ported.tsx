'use client';
// Tools that no longer use the legacy bridge. Static imports only (I3); each UI is its own chunk.
import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

type Ui = ComponentType<{ name: string }>;
const PORTED: Record<string, Ui> = {
  pdfmerge: dynamic(() => import('./pdfmerge/ui')),
  pdfsplit: dynamic(() => import('./pdfsplit/ui')),
  pdfcompress: dynamic(() => import('./pdfcompress/ui')),
  pdforg: dynamic(() => import('./pdforg/ui')),
  imgcompress: dynamic(() => import('./imgcompress/ui')),
  imgkb: dynamic(() => import('./imgkb/ui')),
  rag: dynamic(() => import('./rag/ui')),
  uigen: dynamic(() => import('./uigen/ui')),
  imgpdf: dynamic(() => import('./imgpdf/ui')),
  pdfsign: dynamic(() => import('./pdfsign/ui')),
  pdftext: dynamic(() => import('./pdftext/ui')),
  pdfredact: dynamic(() => import('./pdfredact/ui')),
  nps: dynamic(() => import('./nps/ui')),
  samplesize: dynamic(() => import('./samplesize/ui')),
  survtext: dynamic(() => import('./survtext/ui')),
  ocr: dynamic(() => import('./ocr/ui')),
  bgremove: dynamic(() => import('./bgremove/ui')),
  stt: dynamic(() => import('./stt/ui')),
  imgconvert: dynamic(() => import('./imgconvert/ui')),
  imgresize: dynamic(() => import('./imgresize/ui')),
  exif: dynamic(() => import('./exif/ui')),
  blurimg: dynamic(() => import('./blurimg/ui')),
  prompts: dynamic(() => import('./prompts/ui')),
  tokens: dynamic(() => import('./tokens/ui')),
  pii: dynamic(() => import('./pii/ui')),
  cost: dynamic(() => import('./cost/ui')),
  lint: dynamic(() => import('./lint/ui')),
  schema: dynamic(() => import('./schema/ui')),
  ats: dynamic(() => import('./ats/ui')),
  excel: dynamic(() => import('./excel/ui')),
  csv: dynamic(() => import('./csv/ui')),
  jsoncsv: dynamic(() => import('./jsoncsv/ui')),
  csvmerge: dynamic(() => import('./csvmerge/ui')),
  csvsplit: dynamic(() => import('./csvsplit/ui')),
  csvjoin: dynamic(() => import('./csvjoin/ui')),
  csvanon: dynamic(() => import('./csvanon/ui')),
  json: dynamic(() => import('./json/ui')),
  diff: dynamic(() => import('./diff/ui')),
  regex: dynamic(() => import('./regex/ui')),
  decode: dynamic(() => import('./decode/ui')),
  json2ts: dynamic(() => import('./json2ts/ui')),
  time: dynamic(() => import('./time/ui')),
  markdown: dynamic(() => import('./markdown/ui')),
  words: dynamic(() => import('./words/ui')),
  zip: dynamic(() => import('./zip/ui')),
  encrypt: dynamic(() => import('./encrypt/ui')),
  qr: dynamic(() => import('./qr/ui')),
  pass: dynamic(() => import('./pass/ui')),
  portfolio: dynamic(() => import('./portfolio/ui')),
  sketch: dynamic(() => import('./sketch/ui')),
  climate: dynamic(() => import('./climate/ui')),
};

export default function PortedTool({ id, name }: { id: string; name: string }) {
  const Ui = PORTED[id];
  return Ui ? <Ui name={name} /> : null;
}
