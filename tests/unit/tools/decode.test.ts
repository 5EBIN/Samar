import { describe, expect, it } from 'vitest';
import { b64decode, b64encode, decode, decodeJwt, SAMPLES, urlCode } from '@/tools/decode/tool';
import { fakeCtx } from '../../helpers-tools';

const td = (b: Uint8Array) => new TextDecoder().decode(b);
const jwt = (h: object, p: object) => [b64encode(JSON.stringify(h)), b64encode(JSON.stringify(p)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'), 'sig'].join('.');

describe('JWT, Base64 and URL decoder', () => {
  it('Base64 round-trips UTF-8, and decodes URL-safe, unpadded and wrapped input', () => {
    expect(b64encode(SAMPLES.b64)).toBe('RmlsZXMgbmV2ZXIgbGVhdmUgdGhpcyB0YWIg4pyT');
    expect(b64decode('RmlsZXMgbmV2ZXIgbGVhdmUgdGhpcyB0YWIg4pyT')).toBe(SAMPLES.b64);
    expect(b64decode('Pz8_\nPz8-')).toBe('?????>');
    expect(b64decode('YQ')).toBe('a');
  });
  it('refuses bad Base64 and binary results', () => {
    expect(() => b64decode('ab$c')).toThrow('not valid Base64');
    expect(() => b64decode('abcde')).toThrow('not valid Base64');
    expect(() => b64decode('/w==')).toThrow('binary data');
  });
  it('decodes the sample JWT with its times and expiry', () => {
    const j = decodeJwt(SAMPLES.jwt, 1765301000);
    expect(j.header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(j.payload).toMatchObject({ sub: 'user_42', name: 'Aisha', role: 'admin' });
    expect(j.times).toEqual([['iat', 1765300000], ['exp', 1765303600]]);
    expect(j.status).toBe('valid');
    expect(decodeJwt(SAMPLES.jwt, 1765303601).status).toBe('expired');
  });
  it('handles nbf in the future, no exp, URL-safe parts and bad tokens', () => {
    expect(decodeJwt(jwt({ alg: 'none' }, { nbf: 2e9, n: '??>' }), 1e9).status).toBe('not-yet');
    expect(decodeJwt(jwt({ alg: 'none' }, { n: '??>' })).status).toBeUndefined();
    expect(decodeJwt(jwt({}, { iat: 'soon' })).times).toEqual([]);
    expect(() => decodeJwt('abc')).toThrow('three parts');
    expect(() => decodeJwt('a.b.c.d')).toThrow('three parts');
    expect(() => decodeJwt('e30.bm90IGpzb24.x')).toThrow('payload is not Base64-encoded JSON');
    expect(() => decodeJwt('e30.WzFd.x')).toThrow('payload is not a JSON object');
  });
  it('URL encodes and decodes, and lists query parameters', () => {
    const e = urlCode(SAMPLES.url, 'enc');
    expect(e.text).toBe('https%3A%2F%2Fexample.com%2Fsearch%3Fq%3Dcompress%20pdf%26lang%3Dar%26ref%3Dhome%20page');
    expect(e.params).toEqual([['q', 'compress pdf'], ['lang', 'ar'], ['ref', 'home page']]);
    expect(urlCode(e.text, 'dec').text).toBe(SAMPLES.url);
    expect(urlCode('a%20b', 'dec')).toEqual({ text: 'a b', params: [] });
    expect(() => urlCode('%E0%A4%A', 'dec')).toThrow('not valid URL encoding');
  });
  it('pipeline: jwt.json with a warning, encoded and decoded text', async () => {
    const j = await decode.pipeline(fakeCtx({}), [], { mode: 'jwt', text: SAMPLES.jwt });
    expect(j.kind).toBe('warn');
    expect(JSON.parse(td(j.files[0]!.bytes)).payload.sub).toBe('user_42');
    const b = await decode.pipeline(fakeCtx({}), [], { mode: 'b64', dir: 'enc', text: 'hi' });
    expect([b.files[0]!.name, td(b.files[0]!.bytes)]).toEqual(['encoded.txt', 'aGk=']);
    const u = await decode.pipeline(fakeCtx({}), [], { mode: 'url', text: 'a%2Fb' });
    expect(td(u.files[0]!.bytes)).toBe('a/b');
    await expect(decode.pipeline(fakeCtx({}), [], { mode: 'b64', text: ' ' })).rejects.toThrow('Paste some text');
  });
});
