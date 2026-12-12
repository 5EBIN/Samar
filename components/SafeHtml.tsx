'use client';
import { trustedHtml, type HtmlProfile } from '@/core/trusted-html';

/** A div holding already-cleaned HTML, written through DOMPurify's Trusted Types policy (core/trusted-html.ts). */
export default function SafeHtml({ html, profile, className }: { html: string; profile: HtmlProfile; className?: string }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: trustedHtml(html, profile) }} />;
}
