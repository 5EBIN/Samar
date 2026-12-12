// Timestamp and time zones (the demo's tool): Unix seconds or milliseconds to dates across the zones in the demo, and back.
import { z } from 'zod';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const ZONES = [['UTC', 'UTC'], ['Asia/Dubai', 'Dubai'], ['Asia/Kolkata', 'India'], ['Asia/Riyadh', 'Riyadh'], ['Europe/London', 'London'], ['America/New_York', 'New York'], ['Asia/Singapore', 'Singapore']] as const;

/** Whole or decimal seconds, or milliseconds when there are more than 11 digits (as in the demo). Null if not a valid date. */
export function parseStamp(v: string): Date | null {
  const s = v.trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s), digits = s.replace(/^-/, '').split('.')[0]!.length;
  const d = new Date(digits > 11 ? n : n * 1000);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z');
export const zoneRows = (d: Date) => ZONES.map(([z, n]) => [n, new Intl.DateTimeFormat('en-GB', { timeZone: z, dateStyle: 'medium', timeStyle: 'medium' }).format(d)] as const);

export function relative(d: Date, now = Date.now(), locale?: string): string {
  const s = Math.round((d.getTime() - now) / 1000), a = Math.abs(s);
  const rt = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  return a < 60 ? rt.format(s, 'second') : a < 3600 ? rt.format(Math.round(s / 60), 'minute') : a < 86400 ? rt.format(Math.round(s / 3600), 'hour') : rt.format(Math.round(s / 86400), 'day');
}

/** The value for a datetime-local input, in this device's time zone. */
export function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear()).padStart(4, '0')}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const Options = z.object({ stamp: z.string().max(40) }).strict();
export type Options = z.input<typeof Options>;

export const time: ToolDef<Options> = {
  id: 'time',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    if (files.length) throw new ToolError('This tool takes a timestamp, not a file.');
    const d = parseStamp(Options.parse(opts).stamp);
    if (!d) throw new ToolError('Not a valid date');
    const body = { iso: iso(d), seconds: Math.floor(d.getTime() / 1000), milliseconds: d.getTime(), zones: Object.fromEntries(zoneRows(d)) };
    return { files: [{ name: 'time.json', type: 'application/json', bytes: new TextEncoder().encode(JSON.stringify(body, null, 2)) }], message: body.iso, stats: { seconds: body.seconds } };
  },
};
