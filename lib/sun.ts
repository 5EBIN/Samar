// Sun position and day facts, as in the demo: the standard low-precision solar formula (about ±0.5°).

/** [name, latitude, longitude, standard UTC offset in hours] */
export const CITIES: readonly (readonly [string, number, number, number])[] = [
  ['Dubai', 25.2048, 55.2708, 4], ['Abu Dhabi', 24.4539, 54.3773, 4], ['Riyadh', 24.7136, 46.6753, 3], ['Doha', 25.2854, 51.531, 3],
  ['Mumbai', 19.076, 72.8777, 5.5], ['Delhi', 28.6139, 77.209, 5.5], ['Bengaluru', 12.9716, 77.5946, 5.5], ['Chennai', 13.0827, 80.2707, 5.5],
  ['Kochi', 9.9312, 76.2673, 5.5], ['Singapore', 1.3521, 103.8198, 8], ['London', 51.5074, -0.1278, 0], ['New York', 40.7128, -74.006, -5],
  ['Sydney', -33.8688, 151.2093, 10],
];
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'] as const;
const rad = Math.PI / 180;

/** [altitude, azimuth] in degrees at a moment (ms since 1970, UTC); azimuth clockwise from north. */
export function sunPos(ms: number, lat: number, lon: number): [number, number] {
  const n = ms / 864e5 + 2440587.5 - 2451545, L = (280.46 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad, eps = (23.439 - 4e-7 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = ((280.46061837 + 360.98564736629 * n) % 360 + 360) % 360, H = (gmst + lon) * rad - ra, la = lat * rad;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
  const az = (Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H)) / rad + 360) % 360;
  return [alt / rad, az];
}

/** The UTC moment for a local clock time: month is 0-based, minutes from midnight, tz in hours. */
export const tms = (y: number, m: number, d: number, min: number, tz: number) => Date.UTC(y, m, d) + (min - tz * 60) * 6e4;
/** Minutes as HH:MM (rounded to the minute first, so 59.6 is 01:00, not 00:60). */
export const hm = (m: number) => { const t = Math.round(m); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
/** Compass point (16) for an azimuth. */
export const compass = (az: number) => DIRS[Math.round((((az % 360) + 360) % 360) / 22.5) % 16]!;

export type Day = { rise: number | null; set: number | null; noon: number; maxAlt: number; length: number | null };
/** Sunrise and sunset (upper limb with refraction, −0.833°), found as the demo did by stepping through the day 2 minutes at a time. */
export function dayFacts(y: number, m: number, d: number, lat: number, lon: number, tz: number): Day {
  let rise: number | null = null, set: number | null = null, noon = 0, maxAlt = -90, prev: number | null = null;
  for (let t = 0; t <= 1440; t += 2) {
    const a = sunPos(tms(y, m, d, t, tz), lat, lon)[0];
    if (prev !== null) { if (prev < -0.833 && a >= -0.833) rise = t; if (prev >= -0.833 && a < -0.833) set = t; }
    if (a > maxAlt) { noon = t; maxAlt = a; }
    prev = a;
  }
  // With an offset far from the place's own, sunset can fall before sunrise on the local clock; the day still wraps midnight.
  const length = rise !== null && set !== null ? (set - rise + 1440) % 1440 : null;
  return { rise, set, noon, maxAlt, length };
}

/** Length and direction of the shadow of an object h metres tall, or null with the sun down. */
export function shadow(h: number, alt: number, az: number): { length: number; dir: string } | null {
  if (!(alt > 0)) return null;
  return { length: h / Math.tan(alt * rad), dir: compass(az + 180) };
}

/** Polar diagram coordinates (400×400, horizon radius 170) for an altitude and azimuth. */
export function polar(alt: number, az: number, cx = 200, cy = 200, R = 170): [number, number] {
  const r = (90 - alt) / 90 * R;
  return [cx + r * Math.sin(az * rad), cy - r * Math.cos(az * rad)];
}
