import { describe, expect, it } from 'vitest';
import { SAMPLE_CUST } from '@/lib/csv';
import { rowsOf } from '@/lib/table';
import { anonymise, csvanon, guess, mask, newSalt } from '@/tools/csvanon/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

const S = '00112233445566ff';
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('Anonymise a CSV', () => {
  it('guesses a mode from the column name, as the demo does', () => {
    expect(['customer_id', 'name', 'email', 'phone', 'city', 'Mobile', 'tel'].map(guess)).toEqual(['hash', 'pseudo', 'pseudo', 'mask', 'keep', 'mask', 'mask']);
  });
  it('masks emails, numbers and words', () => {
    expect(mask('aisha@example.com')).toBe('a***@example.com');
    expect(mask('+971 50 111 2233')).toBe('+••• •• ••• ••33');
    expect(mask('Abu Dhabi')).toBe('A•• D••••');
    expect(mask('1234')).toBe('1•••');
  });
  it('applies the guesses to the sample: pseudonyms, hashes, masks', async () => {
    const o = await anonymise(rowsOf(SAMPLE_CUST), new Map(), S);
    expect(o[0]).toEqual(['customer_id', 'name', 'email', 'phone', 'city', 'spend']);
    expect(o[1]!.slice(1)).toEqual(['Person 001', 'user001@example.invalid', '+••• •• ••• ••33', 'Dubai', '1240']);
    expect(o[3]![1]).toBe('Person 003');
    expect(o[1]![0]).toMatch(/^[0-9a-f]{12}$/);
    expect(new Set(o.slice(1).map(r => r[0])).size).toBe(5);
  });
  it('keeps the same pseudonym and hash for the same value; different salts give different hashes', async () => {
    const rows = rowsOf('email,id\na@x.com,7\nb@x.com,8\na@x.com,7');
    const m = new Map([['email', 'pseudo'], ['id', 'hash']] as const);
    const o = await anonymise(rows, m, S);
    expect(o.map(r => r[0])).toEqual(['email', 'user001@example.invalid', 'user002@example.invalid', 'user001@example.invalid']);
    expect(o[1]![1]).toBe(o[3]![1]);
    expect(o[1]![1]).not.toBe(o[2]![1]);
    expect((await anonymise(rows, m, newSalt()))[1]![1]).not.toBe(o[1]![1]);
    expect(newSalt()).toMatch(/^[0-9a-f]{16}$/);
  });
  it('known hash: first 12 hex digits of SHA-256(salt + value)', async () => {
    const o = await anonymise([['id'], ['7']], new Map([['id', 'hash']]), S);
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(S + '7')));
    expect(o[1]![0]).toBe([...d.slice(0, 6)].map(c => c.toString(16).padStart(2, '0')).join(''));
  });
  it('removes columns, leaves blanks blank and treats __proto__ as a plain column name', async () => {
    const o = await anonymise(rowsOf('__proto__,name,x\nv,,keep'), new Map([['name', 'drop'], ['__proto__', 'mask']]), S);
    expect(o).toEqual([['__proto__', 'x'], ['v', 'keep']]);
  });
  it('pipeline: saves anonymised.csv, takes column choices and refuses a bad salt', async () => {
    const r = await csvanon.pipeline(fakeCtx({}), [inFile('c.csv', new TextEncoder().encode(SAMPLE_CUST), 'text/csv')], { columns: { phone: 'drop', customer_id: 'keep' }, salt: S });
    expect(r.files[0]!.name).toBe('anonymised.csv');
    expect(r.stats).toEqual({ rows: 5, columns: 5, removed: 1 });
    expect(dec(r.files[0]!.bytes).split('\n')[1]).toBe('C001,Person 001,user001@example.invalid,Dubai,1240');
    await expect(csvanon.pipeline(fakeCtx({}), [], { text: 'a\n1', salt: 'XYZ' })).rejects.toThrow();
    await expect(csvanon.pipeline(fakeCtx({}), [], { text: '' })).rejects.toThrow('Paste or load');
  });
});
