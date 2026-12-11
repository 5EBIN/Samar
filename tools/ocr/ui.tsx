'use client';
import PreviewTool from '@/components/ui/PreviewTool';
import { ocr } from './tool';

export default function OcrPreview({ name }: { name: string }) {
  return <PreviewTool name={name} spec={{
    sub: 'Photos of pages, screenshots and scanned PDFs become selectable, copyable text.',
    accept: ocr.accepts, drop: 'Drop an image or scanned PDF',
    engine: 'Tesseract.js (Apache-2.0) with English and Arabic data, about 12 MB, in a background worker',
    example: <div className="out">{'INVOICE #1042\nDate: 08 Dec 2026\nTotal due: AED 1,250.00'}</div>, exampleNote: 'Example result.',
  }} />;
}
