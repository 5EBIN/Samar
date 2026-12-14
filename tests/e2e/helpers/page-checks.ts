// In-page checks for generated pages (Sebin, 2026-12-13 and 2026-12-14). Each function runs in the browser through
// page.evaluate, so it is self-contained: pure DOM geometry and computed styles, test code only.

/** WCAG AA text contrast on every element with its own text, against what is painted behind it. */
export const contrastFaults = () => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const rgba = (c: string): [number, number, number, number] => {
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
  };
  const over = (top: number[], bot: number[]) => [0, 1, 2].map(k => top[k]! * top[3]! + bot[k]! * (1 - top[3]!)).concat(1);
  const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!); };
  const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const faults: string[] = []; let checked = 0, skipped = 0;
  for (const el of document.querySelectorAll<HTMLElement>('.pg *')) {
    if (el.closest('svg')) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
    if (!own) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const s = getComputedStyle(el); if (s.visibility === 'hidden' || +s.opacity === 0) continue;
    // What is behind: background colours up the tree until one is opaque. A picture or gradient behind is skipped.
    const layers: number[][] = []; let complex = false;
    for (let a: HTMLElement | null = el; a; a = a.parentElement) {
      const as = getComputedStyle(a);
      if (as.backgroundImage !== 'none') { complex = true; break; }
      const b = rgba(as.backgroundColor); if (b[3] > 0) layers.push(b);
      if (b[3] >= 1) break;
    }
    if (complex) { skipped++; continue; }
    let bg = [255, 255, 255, 1];
    for (const l of layers.reverse()) bg = over(l, bg);
    const fg = over(rgba(s.color), bg);
    const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const got = ratio(fg, bg); checked++;
    if (got < need - 0.005) faults.push(`contrast: ${el.tagName.toLowerCase()}.${el.className} "${el.textContent!.trim().slice(0, 30)}" ${got.toFixed(2)} < ${need}`);
  }
  return { faults, checked, skipped };
};

/** Geometry: nothing wider than its box (or taller where overflow is hidden), no overlapping sibling boxes unless one
 * is an overlay layer (absolutely placed or decorative), and no text outside the viewport. */
export const geometryFaults = () => {
  const faults: string[] = [];
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
  const deco = (el: Element) => !!el.closest('[aria-hidden="true"],svg');
  const hasText = (el: Element) => [...el.querySelectorAll('*')].concat(el).some(e => !deco(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim()));
  const all = [...document.querySelectorAll<HTMLElement>('.pg, .pg *')].filter(el => !(el instanceof SVGElement));
  for (const el of all) {
    if (deco(el)) continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.display === 'contents') continue;
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) faults.push(`overflow-x: ${name(el)} ${el.scrollWidth} > ${el.clientWidth}`);
    if (/hidden|clip/.test(s.overflowY) && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1 && hasText(el)) faults.push(`clipped: ${name(el)} ${el.scrollHeight} > ${el.clientHeight}`);
    // Overlap between visible in-flow siblings.
    const kids = [...el.children].filter((k): k is HTMLElement => {
      if (!(k instanceof HTMLElement) || deco(k)) return false;
      const ks = getComputedStyle(k);
      if (ks.display === 'none' || ks.display === 'contents' || ks.visibility === 'hidden' || /absolute|fixed/.test(ks.position)) return false;
      const r = k.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5;
    });
    const rs = kids.map(k => k.getBoundingClientRect());
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i]!, b = rs[j]!;
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 1.5 && oy > 1.5) faults.push(`overlap: ${name(kids[i]!)} × ${name(kids[j]!)} (${Math.round(ox)}×${Math.round(oy)} px) in ${name(el)}`);
    }
  }
  const vw = document.documentElement.clientWidth;
  const walker = document.createTreeWalker(document.querySelector('.pg')!, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent!.trim() || deco(n.parentElement!)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.width > 0 && (r.left < -0.5 || r.right > vw + 0.5)) { faults.push(`text off screen: "${n.textContent!.trim().slice(0, 30)}" in ${name(n.parentElement!)} (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`); break; }
  }
  return faults;
};

/** Palette: every colour the page paints is a neutral, in the brand hue family, or the one harmony colour.
 * Hues are compared in OKLCH; a colour under `neutral` chroma counts as neutral. */
export const paletteFaults = (o: { brand: number; harmony: number | null; tol: number; neutral: number }) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const toLch = (str: string): [number, number, number, number] | null => {
    const m = /^oklch\(\s*([\d.]+%?|none)\s+([\d.]+|none)\s+([\d.-]+|none)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(str.trim());
    if (m) {
      const a = m[4] ? (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]) : 1;
      return [m[1] === 'none' ? 0 : parseFloat(m[1]!) * (m[1]!.endsWith('%') ? 1 : 100), m[2] === 'none' ? 0 : +m[2]!, m[3] === 'none' ? 0 : +m[3]!, a];
    }
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = str; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const r = f(d[0]!), g = f(d[1]!), b = f(d[2]!);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s;
    return [(0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s) * 100, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360, d[3]! / 255];
  };
  const dist = (a: number, b: number) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return Math.min(d, 360 - d); };
  const ok = (c: [number, number, number, number]) => c[3] < 0.08 || c[1] < o.neutral || dist(c[2], o.brand) <= o.tol || (o.harmony != null && dist(c[2], o.harmony) <= o.tol)
    // Between the brand and the harmony colour on the shorter arc (color-mix of the two).
    || (o.harmony != null && dist(c[2], o.brand) + dist(c[2], o.harmony) <= dist(o.brand, o.harmony) + 1);
  const bad = new Map<string, string>();
  const take = (where: string, v: string) => {
    for (const tok of v.match(/(?:oklch|oklab|rgba?|color|hsla?)\([^()]*\)|#[0-9a-f]{3,8}\b/gi) ?? []) {
      const c = toLch(tok); if (c && !ok(c)) bad.set(`${tok}`, where);
    }
  };
  for (const el of document.querySelectorAll<Element>('.pg, .pg *')) {
    const s = getComputedStyle(el), w = `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ')[0]}`;
    if (el instanceof SVGElement) { if (s.fill !== 'none') take(w + ' fill', s.fill); if (s.stroke !== 'none') take(w + ' stroke', s.stroke); continue; }
    if (s.display === 'none') continue;
    take(w + ' color', s.color);
    take(w + ' background', s.backgroundColor);
    if (s.backgroundImage !== 'none') take(w + ' gradient', s.backgroundImage);
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') take(w + ' border', s[`border${side}Color`]);
    if (s.boxShadow !== 'none') take(w + ' shadow', s.boxShadow);
    if (s.textShadow !== 'none') take(w + ' text-shadow', s.textShadow);
  }
  return [...bad].map(([c, w]) => `palette: ${c} at ${w}`);
};
