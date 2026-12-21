type Ld = Record<string, any>;
type Doc = { slug: string; title: string; description: string; published: string; updated: string };
export function serialize(data: unknown): string;
export function builders(siteUrl: string, siteName?: string): {
  website(): Ld; organization(): Ld;
  webApp(t: { name: string; description: string; route: string; category: string }): Ld;
  breadcrumbs(steps: { name: string; path: string }[]): Ld;
  article(kind: 'guide' | 'post', d: Omit<Doc, 'slug'>, path: string): Ld;
};
export function plan(siteUrl: string, c: { tools: { name: string; description: string; route: string; category: string }[]; guides: Doc[]; posts: Doc[] }): Map<string, Ld[]>;
export function inject(html: string, data: unknown): string;
