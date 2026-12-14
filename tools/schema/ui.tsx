'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { putHand, takeHandText } from '@/core/handoff';
import { errorText } from '@/core/run';
import { copyText } from '@/core/save';
import routes from '@/manifest/routes.json';
import { parseSchema, SAMPLE, toPrompt } from './tool';

export default function SchemaToPrompt({ name }: { name: string }) {
  const router = useRouter();
  const [text, setText] = useState(SAMPLE);
  // The sample renders on the server, so nothing moves when the page starts; handed text replaces it (vitals gate, 12-14).
  useEffect(() => { const h = takeHandText(); if (h != null) setText(h); }, []);
  const r = useMemo(() => { if (!text.trim()) return {} as const; try { return { ok: toPrompt(parseSchema(text)) } as const; } catch (e) { return { err: errorText(e) } as const; } }, [text]);

  return (
    <div className="page">
      <ToolHead name={name} sub="Paste a JSON Schema and get a prompt that asks any model for valid JSON in exactly that shape, with an example skeleton." />
      <div className="two">
        <div className="card">
          <label htmlFor="sj">JSON Schema</label>
          <textarea id="sj" className="ta320 mono" spellCheck={false} value={text} onChange={e => setText(e.target.value)} />
          <div aria-live="polite">
            {r.ok && <div className="msg ok mt10">Valid schema: {r.ok.fields} field{r.ok.fields === 1 ? '' : 's'}</div>}
            {r.err && <div className="msg err mt10" role="alert">{r.err}</div>}
          </div>
        </div>
        <div className="card">
          <div className="spread">
            <h3 className="m0">Prompt</h3>
            <div className="row">
              <button type="button" className="btn sm" disabled={!r.ok} onClick={() => r.ok && void copyText(r.ok.prompt)}>Copy</button>
              <button type="button" className="btn sm" disabled={!r.ok} onClick={() => { if (r.ok) { putHand({ text: r.ok.prompt }); router.push(routes.tokens); } }}>Count tokens</button>
            </div>
          </div>
          <div role="region" className="out mt10" aria-label="Prompt" tabIndex={0}>{r.ok?.prompt ?? ''}</div>
        </div>
      </div>
      <p className="note">Local references such as #/$defs/Address are followed; other references are named in the prompt. Nothing is sent anywhere.</p>
    </div>
  );
}
