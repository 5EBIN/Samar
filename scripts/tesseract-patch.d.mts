// Types for scripts/tesseract-patch.mjs, for TypeScript callers outside tests (scripts/ocr-eval).
export const TESSERACT_VERSION: string;
export const NO_CDN: string;
export function patchTesseract(text: string, file: string): string;
export function patchedNodeWorker(root: string): string;
