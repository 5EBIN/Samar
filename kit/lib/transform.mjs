// Pure text transforms used by extract.mjs. No browser needed, so they are unit-tested directly
// (tests/unit/kit-transform.test.ts) and can be re-applied to committed output with scripts/regen-legacy.mjs.

/** The demo's <style> blocks, ignoring "<style>" strings that live inside JavaScript (template literals). */
export function extractCss(html) {
  const noScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  return [...noScripts.matchAll(/<style>([\s\S]*?)<\/style>/g)]
    .map(m => m[1])
    .map(stripDesignNotes)
    .join('\n');
}

/** Drops the demo's leading design-notes comment (VOICE/IDEA/COLOUR...), which names another product. */
export function stripDesignNotes(css) {
  return css.replace(/^\s*\/\*\s*VOICE[\s\S]*?\*\/\s*/, '');
}

const CDN_FALLBACK = "s.src=ov||(p.startsWith('npm:')?'https://cdn.jsdelivr.net/npm/'+p.slice(4):'https://cdnjs.cloudflare.com/ajax/libs/'+p);";
const WORKER_FALLBACK = "||'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'";
const ASSET_FREEZE = 'if (window.__LK_ASSETS) Object.freeze(window.__LK_ASSETS);';

/**
 * Makes the generated runtime refuse to load anything that is not self-hosted:
 * - no CDN fallback when assets.json has no path for a library (rule 3: no CDN at runtime)
 * - no CDN fallback for the pdf.js worker
 * - window.__LK_ASSETS becomes a frozen, non-writable, non-configurable property
 * - the QR tool's sample text no longer points at another company's site
 * Throws if an expected snippet is missing, so a changed demo cannot silently skip a fix.
 */
export function hardenRuntime(js) {
  const need = (s, what) => { if (!js.includes(s)) throw new Error(`hardenRuntime: ${what} not found`); };
  need(CDN_FALLBACK, 'CDN fallback in lib()');
  need(WORKER_FALLBACK, 'pdf.js worker CDN fallback');
  need(ASSET_FREEZE, '__LK_ASSETS freeze');
  return js
    .replace(CDN_FALLBACK, "if(!ov){delete libP[n];return no(new Error('Engine not self-hosted'))}s.src=ov;")
    .replace(WORKER_FALLBACK, "||''")
    .replace(ASSET_FREEZE,
      "if (window.__LK_ASSETS) { const a = Object.freeze(Object.assign({}, window.__LK_ASSETS)); Object.defineProperty(window, '__LK_ASSETS', { value: a, writable: false, configurable: false }); }")
    .replace('>https://orchideai.com</textarea>', '>https://example.com</textarea>');
}

/** Rewrites the demo's in-page hash links (href="#toolId") to real routes. Unknown ids throw. */
export function mapHashLinks(body, routes) {
  return body.replace(/href="#([a-z0-9-]+)"/g, (_, id) => {
    const r = routes[id];
    if (!r) throw new Error(`mapHashLinks: no route for #${id}`);
    return `href="${r}"`;
  });
}
