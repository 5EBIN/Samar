'use client';
import { useEffect, useMemo, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { errorText, runTool } from '@/core/run';
import { CITIES, MON, dayFacts, hm, polar, shadow, sunPos, tms } from '@/lib/sun';
import { climate, parseEpw, shares, type Climate } from './tool';

const rad = Math.PI / 180;
const f1 = (v: number) => v.toFixed(1);

function SunPath({ lat, lon, tz, y, m, d, min }: { lat: number; lon: number; tz: number; y: number; m: number; d: number; min: number }) {
  const cx = 200, cy = 200, R = 170;
  const curve = (mm: number, dd: number) => {
    const pts: [number, number][] = [];
    for (let t = 0; t < 1440; t += 10) { const [al, az] = sunPos(tms(y, mm, dd, t, tz), lat, lon); if (al > 0) pts.push(polar(al, az)); }
    return pts;
  };
  const line = (pts: [number, number][], cls: string, label?: string) => {
    if (pts.length < 2) return null;
    const [lx, ly] = pts[Math.floor(pts.length / 2)]!;
    return <g key={cls}><polyline className={cls} points={pts.map(p => `${f1(p[0])},${f1(p[1])}`).join(' ')} />{label && <text className="sp-clab" x={lx} y={ly - 6}>{label}</text>}</g>;
  };
  const hours = [];
  for (let h = 6; h <= 18; h += 2) {
    const [al, az] = sunPos(tms(y, 5, 21, h * 60, tz), lat, lon);
    if (al > 2) { const [x, yy] = polar(al, az); hours.push(<g key={h}><circle className="sp-hdot" cx={x} cy={yy} r={2} /><text className="sp-lab sp-mid" x={x} y={yy - 5}>{h}h</text></g>); }
  }
  const [al, az] = sunPos(tms(y, m, d, min, tz), lat, lon), sun = al > 0 ? polar(al, az) : null;
  return (
    <svg viewBox="0 0 400 400" className="sp" role="img" aria-label="Sun path diagram">
      <circle className="sp-face" cx={cx} cy={cy} r={R} />
      {[15, 30, 45, 60, 75].map(a => <g key={a}><circle className="sp-ring" cx={cx} cy={cy} r={(90 - a) / 90 * R} /><text className="sp-lab" x={cx + 3} y={cy - (90 - a) / 90 * R + 11}>{a}°</text></g>)}
      {Array.from({ length: 12 }, (_, i) => { const [x2, y2] = polar(0, i * 30); return <line key={i} className="sp-ring" x1={cx} y1={cy} x2={x2} y2={y2} />; })}
      {([['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const).map(([t, a]) => { const [x2, y2] = polar(-11, a); return <text key={t} className="sp-dir" x={x2} y={y2 + 4}>{t}</text>; })}
      {line(curve(5, 21), 'sp-jun', '21 Jun')}{line(curve(2, 20), 'sp-eq', 'Equinox')}{line(curve(11, 21), 'sp-dec', '21 Dec')}{line(curve(m, d), 'sp-day')}
      {hours}
      {sun && <circle className="sp-sun" cx={sun[0]} cy={sun[1]} r={9} />}
    </svg>
  );
}

function MonthChart({ months }: { months: Climate['months'] }) {
  const ok = months.filter(Boolean) as NonNullable<Climate['months'][number]>[];
  const lo = Math.floor(Math.min(...ok.map(s => s.min)) / 5) * 5, hi = Math.ceil(Math.max(...ok.map(s => s.max)) / 5) * 5;
  const X0 = 44, TW = 250, x = (v: number) => X0 + (hi > lo ? (v - lo) / (hi - lo) : 0.5) * TW;
  return (
    <svg viewBox="0 0 420 292" className="mtc" role="img" aria-label="Monthly temperature in °C: low, mean and high">
      {months.map((s, i) => (
        <g key={i} transform={`translate(0 ${i * 24 + 4})`}>
          <text className="mt-mon" x={0} y={11}>{MON[i]}</text>
          <rect className="mt-track" x={X0} y={1} width={TW} height={12} rx={6} />
          {s && <><rect className="mt-range" x={x(s.min)} y={1} width={Math.max(0, x(s.max) - x(s.min))} height={12} rx={6} /><rect className="mt-mean" x={x(s.mean) - 2} y={-1} width={4} height={16} rx={2} /></>}
          <text className="mt-val" x={X0 + TW + 10} y={11}>{s ? `${s.min.toFixed(0)} / ${s.mean.toFixed(1)} / ${s.max.toFixed(0)}` : 'no data'}</text>
        </g>
      ))}
    </svg>
  );
}

function WindRose({ c }: { c: Climate }) {
  const mx = Math.max(...c.wind);
  return (
    <svg viewBox="-10 -10 320 320" className="wr" role="img" aria-label="Wind rose">
      <circle className="sp-face" cx={150} cy={150} r={120} />
      {[0.33, 0.66].map(f => <circle key={f} className="sp-ring" cx={150} cy={150} r={120 * f} />)}
      {mx > 0 && c.wind.map((v, k) => {
        const a = (k * 22.5 - 8) * rad, b = (k * 22.5 + 8) * rad, r = v / mx * 115;
        return <path key={k} className={k === c.prevailing ? 'wr-p on' : 'wr-p'} d={`M150 150 L${150 + r * Math.sin(a)} ${150 - r * Math.cos(a)} A${r} ${r} 0 0 1 ${150 + r * Math.sin(b)} ${150 - r * Math.cos(b)}Z`} />;
      })}
      {([['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const).map(([t, a]) => <text key={t} className="sp-dir" x={150 + 136 * Math.sin(a * rad)} y={154 - 136 * Math.cos(a * rad)}>{t}</text>)}
    </svg>
  );
}

export default function SunAndClimate({ name }: { name: string }) {
  const [city, setCity] = useState('0');
  const [lat, setLat] = useState(String(CITIES[0]![1]));
  const [lon, setLon] = useState(String(CITIES[0]![2]));
  const [tz, setTz] = useState(String(CITIES[0]![3]));
  const [date, setDate] = useState('');
  const [min, setMin] = useState(600);
  const [height, setHeight] = useState('10');
  const [place, setPlace] = useState<string | null>(null);
  const [epw, setEpw] = useState<Climate | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);

  // Today's date only once in the browser, so the static page doesn't carry the build date.
  useEffect(() => { const n = new Date(); setDate(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`); }, []);
  const pickCity = (v: string) => {
    setCity(v); setPlace(null);
    const c = CITIES[+v];
    if (v !== 'x' && c) { setLat(String(c[1])); setLon(String(c[2])); setTz(String(c[3])); }
  };
  const coord = (set: (v: string) => void) => (v: string) => { set(v); setCity('x'); setPlace(null); };

  const loadEpw = async (f: File) => {
    setMsg(null);
    try {
      await runTool(climate, [f], {});
      const c = parseEpw(await f.text());
      setEpw(c); setCity('x'); setLat(String(c.lat)); setLon(String(c.lon)); setTz(String(c.tz));
      setPlace([c.name, c.country].filter(Boolean).join(', ') || 'Weather file');
      setMsg({ kind: 'ok', text: `${c.name || 'Weather file'}: ${c.records.toLocaleString('en')} hourly records` });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => { const f = takeHandFile(climate.accepts); if (f) void loadEpw(f); }, []);

  const la = Number(lat), lo = Number(lon), z = Number(tz), [Y, M, D] = date.split('-').map(Number);
  const bad = lat.trim() === '' || !(Math.abs(la) <= 90) ? 'Latitude must be between −90 and 90.'
    : lon.trim() === '' || !(Math.abs(lo) <= 180) ? 'Longitude must be between −180 and 180.'
      : tz.trim() === '' || !(z >= -12 && z <= 14) ? 'UTC offset must be between −12 and 14 hours.' : null;
  const ready = !bad && !!Y && !!M && !!D;
  const facts = useMemo(() => (ready ? dayFacts(Y!, M! - 1, D!, la, lo, z) : null), [ready, Y, M, D, la, lo, z]);
  const now = ready ? sunPos(tms(Y!, M! - 1, D!, min, z), la, lo) : null;
  const sh = now ? shadow(Math.max(0, Number(height) || 0), now[0], now[1]) : null;
  const label = place ?? (city === 'x' ? 'Custom' : CITIES[+city]![0]);
  const title = ready ? `${label}, ${new Date(Date.UTC(Y!, M! - 1, D!)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : label;
  const stats: [string, string][] = facts && now ? [
    ['Sunrise', facts.rise !== null ? hm(facts.rise) : '—'], ['Sunset', facts.set !== null ? hm(facts.set) : '—'],
    ['Day length', facts.length !== null ? hm(facts.length) : '—'], ['Solar noon', hm(facts.noon)], ['Max altitude', f1(facts.maxAlt) + '°'],
    ['Sun now', now[0] > 0 ? `${f1(now[0])}° at ${now[1].toFixed(0)}°` : 'Below horizon'],
    ['Shadow', sh ? `${sh.length > 999 ? '> 999 m' : f1(sh.length) + ' m'} to ${sh.dir}` : '—'],
  ] : !bad && !date ? ['Sunrise', 'Sunset', 'Day length', 'Solar noon', 'Max altitude', 'Sun now', 'Shadow'].map(k => [k, '—'] as [string, string]) : [];
  const s = epw ? shares(epw) : null;

  return (
    <div className="page">
      <ToolHead name={name} sub="Sun angles, day length and shadow length for any place and date. Drop an EnergyPlus weather file (.epw) for the climate charts architecture studios use." />
      <div className="work">
        <div className="card">
          <div className="spread"><h2 className="m0">{title}</h2><span className="tag">Polar sun path</span></div>
          <div className="spbox">{ready ? <SunPath lat={la} lon={lo} tz={z} y={Y!} m={M! - 1} d={D!} min={min} /> : <p className={`note${!bad && !date ? ' spwait' : ''}`}>{bad ?? (date ? 'Pick a date.' : 'Reading today’s date…')}</p>}</div>
        </div>
        <div className="card stack">
          <div><label htmlFor="cpc">Place</label>
            <select id="cpc" className="field" value={city} onChange={e => pickCity(e.target.value)}>
              {CITIES.map((c, i) => <option key={c[0]} value={i}>{c[0]}</option>)}<option value="x">Custom coordinates</option></select></div>
          <div className="two g10">
            <div><label htmlFor="cpla">Latitude</label><input id="cpla" type="number" step="0.0001" min={-90} max={90} className="field" value={lat} onChange={e => coord(setLat)(e.target.value)} /></div>
            <div><label htmlFor="cplo">Longitude</label><input id="cplo" type="number" step="0.0001" min={-180} max={180} className="field" value={lon} onChange={e => coord(setLon)(e.target.value)} /></div>
          </div>
          <div className="two g10">
            <div><label htmlFor="cpd">Date</label><input id="cpd" type="date" className="field" value={date} onChange={e => setDate(e.target.value)} /></div>
            <div><label htmlFor="cptz">UTC offset (h)</label><input id="cptz" type="number" step="0.5" min={-12} max={14} className="field" value={tz} onChange={e => setTz(e.target.value)} /></div>
          </div>
          <div><label htmlFor="cph">Time <span>{hm(min)}</span></label><input id="cph" type="range" min={0} max={1439} step={5} value={min} onChange={e => setMin(+e.target.value)} /></div>
          <div><label htmlFor="cpo">Object height (m) for shadow</label><input id="cpo" type="number" className="field" value={height} min={0} onChange={e => setHeight(e.target.value)} /></div>
          {bad && <Msg m={{ kind: 'err', text: bad }} />}
          <div className="stats" role="group" aria-label="Sun facts">{stats.map(([k, v]) => <div key={k} className="stat"><span>{k}</span><b className="f20">{v}</b></div>)}</div>
        </div>
      </div>
      <section className="sec">
        <div className="spread"><h2 className="m0">Climate from a weather file</h2><span className="hint">Free EPW files: climate.onebuilding.org</span></div>
        <div className="work mt12">
          <div className="card" role="region" aria-label="Climate">
            {!epw || !s ? <p className="sub m0">Drop an .epw file to see monthly temperatures, the wind rose and comfortable hours. Free files for thousands of locations are published by climate.onebuilding.org.</p> : <>
              <h3>Monthly temperature (°C): low, mean and high</h3>
              <MonthChart months={epw.months} />
              <div className="two mt16 aic">
                <div><h3>Wind rose</h3><WindRose c={epw} /></div>
                <div className="stats">
                  <div className="stat"><span>Prevailing wind</span><b>{s.prevailing ?? '—'}</b></div>
                  <div className="stat"><span>{s.prevailing ? `Mean speed from ${s.prevailing}` : 'Mean speed'}</span><b>{s.prevailingSpeed !== null ? `${f1(s.prevailingSpeed)} m/s` : '—'}</b></div>
                  <div className="stat"><span>Calm hours</span><b>{s.calmPct !== null ? `${s.calmPct}%` : '—'}</b></div>
                  <div className="stat"><span>Comfortable hours</span><b>{s.comfortPct !== null ? `${s.comfortPct}%` : '—'}</b></div>
                </div>
              </div>
              <p className="note">Comfortable = 18–26 °C and 30–70% relative humidity, a simple rule of thumb, not an adaptive comfort model. Hours with missing readings are left out of the shares.</p>
            </>}
          </div>
          <div className="card stack">
            <Dropzone accept=".epw" title={epw ? `${epw.name || 'Weather file'} loaded` : 'Drop an .epw file'} hint={epw ? 'drop another to replace' : 'EnergyPlus weather file, about 1.5 MB'} onFiles={fs => { if (fs[0]) void loadEpw(fs[0]); }} />
            <Msg m={msg} />
          </div>
        </div>
      </section>
      <p className="note">Solar position uses the standard low-precision formula (about ±0.5°). Times are standard time; adjust the UTC offset for daylight saving. For design decisions, confirm with your project&apos;s climate data.</p>
    </div>
  );
}
