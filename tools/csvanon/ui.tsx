'use client';
import { useEffect, useMemo, useState } from 'react';
import CsvBox, { CSV_MAX_BYTES } from '@/components/ui/CsvBox';
import TablePreview from '@/components/ui/TablePreview';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { useHydrated } from '@/core/hydrated';
import { errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { rowsToCsv, SAMPLE_CUST } from '@/lib/csv';
import { rowsOf } from '@/lib/table';
import { anonymise, guess, MODES, newSalt, type Mode } from './tool';

export default function CsvAnon({ name }: { name: string }) {
  const [text, setText] = useState(SAMPLE_CUST);
  const [modes, setModes] = useState<ReadonlyMap<string, Mode>>(new Map());
  const [salt] = useState(newSalt);
  const hydrated = useHydrated();
  const [out, setOut] = useState<string[][]>([]);
  const [err, setErr] = useState('');
  const rows = useMemo(() => rowsOf(text), [text]);
  const header = rows[0] ?? [];
  const modeOf = (c: string) => modes.get(c) ?? guess(c);

  useEffect(() => {
    const f = takeHandFile(['.csv', 'text/csv']);
    if (!f) return;
    if (f.size > CSV_MAX_BYTES) { setErr('Over 50 MB: use Split a large CSV.'); return; }
    void f.text().then(t => { setText(t); setModes(new Map()); }, e => setErr(errorText(e)));
  }, []);
  useEffect(() => {
    let live = true;
    anonymise(rows, modes, salt).then(o => { if (live) { setOut(o); setErr(''); } }, e => { if (live) { setOut([]); setErr(errorText(e)); } });
    return () => { live = false; };
  }, [rows, modes, salt]);
  const csv = out.length ? rowsToCsv(out) : '';

  return (
    <div className="page">
      <ToolHead name={name} sub="Before you share a dataset with a vendor, a colleague or an AI tool, choose what happens to each column. Automated detection can miss items. Review the output before sharing." />
      <div className="work">
        <div className="card">
          <div className="spread">
            <h3 className="m0">Result</h3>
            <div className="row">
              <button type="button" className="btn sm" disabled={!csv} onClick={() => void copyText(csv)}>Copy</button>
              <button type="button" className="btn sm p" disabled={!csv} onClick={() => saveFile('anonymised.csv', new Blob([csv], { type: 'text/csv' }))}>Save CSV</button>
            </div>
          </div>
          <div className="mt10 anres">{err ? <div className="msg err" role="alert">{err}</div> : out.length ? <TablePreview rows={out} label="Anonymised table" />
            // Hashing runs after the page starts: hold the table's place with dots so nothing below it moves (vitals gate, 12-14).
            : rows.length > 1 ? <TablePreview rows={[header, ...rows.slice(1).map(r => r.map(() => '…'))]} label="Anonymised table" /> : null}</div>
        </div>
        <div className="card stack">
          <CsvBox id="ani" label="Data" value={text} onChange={t => { setText(t); setModes(new Map()); }} />
          {header.length > 0 && (
            <div>
              <span className="lbl">Columns</span>
              {header.map((c, i) => (
                <div className="spread anrow" key={i}>
                  <b>{c}</b>
                  <select className="field auto" aria-label={c} value={modeOf(c)} onChange={e => setModes(new Map(modes).set(c, e.target.value as Mode))}>
                    {MODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}
          <p className="note m0">Salt for this visit: {hydrated ? salt.slice(0, 6) : ''}…</p>
        </div>
      </div>
      <p className="note">Pseudonyms stay consistent within the file (the same name always becomes the same “Person 004”). Hashes use a random salt made fresh each visit and never stored, so they cannot be reversed or matched across visits. Anonymised data can sometimes be re-identified when combined with other data; remove columns you don’t need.</p>
    </div>
  );
}
