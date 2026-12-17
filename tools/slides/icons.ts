// The landing page's card icons (Lucide, engines/sitegen/icon-data.ts) on slides (Sebin, 12-17: "the smart components
// not in ppt like in landing page"). Each icon's SVG elements are turned into plain stroked outlines in slide pixels,
// so the preview, the HTML deck, the PDF and the PowerPoint file draw them the same way the artwork is drawn (art.ts).
// Which icon a card gets is chosen as on the landing page, by keyword rules over the card's words (icons.ts); no model
// takes part, and an icon never decides a layout.
import { ICON_NODES } from '@/engines/sitegen/icon-data';
import { KEYWORD_MIN, keywordIcons } from '@/engines/sitegen/icons';
import type { ArtShape } from './art';

type Pt = [number, number];

/** Every subpath of an SVG path as points (all commands, relative or absolute; curves and arcs flattened). A closed
 *  subpath ends with its first point again, so a stroke draws its last side. */
export function flattenPath(d: string): Pt[][] {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g) ?? [];
  const out: Pt[][] = [];
  let cur: Pt[] = [], i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, qx = 0, qy = 0, last = '';
  const num = () => Number(tok[i++]);
  const isNum = () => i < tok.length && !/^[a-zA-Z]$/.test(tok[i]!);
  const cubic = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    for (let k = 1; k <= 12; k++) {
      const t = k / 12, u = 1 - t;
      cur.push([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
    }
    cx = x2; cy = y2; x = x3; y = y3;
  };
  const quad = (x1: number, y1: number, x2: number, y2: number) => {
    for (let k = 1; k <= 10; k++) { const t = k / 10, u = 1 - t; cur.push([u * u * x + 2 * u * t * x1 + t * t * x2, u * u * y + 2 * u * t * y1 + t * t * y2]); }
    qx = x1; qy = y1; x = x2; y = y2;
  };
  const arc = (rx: number, ry: number, phi: number, large: number, sweep: number, x2: number, y2: number) => {
    // SVG implementation notes, F.6.5: endpoint to centre parameterisation.
    if (!rx || !ry) { cur.push([x2, y2]); x = x2; y = y2; return; }
    rx = Math.abs(rx); ry = Math.abs(ry);
    const p = (phi * Math.PI) / 180, cs = Math.cos(p), sn = Math.sin(p);
    const dx = (x - x2) / 2, dy = (y - y2) / 2, x1p = cs * dx + sn * dy, y1p = -sn * dx + cs * dy;
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const num2 = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num2 / den));
    const cxp = co * ((rx * y1p) / ry), cyp = co * (-(ry * x1p) / rx);
    const ccx = cs * cxp - sn * cyp + (x + x2) / 2, ccy = sn * cxp + cs * cyp + (y + y2) / 2;
    const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
    const n = Math.max(4, Math.ceil(Math.abs(dt) / (Math.PI / 12)));
    for (let k = 1; k <= n; k++) {
      const t = t1 + (dt * k) / n;
      cur.push([ccx + rx * Math.cos(t) * cs - ry * Math.sin(t) * sn, ccy + rx * Math.cos(t) * sn + ry * Math.sin(t) * cs]);
    }
    x = x2; y = y2;
  };
  while (i < tok.length) {
    if (/^[a-zA-Z]$/.test(tok[i]!)) cmd = tok[i++]!;
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') {
      if (cur.length) { cur.push([sx, sy]); out.push(cur); }
      cur = []; x = sx; y = sy; last = 'Z'; cmd = '';
      continue;
    }
    if (!isNum()) { i++; continue; }
    switch (C) {
      case 'M': if (cur.length > 1) out.push(cur); x = num() + ox; y = num() + oy; sx = x; sy = y; cur = [[x, y]]; cmd = rel ? 'l' : 'L'; break;
      case 'L': x = num() + ox; y = num() + oy; cur.push([x, y]); break;
      case 'H': x = num() + (rel ? x : 0); cur.push([x, y]); break;
      case 'V': y = num() + (rel ? y : 0); cur.push([x, y]); break;
      case 'C': { const a = num() + ox, b = num() + oy, c2 = num() + ox, d2 = num() + oy, e = num() + ox, f = num() + oy; cubic(a, b, c2, d2, e, f); break; }
      case 'S': {
        const [a, b] = last === 'C' || last === 'S' ? [2 * x - cx, 2 * y - cy] : [x, y];
        const c2 = num() + ox, d2 = num() + oy, e = num() + ox, f = num() + oy; cubic(a, b, c2, d2, e, f); break;
      }
      case 'Q': { const a = num() + ox, b = num() + oy, e = num() + ox, f = num() + oy; quad(a, b, e, f); break; }
      case 'T': { const [a, b] = last === 'Q' || last === 'T' ? [2 * x - qx, 2 * y - qy] : [x, y]; const e = num() + ox, f = num() + oy; quad(a, b, e, f); break; }
      case 'A': { const rx = num(), ry = num(), ph = num(), la = num(), sw = num(), e = num() + ox, f = num() + oy; arc(rx, ry, ph, la, sw, e, f); break; }
      default: i++;
    }
    last = C;
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

const ring = (cx: number, cy: number, rx: number, ry: number, n = 32): Pt[] => Array.from({ length: n + 1 }, (_, k) => [cx + Math.cos((k / n) * 2 * Math.PI) * rx, cy + Math.sin((k / n) * 2 * Math.PI) * ry]);
function rectRing(a: Record<string, string>): Pt[] {
  const x = +(a.x ?? 0), y = +(a.y ?? 0), w = +(a.width ?? 0), h = +(a.height ?? 0), r = Math.min(+(a.rx ?? a.ry ?? 0), w / 2, h / 2);
  if (r <= 0) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
  const out: Pt[] = [], corner = (ccx: number, ccy: number, a0: number) => { for (let k = 0; k <= 6; k++) { const t = a0 + (k / 6) * Math.PI / 2; out.push([ccx + Math.cos(t) * r, ccy + Math.sin(t) * r]); } };
  corner(x + w - r, y + r, -Math.PI / 2); corner(x + w - r, y + h - r, 0); corner(x + r, y + h - r, Math.PI / 2); corner(x + r, y + r, Math.PI);
  out.push(out[0]!);
  return out;
}

/** An icon's outlines on its 24 × 24 grid. */
export function iconRuns(name: string): Pt[][] {
  const nodes = ICON_NODES[name];
  if (!nodes) return [];
  return nodes.flatMap(([tag, a]): Pt[][] => {
    switch (tag) {
      case 'path': return flattenPath(a.d ?? '');
      case 'circle': return [ring(+(a.cx ?? 0), +(a.cy ?? 0), +(a.r ?? 0), +(a.r ?? 0))];
      case 'ellipse': return [ring(+(a.cx ?? 0), +(a.cy ?? 0), +(a.rx ?? 0), +(a.ry ?? 0))];
      case 'rect': return [rectRing(a)];
      case 'line': return [[[+(a.x1 ?? 0), +(a.y1 ?? 0)], [+(a.x2 ?? 0), +(a.y2 ?? 0)]]];
      case 'polyline': case 'polygon': {
        const v = (a.points ?? '').trim().split(/[\s,]+/).map(Number), pts: Pt[] = [];
        for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k]!, v[k + 1]!]);
        return [tag === 'polygon' && pts.length ? [...pts, pts[0]!] : pts];
      }
      default: return [];
    }
  }).map(r => (r.length === 1 ? [r[0]!, [r[0]![0] + 0.01, r[0]![1]] as Pt] : r)).filter(r => r.length > 1);
}

/** An icon drawn in a size × size box at (x, y), in the icon's 2 px round stroke scaled to the box. */
export function iconShapes(name: string, x: number, y: number, size: number, colour: string): ArtShape[] {
  const k = size / 24;
  return iconRuns(name).map(r => ({ rings: [r.map(([px, py]) => [x + px * k, y + py * k] as Pt)], stroke: colour, strokeWidth: Math.max(1.5, 2 * k) }));
}

/** One icon per card, all different, by keyword rules only (as the landing page without its blink hint), or null
 *  when any card has none: the cards then show no icon tiles, as the landing page does. */
export function cardIcons(cards: readonly (readonly [string, string])[]): string[] | null {
  if (!cards.length) return null;
  const used = new Set<string>(), out: string[] = [];
  for (const [h, b] of cards) {
    const pick = keywordIcons(h, b, null).filter(x => x.score >= KEYWORD_MIN && ICON_NODES[x.name]).map(x => x.name).find(n => !used.has(n));
    if (!pick) return null;
    used.add(pick); out.push(pick);
  }
  return out;
}
