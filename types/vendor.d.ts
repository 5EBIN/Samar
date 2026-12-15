// Self-hosted library modules loaded at runtime from /vendor (never bundled). Only engine adapters import them.
declare module '*/pdfjs-dist/6.5.438/pdf.min.mjs' {
  const pdfjs: import('../engines/pdfjs/load').PdfjsModule;
  export = pdfjs;
}
declare module '*/tesseract.js/7.0.0/tesseract.esm.min.js' {
  const tesseract: typeof import('tesseract.js');
  export default tesseract;
}
// jSquash glue served from /vendor (engines/jsquash): Emscripten factories and OxiPNG's wasm-bindgen module.
declare module '/vendor/@jsquash/*' {
  const value: unknown;
  export default value;
}
// onnxruntime-web's CPU build (engines/bgmask); typed there by hand.
declare module '/vendor/onnxruntime-web/*' {
  const m: unknown;
  export default m;
}
