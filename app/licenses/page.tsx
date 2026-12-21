import { alternatesFor } from '@/lib/site';
import { social } from '@/lib/seo';
import type { Metadata } from 'next';
import Link from 'next/link';
import Footer from '@/components/Footer';
import licenses from '@/.generated/licenses.json';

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
      <p className="sub">Samar is open source under Apache-2.0, and its code is at github.com/5EBIN/Samar. Everything below runs in your browser and is served from this site.</p>
      <div className="prose ovx" tabIndex={0} role="region" aria-label="Licences table"><table>
        <thead><tr><th>Component</th><th>Version</th><th>Licence</th><th>Used for</th></tr></thead>
        <tbody>{licenses.map(l => <tr key={l.name}><td>{l.name}</td><td>{l.version}</td><td>{l.license}</td><td>{l.use}{'bundledIn' in l && l.bundledIn ? ` (inside ${l.bundledIn})` : ''}</td></tr>)}</tbody>
      </table></div>
      <h2>Ideas we adapted</h2>
      <div className="prose"><ul>
        <li>ATS and resume checker: the idea of weighting keywords, requirement coverage, sections, bullet quality and job title follows the open-source Resume Matcher (Apache-2.0). No code was copied; the scorer is written here.</li>
      </ul></div>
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
