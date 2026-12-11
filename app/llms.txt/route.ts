// llms.txt: a plain-text map of the site for language models (handoff §9).
import { categories, guides, posts, toolsIn, tools } from '@/lib/registry';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-static';

export function GET() {
  const lines = [
    '# Localkit',
    '',
    `> ${tools.length} free browser tools for PDFs, images, spreadsheets, prompts and developer data. Files are processed on the visitor's device and never uploaded. Open source (Apache-2.0).`,
    '',
  ];
  for (const c of categories) {
    const ts = toolsIn(c.name);
    if (!ts.length) continue;
    lines.push(`## ${c.name}`, '', ...ts.map(t => `- [${t.name}](${SITE_URL}${t.route}): ${t.description}`), '');
  }
  lines.push('## Guides', '', ...guides.map(g => `- [${g.title}](${SITE_URL}/guides/${g.slug}): ${g.description}`), '');
  lines.push('## Blog', '', ...posts.map(p => `- [${p.title}](${SITE_URL}/blog/${p.slug}): ${p.description}`), '');
  lines.push('## Legal', '', `- [Privacy policy](${SITE_URL}/privacy)`, `- [Terms of use](${SITE_URL}/terms)`, `- [Open-source licences](${SITE_URL}/licenses)`, '');
  return new Response(lines.join('\n'), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
