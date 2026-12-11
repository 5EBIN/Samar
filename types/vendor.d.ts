// Self-hosted library modules loaded at runtime from /vendor (never bundled). Only engine adapters import them.
declare module '*/pdfjs-dist/6.5.438/pdf.min.mjs' {
  const pdfjs: import('../engines/pdfjs/load').PdfjsModule;
  export = pdfjs;
}
declare module '*/tesseract.js/7.0.0/tesseract.esm.min.js' {
  const tesseract: typeof import('tesseract.js');
  export default tesseract;
}
