// Structured data (JSON-LD) written into the static HTML at build time (Sebin, 2026-12-21).
// Not rendered by React: React makes a <script> element by writing raw HTML, which the Trusted Types default policy
// blocks, and that blanked pages on client-side navigation (main 9a52e07). Search engines read the HTML file, so
// the data only needs to be in it. Trusted Types stays unchanged. No FAQ or HowTo markup.

/** JSON for an HTML data block: "<", ">", "&" and U+2028/U+2029 escaped, so no string can close the element. */
export function serialize(data) {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

export function builders(siteUrl, siteName = 'Samar') {
  const abs = p => (p === '/' ? `${siteUrl}/` : siteUrl + p);
  const ctx = 'https://schema.org';
  const logo = abs('/icon-512.png');
  const APP_CATEGORY = { Design: 'DesignApplication', Developer: 'DeveloperApplication' };
  return {
    website: () => ({ '@context': ctx, '@type': 'WebSite', name: siteName, url: abs('/') }),
    organization: () => ({ '@context': ctx, '@type': 'Organization', name: siteName, url: abs('/'), logo }),
    webApp: t => ({
      '@context': ctx, '@type': 'WebApplication', name: t.name, description: t.description, url: abs(t.route),
      applicationCategory: APP_CATEGORY[t.category] ?? 'UtilitiesApplication', operatingSystem: 'Any (web browser)', isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    }),
    /** Every step carries its address; the last is the page itself. */
    breadcrumbs: steps => ({
      '@context': ctx, '@type': 'BreadcrumbList',
      itemListElement: steps.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.name, item: abs(s.path) })),
    }),
    /** Guides are Article, posts BlogPosting; author Sebin, publisher Samar with its logo. */
    article: (kind, d, path) => ({
      '@context': ctx, '@type': kind === 'post' ? 'BlogPosting' : 'Article',
      headline: d.title, description: d.description, url: abs(path), mainEntityOfPage: abs(path),
      datePublished: d.published, dateModified: d.updated, image: abs('/og.png'),
      author: { '@type': 'Person', name: 'Sebin Shaiju' },
      publisher: { '@type': 'Organization', name: siteName, url: abs('/'), logo: { '@type': 'ImageObject', url: logo } },
    }),
  };
}

/** The JSON-LD for each page path (without .html), from the tool list and the content. */
export function plan(siteUrl, { tools, guides, posts }) {
  const b = builders(siteUrl);
  const home = { name: 'Tools', path: '/' };
  const pages = new Map([['/', [b.website(), b.organization()]]]);
  for (const t of tools) pages.set(t.route, [b.webApp(t), b.breadcrumbs([home, { name: t.name, path: t.route }])]);
  for (const g of guides) pages.set(`/guides/${g.slug}`, [b.article('guide', g, `/guides/${g.slug}`), b.breadcrumbs([home, { name: 'Guides', path: '/guides' }, { name: g.title, path: `/guides/${g.slug}` }])]);
  for (const p of posts) pages.set(`/blog/${p.slug}`, [b.article('post', p, `/blog/${p.slug}`), b.breadcrumbs([home, { name: 'Blog', path: '/blog' }, { name: p.title, path: `/blog/${p.slug}` }])]);
  return pages;
}

/** Puts one data block before </head>. Refuses a page that already has one, so running twice cannot stack them. */
export function inject(html, data) {
  if (html.includes('type="application/ld+json"')) throw new Error('page already has JSON-LD');
  const i = html.indexOf('</head>');
  if (i < 0) throw new Error('no </head>');
  return html.slice(0, i) + `<script type="application/ld+json">${serialize(data)}</script>` + html.slice(i);
}
