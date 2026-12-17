'use client';
// Every tool's UI. Static imports only (I3); each UI is its own chunk.
import dynamic from 'next/dynamic';
import { useEffect, type ComponentType } from 'react';

type Ui = ComponentType<{ name: string }>;

/** Marks the page ready once the tool's UI has hydrated and run its first effects: <html data-tool-ready>. Tests wait
 * for it before typing, since a value typed into server-rendered HTML before then is lost (12-14). */
const r = ({ default: M }: { default: Ui }): Ui => function Ready(p) {
  useEffect(() => {
    document.documentElement.dataset.toolReady = '';
    return () => { delete document.documentElement.dataset.toolReady; };
  }, []);
  return <M {...p} />;
};
const PORTED: Record<string, Ui> = {
  pdfmerge: dynamic(() => import('./pdfmerge/ui').then(r)),
  pdfsplit: dynamic(() => import('./pdfsplit/ui').then(r)),
  pdfcompress: dynamic(() => import('./pdfcompress/ui').then(r)),
  pdforg: dynamic(() => import('./pdforg/ui').then(r)),
  imgcompress: dynamic(() => import('./imgcompress/ui').then(r)),
  imgkb: dynamic(() => import('./imgkb/ui').then(r)),
  rag: dynamic(() => import('./rag/ui').then(r)),
  uigen: dynamic(() => import('./uigen/ui').then(r)),
  sitemaker: dynamic(() => import('./sitemaker/ui').then(r)),
  // Only in builds with the Slide maker on (next.config.ts env), so it leaves other pages' chunks alone when off.
  ...(process.env.LK_BUILD_SLIDES === '1' ? {
    slides: dynamic(() => import('./slides/ui').then(r)),
  } : {}),
  imgpdf: dynamic(() => import('./imgpdf/ui').then(r)),
  pdfsign: dynamic(() => import('./pdfsign/ui').then(r)),
  pdftext: dynamic(() => import('./pdftext/ui').then(r)),
  pdfredact: dynamic(() => import('./pdfredact/ui').then(r)),
  nps: dynamic(() => import('./nps/ui').then(r)),
  samplesize: dynamic(() => import('./samplesize/ui').then(r)),
  survtext: dynamic(() => import('./survtext/ui').then(r)),
  ocr: dynamic(() => import('./ocr/ui').then(r)),
  bgremove: dynamic(() => import('./bgremove/ui').then(r)),
  stt: dynamic(() => import('./stt/ui').then(r)),
  imgconvert: dynamic(() => import('./imgconvert/ui').then(r)),
  imgresize: dynamic(() => import('./imgresize/ui').then(r)),
  exif: dynamic(() => import('./exif/ui').then(r)),
  blurimg: dynamic(() => import('./blurimg/ui').then(r)),
  prompts: dynamic(() => import('./prompts/ui').then(r)),
  tokens: dynamic(() => import('./tokens/ui').then(r)),
  pii: dynamic(() => import('./pii/ui').then(r)),
  cost: dynamic(() => import('./cost/ui').then(r)),
  lint: dynamic(() => import('./lint/ui').then(r)),
  schema: dynamic(() => import('./schema/ui').then(r)),
  ats: dynamic(() => import('./ats/ui').then(r)),
  excel: dynamic(() => import('./excel/ui').then(r)),
  csv: dynamic(() => import('./csv/ui').then(r)),
  jsoncsv: dynamic(() => import('./jsoncsv/ui').then(r)),
  csvmerge: dynamic(() => import('./csvmerge/ui').then(r)),
  csvsplit: dynamic(() => import('./csvsplit/ui').then(r)),
  csvjoin: dynamic(() => import('./csvjoin/ui').then(r)),
  csvanon: dynamic(() => import('./csvanon/ui').then(r)),
  json: dynamic(() => import('./json/ui').then(r)),
  diff: dynamic(() => import('./diff/ui').then(r)),
  regex: dynamic(() => import('./regex/ui').then(r)),
  decode: dynamic(() => import('./decode/ui').then(r)),
  json2ts: dynamic(() => import('./json2ts/ui').then(r)),
  time: dynamic(() => import('./time/ui').then(r)),
  markdown: dynamic(() => import('./markdown/ui').then(r)),
  words: dynamic(() => import('./words/ui').then(r)),
  zip: dynamic(() => import('./zip/ui').then(r)),
  encrypt: dynamic(() => import('./encrypt/ui').then(r)),
  qr: dynamic(() => import('./qr/ui').then(r)),
  pass: dynamic(() => import('./pass/ui').then(r)),
  portfolio: dynamic(() => import('./portfolio/ui').then(r)),
  sketch: dynamic(() => import('./sketch/ui').then(r)),
  climate: dynamic(() => import('./climate/ui').then(r)),
};

export default function PortedTool({ id, name }: { id: string; name: string }) {
  const Ui = PORTED[id];
  return Ui ? <Ui name={name} /> : null;
}
