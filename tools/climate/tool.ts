import { z } from 'zod';
import { DIRS } from '@/lib/sun';
import { checkInput, ToolError, type ToolDef } from '../types';

export const MAX_EPW = 20 * 1048576;
export const Options = z.object({}).strict();
export type Options = z.input<typeof Options>;

export type MonthStat = { min: number; mean: number; max: number } | null;
export type Climate = {
  name: string; country: string; lat: number; lon: number; tz: number; records: number;
  months: MonthStat[];
  /** Hours the wind came from each of 16 directions, and the summed speed (m/s) for each. */
  wind: number[]; speed: number[];
  calm: number; missingWind: number; comfortable: number; missingComfort: number;
  /** Index into DIRS of the commonest direction, or null when every reading was calm or missing. */
  prevailing: number | null;
};

const num = (s: string | undefined) => (s === undefined || s.trim() === '' ? NaN : Number(s));

/**
 * The demo's EPW reading: the LOCATION line gives name, country, latitude, longitude and UTC offset; hourly rows start on
 * line 9 with month in field 2, dry-bulb °C in field 7, relative humidity in 9, wind direction in 21 and speed in 22.
 * EPW marks missing values as 99.9 (temperature), 999 (humidity, direction) and 999 (speed); those hours are left out.
 */
export function parseEpw(text: string): Climate {
  const L = text.split(/\r?\n/), loc = L[0]!.split(',');
  if (loc[0]?.trim() !== 'LOCATION') throw new ToolError('Not an EPW weather file.');
  const lat = num(loc[6]), lon = num(loc[7]), tz = num(loc[8]);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && tz >= -12 && tz <= 14)) throw new ToolError('The location line of this EPW file has no valid latitude, longitude and time zone.');
  const rows = L.slice(8).map(l => l.split(',')).filter(r => r.length > 21 && Number.isInteger(num(r[1])) && num(r[1]) >= 1 && num(r[1]) <= 12);
  if (rows.length < 8000) throw new ToolError('This EPW file looks incomplete.');
  const temps: number[][] = Array.from({ length: 12 }, () => []), wind = new Array<number>(16).fill(0), speed = new Array<number>(16).fill(0);
  let calm = 0, missingWind = 0, comfortable = 0, missingComfort = 0;
  for (const r of rows) {
    const m = num(r[1]) - 1, t = num(r[6]), rh = num(r[8]), wd = num(r[20]), ws = num(r[21]);
    const tOk = Number.isFinite(t) && t < 99, rhOk = Number.isFinite(rh) && rh >= 0 && rh <= 110;
    if (tOk) temps[m]!.push(t);
    if (tOk && rhOk) { if (t >= 18 && t <= 26 && rh >= 30 && rh <= 70) comfortable++; } else missingComfort++;
    if (!Number.isFinite(wd) || !Number.isFinite(ws) || wd < 0 || wd > 360 || ws < 0 || ws >= 999) missingWind++;
    else if (ws < 0.5) calm++;
    else { const k = Math.round(wd / 22.5) % 16; wind[k]!++; speed[k]! += ws; }
  }
  const months: MonthStat[] = temps.map(a => (a.length ? { min: Math.min(...a), mean: a.reduce((x, y) => x + y, 0) / a.length, max: Math.max(...a) } : null));
  const mx = Math.max(...wind);
  return {
    name: (loc[1] ?? '').trim(), country: (loc[3] ?? '').trim(), lat, lon, tz, records: rows.length,
    months, wind, speed, calm, missingWind, comfortable, missingComfort, prevailing: mx > 0 ? wind.indexOf(mx) : null,
  };
}

/** Shares of the hours that have readings, rounded as the demo showed them. */
export function shares(c: Climate) {
  const windHours = c.records - c.missingWind, comfortHours = c.records - c.missingComfort;
  return {
    calmPct: windHours ? Math.round(c.calm / windHours * 100) : null,
    comfortPct: comfortHours ? Math.round(c.comfortable / comfortHours * 100) : null,
    prevailing: c.prevailing === null ? null : DIRS[c.prevailing]!,
    prevailingSpeed: c.prevailing === null ? null : c.speed[c.prevailing]! / c.wind[c.prevailing]!,
  };
}

export const climate: ToolDef<Options> = {
  id: 'climate',
  engines: [],
  accepts: ['.epw'],
  limits: { maxBytes: MAX_EPW, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts) {
    checkInput(this, files);
    Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add an .epw weather file.');
    const c = parseEpw(new TextDecoder().decode(f.bytes)), s = shares(c);
    const summary = {
      location: { name: c.name, country: c.country, latitude: c.lat, longitude: c.lon, utcOffset: c.tz },
      records: c.records,
      monthlyTemperatureC: c.months.map(m => (m ? { low: +m.min.toFixed(1), mean: +m.mean.toFixed(2), high: +m.max.toFixed(1) } : null)),
      windHoursByDirection: Object.fromEntries(DIRS.map((d, i) => [d, c.wind[i]])),
      prevailingWind: s.prevailing, prevailingMeanSpeedMs: s.prevailingSpeed === null ? null : +s.prevailingSpeed.toFixed(2),
      calmPercent: s.calmPct, comfortablePercent: s.comfortPct, comfortRule: '18-26 °C and 30-70% relative humidity',
    };
    const bytes = new TextEncoder().encode(JSON.stringify(summary, null, 2) + '\n');
    return { files: [{ name: 'climate-summary.json', type: 'application/json', bytes }], message: `${c.name || 'Weather file'}: ${c.records.toLocaleString('en')} hourly records`, kind: 'ok', stats: { records: c.records } };
  },
};
