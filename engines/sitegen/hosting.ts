// The "Put it online for free" section of every Website maker export's README (round 12, part 3): HTML, React and Vue.
// Localkit hosts nothing and uploads nothing: the steps are for the person to do with a host they choose.
// `folder` names what they upload, as words: the unzipped folder for HTML and "Ready to deploy", dist/ for a source project.

export function hostingReadme(folder: string, build: string | null): string {
  const first = build ? `First build the site with \`${build}\`; the finished site is ${folder}.\n\n` : '';
  return `## Put it online for free

Localkit does not host your site and never uploads anything: the files are on your computer, and you choose where they
go. Any host that serves plain files works. Four free options:

${first}### Netlify Drop (no account needed to try)

1. Open https://app.netlify.com/drop in your browser.
2. Drag ${folder} onto the page. Netlify gives you an address ending in \`.netlify.app\`.
3. Create a free account when it asks, or the site is removed after a while.

### Cloudflare Pages

1. Sign in at https://dash.cloudflare.com (a free account) and open **Workers & Pages**.
2. Create a Pages project with **Upload assets** (direct upload), give it a name and upload ${folder}.
3. Your site is at \`<name>.pages.dev\`.

### GitHub Pages

1. Create a public repository on https://github.com and upload everything inside ${folder} (Add file → Upload files).
2. In the repository's **Settings → Pages**, choose **Deploy from a branch**, branch \`main\`, folder \`/ (root)\`.
3. Your site is at \`<your-username>.github.io/<repository>\` after a minute or two.

### Vercel

1. Sign in at https://vercel.com (a free Hobby account) and create a new project.
2. Install the Vercel command line tool (\`npm i -g vercel\`), open a terminal in ${folder} and run \`vercel\`,
   then \`vercel --prod\`. ${build ? 'Or import the project from GitHub: Vercel detects Vite and builds it for you.' : ''}
3. Your site is at \`<project>.vercel.app\`.

### Use your own domain

Buy a domain from any registrar, then add it in your host's settings (Netlify: **Domain management**; Cloudflare Pages:
**Custom domains**; GitHub Pages: **Settings → Pages → Custom domain**; Vercel: **Settings → Domains**). The host shows
the DNS records to add at your registrar. HTTPS is set up for you by all four.

### Update the site later

1. Change the words in \`content.csv\` (in a spreadsheet or text editor).
2. In Localkit's Website maker, use **Import content CSV** to load it, check the preview and export again.
3. Replace the old files at your host with the new ones (drag the new folder onto Netlify Drop for the same site,
   upload a new version on Cloudflare Pages, replace the files in the GitHub repository, or run \`vercel --prod\` again).
`;
}

/** README.md for the HTML export's zip: what is in the folder, how to change it, and the hosting section. */
export function htmlReadme(name: string, pages: { slug: string; title: string }[], notice: boolean): string {
  const list = pages.map(p => `- \`${p.slug}.html\`: ${p.title.replace(/[\r\n`]/g, ' ')}`).join('\n');
  return `# ${name.replace(/[\r\n]/g, ' ')}: website

Made with Localkit's Website maker. This folder is the finished site: plain HTML and CSS, no install and no build step.
Open \`index.html\` in a browser to see it.

Pages:

${list}

Pictures are in \`images/\` (small ones are inside the pages). The words are also in \`content.csv\`, which you can load
back into the Website maker to change them (see "Update the site later").

${hostingReadme('this folder (the one with `index.html`)', null)}
## Licence

The pages and styles Localkit generated are CC0 1.0 (see \`LICENSE.txt\`). Fonts and icons keep their own licences${notice ? '\n(see \`NOTICE.txt\`)' : ''}. Your own words and pictures stay yours.
`;
}
