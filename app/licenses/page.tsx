import { alternatesFor } from '@/lib/site';
import { social } from '@/lib/seo';
import type { Metadata } from 'next';
import Link from 'next/link';
import Footer from '@/components/Footer';
import licenses from '@/.generated/licenses.json';
import { SAMPLE_PHOTO_CREDITS } from '@/tools/sitemaker/cafe-credits';
import { SAMPLE_PHOTO_NOTE } from '@/tools/sitemaker/cafe-sample';

export const metadata: Metadata = {
  title: 'Open-source licences',
  description: 'The open-source libraries, fonts and data that Samar ships, with their licences.',
  alternates: alternatesFor('/licenses'),
  ...social('/licenses', 'Open-source licences', 'The open-source libraries, fonts and data that Samar ships, with their licences.'),
};

export default function Licenses() {
  return (
    <div className="page">
      <nav className="bc" aria-label="Breadcrumb"><Link href="/">Tools</Link> › <span>Licences</span></nav>
      <h1>Open-source licences</h1>
      <p className="sub">Samar is open source under AGPL-3.0, and its code is at github.com/5EBIN/Samar. Sites you make with it are yours and not under the AGPL. Everything below runs in your browser and is served from this site.</p>
      <div className="prose ovx" tabIndex={0} role="region" aria-label="Licences table"><table>
        <thead><tr><th>Component</th><th>Version</th><th>Licence</th><th>Used for</th></tr></thead>
        <tbody>{licenses.map(l => <tr key={l.name}><td>{l.name}</td><td>{l.version}</td><td>{l.license}</td><td>{l.use}{'bundledIn' in l && l.bundledIn ? ` (inside ${l.bundledIn})` : ''}</td></tr>)}</tbody>
      </table></div>
      <h2>Ideas we adapted</h2>
      <div className="prose"><ul>
        <li>ATS and resume checker: the idea of weighting keywords, requirement coverage, sections, bullet quality and job title follows the open-source Resume Matcher (Apache-2.0). No code was copied; the scorer is written here.</li>
      </ul></div>
      <h2 id="sample-photos">Sample café photos</h2>
      <p>The Website maker's café sample uses these photos. Each is CC0 1.0 (public domain) on Wikimedia Commons, under the file name below, so no credit is required; we list them anyway. They were resized, cropped and saved as WebP.</p>
      <p>{SAMPLE_PHOTO_NOTE}</p>
      <div className="prose ovx" tabIndex={0} role="region" aria-label="Sample photo credits"><table>
        <thead><tr><th>Shown as</th><th>Commons file</th><th>Author</th></tr></thead>
        <tbody>{SAMPLE_PHOTO_CREDITS.map(c => <tr key={c.title}><td>{c.photo}</td><td>{c.title}</td><td>{c.author}</td></tr>)}</tbody>
      </table></div>
      <h2>Licence texts</h2>
      <div className="prose">{licenses.map(l => (
        <details key={l.name}><summary>{l.name} {l.version} ({l.license})</summary>{'href' in l && l.href
          ? <p>This text is long, so it is a separate file: <a href={l.href}>{l.name} {l.version}</a>.</p>
          : <pre className="prew">{l.text}</pre>}</details>
      ))}</div>
      <Footer />
    </div>
  );
}
