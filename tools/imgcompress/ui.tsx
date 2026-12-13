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
  // The result keeps the image and settings it was made from: Save is offered only for a result that matches what is
  // on screen, not for the one before a change that is still being worked out.
  const [out, setOut] = useState<{ file: OutFile; saved: number; from: [LoadedImage, number, Options['format']] } | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);

  // Re-encodes on every change, like the demo ("see the saving instantly"); only the latest result is shown.
  const run = useCallback(async (i: LoadedImage, q: number, f: Options['format']) => {
    const n = ++seq.current;
    try {
      const r = await runTool(imgcompress, [i.file], { quality: q, format: f });
      if (n === seq.current) { setOut({ file: r.files[0]!, saved: r.stats!.saved!, from: [i, q, f] }); setMsg(null); }
    } catch (e) { if (n === seq.current) { setOut(null); setMsg({ kind: 'err', text: errorText(e) }); } }
  }, []);
  useEffect(() => { if (img) void run(img, quality, format); }, [img, quality, format, run]);
  const ready = !!out && out.from[0] === img && out.from[1] === quality && out.from[2] === format;

  return (
    <div className="page">
      <ToolHead name={name} sub="Pick a quality and see the saving instantly." />
      <div className="work">
        <ImageInput onImage={setImg} />
        <div className="card stack">
          <div><label htmlFor="qq">Quality {quality}%</label><input type="range" id="qq" min={20} max={95} value={quality} onChange={e => setQuality(+e.target.value)} /></div>
          <div><label htmlFor="qf">Output</label>
            <select id="qf" className="field" value={format} onChange={e => setFormat(e.target.value as Options['format'])}>
              <option value="image/webp">WebP</option><option value="image/jpeg">JPEG</option>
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
