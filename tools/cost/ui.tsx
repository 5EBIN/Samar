'use client';
import { useEffect, useState } from 'react';
import Bar from '@/components/ui/Bar';
import ToolHead from '@/components/ui/ToolHead';
import { DEFAULT_USAGE, EXAMPLE_ROWS, headline, label, MAX_ROWS, money, parseSaved, ranked, type Row, type Usage } from './tool';

const KEY = 'costRows';
const FIELDS: readonly (readonly [keyof Usage, string, number, number?])[] = [
  ['input', 'Input tokens per call', 0], ['output', 'Output tokens per call', 0], ['calls', 'Calls per day', 0], ['days', 'Days per month', 1, 31],
];

export default function CostCalculator({ name }: { name: string }) {
  const [rows, setRows] = useState<Row[]>(EXAMPLE_ROWS);
  const [u, setU] = useState<Usage>(DEFAULT_USAGE);
  useEffect(() => { try { setRows(parseSaved(localStorage.getItem(KEY))); } catch { /* storage blocked */ } }, []);
  const save = (next: Row[]) => { setRows(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked: rows last this page only */ } };
  const edit = (k: number, f: 0 | 1 | 2, v: string) => save(rows.map((r, i) => (i !== k ? r : f === 0 ? [v.slice(0, 80), r[1], r[2]] : f === 1 ? [r[0], Math.max(0, +v || 0), r[2]] : [r[0], r[1], Math.max(0, +v || 0)])));
  const usage: Usage = { ...u, days: Math.min(31, Math.max(1, u.days)) };
  const list = ranked(rows, usage), top = Math.max(...list.map(x => x.cost), 1e-9);

  return (
    <div className="page">
      <ToolHead name={name} sub="Enter the prices from your provider's pricing page; get the monthly cost for each option, cheapest first." />
      <div className="work">
        <div className="card">
          <h2 aria-live="polite">{headline(rows, usage)}</h2>
          {list.map(x => <div key={x.i} className="mt"><b>{label(x.r)}</b><Bar percent={Math.max(x.cost / top * 100, 1)} label={`${label(x.r)} monthly cost`} /><span>{money(x.cost)}</span></div>)}
          <h3 className="mt16">Your prices (per 1M tokens)</h3>
          <div className="scroll">
            <table>
              <thead><tr><th>Name</th><th>Input $</th><th>Output $</th><th><span className="vh">Remove</span></th></tr></thead>
              <tbody>{rows.map((r, k) => (
                <tr key={k}>
                  <td><input className="field" aria-label={`Name of option ${k + 1}`} value={r[0]} onChange={e => edit(k, 0, e.target.value)} /></td>
                  <td><input className="field" type="number" min={0} step={0.01} aria-label={`Input price of option ${k + 1}`} value={r[1]} onChange={e => edit(k, 1, e.target.value)} /></td>
                  <td><input className="field" type="number" min={0} step={0.01} aria-label={`Output price of option ${k + 1}`} value={r[2]} onChange={e => edit(k, 2, e.target.value)} /></td>
                  <td><button type="button" className="btn sm" aria-label={`Remove option ${k + 1}`} disabled={rows.length < 2} onClick={() => save(rows.filter((_, i) => i !== k))}>×</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <button type="button" className="btn sm mt8" disabled={rows.length >= MAX_ROWS} onClick={() => save([...rows, [`Option ${String.fromCharCode(65 + rows.length)}`, 1, 2]])}>Add option</button>
        </div>
        <div className="card stack">
          {FIELDS.map(([k, text, min, max]) => (
            <div key={k}><label htmlFor={`c_${k}`}>{text}</label><input id={`c_${k}`} type="number" className="field" min={min} max={max} value={u[k]} onChange={e => setU({ ...u, [k]: Math.max(0, +e.target.value || 0) })} /></div>
          ))}
        </div>
      </div>
      <p className="note">Example prices only. No price list is built in, because prices change; your rows are kept in this browser. Token counts for closed models are estimates, so add a margin.</p>
    </div>
  );
}
