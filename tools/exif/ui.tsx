'use client';
import { useState } from 'react';
import ImageInput, { type LoadedImage } from '@/components/ui/ImageInput';
import Msg, { type MsgState } from '@/components/ui/Msg';
import ToolHead from '@/components/ui/ToolHead';
import { errorText, runTool } from '@/core/run';
import { saveFile } from '@/core/save';
import { exif, scanMeta, type Found } from './tool';

export default function RemoveExif({ name }: { name: string }) {
  const [img, setImg] = useState<LoadedImage | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<MsgState>(null);

  const onImage = async (i: LoadedImage) => { setImg(i); setMsg(null); setFound(scanMeta(await i.file.arrayBuffer())); };
  const save = async () => {
    if (!img) return;
    setBusy(true); setMsg(null);
    try {
      const r = await runTool(exif, [img.file], {});
      const f = r.files[0]!;
      saveFile(f.name, f.bytes, f.type);
      setMsg({ kind: 'ok', text: r.message });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); } finally { setBusy(false); }
  };

  return (
    <div className="page">
      <ToolHead name={name} sub="Phone photos can carry GPS location, camera model and time. See what is inside, then save a clean copy." />
      <div className="work">
        <ImageInput onImage={i => void onImage(i)} />
        <div className="card stack">
          <h3 className="m0">Found in this file</h3>
          {found && (found.length
            ? <div className="scroll"><table><tbody>{found.map((x, i) => (
                <tr key={i}><td><b>{x.label}</b></td><td className="mono">{x.value}{x.where && <> <span className="pill bad">Reveals where</span></>}</td></tr>
              ))}</tbody></table></div>
            : <div className="msg ok" role="status">No hidden data found. The sample image has none; try a photo from your phone.</div>)}
          <button className="btn p w100" disabled={!img || busy} onClick={() => void save()}>Save clean copy</button>
          <p className="note m0">The clean copy is redrawn and saved again at 92% quality, which drops every metadata block. A PNG stays a PNG; anything else becomes a JPEG.</p>
          <Msg m={msg} />
        </div>
      </div>
    </div>
  );
}
