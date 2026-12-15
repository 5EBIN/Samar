'use client';
import { useEffect, useRef, useState } from 'react';
import ToolHead from '@/components/ui/ToolHead';
import { takeHandText } from '@/core/handoff';
import { errorText } from '@/core/run';
import { count, SAMPLE } from './tool';

const n = (x: number) => x.toLocaleString('en');

export default function TokenCounter({ name }: { name: string }) {
  const [text, setText] = useState(SAMPLE);
  const ta = useRef<HTMLTextAreaElement>(null);
  // The sample renders on the server, so nothing moves when the page starts; handed text replaces it (vitals gate, 12-14).
  useEffect(() => { const h = takeHandText(); if (h != null) setText(h); }, []);
  let c: ReturnType<typeof count> | null = null, err = '';
  try { c = count(text); } catch (e) { err = errorText(e); }

  return (
    <div className="page">
      <ToolHead name={name} sub="A generic estimate that most models land near, with the range they are likely to fall in." />
      <div className="work">
        <div className="card">
          <textarea ref={ta} aria-label="Text to count" value={text} onChange={e => setText(e.target.value)} />
          <div className="row mt10"><button type="button" className="btn sm" onClick={() => { setText(''); ta.current?.focus(); }}>Clear</button></div>
        </div>
        <div className="card">
          {err && <div className="msg err" role="alert">{err}</div>}
          <div className="stats" aria-live="polite">
            <div className="stat"><span>Tokens (generic estimate)</span><b>{c ? n(c.gen) : '–'}</b><span>{c ? `likely ${n(c.lo)}–${n(c.hi)}${c.code ? ' (code)' : ''}` : ''}</span></div>
            <div className="stat"><span>Words</span><b>{c ? n(c.words) : '–'}</b></div>
            <div className="stat"><span>Characters</span><b>{c ? n(c.chars) : '–'}</b></div>
          </div>
          <h3 className="mt16">How to read this</h3>
          <div className="note mt8">
            <p className="m0 mb8"><b>Generic estimate.</b> Most closed models do not publish their tokenizers. Published measurements (2026) show common closed models counting the same text anywhere from about 1× to 1.6× (prose) or 1.7× (code) of each other, so this number sits in the middle: most will land within about 21% below to 26% above it. Your provider&apos;s usage page has the exact count. May count high for long runs of repeated characters.</p>
            <p className="m0"><b>Exact counts</b> for open models (Qwen, Mistral, DeepSeek) will use each model&apos;s own public tokenizer once those files are added to the site.</p>
          </div>
        </div>
      </div>
      <p className="note">The base count is characters ÷ 4, as in the demo. Range source: ellamind Tokenization Tax report, Sep 2026.</p>
    </div>
  );
}
