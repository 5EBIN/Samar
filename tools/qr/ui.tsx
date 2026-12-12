'use client';
import { useEffect, useRef, useState } from 'react';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { runEngine } from '@/core/engine-client';
import { browserCtx, errorText } from '@/core/run';
import { saveFile } from '@/core/save';
import type { Ecc } from '@/engines/qrcode-generator';
import { makeQr, MARGIN, pngScale, qrPath, qrSvg, type Qr, type Wifi } from './tool';

export default function QrTool({ name }: { name: string }) {
  const [mode, setMode] = useState<'url' | 'wifi'>('url');
  const [text, setText] = useState('https://example.com');
  const [wifi, setWifi] = useState<Wifi>({ ssid: 'Office-Guest', password: 'sample-password', security: 'WPA', hidden: false });
  const [ecc, setEcc] = useState<Ecc>('M');
  const [q, setQ] = useState<Qr | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const seq = useRef(0);

  useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(() => {
      makeQr(browserCtx, mode === 'url' ? { kind: 'text', text } : { kind: 'wifi', ...wifi }, ecc)
        .then(r => { if (n === seq.current) { setQ(r); setMsg(null); } }, e => { if (n === seq.current) { setQ(null); setMsg({ kind: 'err', text: errorText(e) }); } });
    }, 80);
    return () => clearTimeout(t);
  }, [mode, text, wifi, ecc]);

  const savePng = async () => {
    if (!q) return;
    try {
      const r = await runEngine('canvas', { op: 'grid', cells: q.cells, n: q.n, scale: pngScale(q.n), margin: MARGIN });
      saveFile('qr-code.png', new Blob([r.bytes! as BlobPart], { type: 'image/png' }));
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
  };
  const side = q ? q.n + 2 * MARGIN : 1;
  const w = (k: keyof Wifi, v: string | boolean) => setWifi(x => ({ ...x, [k]: v }));

  return (
    <div className="page">
      <ToolHead name={name} sub="For a link, plain text or Wi-Fi login. Generated here, saved as SVG or PNG." />
      <div className="work">
        <div className="card qrcard">
          <div className="qrbox">
            {q && <svg viewBox={`0 0 ${side} ${side}`} shapeRendering="crispEdges" role="img" aria-label="QR code"><rect width={side} height={side} fill="#fff" /><path fill="#000" d={qrPath(q)} /></svg>}
          </div>
          <p className="sub" aria-live="polite">{q ? `${q.n}×${q.n} modules · ${q.chars.toLocaleString('en')} characters` : ''}</p>
          <Msg m={msg} />
        </div>
        <div className="card stack">
          <Seg label="Content" value={mode} onChange={setMode} options={[['url', 'Link or text'], ['wifi', 'Wi-Fi']] as const} />
          {mode === 'url' ? (
            <div><label htmlFor="qt">Link or text</label><textarea id="qt" className="ta90" value={text} onChange={e => setText(e.target.value)} /></div>
          ) : (
            <div className="stack">
              <div><label htmlFor="qs">Network name</label><input id="qs" className="field" value={wifi.ssid} onChange={e => w('ssid', e.target.value)} /></div>
              <div><label htmlFor="qsec">Security</label>
                <select id="qsec" className="field" value={wifi.security} onChange={e => w('security', e.target.value)}>
                  <option value="WPA">WPA, WPA2 or WPA3</option><option value="WEP">WEP (old)</option><option value="nopass">None (open network)</option>
                </select></div>
              {wifi.security !== 'nopass' && <div><label htmlFor="qp">Password</label><input id="qp" className="field" value={wifi.password} onChange={e => w('password', e.target.value)} /></div>}
              <label className="ck"><input type="checkbox" checked={!!wifi.hidden} onChange={e => w('hidden', e.target.checked)} /> Hidden network</label>
            </div>
          )}
          <div><label htmlFor="qe">Error correction</label>
            <select id="qe" className="field" value={ecc} onChange={e => setEcc(e.target.value as Ecc)}>
              <option value="L">Low (smallest)</option><option value="M">Medium</option><option value="Q">Quartile</option><option value="H">High (survives damage)</option>
            </select></div>
          <div className="row">
            <button type="button" className="btn p" disabled={!q} onClick={() => void savePng()}>Save PNG</button>
            <button type="button" className="btn" disabled={!q} onClick={() => q && saveFile('qr-code.svg', new Blob([qrSvg(q)], { type: 'image/svg+xml' }))}>Save SVG</button>
          </div>
          {mode === 'wifi' && <p className="note m0">Anyone who scans this code can read the Wi-Fi password.</p>}
        </div>
      </div>
    </div>
  );
}
