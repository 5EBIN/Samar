// QR code generator: a link, text or Wi-Fi login. qrcode-generator gives the module grid in the worker;
// the SVG is drawn here from the grid (one path, no markup from the library) and the PNG by the canvas engine.
import { z } from 'zod';
import { CAPACITY, type Ecc } from '@/engines/qrcode-generator';
import { ToolError, type Ctx, type ToolDef, type ToolResult } from '../types';

export const MARGIN = 4;
export const PNG_TARGET = 1024;
export type Wifi = { ssid: string; password: string; security: 'WPA' | 'WEP' | 'nopass'; hidden?: boolean };
export type QrContent = { kind: 'text'; text: string } | ({ kind: 'wifi' } & Wifi);

/** Wi-Fi login in the de-facto WIFI: format; \ ; , : and " are escaped as the format requires. */
export function wifiText(w: Wifi): string {
  const e = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  if (!w.ssid) throw new ToolError('Add the network name.');
  return `WIFI:T:${w.security};S:${e(w.ssid)};${w.security === 'nopass' ? '' : `P:${e(w.password)};`}${w.hidden ? 'H:true;' : ''};`;
}
export const contentText = (c: QrContent) => c.kind === 'text' ? c.text : wifiText(c);

export type Qr = { n: number; cells: Uint8Array; version: number; chars: number; bytes: number };
export async function makeQr(ctx: Ctx, c: QrContent, ecc: Ecc): Promise<Qr> {
  const text = contentText(c);
  if (!text) throw new ToolError('Add a link or some text.');
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > CAPACITY[ecc]) throw new ToolError(`Too much text for a QR code: ${bytes.length.toLocaleString('en')} bytes, and ${CAPACITY[ecc].toLocaleString('en')} fit at this error correction.`);
  const r = await ctx.run('qrcode-generator', { op: 'matrix', bytes, ecc });
  return { ...r, chars: [...text].length, bytes: bytes.length };
}

/** One path for all dark modules: each run of dark cells in a row is one rectangle. Coordinates include the margin. */
export function qrPath(q: Pick<Qr, 'n' | 'cells'>, margin = MARGIN): string {
  let d = '';
  for (let r = 0; r < q.n; r++) {
    for (let c = 0; c < q.n;) {
      if (!q.cells[r * q.n + c]) { c++; continue; }
      let e = c; while (e < q.n && q.cells[r * q.n + e]) e++;
      d += `M${c + margin} ${r + margin}h${e - c}v1h${c - e}z`;
      c = e;
    }
  }
  return d;
}
export function qrSvg(q: Pick<Qr, 'n' | 'cells'>, margin = MARGIN): string {
  const s = q.n + 2 * margin;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s * 8}" height="${s * 8}" shape-rendering="crispEdges">`
    + `<rect width="${s}" height="${s}" fill="#fff"/><path fill="#000" d="${qrPath(q, margin)}"/></svg>\n`;
}
/** Whole pixels per module, as close to 1024 px as fits. */
export const pngScale = (n: number, margin = MARGIN) => Math.max(1, Math.floor(PNG_TARGET / (n + 2 * margin)));

const Options = z.object({
  ecc: z.enum(['L', 'M', 'Q', 'H']).default('M'),
  format: z.enum(['svg', 'png']).default('svg'),
  text: z.string().max(10_000).optional(),
  wifi: z.object({ ssid: z.string().max(64), password: z.string().max(128), security: z.enum(['WPA', 'WEP', 'nopass']), hidden: z.boolean().optional() }).strict().optional(),
}).strict();
type Options = z.input<typeof Options>;

export const qr: ToolDef<Options> = {
  id: 'qr',
  engines: ['qrcode-generator', 'canvas'],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(ctx, files, opts): Promise<ToolResult> {
    if (files.length) throw new ToolError('This tool takes text, not files.');
    const o = Options.parse(opts);
    const q = await makeQr(ctx, o.wifi ? { kind: 'wifi', ...o.wifi } : { kind: 'text', text: o.text ?? '' }, o.ecc);
    const file = o.format === 'svg'
      ? { name: 'qr-code.svg', type: 'image/svg+xml', bytes: new TextEncoder().encode(qrSvg(q)) }
      : { name: 'qr-code.png', type: 'image/png', bytes: (await ctx.run('canvas', { op: 'grid', cells: q.cells, n: q.n, scale: pngScale(q.n), margin: MARGIN })).bytes! };
    return { files: [file], message: `${q.n}×${q.n} modules.`, stats: { modules: q.n, version: q.version } };
  },
};
