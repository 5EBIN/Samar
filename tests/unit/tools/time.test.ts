import { describe, expect, it } from 'vitest';
import { iso, localInput, parseStamp, relative, time, zoneRows } from '@/tools/time/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

describe('Timestamp and time zones', () => {
  it('reads seconds, milliseconds (more than 11 digits), decimals and negatives', () => {
    expect(parseStamp('1765300000')!.toISOString()).toBe('2025-12-09T17:06:40.000Z');
    expect(parseStamp('1765300000123')!.toISOString()).toBe('2025-12-09T17:06:40.123Z');
    expect(parseStamp(' 1765300000.5 ')!.getTime()).toBe(1765300000500);
    expect(parseStamp('-86400')!.toISOString()).toBe('1969-12-31T00:00:00.000Z');
    expect(parseStamp('0')!.getTime()).toBe(0);
  });
  it('refuses text and out-of-range numbers', () => {
    for (const v of ['', 'abc', '12e3', '1,000', '99999999999999999999']) expect(parseStamp(v)).toBeNull();
  });
  it('shows the demo zones, and ISO without .000', () => {
    const d = new Date(Date.UTC(2026, 11, 12, 5, 30, 0));
    const z = Object.fromEntries(zoneRows(d));
    expect(Object.keys(z)).toEqual(['UTC', 'Dubai', 'India', 'Riyadh', 'London', 'New York', 'Singapore']);
    expect(z.Dubai).toMatch(/12 Dec 2026,? 09:30:00/);
    expect(z.India).toMatch(/11:00:00/);
    expect(z['New York']).toMatch(/12 Dec 2026,? 00:30:00/);
    expect(iso(d)).toBe('2026-12-12T05:30:00Z');
  });
  it('relative times', () => {
    const now = 1_000_000_000_000;
    expect(relative(new Date(now - 30_000), now, 'en')).toBe('30 seconds ago');
    expect(relative(new Date(now + 2 * 3600_000), now, 'en')).toBe('in 2 hours');
    expect(relative(new Date(now - 86400_000), now, 'en')).toBe('yesterday');
  });
  it('datetime-local value in this device\'s zone', () => {
    const d = new Date(2026, 0, 2, 3, 4);
    expect(localInput(d)).toBe('2026-01-02T03:04');
  });
  it('pipeline: time.json; files and bad stamps are refused', async () => {
    const r = await time.pipeline(fakeCtx({}), [], { stamp: '0' });
    const j = JSON.parse(new TextDecoder().decode(r.files[0]!.bytes));
    expect(j).toMatchObject({ iso: '1970-01-01T00:00:00Z', seconds: 0, milliseconds: 0 });
    expect(Object.keys(j.zones)).toHaveLength(7);
    await expect(time.pipeline(fakeCtx({}), [], { stamp: 'soon' })).rejects.toThrow('Not a valid date');
    await expect(time.pipeline(fakeCtx({}), [inFile('a.txt', new Uint8Array(0), 'text/plain')], { stamp: '0' })).rejects.toThrow();
  });
});
