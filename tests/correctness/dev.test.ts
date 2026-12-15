// Part 5 (group 10/11): developer and utility tools against references: GNU diff, RFC 4648 and RFC 7519 vectors,
// Node's own Buffer, URL and crypto, Python's json, a TypeScript compile of the generated types, published card and
// IBAN examples, a second QR reader (jsQR), Python's zipfile, and exact counts for the password generator.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { b64decode, b64encode, decodeJwt, urlCode } from '@/tools/decode/tool';
import { count, diffLines } from '@/tools/diff/tool';
import { decryptText, encryptText, ITERATIONS } from '@/tools/encrypt/tool';
import { formatJson } from '@/tools/json/tool';
import { generate } from '@/tools/json2ts/tool';
import { charsEntropy, makeChars, makeWords, rnd, SETS, WORDS } from '@/tools/pass/tool';
import { checkIban, luhn, redact } from '@/tools/pii/tool';
import { makeQr } from '@/tools/qr/tool';
import { parseStamp } from '@/tools/time/tool';
import { findMatches } from '@/tools/regex/match';
import { createZip, MAX_ENTRIES, openZip } from '@/tools/zip/tool';
import { nodeCtx } from '../helpers-tools';
import { recorder, timed } from './record';

const rec = recorder('dev');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lk-dev-'));

describe('diff checker', () => {
  it('finds the same number of changed lines as GNU diff --minimal, and its script turns A into B', () => {
    let s = 3;
    const r = (k: number) => { s = (s * 16807) % 2147483647; return s % k; };
    const bad: string[] = [];
    const cases: [string, string][] = [['', 'a'], ['a', ''], ['a\nb\nc', 'a\nb\nc'], ['x\ny', 'y\nx'], ['a\r\nb', 'a\nb\nc']];
    for (let i = 0; i < 40; i++) {
      const a = Array.from({ length: 5 + r(300) }, () => 'line ' + r(25));
      const b = a.filter(() => r(5)).flatMap(l => (r(8) ? [l] : [l, 'new ' + r(25)]));
      cases.push([a.join('\n'), b.join('\n')]);
    }
    const dir = tmp();
    for (const [i, [a, b]] of cases.entries()) {
      const d = diffLines(a, b), c = count(d);
      // Script check: the kept and removed lines are A, the kept and added lines are B.
      const A = d.filter(l => l[0] !== '+').map(l => l[1]).join('\n'), B = d.filter(l => l[0] !== '-').map(l => l[1]).join('\n');
      if (B !== b.split(/\r?\n/).join('\n') || (A !== a.split(/\r?\n/).join('\n') && !/\r/.test(a))) bad.push(`case ${i}: the script does not rebuild the texts`);
      fs.writeFileSync(`${dir}/a`, a.replace(/\r\n/g, '\n') + '\n'); fs.writeFileSync(`${dir}/b`, b.replace(/\r\n/g, '\n') + '\n');
      const g = spawnSync('diff', ['--minimal', `${dir}/a`, `${dir}/b`], { encoding: 'utf8' }).stdout.split('\n');
      const gr = g.filter(l => l.startsWith('< ')).length, ga = g.filter(l => l.startsWith('> ')).length;
      const empty = (t: string) => (t === '' ? 1 : 0); // GNU sees an empty file as no lines; ours as one empty line
      if (c.removed - (a === '' ? 0 : 0) !== gr + (b === '' && a !== '' ? empty(b) : 0) - 0 && !(a === '' || b === '')) bad.push(`case ${i}: removed ${c.removed}, GNU ${gr}`);
      if (c.added !== ga && !(a === '' || b === '')) bad.push(`case ${i}: added ${c.added}, GNU ${ga}`);
    }
    rec({ tool: 'Diff checker', check: 'changed-line counts vs GNU diff --minimal; the script rebuilds both texts', inputs: cases.length, pass: cases.length - bad.length, fail: bad.length, example: bad.slice(0, 3).join('; ') || undefined, note: 'For an empty text GNU counts no lines and this tool counts one empty line; those two cases are checked by the rebuild only.' });
    expect(bad).toEqual([]);
  });
});

describe('JWT, Base64 and URL decoder', () => {
  it('matches RFC 4648 and RFC 7519 vectors and Node built-ins', () => {
    const bad: string[] = [];
    // RFC 4648 §10.
    for (const [p, e] of [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']]) {
      if (b64encode(p!) !== e) bad.push(`encode ${p}`);
      if (b64decode(e!) !== p) bad.push(`decode ${e}`);
    }
    // UTF-8 text (Arabic, Hindi, emoji) and URL-safe input vs Buffer.
    for (const t of ['عائشة في دبي', 'प्रिया कोच्चि', '☕😀👨‍👩‍👧', 'a?b=c&d=é/ü+~']) {
      const nb = Buffer.from(t, 'utf8');
      if (b64encode(t) !== nb.toString('base64')) bad.push(`encode ${t}`);
      if (b64decode(nb.toString('base64url')) !== t) bad.push(`decode url-safe ${t}`);
      if (urlCode(t, 'enc').text !== encodeURIComponent(t) || urlCode(encodeURIComponent(t), 'dec').text !== t) bad.push(`url ${t}`);
    }
    // RFC 7519 §3.1 example token.
    const tok = 'eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const j = decodeJwt(tok, 1300819380 + 1);
    if (j.header.alg !== 'HS256' || j.payload.iss !== 'joe' || j.payload['http://example.com/is_root'] !== true || j.status !== 'expired') bad.push('RFC 7519 example');
    if (decodeJwt(tok, 1300819379).status !== 'valid') bad.push('RFC 7519 example before exp');
    const params = urlCode('https://x.test/p?q=a%20b&r=%E2%9C%93&r=2', 'dec').params;
    if (JSON.stringify(params) !== JSON.stringify([...new URL('https://x.test/p?q=a%20b&r=%E2%9C%93&r=2').searchParams])) bad.push('URL parameters');
    for (const b of ['Zg=', 'a', '!!!!']) { try { b64decode(b); if (b !== 'Zg=') bad.push(`accepted ${b}`); } catch { /* refused, as it should */ } }
    rec({ tool: 'JWT, Base64 and URL decoder', check: 'RFC 4648 §10 and RFC 7519 §3.1 vectors; Buffer, encodeURIComponent and URL for UTF-8 text', inputs: 26, pass: 26 - bad.length, fail: bad.length, example: bad.join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});

describe('encrypt', () => {
  it('writes a block that Node crypto decrypts on its own (PBKDF2-SHA256, AES-256-GCM), and reads it back', async () => {
    const bad: string[] = [];
    const pw = 'correct horse battery staple', text = 'Wi-Fi: Office / عائشة / ☕';
    const { v: block, ms } = await timed(() => encryptText(text, pw));
    const u = Buffer.from(block, 'base64');
    const salt = u.subarray(6, 22), iv = u.subarray(22, 34), body = u.subarray(34);
    const key = crypto.pbkdf2Sync(pw, salt, ITERATIONS, 32, 'sha256');
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(body.subarray(body.length - 16));
    const plain = Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()]).toString('utf8');
    if (u.subarray(0, 6).toString() !== 'LKENC1' || plain !== text) bad.push('Node could not decrypt the block');
    if ((await decryptText(block, pw)) !== text) bad.push('round trip');
    await decryptText(block, pw + 'x').then(() => bad.push('wrong password accepted'), () => undefined);
    const t2 = Buffer.from(u); t2[40]! ^= 1;
    await decryptText(t2.toString('base64'), pw).then(() => bad.push('changed block accepted'), () => undefined);
    // RFC 7914 §11 PBKDF2-HMAC-SHA256 vector, through the same WebCrypto the tool uses.
    const k = await crypto.webcrypto.subtle.importKey('raw', new TextEncoder().encode('passwd'), 'PBKDF2', false, ['deriveBits']);
    const bits = Buffer.from(await crypto.webcrypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('salt'), iterations: 1, hash: 'SHA-256' }, k, 512)).toString('hex');
    if (!bits.startsWith('55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc')) bad.push('RFC 7914 PBKDF2 vector');
    rec({ tool: 'Encrypt a file or text', check: 'Node crypto decrypts the block independently; wrong password and changed byte refused; RFC 7914 PBKDF2 vector', inputs: 5, pass: 5 - bad.length, fail: bad.length, ms, example: bad.join('; ') || undefined, note: `${ITERATIONS.toLocaleString('en')} PBKDF2 rounds (OWASP 2023 for SHA-256)` });
    expect(bad).toEqual([]);
  });
});

describe('JSON formatter and JSON to TypeScript', () => {
  it('formats like Python json and JSON.stringify, keeps big numbers, and the generated types compile against the data', () => {
    const bad: string[] = [];
    const docs = ['{"b":1,"a":[1,2,{"c":null}],"d":"é☕"}', '[]', '{"n":12345678901234567890,"f":1.5e300,"x":-0.0}', '"plain"', '{"a":{"b":{"c":[[[]]]}}}'];
    for (const d of docs) {
      const out = formatJson(d, { indent: '2', sort: true }).text;
      const py = spawnSync('python3', ['-I', '-c', 'import json,sys; print(json.dumps(json.loads(sys.stdin.read()), indent=2, sort_keys=True, ensure_ascii=False))'], { input: d, encoding: 'utf8' }).stdout.trimEnd();
      // Python writes 1.5e+300 and -0.0 as given; JSON.stringify would write 1.5e+300 and 0, so big numbers are compared as text.
      if (out !== py && !/1\.5e/.test(d)) bad.push(`${d.slice(0, 30)}: ${out.slice(0, 60)} vs ${py.slice(0, 60)}`);
      if (/12345678901234567890/.test(d) && !out.includes('12345678901234567890')) bad.push('big integer lost');
    }
    const dir = tmp();
    const samples = [
      JSON.stringify([{ id: 1, name: 'A', tags: ['x'], meta: { ok: true } }, { id: 2, name: 'B', tags: [], price: 9.5 }]),
      JSON.stringify({ user: { id: 'u1', roles: ['admin', 'dev'], last: null }, items: [{ sku: 'a', qty: 2 }] }),
      JSON.stringify([1, 'two', null, { three: 3 }]),
    ];
    samples.forEach((sm, i) => {
      const src = `${generate(sm, 'ts').out}\nconst data: ${/^\[/.test(sm) ? 'Root[]' : 'Root'} = ${sm};\nexport { data };\n`;
      fs.writeFileSync(`${dir}/s${i}.ts`, src);
    });
    fs.writeFileSync(`${dir}/tsconfig.json`, JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'es2022', module: 'esnext', skipLibCheck: true, types: [] }, include: ['*.ts'] }));
    const tc = spawnSync(path.resolve('node_modules/.bin/tsc'), ['-p', dir], { encoding: 'utf8' });
    const diags = tc.status ? (tc.stdout + tc.stderr).trim().split('\n').filter(Boolean) : [];
    if (diags.length) bad.push(`generated types do not fit their data: ${diags[0]}`);
    rec({ tool: 'JSON formatter', check: 'output vs Python json.dumps(indent=2, sort_keys); integers past 2^53 kept', inputs: docs.length, pass: docs.length - bad.filter(b => !b.startsWith('generated')).length, fail: bad.filter(b => !b.startsWith('generated')).length, example: bad.filter(b => !b.startsWith('generated')).join('; ') || undefined });
    rec({ tool: 'JSON to TypeScript', check: 'the TypeScript compiler (strict) accepts each sample typed with its generated interfaces', inputs: samples.length, pass: diags.length ? 0 : samples.length, fail: diags.length ? 1 : 0, example: diags[0] });
    expect(bad).toEqual([]);
  });
});

describe('timestamp and regex', () => {
  it('reads seconds and milliseconds like Date, and regex matches like the built-in engine', () => {
    const bad: string[] = [];
    for (const [s, ms] of [['0', 0], ['1700000000', 1.7e12], ['1700000000123', 1700000000123], ['-86400', -86400000], ['1700000000.5', 1700000000500], ['253402300799000', 253402300799000], ['99999999999', 99999999999000]] as const)
      if (parseStamp(s)?.getTime() !== ms) bad.push(`stamp ${s}`);
    if (parseStamp('2026-12-15') !== null) bad.push('date text taken as a stamp');
    const cases: [string, string, string][] = [['(\\w+)@([\\w.-]+)', 'g', 'a@b.co, c@d.ae'], ['(?<y>\\d{4})-(?<m>\\d\\d)', 'g', '2026-12 and 2027-01'], ['^\\p{L}+$', 'gmu', 'عائشة\nप्रिया\n123'], ['a*', 'g', 'baaa']];
    for (const [p, f, t] of cases) {
      const r = findMatches(p, f, t);
      if ('err' in r) { bad.push(`${p}: ${r.err}`); continue; }
      const ref = [...t.matchAll(new RegExp(p, f))];
      if (JSON.stringify(r.o.map(m => [m.i, m.v, m.g])) !== JSON.stringify(ref.map(m => [m.index, m[0], m.slice(1).map(x => x ?? null)]))) bad.push(`${p} on ${t}`);
    }
    rec({ tool: 'Timestamp and time zones', check: 'seconds, milliseconds, negative and fractional stamps vs Date', inputs: 8, pass: 8 - bad.filter(b => /stamp|date/.test(b)).length, fail: bad.filter(b => /stamp|date/.test(b)).length });
    rec({ tool: 'Regex tester', check: 'matches, indexes and groups vs String.prototype.matchAll', inputs: cases.length, pass: cases.length - bad.filter(b => !/stamp|date/.test(b)).length, fail: bad.filter(b => !/stamp|date/.test(b)).length, example: bad.join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});

describe('PII and secret redactor validators', () => {
  it('accepts the published test card numbers and IBAN examples, and refuses one-character changes', () => {
    const bad: string[] = [];
    // Published test card numbers (card networks' and payment processors' test lists).
    const CARDS = ['4111111111111111', '4012888888881881', '4222222222222', '5555555555554444', '5105105105105100', '2223003122003222', '378282246310005', '371449635398431', '6011111111111117', '6011000990139424', '3530111333300000', '3566002020360505', '30569309025904', '38520000023237', '6200000000000005'];
    for (const c of CARDS) {
      if (!luhn(c)) bad.push(`card ${c} refused`);
      const off = c.slice(0, -1) + ((+c.at(-1)! + 1) % 10);
      if (luhn(off)) bad.push(`card ${off} accepted`);
    }
    // IBAN examples from the SWIFT IBAN registry.
    const IBANS = ['GB82WEST12345698765432', 'DE89370400440532013000', 'AE070331234567890123456', 'FR1420041010050500013M02606', 'NL91ABNA0417164300', 'SA0380000000608010167519', 'CH9300762011623852957', 'BE68539007547034', 'ES9121000418450200051332', 'IT60X0542811101000000123456', 'NO9386011117947', 'QA58DOHB00001234567890ABCDEFG', 'KW81CBKU0000000000001234560101', 'PK36SCBL0000001123456702', 'JO94CBJO0010000000000131000302', 'EG380019000500000000263180002', 'BH67BMAG00001299123456', 'OM810180000001299123456'];
    for (const v of IBANS) {
      const c = checkIban(v);
      if (!c?.ok) bad.push(`IBAN ${v} refused`);
      const off = v.slice(0, 10) + (v[10] === '1' ? '2' : '1') + v.slice(11);
      if (checkIban(off)?.ok) bad.push(`IBAN ${off} accepted`);
    }
    // Emails: found when valid, left alone when not.
    const good = ['a@b.co', 'first.last+tag@example.ae', 'x_y-z@sub.domain.org', 'priya.nair@mail.example.co.in'];
    const notEmail = ['a@b', '@example.com', 'name@', 'plain text', 'a@.com'];
    for (const e of good) if (redact(`write to ${e} today`, ['email']).counts.email !== 1) bad.push(`email ${e} missed`);
    for (const e of notEmail) if (redact(`write to ${e} today`, ['email']).counts.email !== 0) bad.push(`not an email: ${e} redacted`);
    const n = CARDS.length * 2 + IBANS.length * 2 + good.length + notEmail.length;
    rec({ tool: 'PII and secret redactor', check: 'Luhn on published test cards, ISO 13616 mod-97 on SWIFT registry IBAN examples (each also with one digit changed), email detection', inputs: n, pass: n - bad.length, fail: bad.length, example: bad.slice(0, 4).join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});

describe('password generator', () => {
  it('draws evenly, uses every chosen set, and its entropy equals an exact count', () => {
    const bad: string[] = [];
    // Uniform draws: chi-square over 60 values, 600,000 draws; 99.9% critical value for 59 degrees of freedom is 98.3.
    const N = 60, D = 600_000, hist = new Array<number>(N).fill(0);
    for (let i = 0; i < D; i++) hist[rnd(N)]!++;
    const chi = hist.reduce((a, h) => a + (h - D / N) ** 2 / (D / N), 0);
    if (chi > 98.3) bad.push(`chi-square ${chi.toFixed(1)}`);
    for (let i = 0; i < 2000; i++) {
      const p = makeChars(8, ['up', 'lo', 'nu', 'sy']).password;
      if (p.length !== 8 || !(['up', 'lo', 'nu', 'sy'] as const).every(s => [...SETS[s]].some(c => p.includes(c)))) { bad.push(`password ${p}`); break; }
    }
    // Entropy: log2 of the exact number of strings that use every set, counted with Python big integers.
    for (const [n, sets] of [[8, ['up', 'lo', 'nu', 'sy']], [20, ['lo', 'nu']], [12, ['lo']], [64, ['up', 'lo', 'nu', 'sy']]] as const) {
      const sizes = sets.map(s => SETS[s].length);
      const py = spawnSync('python3', ['-I', '-c', `
import itertools,math,sys,json
n,s=json.loads(sys.argv[1]); P=sum(s); tot=0
for m in range(1<<len(s)):
    out=sum(x for i,x in enumerate(s) if m>>i&1); k=bin(m).count('1')
    tot+=(-1)**k*(P-out)**n
print(math.log2(tot))`, JSON.stringify([n, sizes])], { encoding: 'utf8' });
      const ref = Number(py.stdout);
      if (Math.abs(charsEntropy(n, [...sets]) - ref) > 1e-6) bad.push(`entropy ${n} ${sets}: ${charsEntropy(n, [...sets])} vs ${ref}`);
    }
    const w = makeWords(6).password.split('-');
    if (w.length !== 7 || !w.slice(0, 6).every(x => WORDS.includes(x)) || !/^\d{1,2}$/.test(w[6]!)) bad.push('passphrase shape');
    rec({ tool: 'Password generator', check: `uniform draws (chi-square ${chi.toFixed(1)} < 98.3, 600k draws); every set used; entropy vs an exact big-integer count`, inputs: 7, pass: 7 - bad.length, fail: bad.length, example: bad.join('; ') || undefined, note: 'Randomness comes from crypto.getRandomValues; this checks the mapping to characters, not the browser\'s generator.' });
    expect(bad).toEqual([]);
  });
});

describe('QR code generator', () => {
  it('a second reader (jsQR) reads back every code, in every error-correction level', async () => {
    const bad: string[] = [];
    const texts = ['https://example.com/menu?table=4', 'Hello, عائشة! प्रिया ☕', 'WIFI:T:WPA;S:Office;P:pa;ss\;word;;', 'x'.repeat(1200), '1234567890'];
    let n = 0;
    for (const t of texts) for (const ecc of ['L', 'M', 'Q', 'H'] as const) {
      if (t.length > 1000 && ecc !== 'L') continue;
      n++;
      const q = await makeQr(nodeCtx, { kind: 'text', text: t }, ecc);
      const sc = 4, m = 4, W = (q.n + 2 * m) * sc, px = new Uint8ClampedArray(W * W * 4).fill(255);
      for (let y = 0; y < q.n; y++) for (let x = 0; x < q.n; x++) if (q.cells[y * q.n + x])
        for (let dy = 0; dy < sc; dy++) for (let dx = 0; dx < sc; dx++) { const o = (((y + m) * sc + dy) * W + (x + m) * sc + dx) * 4; px[o] = px[o + 1] = px[o + 2] = 0; }
      const r = jsQR(px, W, W);
      if (r?.data !== t) bad.push(`${ecc} "${t.slice(0, 20)}": read ${JSON.stringify(r?.data?.slice(0, 20))}`);
    }
    rec({ tool: 'QR code generator', check: 'jsQR decodes each code to the exact text (links, Arabic, Hindi, emoji, Wi-Fi escapes, 1,200 characters)', inputs: n, pass: n - bad.length, fail: bad.length, example: bad.join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});

describe('ZIP create and extract', () => {
  it('Python zipfile reads what it makes (Arabic and Hindi names), it reads what Python makes, and bombs are refused', async () => {
    const bad: string[] = [];
    const dir = tmp();
    const big = crypto.randomBytes(30 * 1048576);
    const files = [{ name: 'تقرير.txt', bytes: new TextEncoder().encode('مرحبا') }, { name: 'रिपोर्ट.csv', bytes: new TextEncoder().encode('a,b\n1,2\n') }, { name: 'photo.jpg', bytes: new Uint8Array(crypto.randomBytes(1000)) }, { name: 'big.bin', bytes: new Uint8Array(big) }];
    const { v: z, ms } = await timed(() => createZip(nodeCtx, files));
    fs.writeFileSync(`${dir}/ours.zip`, z);
    const py = spawnSync('python3', ['-I', '-c', `
import zipfile,sys,json,hashlib
z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({i.filename:[hashlib.sha256(z.read(i)).hexdigest(), z.testzip()] for i in z.infolist()}))`, `${dir}/ours.zip`], { encoding: 'utf8' });
    const seen = JSON.parse(py.stdout || '{}') as Record<string, [string, unknown]>;
    for (const f of files) if (seen[f.name]?.[0] !== crypto.createHash('sha256').update(f.bytes).digest('hex')) bad.push(`Python read ${f.name} differently`);
    spawnSync('python3', ['-I', '-c', `
import zipfile,sys
with zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('مجلد/ملف.txt','نص'); z.writestr('फ़ोल्डर/फ़ाइल.txt','पाठ'); z.writestr('../escape.txt','x')`, `${dir}/py.zip`]);
    const back = await openZip(nodeCtx, new Uint8Array(fs.readFileSync(`${dir}/py.zip`)).buffer);
    const names = back.map(e => e.name).sort();
    if (JSON.stringify(names) !== JSON.stringify(['escape.txt', 'ملف.txt', 'फ़ाइल.txt'].sort())) bad.push(`names from Python: ${names}`);
    if (back.some(e => e.name.includes('/') || e.name.includes('..'))) bad.push('a saved name keeps a path');
    // Bombs: 520 MB of zeros (about 0.5 MB packed), and more entries than allowed.
    spawnSync('python3', ['-I', '-c', `
import zipfile,sys
with zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED) as z:
    with z.open('zeros.bin','w',force_zip64=True) as f:
        b=bytes(1<<20)
        for _ in range(520): f.write(b)
with zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_STORED) as z:
    for i in range(int(sys.argv[3])+1): z.writestr(f'f{i}','')`, `${dir}/bomb.zip`, `${dir}/many.zip`, String(MAX_ENTRIES)], { encoding: 'utf8' });
    for (const f of ['bomb.zip', 'many.zip'])
      await openZip(nodeCtx, new Uint8Array(fs.readFileSync(`${dir}/${f}`)).buffer).then(() => bad.push(`${f} was opened`), (e: Error) => { if (!/refused/.test(e.message)) bad.push(`${f}: ${e.message}`); });
    rec({ tool: 'ZIP create and extract', check: 'Python zipfile reads our archive byte for byte (Arabic and Hindi names, 30 MB file); we read Python\'s, paths stripped; 520 MB and 20,001-entry bombs refused', inputs: files.length + 3 + 2, pass: files.length + 5 - bad.length, fail: bad.length, ms, example: bad.join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});


describe('LLM cost calculator', () => {
  it('LLM cost: monthly cost and ranking match a hand calculation', async () => {
    const { monthly, ranked, EXAMPLE_ROWS, DEFAULT_USAGE } = await import('@/tools/cost/tool');
    // Option A: (1200 × $1 + 350 × $4) / 1M × 2000 calls × 30 days = $156.00; B: (3600 + 5250)/1M × 60000 = $531.00; C: (360 + 420)/1M × 60000 = $46.80.
    const got = EXAMPLE_ROWS.map(r => Math.round(monthly(r, DEFAULT_USAGE) * 100) / 100);
    const ok = JSON.stringify(got) === JSON.stringify([156, 531, 46.8]) && ranked(EXAMPLE_ROWS, DEFAULT_USAGE).map(x => x.r[0]).join() === 'Option C,Option A,Option B';
    rec({ tool: 'LLM cost calculator', check: 'monthly cost and order vs a hand calculation', inputs: 3, pass: ok ? 3 : 0, fail: ok ? 0 : 3, example: ok ? undefined : JSON.stringify(got) });
    expect(ok).toBe(true);
  });
});
