// The libraries the Slide maker's exports use, kept in engines/ by the lint rule. No index.ts: this is not a worker
// engine (tests/security/dom-host.test.ts); the exports run in the page when the user asks for one.
export { strToU8, unzipSync, unzlibSync, zipSync, type Zippable } from 'fflate';
/** pdf-lib and fontkit load only when a PDF is asked for. */
export const loadPdf = () => Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit')]);
/** PptxGenJS (MIT; its JSZip is taken under MIT) loads only when a .pptx is asked for. */
export const loadPptx = () => import('pptxgenjs');
