import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkPassword, decryptBytes, decryptText, encrypt, encryptBytes, encryptText, fromB64, ITERATIONS, plainName, toB64 } from '@/tools/encrypt/tool';
import { pwBits, strength } from '@/lib/password';
import { fakeCtx, inFile } from '../../helpers-tools';

const PW = 'correct horse battery';
const enc = (s: string) => new TextEncoder().encode(s);

// The demo's own encBytes, verbatim apart from types, to prove its files open here.
async function demoEnc(data: Uint8Array, pw: string) {
  const s = webcrypto.subtle, salt = webcrypto.getRandomValues(new Uint8Array(16)), iv = webcrypto.getRandomValues(new Uint8Array(12));
  const k = await s.importKey('raw', enc(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await s.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const ct = new Uint8Array(await s.encrypt({ name: 'AES-GCM', iv }, key, data)), o = new Uint8Array(34 + ct.length);
  o.set(enc('LKENC1'), 0); o.set(salt, 6); o.set(iv, 22); o.set(ct, 34); return o;
}

describe('Encrypt a file or text', () => {
  it('round trip: same bytes back; header, salt and IV fresh each time; 600,000 rounds', async () => {
    const data = webcrypto.getRandomValues(new Uint8Array(5000));
    const a = await encryptBytes(data, PW), b = await encryptBytes(data, PW);
    expect(new TextDecoder().decode(a.slice(0, 6))).toBe('LKENC1');
    expect(a.length).toBe(34 + 5000 + 16);
    expect(toB64(a.slice(6, 34))).not.toBe(toB64(b.slice(6, 34)));
    expect(await decryptBytes(a, PW)).toEqual(data);
    expect(ITERATIONS).toBe(600_000);
  });
  it('opens files locked by the demo', async () => {
    expect(new TextDecoder().decode(await decryptBytes(await demoEnc(enc('from the demo'), PW), PW))).toBe('from the demo');
  });
  it('wrong password, a changed byte, a short or foreign file: plain messages', async () => {
    const a = await encryptBytes(enc('secret'), PW);
    await expect(decryptBytes(a, 'wrong password')).rejects.toThrow('Wrong password, or the file was changed.');
    const t = a.slice(); t[40]! ^= 1;
    await expect(decryptBytes(t, PW)).rejects.toThrow('Wrong password');
    const h = a.slice(); h[10]! ^= 1;
    await expect(decryptBytes(h, PW)).rejects.toThrow('Wrong password');
    await expect(decryptBytes(a.slice(0, 40), PW)).rejects.toThrow('too short');
    await expect(decryptBytes(enc('PK\u0003\u0004 a zip'), PW)).rejects.toThrow('not encrypted with this tool');
  });
  it('text: Base64 block round trip, URL-safe and wrapped blocks read, binary refused as text', async () => {
    const b = await encryptText('مرحبا 👋', PW);
    expect(await decryptText(b, PW)).toBe('مرحبا 👋');
    const url = b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(await decryptText(url.replace(/(.{20})/g, '$1\n'), PW)).toBe('مرحبا 👋');
    await expect(decryptText('not base64 !!', PW)).rejects.toThrow('not an encrypted block');
    expect(() => fromB64('')).toThrow();
    const bin = toB64(await encryptBytes(new Uint8Array([0xff, 0xfe, 0x00]), PW));
    await expect(decryptText(bin, PW)).rejects.toThrow('holds a file, not text');
  });
  it('passwords: at least 8 characters, repeats must match; strength guide', () => {
    expect(() => checkPassword('short')).toThrow('at least 8');
    expect(() => checkPassword('long enough', 'long enoug')).toThrow('do not match');
    expect(() => checkPassword('long enough', 'long enough')).not.toThrow();
    expect(strength(pwBits('password')).word).toBe('Weak');
    expect(strength(pwBits('correct-horse-battery-staple')).word).toBe('Strong');
    expect(plainName('report.pdf.lkenc')).toBe('report.pdf');
    expect(plainName('.lkenc')).toBe('decrypted');
  });
  it('pipeline: encrypts any file to .lkenc and back; text mode; limits', async () => {
    const e = await encrypt.pipeline(fakeCtx({}), [inFile('photo.HEIC', enc('img'), 'image/heic')], { mode: 'encrypt', password: PW });
    expect(e.files[0]!.name).toBe('photo.HEIC.lkenc');
    const d = await encrypt.pipeline(fakeCtx({}), [inFile('photo.HEIC.lkenc', e.files[0]!.bytes)], { mode: 'decrypt', password: PW });
    expect([d.files[0]!.name, new TextDecoder().decode(d.files[0]!.bytes)]).toEqual(['photo.HEIC', 'img']);
    const t = await encrypt.pipeline(fakeCtx({}), [], { mode: 'encrypt', password: PW, text: 'hi' });
    expect(await decryptText(new TextDecoder().decode(t.files[0]!.bytes), PW)).toBe('hi');
    await expect(encrypt.pipeline(fakeCtx({}), [inFile('a.txt', enc('x'))], { mode: 'decrypt', password: PW })).rejects.toThrow('not a supported');
    await expect(encrypt.pipeline(fakeCtx({}), [], { mode: 'encrypt', password: 'short', text: 'x' })).rejects.toThrow('at least 8');
  });
});
