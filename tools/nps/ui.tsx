'use client';
import { useEffect, useMemo, useState } from 'react';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import StackBar from '@/components/ui/StackBar';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { browserCtx, errorText, readFiles } from '@/core/run';
import { checkInput } from '@/tools/types';
import { findCol, guessCol, loadTable, parseTable, SURVEY_SAMPLE, type Table } from '@/lib/table';
import { fmt, interval, NAME, note, nps, RANGE, report, scaleWarning, type Metric } from './tool';

const pct = (x: number) => Math.round(x * 100) + '%';

const SCORE_RE = /nps|score|rating|recommend|csat|ces/i, SEG_RE = /region|segment|group|plan|country|city|team/i;
const SAMPLE_TABLE = parseTable(SURVEY_SAMPLE), SAMPLE_LABEL = 'Sample: 25 grocery-delivery responses (invented)';

export default function NpsCalculator({ name }: { name: string }) {
  // The sample renders on the server, so nothing moves when the page starts (vitals gate, 12-14).
  const [table, setTable] = useState<Table | null>(SAMPLE_TABLE);
  const [file, setFile] = useState(SAMPLE_LABEL);
  const [metric, setMetric] = useState<Metric>('nps');
  const [col, setCol] = useState(() => guessCol(SAMPLE_TABLE.h, SCORE_RE));
  const [seg, setSeg] = useState(() => findCol(SAMPLE_TABLE.h, SEG_RE));
  const [msg, setMsg] = useState<MsgState>(null);

  const use = (t: Table, label: string) => {
    setTable(t); setFile(label); setMsg(null);
    setCol(guessCol(t.h, SCORE_RE));
    setSeg(findCol(t.h, SEG_RE));
  };
  const load = async (f: File) => {
    try { const [inf] = await readFiles([f]); checkInput(nps, [inf!]); use(await loadTable(browserCtx, inf!), f.name); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  useEffect(() => {
    const f = takeHandFile(nps.accepts);
    if (f) void load(f);
  }, []);

  const r = useMemo(() => {
    if (!table) return null;
    try { return report(table, { metric, col, seg }); } catch { return null; }
  }, [table, metric, col, seg]);
  const t = r?.total, [lo, hi] = RANGE[metric];
  const lab = metric === 'nps' ? ['Promoters 9–10', 'Passives 7–8', 'Detractors 0–6'] : [`Satisfied ${metric === 'csat' ? '4–5' : '5–7'}`, '', 'Others'];

  return (
    <div className="page">
      <ToolHead name={name} badge="Nothing is uploaded" sub="Made for shops, cafés, clinics and small teams. Drop the CSV your survey form exports, pick the score column, and get NPS, CSAT or effort score, with how sure you can be and a split by branch or region." />
      <div className="work">
        <div className="card stack">
          <div className="spread">
            <h2 className="m0">{t ? `${NAME[metric]} ${fmt(metric, t.score)}` : table ? 'No valid scores' : ''}</h2>
            <span className="tag">{t ? `${t.n} responses${r!.skipped ? ` · ${r!.skipped} skipped` : ''}` : ''}</span>
          </div>
          {t && <StackBar label={NAME[metric]} parts={[{ percent: t.parts[0] * 100, tone: 'ok', label: lab[0]! }, { percent: t.parts[1] * 100, tone: 'mid', label: lab[1]! }, { percent: t.parts[2] * 100, tone: 'bad', label: lab[2]! }]} />}
          {t && scaleWarning(r!, metric) && <div className="msg warn" role="status">{scaleWarning(r!, metric)} <b>{r!.skipped} skipped</b></div>}
          {table && !t && <div className="msg warn">No values between {lo} and {hi} in “{table.h[col]}”. Pick another column or metric.</div>}
          {t && (
            <div className="stats">
              {(metric === 'nps' ? [[lab[0], pct(t.parts[0])], [lab[1], pct(t.parts[1])], [lab[2], pct(t.parts[2])]] : [[lab[0], pct(t.parts[0])], ['Mean', `${t.mean!.toFixed(2)} / ${t.max}`]])
                .concat([['95% interval', interval(metric, t)]]).map(([k, v]) => <div className="stat" key={k}><span>{k}</span><b>{v}</b></div>)}
            </div>
          )}
          {t && (
            <div className="scroll">
              <table>
                <thead><tr><th>{r!.label}</th><th>n</th><th>{NAME[metric]}</th><th>95% interval</th></tr></thead>
                <tbody>{r!.segments.map(([k, s]) => <tr key={k}><td>{k}</td><td>{s.n}</td><td><b>{fmt(metric, s.score)}</b></td><td>{interval(metric, s)}{s.n < 30 && <> <span className="pill warn">small n</span></>}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {t && <p className="note mt4">{note(t.n)}</p>}
        </div>
        <div className="card stack">
          <Dropzone accept={nps.accepts.join(',')} title={file && !file.startsWith('Sample') ? file : 'Drop your survey export'} hint="CSV, Excel, TSV or JSON; one row per respondent, any column names." onFiles={fs => void load(fs[0]!)} />
          <div><label htmlFor="nm">Metric</label>
            <select id="nm" className="field" value={metric} onChange={e => setMetric(e.target.value as Metric)}>
              <option value="nps">NPS (0–10)</option><option value="csat">CSAT (1–5)</option><option value="ces">CES (1–7)</option>
            </select></div>
          <div className="row">
            <div className="f1"><label htmlFor="nc">Score column</label>
              <select id="nc" className="field" value={col} onChange={e => setCol(+e.target.value)}>{table?.h.map((h, i) => <option key={i} value={i}>{h}</option>)}</select></div>
            <div className="f1"><label htmlFor="ns">Split by</label>
              <select id="ns" className="field" value={seg} onChange={e => setSeg(+e.target.value)}><option value={-1}>Nothing</option>{table?.h.map((h, i) => <option key={i} value={i}>{h}</option>)}</select></div>
          </div>
          {file.startsWith('Sample') && <p className="note mt0">{file}.</p>}
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
