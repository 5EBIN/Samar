'use client';
import { useEffect, useRef, useState } from 'react';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import type { OutFile } from '../types';
import { cropRect, imgresize, keep, MAX_OUT, RATIOS } from './tool';

export default function ResizeAndCrop({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [ratio, setRatio] = useState(0);
  const [w, setW] = useState(0);
  const [h, setH] = useState(0);
  const [lock, setLock] = useState(true);
  const [out, setOut] = useState<OutFile | null>(null);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);

  const src = (r = ratio) => (img ? cropRect(img.width, img.height, r) : [0, 0, 1, 1] as const);
  const dims = (r: number) => { const [, , sw, sh] = src(r); setW(Math.round(sw)); setH(Math.round(sh)); };
  const onImage = (i: LoadedImage) => { setImg(i); setRatio(0); setW(i.width); setH(i.height); };
  const pickRatio = (r: number) => { setRatio(r); dims(r); };
  const setWidth = (v: number) => { setW(v); if (lock) { const [, , sw, sh] = src(); setH(keep(v, sw, sh)); } };
  const setHeight = (v: number) => { setH(v); if (lock) { const [, , sw, sh] = src(); setW(keep(v, sh, sw)); } };
  const scale = (p: number) => { const [, , sw, sh] = src(); setW(Math.max(1, Math.round(sw * p / 100))); setH(Math.max(1, Math.round(sh * p / 100))); };

  useEffect(() => {
    if (!img || !w || !h) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await runTool(imgresize, [img.file], { ratio, width: w, height: h });
        if (n !== seq.current) return;
        const f = r.files[0]!;
        setOut(f); setMsg(null);
        setUrl(old => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.type })); });
      } catch (e) { if (n === seq.current) { setOut(null); setMsg({ kind: 'err', text: errorText(e) }); } }
    }, 250);
    return () => clearTimeout(t);
  }, [img, ratio, w, h]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  return (
    <div className="page">
      <ToolHead name={name} sub="Set exact pixels, or crop to a common aspect ratio from the centre." />
      <div className="work">
        <ImageInput onImage={onImage} />
        <div className="card stack">
          <div><span className="lbl">Crop</span>
            <div className="chips" role="group" aria-label="Crop">{RATIOS.map(([l, r]) => <button key={l} className={ratio === r ? 'chip on' : 'chip'} aria-pressed={ratio === r} onClick={() => pickRatio(r)}>{l}</button>)}</div></div>
          <div className="two g10">
            <div><label htmlFor="rw">Width</label><input id="rw" type="number" className="field" min={1} max={MAX_OUT} value={w || ''} onChange={e => setWidth(Math.min(MAX_OUT, Math.max(0, Math.round(+e.target.value))))} /></div>
            <div><label htmlFor="rh">Height</label><input id="rh" type="number" className="field" min={1} max={MAX_OUT} value={h || ''} onChange={e => setHeight(Math.min(MAX_OUT, Math.max(0, Math.round(+e.target.value))))} /></div>
          </div>
          <label className="ck"><input type="checkbox" checked={lock} onChange={e => setLock(e.target.checked)} /> Keep proportions</label>
          <div className="chips">
            {[25, 50, 75].map(p => <button key={p} className="chip" onClick={() => scale(p)}>{p}%</button>)}
            <button className="chip" onClick={() => setWidth(1080)}>1080 wide</button>
          </div>
          {url && <img className="rprev checker" src={url} alt={`Preview at ${out?.name ?? ''}`} />}
          <div className="spread">
            <span className="tag">{out ? `${w}×${h}px · ${kb(out.bytes.length)}` : ''}</span>
            <button className="btn p" disabled={!out} onClick={() => out && saveFile(out.name, out.bytes, out.type)}>Save</button>
          </div>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
