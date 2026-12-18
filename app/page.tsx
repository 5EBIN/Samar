import type { Metadata } from 'next';
import { alternatesFor } from '@/lib/site';
import Link from 'next/link';
import Footer from '@/components/Footer';
import { FeatureCard, GuideCard, ToolCard } from '@/components/Cards';
import HomeDrop from '@/components/HomeDrop';
import { categories, featuredTools, guides, promptCount, toolsIn, tools } from '@/lib/registry';

export const metadata: Metadata = { alternates: alternatesFor('/') };

export default function Home() {
  return (
    <div className="page">
      <div className="hero">
        <div>
          <h1>{tools.length} tools that never upload your files</h1>
          <p className="sub">Compress, merge and sign PDFs, turn scans into text with OCR, resize images and remove backgrounds, clean CSV and Excel files, check a resume against a job, make slides and small-business websites, and search your own documents to build an AI prompt. Everything runs in this tab, so your files are never uploaded.</p>          <div className="facts"><div><b>{tools.length}</b>tools</div><div><b>0</b>uploads</div><div><b>{promptCount}</b>prompt templates</div><div><b>Free</b>no sign-up</div></div>
        </div>
        <div id="hd"><HomeDrop tools={tools.map(t => ({ id: t.id, name: t.name, route: t.route }))} /></div>
      </div>
      {categories.map(({ name, slug }) => {
        const ts = toolsIn(name);
        if (!ts.length) return null;
        if (slug === 'featured') return (
          <section className="sec" key={slug}>
            <div className="spread"><h2 className="m0">Featured</h2><span className="tag">New</span></div>
            <div className="fgrid">{featuredTools.map(t => <FeatureCard key={t.id} t={t} />)}</div>
          </section>
        );
        return (
          <section className="sec" key={slug}>
            <div className="spread"><h2 className="m0">{name}</h2><span className="tag">{ts.length}</span></div>
            <div className="cards">{ts.map(t => <ToolCard key={t.id} t={t} />)}</div>
          </section>
        );
      })}
      <section className="sec">
        <div className="spread"><h2 className="m0">Guides and how-tos</h2>
          <span className="row"><Link className="btn sm" href="/guides">All {guides.length} guides</Link><Link className="btn sm" href="/blog">Blog</Link></span></div>
        <div className="cards gcards mt10">{guides.slice(0, 3).map(g => <GuideCard key={g.slug} g={g} href={`/guides/${g.slug}`} />)}</div>
      </section>
      {/* Sebin's note (2026-12-18): why Localkit is free. Words approved by him before release. */}
      <section className="sec" aria-labelledby="why-free">
        <div className="card">
          <h2 className="m0" id="why-free">Why Localkit is free</h2>
          <p className="sub">I made Localkit as a personal project with one rule: your files should never leave your device. Every tool runs in your browser, so your own computer does the work. That is also why it can stay free. There is no server bill for each file, and nothing to make up by selling your data.</p>
          <p className="sub">There is no catch: no account and no trial that runs out. The code is open source under Apache-2.0. If a tool saves you time, the best thanks is to share it with someone who needs it.</p>
          <p className="sub">Sebin</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
