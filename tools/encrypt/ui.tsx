'use client';
import { useEffect, useState } from 'react';
import Bar from '@/components/ui/Bar';
import Dropzone from '@/components/ui/Dropzone';
import Msg, { type MsgState } from '@/components/ui/Msg';
import Seg from '@/components/ui/Seg';
import ToolHead from '@/components/ui/ToolHead';
import { kb } from '@/core/format';
import { takeHandAnyFile } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText, saveFile } from '@/core/save';
import { pwBits, strength } from '@/lib/password';
import { checkPassword, decryptBytes, decryptText, encryptBytes, encryptText, MAX_BYTES, plainName, SAMPLE } from './tool';

type Mode = 'enc' | 'dec';

export default function EncryptTool({ name }: { name: string }) {
  const [mode, setMode] = useState<Mode>('enc');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState(SAMPLE);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<MsgState>(null);
  const [out, setOut] = useState<{ text: string; copy: boolean } | null>(null);

  useEffect(() => {
    const f = takeHandAnyFile();
    if (f) { if (/\.lkenc$/i.test(f.name)) setMode('dec'); setFile(f); }
  }, []);
  const switchMode = (m: Mode) => { setMode(m); setFile(null); setMsg(null); setOut(null); };
  const bits = pwBits(pw), st = strength(bits);

  const go = async () => {
    setMsg(null); setOut(null);
    try {
      checkPassword(pw, mode === 'enc' ? pw2 : undefined);
      setBusy(true);
      if (file) {
        if (file.size > MAX_BYTES) throw new Error('Over 500 MB: too large for this tab.');
        const data = new Uint8Array(await file.arrayBuffer());
        if (mode === 'enc') {
          const r = await encryptBytes(data, pw);
          setMsg({ kind: 'ok', text: `Encrypted ${file.name} · ${kb(r.length)}` });
          saveFile(file.name + '.lkenc', new Blob([r as BlobPart]));
        } else {
          const r = await decryptBytes(data, pw);
          setMsg({ kind: 'ok', text: 'Decrypted.' });
          saveFile(plainName(file.name), new Blob([r as BlobPart]));
        }
      } else if (text.trim()) {
        setOut(mode === 'enc' ? { text: await encryptText(text, pw), copy: true } : { text: await decryptText(text, pw), copy: false });
      } else setMsg({ kind: 'warn', text: mode === 'enc' ? 'Add a file or some text first.' : 'Add a .lkenc file or an encrypted block.' });
    } catch (e) { setMsg({ kind: 'err', text: errorText(e) }); }
    setBusy(false);
  };

  return (
    <div className="page">
      <ToolHead name={name} sub="AES-256 encryption with a key made from your password. Only someone with the password can open it, using this tool." />
      <div className="mb14"><Seg label="Mode" value={mode} onChange={switchMode} options={[['enc', 'Encrypt'], ['dec', 'Decrypt']] as const} /></div>
      <div className="work">
        <div className="card stack">
          <Dropzone accept={mode === 'enc' ? '*' : '.lkenc'} title={file ? file.name : mode === 'enc' ? 'Drop a file to encrypt' : 'Drop a .lkenc file'}
            hint={file ? `${kb(file.size)} · drop another to replace` : 'or tap to choose'} onFiles={fs => { setFile(fs[0]!); setOut(null); setMsg(null); }} />
          {file && <button type="button" className="btn sm" onClick={() => setFile(null)}>Use text instead</button>}
          <div>
            <label htmlFor="et">Or text</label>
            <textarea id="et" className="ta120" disabled={!!file} placeholder="Paste text to encrypt or an encrypted block to decrypt" value={text} onChange={e => setText(e.target.value)} />
          </div>
        </div>
        <div className="card stack">
          <div><label htmlFor="ep">Password</label><input id="ep" type="password" className="field" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></div>
          {mode === 'enc' && <>
            <div><label htmlFor="ep2">Repeat password</label><input id="ep2" type="password" className="field" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></div>
            <Bar percent={bits / 1.2} label="Password strength" tone={st.tone} />
            <span className="note m0">{pw ? `${st.word} (a rough guide). ` : ''}Use a long passphrase. Share it by a different channel than the file.</span>
          </>}
          <button type="button" className="btn p wide" disabled={busy} onClick={() => void go()}>{busy ? (mode === 'enc' ? 'Encrypting…' : 'Decrypting…') : mode === 'enc' ? 'Encrypt' : 'Decrypt'}</button>
          <Msg m={msg} />
          {out && <>
            <div className="out" role="region" aria-label={mode === 'enc' ? 'Encrypted block' : 'Decrypted text'} tabIndex={0}>{out.text}</div>
            {out.copy && <button type="button" className="btn sm" onClick={() => void copyText(out.text)}>Copy</button>}
          </>}
        </div>
      </div>
      <p className="note">If you forget the password, nobody can recover the file, including us. Encrypted files use this site&apos;s own format (.lkenc) and open only here. If the recipient must open the file in other software, use that software's own password protection, such as an AES-encrypted ZIP or a PDF password.</p>
    </div>
  );
}
