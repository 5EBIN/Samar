import { alternatesFor } from '@/lib/site';
import { social } from '@/lib/seo';
import type { Metadata } from 'next';
import Link from 'next/link';
import Footer from '@/components/Footer';
import { GuideCard } from '@/components/Cards';
import { guides } from '@/lib/registry';

export const metadata: Metadata = {
  title: 'Guides and how-tos',
  description: `${guides.length} step-by-step guides for PDFs, images, spreadsheets, surveys and prompts, all done in your browser without uploading files.`,
  alternates: alternatesFor('/guides'),
  ...social('/guides', 'Guides and how-tos', `${guides.length} step-by-step guides for PDFs, images, spreadsheets, surveys and prompts, all done in your browser without uploading files.`),
};

export default function GuidesHub() {
  const pillars = [...new Set(guides.map(g => g.pillar))];
  return (
    <div className="page">
      <nav className="bc" aria-label="Breadcrumb"><Link href="/">Tools</Link> › <span>Guides</span></nav>
      <h1>Guides and how-tos</h1>
      <p className="sub">{guides.length} guides. Each one is tested with the tool it describes, on a real file, in the browser.</p>
      {pillars.map(p => (
        <section className="sec" key={p}>
          <div className="spread"><h2 className="m0">{p}</h2><span className="tag">{guides.filter(g => g.pillar === p).length}</span></div>
          <div className="cards gcards">{guides.filter(g => g.pillar === p).map(g => <GuideCard key={g.slug} g={g} href={`/guides/${g.slug}`} />)}</div>
        </section>
      ))}
      <Footer />
    </div>
  );
}
