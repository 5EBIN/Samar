import { describe, expect, it } from 'vitest';
import { cost, EXAMPLE_ROWS, headline, money, monthly, parseSaved, ranked, type Row } from '@/tools/cost/tool';
import { checkIban, IBAN_LEN, iban97, isAadhaar, KINDS, luhn, pii, redact, SAMPLE, verhoeff, verhoeffDigit } from '@/tools/pii/tool';
import { nodeCtx } from '../../helpers-tools';

describe('PII redactor', () => {
  it('replaces every kind in the sample and drops the hidden character', () => {
    const r = redact(SAMPLE, KINDS);
    expect(r.text).toBe('Hi team, customer Priya Nair ([EMAIL_1], [PHONE_1]) says checkout fails.\nServer [IP_1] logs show key [KEY_1] used with card [CARD_1].\nSession: [JWT_1]');
    expect(r.counts).toEqual({ iban: 0, key: 1, jwt: 1, email: 1, aadhaar: 0, card: 1, phone: 1, ip: 1 }); // aadhaar added in round 13
    expect(r.notes).toEqual([]);
    expect(r.hidden).toBe(1);
  });
  it('gives the same value the same placeholder, whatever its spacing', () => {
    const r = redact('a@b.co then a@b.co, c@d.io; 4111-1111-1111-1111 and 4111 1111 1111 1111', ['email', 'card']);
    expect(r.text).toBe('[EMAIL_1] then [EMAIL_1], [EMAIL_2]; [CARD_1] and [CARD_1]');
    expect(r.counts.email).toBe(2);
  });
  it('leaves what is not a match: non-Luhn numbers, dates, short numbers, bad IPs, switched-off kinds', () => {
    expect(luhn('4111 1111 1111 1111')).toBe(true);
    expect(luhn('1234 5678 9012 3456')).toBe(false);
    expect(redact('Order 1234 5678 9012 3456', ['card']).text).toBe('Order 1234 5678 9012 3456');
    expect(redact('Logged 2026-12-11 14:30:59 and 11/12/2026', ['phone']).text).toBe('Logged 2026-12-11 14:30:59 and 11/12/2026');
    expect(redact('Room 1234-56', ['phone']).text).toBe('Room 1234-56');
    expect(redact('Version 999.300.1.2', ['ip']).text).toBe('Version 999.300.1.2');
    expect(redact('mail a@b.co', ['card']).text).toBe('mail a@b.co');
  });
  it('treats typed text as text', async () => {
    const r = await pii.pipeline(nodeCtx, [], { text: '<img src=x onerror=alert(1)> x@y.org', kinds: [...KINDS] });
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toBe('<img src=x onerror=alert(1)> [EMAIL_1]');
    expect(r.message).toBe('Replaced 1 value. Names and street addresses are not found by these rules, so check the text.');
    await expect(pii.pipeline(nodeCtx, [], { text: 'x', kinds: ['name' as never] })).rejects.toThrow();
  });
});

describe('PII redactor: IBAN as its own kind (Sebin, 2026-12-13)', () => {
  it('mod-97 and the country length table (ISO 13616 examples)', () => {
    for (const v of ['GB82WEST12345698765432', 'DE89370400440532013000', 'AE070331234567890123456', 'SA0380000000608010167519', 'FR1420041010050500013M02606', 'NO9386011117947'])
      expect(checkIban(v), v).toEqual({ ok: true, len: v.length });
    expect(iban97('GB82WEST12345698765433')).toBe(false);
    expect(Object.keys(IBAN_LEN)).toHaveLength(89);
    expect([IBAN_LEN.AE, IBAN_LEN.GB, IBAN_LEN.DE, IBAN_LEN.SA, IBAN_LEN.NO, IBAN_LEN.LC, IBAN_LEN.RU]).toEqual([23, 22, 22, 24, 15, 32, 33]);
    expect(checkIban('ZZ82WEST12345698765432')).toBeNull();
    expect(checkIban('GB82WEST1234569876543')).toEqual({ ok: false, len: 21, why: 'has 21 characters; GB IBANs have 22' });
    expect(checkIban('GB83WEST12345698765432')).toMatchObject({ ok: false, why: "its check digits don't match (mod-97), so a character may be mistyped" });
  });
  it('redacts IBANs, written compact or in groups of four, before their digits can be taken for a phone or card', () => {
    const r = redact('Pay to GB82 WEST 1234 5698 7654 32 or GB82WEST12345698765432; DE89 3704 0044 0532 0130 00 too. Call +971 50 123 4567.', KINDS);
    expect(r.text).toBe('Pay to [IBAN_1] or [IBAN_1]; [IBAN_2] too. Call [PHONE_1].');
    expect(r.counts.iban).toBe(2);
    expect(r.notes).toEqual([]);
    // The Arabic sample of the real-world pass, which came out as "AE[PHONE_2]" before.
    const ar = redact('الحساب AE070331234567890123456 شكرا.', KINDS);
    expect(ar.text).toBe('الحساب [IBAN_1] شكرا.');
  });
  it('stops at the country\'s length, so a code after the IBAN is kept', () => {
    expect(redact('GB82 WEST 1234 5698 7654 32 REF 22', ['iban']).text).toBe('[IBAN_1] REF 22');
    expect(redact('GB82WEST12345698765432 DUE', ['iban']).text).toBe('[IBAN_1] DUE');
  });
  it('says what is wrong and where for an IBAN that fails a check, and redacts it all the same', () => {
    const r = redact('Hello\nOld account: GB83 WEST 1234 5698 7654 32\nShort: AE07 0331 2345 6789 0123', ['iban']);
    expect(r.text).toBe('Hello\nOld account: [IBAN_1]\nShort: [IBAN_2]');
    expect(r.notes).toEqual([
      "IBAN at line 2, character 14 (GB83 WEST…): its check digits don't match (mod-97), so a character may be mistyped. Redacted anyway.",
      'IBAN at line 3, character 8 (AE07 0331…): has 20 characters; AE IBANs have 23. Redacted anyway.',
    ]);
    for (const n of r.notes) expect(n).not.toMatch(/\binvalid\b/i);
  });
  it('leaves codes that are not IBANs: unknown country codes, lower case, short runs, and IBANs switched off', () => {
    expect(redact('Part ZZ12ABCDEFGHIJK and QX99 1234 5678 9012', ['iban']).text).toBe('Part ZZ12ABCDEFGHIJK and QX99 1234 5678 9012');
    expect(redact('gb82west12345698765432', ['iban']).text).toBe('gb82west12345698765432');
    expect(redact('GB12 3456', ['iban']).text).toBe('GB12 3456');
    expect(redact('GB82WEST12345698765432', ['email']).text).toBe('GB82WEST12345698765432');
  });
  it('the message carries the notes', async () => {
    const r = await pii.pipeline(nodeCtx, [], { text: 'GB83WEST12345698765432', kinds: [...KINDS] });
    expect(r.message).toBe("Replaced 1 value. Names and street addresses are not found by these rules, so check the text. IBAN at line 1, character 1 (GB83WEST1…): its check digits don't match (mod-97), so a character may be mistyped. Redacted anyway.");
  });
});

describe('LLM cost calculator', () => {
  const u = { input: 1200, output: 350, calls: 2000, days: 30 };
  it('works out the monthly cost and ranks cheapest first', () => {
    expect(monthly(['A', 1, 4], u)).toBeCloseTo(156, 10); // (1200×1 + 350×4) ÷ 1M × 2000 × 30
    expect(ranked(EXAMPLE_ROWS, u).map(x => x.r[0])).toEqual(['Option C', 'Option A', 'Option B']);
    expect(headline(EXAMPLE_ROWS, u)).toBe('Option C costs about $46.80 a month; Option B about $531.00');
    expect(headline([['', 1, 1]], u)).toBe('About $93.00 a month');
    expect(money(1234.5)).toBe('$1,234.50');
  });
  it('reads saved rows only when they are valid', () => {
    const rows: Row[] = [['Mine', 0.5, 2]];
    expect(parseSaved(JSON.stringify(rows))).toEqual(rows);
    for (const bad of [null, 'nope', '[]', '[["x",-1,2]]', '[["x","1",2]]', '{"__proto__":{}}']) expect(parseSaved(bad)).toEqual(EXAMPLE_ROWS);
  });
  it('refuses negative prices, no rows and impossible days', async () => {
    const r = await cost.pipeline(nodeCtx, [], { rows: EXAMPLE_ROWS, usage: u });
    expect(r.message).toBe('Option C costs about $46.80 a month; Option B about $531.00.');
    await expect(cost.pipeline(nodeCtx, [], { rows: [], usage: u })).rejects.toThrow('Add at least one option.');
    await expect(cost.pipeline(nodeCtx, [], { rows: [['x', -1, 2]], usage: u })).rejects.toThrow('zero or more');
    await expect(cost.pipeline(nodeCtx, [], { rows: EXAMPLE_ROWS, usage: { ...u, days: 32 } })).rejects.toThrow('1 to 31 days');
  });
});

// Round 13 part C5. Every number here is synthetic: made up and given a Verhoeff check digit by verhoeffDigit, never a real one.
describe('PII redactor: Aadhaar, VID and masked Aadhaar (round 13)', () => {
  const withCheck = (body: string) => body + verhoeffDigit(body);
  const group = (d: string) => d.replace(/(\d{4})(?=\d)/g, '$1 ');
  it('Verhoeff: the published example, and every one-digit change and swap of neighbours is caught', () => {
    expect(verhoeffDigit('236')).toBe(3);
    expect(verhoeff('2363')).toBe(true);
    expect(verhoeff('2364')).toBe(false);
    const n = withCheck('73459128604');
    expect(n).toHaveLength(12);
    expect(verhoeff(n)).toBe(true);
    for (let i = 0; i < 12; i++) for (let d = 0; d <= 9; d++) {
      if (+n[i]! === d) continue;
      expect(verhoeff(n.slice(0, i) + d + n.slice(i + 1)), `digit ${i} to ${d}`).toBe(false);
    }
    for (let i = 0; i < 11; i++) if (n[i] !== n[i + 1]) expect(verhoeff(n.slice(0, i) + n[i + 1] + n[i] + n.slice(i + 2))).toBe(false);
  });
  it('keeps only 12 digits that start 2 to 9, pass Verhoeff and are not a palindrome; 16-digit VIDs; masked numbers', () => {
    const good = withCheck('73459128604'), vid = withCheck('912345678901234');
    expect(isAadhaar(good)).toBe(true);
    expect(isAadhaar(group(good))).toBe(true);
    expect(isAadhaar(withCheck('03459128604'))).toBe(false); // starts with 0
    expect(isAadhaar(withCheck('13459128604'))).toBe(false); // starts with 1
    expect(isAadhaar(good.slice(0, 11) + ((+good[11]! + 1) % 10))).toBe(false); // check digit off by one
    let pal = '';
    for (let a = 200000; a < 999999 && !pal; a++) { const h = String(a), p = h + [...h].reverse().join(''); if (verhoeff(p)) pal = p; }
    expect(pal).toHaveLength(12);
    expect(isAadhaar(pal)).toBe(false); // a palindrome is not issued, even with a valid check digit
    expect(isAadhaar(vid)).toBe(true);
    expect(isAadhaar(vid.slice(0, 15) + ((+vid[15]! + 3) % 10))).toBe(false);
    expect(isAadhaar('XXXX XXXX 1234')).toBe(true);
  });
  it('redacts them in text, the same number the same way whatever its spacing, and leaves look-alikes', () => {
    const a = withCheck('73459128604'), vid = withCheck('912345678901234');
    const r = redact(`Aadhaar ${group(a)} (also ${a}), VID ${group(vid)}, e-Aadhaar XXXX XXXX 4821; order ${a.slice(0, 11)}${(+a[11]! + 1) % 10}.`, ['aadhaar']);
    expect(r.text).toBe(`Aadhaar [AADHAAR_1] (also [AADHAAR_1]), VID [AADHAAR_2], e-Aadhaar [AADHAAR_3]; order ${a.slice(0, 11)}${(+a[11]! + 1) % 10}.`); // the order number fails Verhoeff, so it stays
    expect(r.counts.aadhaar).toBe(3);
    // A card number that passes Luhn but not Verhoeff is still a card.
    expect(redact('card 4111 1111 1111 1111', KINDS).text).toBe('card [CARD_1]');
    expect(redact(`x${a}`, ['aadhaar']).text).toBe(`x${a}`); // glued to a letter: not a standalone number
  });
});
