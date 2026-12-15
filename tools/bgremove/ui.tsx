'use client';
// Background remover page (group 11 part 3). The cut-out runs only when asked, because the first run downloads the
// runtime and the model (about 19 MB, kept for offline use); the sample picture is never cut out by itself.
import { useEffect, useRef, useState } from 'react';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import MakeOffline from '@/components/MakeOffline';
import Bar from '@/components/ui/Bar';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { DOWNLOAD_BYTES, MODEL, RUNTIME } from '@/engines/bgmask';
import type { OutFile } from '../types';
import { bgremove, type Options } from './tool';

const OUTPUTS = [['png', 'Transparent PNG'], ['jpeg-white', 'JPEG on white']] as const;
const MB = Math.round(DOWNLOAD_BYTES / 1048576);

export default function BackgroundRemover({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [output, setOutput] = useState<Options['output']>('png');
  const [pct, setPct] = useState<number | null>(null);
  const [out, setOut] = useState<{ file: OutFile; url: string; img: LoadedImage; output: Options['output'] } | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);
  useEffect(() => () => { if (out) URL.revokeObjectURL(out.url); }, [out]);
  useEffect(() => { setOut(null); setMsg(null); }, [img]);

  const go = async () => {
    if (!img) return;
    const n = ++seq.current;
    setPct(0); setMsg(null);
    try {
      const r = await runTool(bgremove, [img.file], { output }, p => { if (n === seq.current) setPct(p * 100); });
      if (n !== seq.current) return;
      const f = r.files[0]!;
      setOut({ file: f, url: URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.type })), img, output });
      setMsg({ kind: r.kind ?? 'ok', text: r.message });
    } catch (e) { if (n === seq.current) setMsg({ kind: 'err', text: errorText(e) }); }
    finally { if (n === seq.current) setPct(null); }
  };
  const ready = !!out && out.img === img && out.output === output;

  return (
    <div className="page">
      <ToolHead name={name} sub="Get the subject of a photo on a transparent background. It runs in this tab; your photo never leaves your device." />
      <div className="work">
        <ImageInput onImage={setImg} />
        <div className="card stack">
          <Seg label="Save as" value={output} options={OUTPUTS} onChange={v => setOutput(v as Options['output'])} />
          <div className="row">
            <button className="btn p" disabled={!img || pct !== null} onClick={() => void go()}>Remove background</button>
            {ready && <button className="btn" onClick={() => saveFile(out.file.name, out.file.bytes, out.file.type)}>Save {output === 'png' ? 'PNG' : 'JPEG'} ({kb(out.file.bytes.length)})</button>}
          </div>
          {pct !== null && <Bar percent={pct} label="Removing the background" />}
          {ready && <div className={output === 'png' ? 'checker' : ''}><img className="bgx-out" src={out.url} alt={`The subject of ${out.img.file.name} with the background removed`} /></div>}
          <Msg m={msg} />
          <p className="note m0">The first cut-out downloads the cutting engine and model (about {MB} MB) and keeps them for next time. Photos with one clear subject work best; fine hair, glass and busy backgrounds can leave soft or missed edges.</p>
          <MakeOffline files={[{ ...RUNTIME }, { ...MODEL }]} what="The background remover" />
          <p className="note m0">Model: U²-Net (u2netp), Apache-2.0, as converted to ONNX by rembg (MIT). Notices are on the Licences page.</p>
        </div>
      </div>
    </div>
  );
}
