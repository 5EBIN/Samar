import type { Metadata } from 'next';
import { alternatesFor } from '@/lib/site';
import Link from 'next/link';
import Footer from '@/components/Footer';
import { FeatureCard, GuideCard, ToolCard } from '@/components/Cards';
import HomeDrop from '@/components/HomeDrop';
import { categories, guides, promptCount, toolsIn, tools } from '@/lib/registry';

export const metadata: Metadata = { alternates: alternatesFor('/') };

export default function Home() {
  return (
    <div className="page">
      <div className="hero">
        <div>
          <h1>{tools.length} tools that never upload your files</h1>
          <p className="sub">PDFs, images, spreadsheets, prompts, resumes, design files and developer data are processed in this tab with WebAssembly and your browser&apos;s own engines. Nothing is sent to a server.</p>
          <div className="facts"><div><b>{tools.length}</b>tools</div><div><b>0</b>uploads</div><div><b>{promptCount}</b>prompt templates</div><div><b>Free</b>no sign-up</div></div>
        </div>
        <div id="hd"><HomeDrop tools={tools.map(t => ({ id: t.id, name: t.name, route: t.route }))} /></div>
      </div>
      {categories.map(({ name, slug }) => {
        const ts = toolsIn(name);
        if (!ts.length) return null;
        if (slug === 'featured') return (
          <section className="sec" key={slug}>
            <div className="spread"><h2 style={{ margin: 0 }}>Featured</h2><span className="tag">New</span></div>
            <div className="fgrid">{ts.map(t => <FeatureCard key={t.id} t={t} />)}</div>
          </section>
        );
        return (
          <section className="sec" key={slug}>
            <div className="spread"><h2 style={{ margin: 0 }}>{name}</h2><span className="tag">{ts.length}</span></div>
            <div className="cards">{ts.map(t => <ToolCard key={t.id} t={t} />)}</div>
          </section>
        );
      })}
      <section className="sec">
        <div className="spread"><h2 style={{ margin: 0 }}>Guides and how-tos</h2>
          <span className="row"><Link className="btn sm" href="/guides">All {guides.length} guides</Link><Link className="btn sm" href="/blog">Blog</Link></span></div>
        <div className="cards gcards" style={{ marginTop: 10 }}>{guides.slice(0, 3).map(g => <GuideCard key={g.slug} g={g} href={`/guides/${g.slug}`} />)}</div>
      </section>
      <Footer />
    </div>
  );
}
