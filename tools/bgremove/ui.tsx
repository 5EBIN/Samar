'use client';
import PreviewTool from '@/components/ui/PreviewTool';
import { bgremove } from './tool';

export default function BgPreview({ name }: { name: string }) {
  return <PreviewTool name={name} spec={{
    sub: 'Get a transparent PNG of the subject, computed on your own GPU.',
    accept: bgremove.accepts, drop: 'Drop a photo',
    engine: 'ISNet (Apache-2.0) via ONNX on your GPU, about 44 MB. Not RMBG, which is non-commercial',
    example: (
      <svg className="checker bgx" viewBox="0 0 480 300" role="img" aria-label="Illustration: the subject kept, the background transparent">
        <circle cx="240" cy="140" r="70" fill="#2563EB" /><rect x="165" y="200" width="150" height="100" fill="#2563EB" />
        <circle cx="215" cy="130" r="9" fill="#fff" /><circle cx="265" cy="130" r="9" fill="#fff" />
      </svg>
    ),
    exampleNote: 'Illustration of the output: subject kept, background transparent.',
  }} />;
}
