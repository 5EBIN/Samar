// Encrypt a file or text with a password: PBKDF2-SHA-256 (600,000 rounds) makes an AES-256-GCM key, through the
// browser's own Web Crypto. No library. The .lkenc format is the demo's, byte for byte, so files locked there open here:
//   "LKENC1" (6 bytes) | salt (16) | IV (12) | ciphertext with the 16-byte GCM tag.
import { z } from 'zod';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const MAGIC = new TextEncoder().encode('LKENC1');
export const ITERATIONS = 600_000;
export const MIN_PASSWORD = 8;
export const MAX_BYTES = 500 * 1024 * 1024;
export const SAMPLE = 'Wi-Fi: Office-Guest / password: correct-horse-battery-staple (sample)';
const HEAD = 6 + 16 + 12, TAG = 16;

const subtle = () => {
  if (!globalThis.crypto?.subtle) throw new ToolError('Encryption needs a secure (https) page.');
  return globalThis.crypto.subtle;
};
async function key(pw: string, salt: Uint8Array) {
  const s = subtle();
  const k = await s.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return s.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export function checkPassword(pw: string, repeat?: string) {
  if ([...pw].length < MIN_PASSWORD) throw new ToolError('Use at least 8 characters; a passphrase of 4+ words is better.');
  if (repeat !== undefined && pw !== repeat) throw new ToolError('The passwords do not match.');
}

export async function encryptBytes(data: Uint8Array, pw: string): Promise<Uint8Array> {
  if (data.length > MAX_BYTES) throw new ToolError('Over 500 MB: too large for this tab.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, await key(pw, salt), data as BufferSource));
  const o = new Uint8Array(HEAD + ct.length);
  o.set(MAGIC, 0); o.set(salt, 6); o.set(iv, 22); o.set(ct, HEAD);
  return o;
}
export const isLkenc = (u: Uint8Array) => u.length >= MAGIC.length && MAGIC.every((b, i) => u[i] === b);
export async function decryptBytes(u: Uint8Array, pw: string): Promise<Uint8Array> {
  if (!isLkenc(u)) throw new ToolError('This file was not encrypted with this tool.');
  if (u.length < HEAD + TAG) throw new ToolError('This file is damaged: it is too short.');
  const k = await key(pw, u.slice(6, 22));
  try { return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: u.slice(22, HEAD) }, k, u.slice(HEAD))); }
  catch { throw new ToolError('Wrong password, or the file was changed.'); }
}

export function toB64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return btoa(s);
}
/** Reads a pasted block: standard or URL-safe Base64, spaces and line breaks ignored. */
export function fromB64(t: string): Uint8Array {
  const c = t.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!c || !/^[A-Za-z0-9+/]*={0,2}$/.test(c) || c.replace(/=+$/, '').length % 4 === 1) throw new ToolError('That is not an encrypted block from this tool.');
  const raw = atob(c.replace(/=+$/, '') + '='.repeat((4 - c.replace(/=+$/, '').length % 4) % 4));
  return Uint8Array.from(raw, ch => ch.charCodeAt(0));
}
export const encryptText = async (t: string, pw: string) => toB64(await encryptBytes(new TextEncoder().encode(t), pw));
export async function decryptText(block: string, pw: string): Promise<string> {
  const out = await decryptBytes(fromB64(block), pw);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(out); }
  catch { throw new ToolError('This block holds a file, not text. Decrypt the .lkenc file instead.'); }
}
/** The decrypted file's name: the .lkenc name without its extension. */
export const plainName = (n: string) => n.replace(/\.lkenc$/i, '') || 'decrypted';

const Options = z.object({ mode: z.enum(['encrypt', 'decrypt']), password: z.string().max(1024), text: z.string().max(MAX_BYTES).optional() }).strict();
type Options = z.infer<typeof Options>;

export const encrypt: ToolDef<Options> = {
  id: 'encrypt',
  engines: [],
  // Encrypting takes any file (checked by size in the pipeline); decrypting takes a .lkenc file.
  accepts: ['.lkenc'],
  limits: { maxBytes: MAX_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    const o = Options.parse(opts);
    if (files.length > 1) throw new ToolError('At most 1 file.');
    if (o.mode === 'decrypt' && files[0]) checkInput(this, files);
    if (o.mode === 'encrypt') checkPassword(o.password);
    const f = files[0];
    if (f) {
      if (o.mode === 'encrypt') {
        const out = await encryptBytes(new Uint8Array(f.bytes), o.password);
        return { files: [{ name: f.name + '.lkenc', type: 'application/octet-stream', bytes: out }], message: `Encrypted ${f.name}.`, stats: { bytes: out.length } };
      }
      const out = await decryptBytes(new Uint8Array(f.bytes), o.password);
      return { files: [{ name: plainName(f.name), type: 'application/octet-stream', bytes: out }], message: 'Decrypted.', stats: { bytes: out.length } };
    }
    if (!o.text) throw new ToolError(o.mode === 'encrypt' ? 'Add a file or some text first.' : 'Add a .lkenc file or an encrypted block.');
    const t = o.mode === 'encrypt' ? await encryptText(o.text, o.password) : await decryptText(o.text, o.password);
    return { files: [{ name: o.mode === 'encrypt' ? 'encrypted.txt' : 'decrypted.txt', type: 'text/plain', bytes: new TextEncoder().encode(t) }], message: o.mode === 'encrypt' ? 'Encrypted.' : 'Decrypted.' };
  },
};
