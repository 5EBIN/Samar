'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import CsvBox from '@/components/ui/CsvBox';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import TablePreview from '@/components/ui/TablePreview';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandFile } from '@/core/handoff';
import { latestOnly } from '@/core/latest';
import { browserCtx, errorText, readFiles } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { rowsToCsv, SAMPLE_CUST } from '@/lib/csv';
import { rowsOf } from '@/lib/table';
import { XLSX_TYPE, type Workbook } from '@/lib/xlsx';
import { dataRows, openWorkbook, toXlsx } from './tool';

type Mode = 'x2c' | 'c2x';

function ExcelToCsv() {
  const [wb, setWb] = useState<Workbook | null>(null);
  const [sheet, setSheet] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  // Until the first workbook (the sample, or a file handed over) is in, the preview keeps the table's height, so the
  // page does not jump on phones when it arrives (the preview sits above the controls there).
  const [opening, setOpening] = useState(true);
  const rows = useMemo(() => (wb && sheet ? wb.rows(sheet) : []), [wb, sheet]);
  // Only the newest file counts: a workbook dropped while the sample is still being made must not be replaced by it.
  const latest = useRef(latestOnly()).current;

  const load = async (f: File, ticket = latest.next()) => {
    setBusy('Reading…'); setMsg(null);
    try {
      if (/\.xls$/i.test(f.name)) throw new Error('Old .xls files are not supported; save as .xlsx first.');
      const [inf] = await readFiles([f]);
      const w = await openWorkbook(browserCtx, inf!.bytes);
      if (!latest.isLatest(ticket)) return;
      setWb(w); setSheet(w.sheets[0]!.name);
      setMsg({ kind: 'ok', text: `${f.name}: ${w.sheets.length} sheet${w.sheets.length > 1 ? 's' : ''}` });
    } catch (e) { if (latest.isLatest(ticket)) setMsg({ kind: 'err', text: errorText(e) }); }
    if (latest.isLatest(ticket)) setBusy('');
  };
  const sample = async () => {
    const ticket = latest.next();
    setBusy('Making sample…'); setMsg(null);
    try {
      const b = await toXlsx(browserCtx, rowsOf(SAMPLE_CUST));
      if (!latest.isLatest(ticket)) return;
      setBusy('');
      await load(new File([b as BlobPart], 'customers-sample.xlsx', { type: XLSX_TYPE }), ticket);
    } catch (e) { if (latest.isLatest(ticket)) { setMsg({ kind: 'err', text: errorText(e) }); setBusy(''); } }
  };
  useEffect(() => { const f = takeHandFile(['.xlsx', '.xlsm']); void (f ? load(f) : sample()).finally(() => setOpening(false)); }, []);

  return (
    <div className="work">
      <div className="card">
        <div className="spread"><h3 className="m0">{sheet || 'Preview'}</h3>{wb && <span className="tag">{dataRows(rows).toLocaleString('en')} rows</span>}</div>
        <div className={opening && !wb ? 'mt10 tpwait' : 'mt10'} aria-live="polite">{busy === 'Reading…' ? <p className="sub">Reading…</p> : wb ? <TablePreview rows={rows} label={`Sheet ${sheet}`} /> : <p className="sub">Drop an .xlsx file to see its sheets.</p>}</div>
      </div>
      <div className="card stack">
        <Dropzone accept=".xlsx,.xlsm" title="Drop an .xlsx file" hint="or tap to choose" onFiles={fs => void load(fs[0]!)} />
        <div>
          <span className="lbl">Sheet</span>
          <div className="chips" role="group" aria-label="Sheet">
            {wb?.sheets.map(s => <button key={s.name} type="button" className={`chip ${s.name === sheet ? 'on' : ''}`} aria-pressed={s.name === sheet} onClick={() => setSheet(s.name)}>{s.name}</button>)}
          </div>
        </div>
        <div className="row">
          <button type="button" className="btn p" disabled={!rows.length} onClick={() => saveFile(`${sheet || 'sheet'}.csv`, new Blob([rowsToCsv(rows)], { type: 'text/csv' }))}>Save CSV</button>
          <button type="button" className="btn" disabled={!rows.length} onClick={() => void copyText(rowsToCsv(rows))}>Copy</button>
          <button type="button" className="btn" disabled={!!busy} onClick={() => void sample()}>{busy === 'Making sample…' ? busy : 'Try a sample workbook'}</button>
        </div>
        <p className="note m0">Dates appear as Excel serial numbers and formulas as their last saved value. Cells that start with = + - or @ get a leading apostrophe in the CSV, so a spreadsheet does not run them.</p>
        <Msg m={msg} />
      </div>
    </div>
  );
}

function CsvToExcel() {
  const [csv, setCsv] = useState(SAMPLE_CUST);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<MsgState>(null);
  const rows = useMemo(() => rowsOf(csv), [csv]);
  const save = async () => {
    setBusy(true); setMsg(null);
    try { saveFile('converted.xlsx', new Blob([(await toXlsx(browserCtx, rows)) as BlobPart], { type: XLSX_TYPE })); }
    catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <div className="work">
      <div className="card"><CsvBox id="cx" label="CSV" value={csv} onChange={setCsv} tall={260} /></div>
      <div className="card stack">
        <div className="stats">
          <div className="stat"><span>Rows</span><b>{dataRows(rows).toLocaleString('en')}</b></div>
          <div className="stat"><span>Columns</span><b>{rows[0]?.length ?? 0}</b></div>
        </div>
        <button type="button" className="btn p wide" disabled={busy || !rows.length} onClick={() => void save()}>{busy ? 'Saving…' : 'Save .xlsx'}</button>
        <p className="note m0">Plain numbers are stored as numbers; everything else, including numbers with leading zeros like 007, as text.</p>
        <Msg m={msg} />
      </div>
    </div>
  );
}

export default function ExcelCsv({ name }: { name: string }) {
  const [mode, setMode] = useState<Mode>('x2c');
  return (
    <div className="page">
      <ToolHead name={name} sub="Pick a sheet from an .xlsx file and get clean CSV, or turn a CSV into a spreadsheet. The workbook is unzipped and read in this tab." />
      <div className="mb14"><Seg label="Direction" value={mode} options={[['x2c', 'Excel → CSV'], ['c2x', 'CSV → Excel']]} onChange={setMode} /></div>
      {mode === 'x2c' ? <ExcelToCsv /> : <CsvToExcel />}
    </div>
  );
}
