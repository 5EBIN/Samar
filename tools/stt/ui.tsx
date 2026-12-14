'use client';
import PreviewTool from '@/components/ui/PreviewTool';
import { stt } from './tool';

export default function SttPreview({ name }: { name: string }) {
  return <PreviewTool name={name} spec={{
    sub: 'Turn a voice note, lecture or meeting into text without sending the audio anywhere.',
    accept: stt.accepts, drop: 'Drop audio or video',
    engine: 'Whisper base (MIT), about 75 MB, on your GPU with a WebAssembly fallback',
    example: <div className="out" tabIndex={0}>{"[00:00] Okay, let's start with the sprint review.\n[00:04] The PDF compressor shipped on Monday,\n[00:07] and the resume checker is in testing."}</div>, exampleNote: 'Example transcript.',
  }} />;
}
