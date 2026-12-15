'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Bar from '@/components/ui/Bar';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import type { OutFile } from '../types';
import { imgcompress, type Options } from './tool';

export default function ImageCompressor({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [quality, setQuality] = useState(72);
  const [format, setFormat] = useState<Options['format']>('image/webp');
  const [target, setTarget] = useState(false);
  const [palette, setPalette] = useState(false);
  const [dither, setDither] = useState(false); // off by default: on photos it makes files larger and SSIM lower (DECISIONS)
  // The result keeps the image and settings it was made from: Save is offered only for a result that matches what is
  // on screen, not for the one before a change that is still being worked out.
  const [out, setOut] = useState<{ file: OutFile; saved: number; quality: number; from: [LoadedImage, number, Options['format'], boolean, string] } | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);

  // Re-encodes on every change, like the demo ("see the saving instantly"); only the latest result is shown.
  const run = useCallback(async (i: LoadedImage, q: number, f: Options['format'], t: boolean, pal: string) => {
    const n = ++seq.current;
    const slow = f === 'image/avif' || f === 'image/png';
    if (t || slow) setMsg({ kind: 'ok', text: t && f !== 'image/png' ? 'Finding the smallest file that still looks the same…' : f === 'image/png' ? (pal ? 'Reducing to 256 colours…' : 'Optimising the PNG…') : 'Encoding AVIF, which takes a few seconds on a large photo…' });
    try {
      const png = f === 'image/png' && !!pal;
      const r = await runTool(imgcompress, [i.file], { quality: q, format: f, target: t, ...(png ? { palette: true, dither: pal === 'dither' } : {}) });
      if (n === seq.current) { setOut({ file: r.files[0]!, saved: r.stats!.saved!, quality: r.stats!.quality!, from: [i, q, f, t, pal] }); setMsg(t || slow ? { kind: 'ok', text: r.message } : null); }
    } catch (e) { if (n === seq.current) { setOut(null); setMsg({ kind: 'err', text: errorText(e) }); } }
  }, []);
  // In target mode the slider is not used, so its value does not start a new search.
  const lossless = format === 'image/png';
  const q = target || lossless ? 72 : quality;
  // '' = every colour (lossless); 'plain' or 'dither' = 256 colours.
  const pal = lossless && palette ? (dither ? 'dither' : 'plain') : '';
  useEffect(() => { if (img) void run(img, q, format, target, pal); }, [img, q, format, target, pal, run]);
  const ready = !!out && out.from[0] === img && (target || lossless || out.from[1] === quality) && out.from[2] === format && out.from[3] === target && out.from[4] === pal;

  return (
    <div className="page">
      <ToolHead name={name} sub="Pick a quality and see the saving instantly." />
      <div className="work">
        <ImageInput onImage={setImg} />
        <div className="card stack">
          {lossless ? <>
          <div><label htmlFor="qc">Colours</label>
            <select id="qc" className="field" value={palette ? '256' : 'all'} onChange={e => setPalette(e.target.value === '256')}>
              <option value="all">All colours (lossless)</option><option value="256">256 colours (much smaller)</option>
            </select></div>
          {palette
            ? <label className="ck"><input type="checkbox" checked={dither} onChange={e => setDither(e.target.checked)} /> Smooth gradients (dithering)</label>
            : null}
          <p className="hint">{palette ? 'Good for logos, screenshots and drawings. Photos may show colour steps; an image that already has 256 colours or fewer keeps every pixel.' : 'PNG is lossless: every pixel stays the same, and the file is repacked as tightly as it can be.'}</p>
          </> : <>
          <div><label htmlFor="qm">Quality</label>
            <select id="qm" className="field" value={target ? 'target' : 'pick'} onChange={e => setTarget(e.target.value === 'target')}>
              <option value="pick">I&apos;ll pick</option><option value="target">Smallest that looks the same</option>
            </select></div>
          {target
            ? <p className="hint">{ready ? `Chose quality ${out.quality}%.` : 'Tries several qualities and keeps the smallest file that still looks like the original.'}</p>
            : <div><label htmlFor="qq">Quality {quality}%</label><input type="range" id="qq" min={20} max={95} value={quality} onChange={e => setQuality(+e.target.value)} /></div>}
          </>}
          <div><label htmlFor="qf">Output</label>
            <select id="qf" className="field" value={format} onChange={e => setFormat(e.target.value as Options['format'])}>
              <option value="image/webp">WebP</option><option value="image/jpeg">JPEG</option><option value="image/avif">AVIF (smallest, slower)</option><option value="image/png">PNG (lossless)</option>
            </select></div>
          <div className="stats">
            <div className="stat"><span>Original</span><b>{img ? kb(img.file.size) : '–'}</b></div>
            <div className="stat"><span>Compressed</span><b>{out ? kb(out.file.bytes.length) : '–'}</b></div>
            <div className="stat"><span>Saved</span><b>{out ? out.saved + '%' : '–'}</b></div>
          </div>
          <Bar percent={out?.saved ?? 0} label="Size saved" />
          <button className="btn p wide" disabled={!ready} onClick={() => ready && saveFile(out.file.name, out.file.bytes, out.file.type)}>Save image</button>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
