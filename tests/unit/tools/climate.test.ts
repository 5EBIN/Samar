import { describe, expect, it } from 'vitest';
import { climate, parseEpw, shares } from '@/tools/climate/tool';
import { CITIES, compass, dayFacts, hm, polar, shadow, sunPos, tms } from '@/lib/sun';
import { inFile, nodeCtx } from '../../helpers-tools';

/** A year of hourly EPW rows: temp(m, h), humidity, wind direction and speed from functions of the hour index. */
function epw(o: { hours?: number; temp?: (m: number, i: number) => number; rh?: (i: number) => number; wd?: (i: number) => number; ws?: (i: number) => number; loc?: string } = {}) {
  const head = [o.loc ?? 'LOCATION,Dubai Intl Ap,DU,ARE,ISD-TMYx,411940,25.2550,55.3640,4.0,10.0', 'DESIGN CONDITIONS,0', 'TYPICAL/EXTREME PERIODS,0', 'GROUND TEMPERATURES,0', 'HOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0', 'COMMENTS 1,x', 'COMMENTS 2,x', 'DATA PERIODS,1,1,Data,Sunday, 1/ 1,12/31'];
  const rows: string[] = [], n = o.hours ?? 8760;
  for (let i = 0; i < n; i++) {
    const m = Math.min(12, Math.floor(i / 730) + 1), f = new Array(35).fill('0');
    f[0] = '2010'; f[1] = String(m); f[2] = '1'; f[3] = String(i % 24 + 1); f[4] = '60';
    f[6] = String(o.temp ? o.temp(m, i) : 20 + m); f[8] = String(o.rh ? o.rh(i) : 50); f[20] = String(o.wd ? o.wd(i) : 315); f[21] = String(o.ws ? o.ws(i) : 4);
    rows.push(f.join(','));
  }
  return [...head, ...rows].join('\r\n');
}

describe('Sun path and climate: sun', () => {
  it('matches the guide and known almanac times within the formula\'s accuracy', () => {
    const [, la, lo, tz] = CITIES[0]!;
    // Dubai noon: about 88° on 21 June and 41.4° on 21 December (the guide's worked example).
    expect(dayFacts(2026, 5, 21, la, lo, tz).maxAlt).toBeCloseTo(88.2, 0);
    expect(dayFacts(2026, 11, 21, la, lo, tz).maxAlt).toBeCloseTo(41.4, 0);
    // London on 21 June 2026: sunrise 04:43 and sunset 21:21 BST, which is 03:43 and 20:21 GMT.
    const ldn = dayFacts(2026, 5, 21, 51.5074, -0.1278, 0);
    expect(Math.abs(ldn.rise! - (3 * 60 + 43))).toBeLessThanOrEqual(4);
    expect(Math.abs(ldn.set! - (20 * 60 + 21))).toBeLessThanOrEqual(4);
    expect(Math.abs(ldn.length! - (16 * 60 + 38))).toBeLessThanOrEqual(6);
    // Tromsø: no sunrise at midwinter, no sunset at midsummer.
    expect(dayFacts(2026, 11, 21, 69.65, 18.96, 1)).toMatchObject({ rise: null, set: null, length: null });
    expect(dayFacts(2026, 5, 21, 69.65, 18.96, 1).set).toBeNull();
    // Sunrise in the east, sunset in the west, south at noon from the north.
    expect(sunPos(tms(2026, 2, 20, 6 * 60 + 30, 4), la, lo)[1]).toBeGreaterThan(80);
    expect(sunPos(tms(2026, 2, 20, 6 * 60 + 30, 4), la, lo)[1]).toBeLessThan(100);
    expect(sunPos(tms(2026, 11, 21, 12 * 60 + 10, 4), la, lo)[1]).toBeCloseTo(180, -1);
  });
  it('wraps a day past midnight, rounds times, and gives shadows and compass points as the demo did', () => {
    // Sydney with a UTC offset of −14 h puts sunset before sunrise on the clock; the day is still about 14 h 25 m in December.
    const odd = dayFacts(2026, 11, 21, -33.8688, 151.2093, -14);
    expect(odd.length! / 60).toBeGreaterThan(14);
    expect(odd.length! / 60).toBeLessThan(15);
    expect([hm(0), hm(59.6), hm(605), hm(1439)]).toEqual(['00:00', '01:00', '10:05', '23:59']);
    expect(shadow(10, 41.4, 180)).toEqual({ length: 10 / Math.tan(41.4 * Math.PI / 180), dir: 'N' });
    expect(shadow(10, 41.4, 180)!.length).toBeCloseTo(11.3, 1);
    expect(shadow(10, -1, 90)).toBeNull();
    expect([compass(0), compass(11.24), compass(11.26), compass(359), compass(-90), compass(270)]).toEqual(['N', 'N', 'NNE', 'N', 'W', 'W']);
    expect(polar(90, 0)).toEqual([200, 200]);
    expect(polar(0, 90).map(v => +v.toFixed(6))).toEqual([370, 200]);
  });
});

describe('Sun path and climate: weather file', () => {
  it('reads the location, monthly temperatures, wind and comfort from an EPW file', () => {
    const c = parseEpw(epw({ temp: (m, i) => 10 + m + (i % 24), rh: i => (i % 2 ? 50 : 80), wd: i => (i % 10 === 0 ? 0 : 315), ws: i => (i % 10 === 0 ? 0 : 4 + (i % 3)) }));
    expect(c).toMatchObject({ name: 'Dubai Intl Ap', country: 'ARE', lat: 25.255, lon: 55.364, tz: 4, records: 8760 });
    const jan = Array.from({ length: 730 }, (_, i) => 11 + (i % 24));
    expect(c.months[0]).toEqual({ min: 11, mean: jan.reduce((a, b) => a + b, 0) / 730, max: 34 });
    expect(c.months[11]!.min).toBe(22);
    expect(DIRS_NW(c.prevailing)).toBe('NW');
    expect(c.calm).toBe(876);
    const s = shares(c);
    expect(s).toMatchObject({ prevailing: 'NW', calmPct: 10 });
    expect(s.prevailingSpeed!).toBeCloseTo(5, 1);
    // Comfortable: 18-26 °C and 30-70% humidity; only odd hours have 50%.
    let want = 0;
    for (let i = 0; i < 8760; i++) { const m = Math.min(12, Math.floor(i / 730) + 1), t = 10 + m + (i % 24); if (i % 2 && t >= 18 && t <= 26) want++; }
    expect(c.comfortable).toBe(want);
  });
  it('leaves missing readings out instead of counting them as calm or wind', () => {
    const c = parseEpw(epw({ temp: (m, i) => (i % 4 === 0 ? 99.9 : 25), rh: i => (i % 5 === 0 ? 999 : 50), wd: i => (i % 3 === 0 ? 999 : 90), ws: i => (i % 7 === 0 ? 999 : 3) }));
    const missingWind = Array.from({ length: 8760 }, (_, i) => i % 3 === 0 || i % 7 === 0).filter(Boolean).length;
    expect(c.missingWind).toBe(missingWind);
    expect(c.calm).toBe(0);
    expect(c.wind[4]).toBe(8760 - missingWind);
    expect(shares(c).calmPct).toBe(0);
    expect(c.months.every(m => m!.max === 25)).toBe(true);
    // All-calm and all-missing files give no prevailing direction, not a division by zero.
    expect(shares(parseEpw(epw({ ws: () => 0 })))).toMatchObject({ prevailing: null, prevailingSpeed: null, calmPct: 100 });
    expect(shares(parseEpw(epw({ ws: () => 999 })))).toMatchObject({ prevailing: null, calmPct: null });
  });
  it('refuses files that are not EPW, incomplete, or have a broken location line', () => {
    expect(() => parseEpw('Date,Temp\n1,2')).toThrow('Not an EPW weather file.');
    expect(() => parseEpw(epw({ hours: 5000 }))).toThrow('looks incomplete');
    expect(() => parseEpw(epw({ loc: 'LOCATION,X,,Y,src,1,95,10,4,0' }))).toThrow('no valid latitude');
    expect(() => parseEpw(epw({ loc: 'LOCATION,X,,Y,src,1,25,10,,0' }))).toThrow('no valid latitude');
    expect(parseEpw(epw({ hours: 8784 })).records).toBe(8784);
  });
  it('the pipeline writes a JSON summary', async () => {
    const r = await climate.pipeline(nodeCtx, [inFile('dubai.epw', new TextEncoder().encode(epw()))], {});
    expect(r).toMatchObject({ kind: 'ok', message: 'Dubai Intl Ap: 8,760 hourly records', files: [{ name: 'climate-summary.json', type: 'application/json' }] });
    const j = JSON.parse(new TextDecoder().decode(r.files[0]!.bytes));
    expect(j).toMatchObject({ location: { name: 'Dubai Intl Ap', latitude: 25.255, utcOffset: 4 }, records: 8760, prevailingWind: 'NW', prevailingMeanSpeedMs: 4, calmPercent: 0, comfortablePercent: 50 });
    // 21 to 26 °C in January to June, 27 to 32 °C after: half the hours are in the comfort band.
    expect(j.monthlyTemperatureC[0]).toEqual({ low: 21, mean: 21, high: 21 });
    await expect(climate.pipeline(nodeCtx, [], {})).rejects.toThrow('Add an .epw weather file.');
    await expect(climate.pipeline(nodeCtx, [inFile('a.csv', new Uint8Array(3), 'text/csv')], {})).rejects.toThrow('not a supported file');
    await expect(climate.pipeline(nodeCtx, [inFile('a.epw', new Uint8Array(3))], { x: 1 } as never)).rejects.toThrow();
  });
});

const DIRS_NW = (i: number | null) => (i === null ? null : ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][i]);
