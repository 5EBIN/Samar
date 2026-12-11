'use client';
import { useState } from 'react';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import type { OutFile } from '../types';
import { imgkb, type Options } from './tool';

const PRESETS = [20, 50, 100, 200, 500];

export default function CompressToKb({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [value, setValue] = useState('50');
  const [unit, setUnit] = useState<'kb' | 'mb'>('kb');
  const [format, setFormat] = useState<Options['format']>('image/jpeg');
  const [out, setOut] = useState<OutFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<MsgState>(null);

  const go = async (v = value, u = unit) => {
    if (!img) return;
    setBusy(true); setMsg(null); setOut(null);
    try {
      const n = +v || 50;
      const label = /^\d{1,6}(?:\.\d{1,2})?$/.test(v) ? v + u : undefined;
      const r = await runTool(imgkb, [img.file], { targetKb: n * (u === 'mb' ? 1024 : 1), format, label });
      setOut(r.files[0]!); setMsg({ kind: 'ok', text: r.message });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy(false);
  };
  const onImage = (i: LoadedImage) => { setImg(i); setOut(null); setMsg(null); };

  return (
    <div className="page">
      <ToolHead name={name} sub="For forms that say “photo under 50 KB”. We search quality first, then shrink dimensions only if needed." />
      <div className="work">
        <ImageInput onImage={onImage} />
        <div className="card stack">
          <div><label htmlFor="kt">Target size</label>
            <div className="row"><input id="kt" type="number" className="field grow" value={value} min={5} onChange={e => setValue(e.target.value)} />
              <Seg label="Unit" value={unit} onChange={setUnit} options={[['kb', 'KB'], ['mb', 'MB']]} /></div></div>
          <div className="chips">{PRESETS.map(v => <button key={v} className="chip" disabled={busy || !img} onClick={() => { setValue(String(v)); setUnit('kb'); void go(String(v), 'kb'); }}>{v} KB</button>)}</div>
          <div><label htmlFor="kf">Format</label>
            <select id="kf" className="field" value={format} onChange={e => setFormat(e.target.value as Options['format'])}>
              <option value="image/jpeg">JPEG (most forms)</option><option value="image/webp">WebP</option>
            </select></div>
          <button className="btn p wide" disabled={busy || !img} onClick={() => void go()}>{busy ? 'Searching…' : 'Compress to target'}</button>
          <Msg m={msg} />
          <button className="btn wide" disabled={!out} onClick={() => out && saveFile(out.name, out.bytes, out.type)}>Save image</button>
        </div>
      </div>
    </div>
  );
}
