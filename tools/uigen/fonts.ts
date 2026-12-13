// The page fonts, embedded in an exported page as data: URLs so the file looks the same offline and loads
// nothing from anywhere. The fonts are the site's own self-hosted files (OFL), read from this origin only.

export type Face = { family: string; style: string; weight: string; range: string; url: string };

/** Families a page uses, from its heading and body font stacks. Only fonts the site hosts are listed. */
export const HOSTED = ['DM Sans', 'DM Serif Display', 'Space Grotesk', 'IBM Plex Mono'];
export const familiesOf = (...stacks: string[]) =>
  [...new Set(stacks.flatMap(s => s.split(',').map(f => f.trim().replace(/^['"]|['"]$/g, ''))))].filter(f => HOSTED.includes(f));

/** The first woff2 url() in a @font-face src. */
export const woff2Url = (src: string) => /url\(\s*(['"]?)([^'")]+\.woff2(?:\?[^'")]*)?)\1\s*\)/i.exec(src)?.[2] ?? null;

export function faceCss(f: Omit<Face, 'url'>, base64: string): string {
  const q = (s: string) => s.replace(/[^\w .,+-]/g, '');
  return `@font-face{font-family:'${q(f.family)}';font-style:${q(f.style) || 'normal'};font-weight:${q(f.weight) || '400'};font-display:swap;` +
    (f.range ? `unicode-range:${f.range.replace(/[^\w+,\s?-]/g, '')};` : '') + `src:url(data:font/woff2;base64,${base64}) format('woff2')}`;
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The @font-face rules on this page for the given families, with same-origin woff2 files only. */
export function findFaces(doc: Document, families: string[]): Face[] {
  const out: Face[] = [];
  const walk = (rules: CSSRuleList, href: string) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSFontFaceRule) {
        const family = r.style.getPropertyValue('font-family').trim().replace(/^['"]|['"]$/g, '');
        const raw = woff2Url(r.style.getPropertyValue('src'));
        if (!families.includes(family) || !raw) continue;
        const url = new URL(raw, href);
        if (url.origin !== doc.location.origin) continue;
        out.push({ family, style: r.style.getPropertyValue('font-style') || 'normal', weight: r.style.getPropertyValue('font-weight') || '400',
          range: r.style.getPropertyValue('unicode-range'), url: url.href });
      } else if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules, href);
    }
  };
  for (const s of Array.from(doc.styleSheets)) { try { walk(s.cssRules, s.href ?? doc.baseURI); } catch { /* a sheet we may not read */ } }
  return out.filter((f, i) => out.findIndex(g => g.url === f.url) === i);
}

const cache = new Map<string, string>();
/** CSS that embeds the fonts. A font that cannot be read is left out; the page then falls back to system fonts. */
export async function embeddedFonts(doc: Document, families: string[]): Promise<string> {
  const css: string[] = [];
  for (const f of findFaces(doc, families)) {
    try {
      let b64 = cache.get(f.url);
      if (!b64) {
        const r = await fetch(f.url, { credentials: 'same-origin' });
        if (!r.ok) continue;
        b64 = toBase64(new Uint8Array(await r.arrayBuffer()));
        cache.set(f.url, b64);
      }
      css.push(faceCss(f, b64));
    } catch { /* skip this face */ }
  }
  return css.join('');
}
