import Link from 'next/link';
import Footer from './Footer';
import SafeHtml from './SafeHtml';
import { fmtDate, toolById, tools, type Guide, type Legal, type Post } from '@/lib/registry';

type Props = { doc: Guide | Post | Legal; kind: 'guide' | 'post' | 'legal' };

/** Guide, blog post or legal page. The body HTML was sanitised with DOMPurify at build (scripts/build-content.mjs)
 *  and is written through DOMPurify's Trusted Types policy in the browser (components/SafeHtml.tsx). */
export default function Article({ doc, kind }: Props) {
  const isLegal = kind === 'legal';
  const g = doc as Guide;
  const tool = !isLegal && g.tool ? toolById(g.tool) : undefined;
  const hub = kind === 'post' ? { href: '/blog', label: 'Blog' } : kind === 'guide' ? { href: '/guides', label: 'Guides' } : null;
  return (
    <div className="page">
      <nav className="bc" aria-label="Breadcrumb"><Link href="/">Tools</Link> › {hub ? <Link href={hub.href}>{hub.label}</Link> : <span>Legal</span>}{!isLegal ? <> › <span>{g.pillar}</span></> : null}</nav>
      <div className="art">
        <article className="prose">
          {!isLegal ? <span className="gtype">{g.type}</span> : null}
          <h1 className="mt6">{doc.title}</h1>
          <p className="gmeta mt12m">
            {isLegal ? `Effective ${fmtDate(doc.updated)} · Version ${(doc as Legal).version}`
              : `By the Localkit team · ${kind === 'post' ? 'Published' : 'Tested'} ${fmtDate(doc.updated)} · ${g.mins} min read`}
          </p>
          {isLegal ? <div className="msg warn mt14">Draft for legal review before launch. Fields in [brackets] must be filled in. This is not legal advice.</div> : null}
          {!isLegal ? (
            <div className="trycard">
              <div><span className="gtype">Do it now</span><b>{tool ? tool.name : `All ${tools.length} tools`}</b><span>{tool ? `${tool.description}. Runs in your browser.` : 'Every tool runs in your browser.'}</span></div>
              <Link className="btn p" href={tool ? tool.route : '/'}>{tool ? 'Open tool' : 'Browse tools'}</Link>
            </div>
          ) : null}
          <SafeHtml html={doc.html} profile="content" />
        </article>
      </div>
      <Footer />
    </div>
  );
}
