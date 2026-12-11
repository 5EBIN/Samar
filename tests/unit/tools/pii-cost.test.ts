import { describe, expect, it } from 'vitest';
import { cost, EXAMPLE_ROWS, headline, money, monthly, parseSaved, ranked, type Row } from '@/tools/cost/tool';
import { KINDS, luhn, pii, redact, SAMPLE } from '@/tools/pii/tool';
import { nodeCtx } from '../../helpers-tools';

describe('PII redactor', () => {
  it('replaces every kind in the sample and drops the hidden character', () => {
    const r = redact(SAMPLE, KINDS);
    expect(r.text).toBe('Hi team, customer Priya Nair ([EMAIL_1], [PHONE_1]) says checkout fails.\nServer [IP_1] logs show key [KEY_1] used with card [CARD_1].\nSession: [JWT_1]');
    expect(r.counts).toEqual({ key: 1, jwt: 1, email: 1, card: 1, phone: 1, ip: 1 });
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
