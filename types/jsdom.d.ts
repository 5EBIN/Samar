// Minimal typing for the one jsdom API used at build time (lib/content/render.ts). @types/jsdom has no TS 7 release.
declare module 'jsdom' {
  export class JSDOM {
    constructor(html?: string, options?: Record<string, unknown>);
    readonly window: Window & typeof globalThis;
  }
}
