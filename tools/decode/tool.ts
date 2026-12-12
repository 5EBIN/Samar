// JWT, Base64 and URL decoder (the demo's tool). Everything runs in the tab; tokens are never stored or sent.
// JWTs are decoded, not verified: the page says so.
import { z } from 'zod';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAX_TEXT = 1048576;
export const SAMPLES = {
  jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzQyIiwibmFtZSI6IkFpc2hhIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzY1MzAwMDAwLCJleHAiOjE3NjUzMDM2MDB9.c2lnbmF0dXJl',
  b64: 'Files never leave this tab ✓',
  url: 'https://example.com/search?q=compress pdf&lang=ar&ref=home page',
} as const;
export type Mode = keyof typeof SAMPLES;
export type Dir = 'enc' | 'dec';

export function b64encode(s: string): string {
  let x = '';
  for (const c of new TextEncoder().encode(s)) x += String.fromCharCode(c);
  return btoa(x);
}
/** Standard or URL-safe Base64, with or without padding and line breaks, to UTF-8 text. */
export function b64decode(s: string): string {
  const t = s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]*$/.test(t) || t.length % 4 === 1) throw new ToolError('That is not valid Base64.');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0))); }
  catch { throw new ToolError('That Base64 decodes to binary data, not text.'); }
}

export type Jwt = { header: Record<string, unknown>; payload: Record<string, unknown>; times: [string, number][]; status?: 'expired' | 'valid' | 'not-yet' };
export function decodeJwt(token: string, now = Date.now() / 1000): Jwt {
  const p = token.trim().split('.');
  if (p.length < 2 || p.length > 3) throw new ToolError('A JWT has three parts separated by dots.');
  const part = (s: string, what: string) => {
    let v: unknown;
    try { v = JSON.parse(b64decode(s)); } catch { throw new ToolError(`The ${what} is not Base64-encoded JSON.`); }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ToolError(`The ${what} is not a JSON object.`);
    return v as Record<string, unknown>;
  };
  const header = part(p[0]!, 'header'), payload = part(p[1]!, 'payload');
  const times = (['iat', 'nbf', 'exp'] as const).flatMap(k => (typeof payload[k] === 'number' && Number.isFinite(payload[k]) ? [[k, payload[k]] as [string, number]] : []));
  const exp = payload.exp, nbf = payload.nbf;
  const status = typeof exp === 'number' && exp < now ? 'expired' : typeof nbf === 'number' && nbf > now ? 'not-yet' : typeof exp === 'number' ? 'valid' : undefined;
  return { header, payload, times, ...(status ? { status } : {}) };
}

export function urlCode(v: string, dir: Dir): { text: string; params: [string, string][] } {
  let text: string;
  if (dir === 'enc') text = encodeURIComponent(v);
  else { try { text = decodeURIComponent(v); } catch { throw new ToolError('That is not valid URL encoding.'); } }
  let params: [string, string][] = [];
  try { params = [...new URL(dir === 'enc' ? v : text).searchParams]; } catch { /* not a URL: no parameters to list */ }
  return { text, params };
}

export const Options = z.object({
  mode: z.enum(['jwt', 'b64', 'url']),
  dir: z.enum(['enc', 'dec']).default('dec'),
  text: z.string().max(MAX_TEXT).optional(),
}).strict();
export type Options = z.input<typeof Options>;

export const decode: ToolDef<Options> = {
  id: 'decode',
  engines: [],
  accepts: ['text/', '.txt', '.jwt'],
  limits: { maxBytes: MAX_TEXT, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const v = (files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? '')).trim();
    if (!v) throw new ToolError('Paste some text.');
    const te = new TextEncoder();
    if (o.mode === 'jwt') {
      const j = decodeJwt(v);
      return { files: [{ name: 'jwt.json', type: 'application/json', bytes: te.encode(JSON.stringify({ header: j.header, payload: j.payload }, null, 2)) }], message: 'Decoded. The signature is not verified.', kind: 'warn' };
    }
    const text = o.mode === 'b64' ? (o.dir === 'enc' ? b64encode(v) : b64decode(v)) : urlCode(v, o.dir).text;
    return { files: [{ name: o.dir === 'enc' ? 'encoded.txt' : 'decoded.txt', type: 'text/plain', bytes: te.encode(text) }], message: o.dir === 'enc' ? 'Encoded.' : 'Decoded.' };
  },
};
