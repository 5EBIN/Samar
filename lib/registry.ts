// The tool registry: the single source of every tool, route and count on the site.
import manifestJson from '@/manifest/tools.json';
import routesJson from '@/manifest/routes.json';
import contentJson from '@/.generated/content.json';
import { FLAG_TOOLS, flags } from '@/lib/flags';

export type Tool = (typeof manifestJson.tools)[number];
export type Guide = (typeof contentJson.guides)[number];
export type Post = (typeof contentJson.posts)[number];
export type Legal = (typeof contentJson.legal)[number];

const rank = (id: string) => { const i = manifestJson.order.indexOf(id); return i < 0 ? 999 : i; };
/** Every tool in the manifest, including those switched off. */
/** A tool behind a flag (lib/flags.ts) is off in the manifest; its flag shows it, marked as a preview. */
const flagged = (t: Tool): Tool => { const f = FLAG_TOOLS[t.id]; return f && flags[f] ? { ...t, status: 'preview', preview: true } : t; };
export const allTools: Tool[] = [...manifestJson.tools].map(flagged).sort((a, b) => rank(a.id) - rank(b.id));
/** The tools the site shows: a tool with status "off" has no page, nav entry, count or sitemap line (Sebin, 2026-12-11). */
export const tools: Tool[] = allTools.filter(t => t.status !== 'off');
export const categories = manifestJson.categories;
/** routes.json lists the shown tools; a flagged tool gets its route only while its flag is on. */
export const routes: Record<string, string> = { ...routesJson, ...Object.fromEntries(allTools.filter(t => FLAG_TOOLS[t.id] && t.status !== 'off').map(t => [t.id, t.route])) };
export const guides: Guide[] = contentJson.guides;
export const posts: Post[] = [...contentJson.posts].sort((a, b) => b.updated.localeCompare(a.updated));
export const legal: Legal[] = contentJson.legal;
export const promptCount: number = contentJson.prompts;

export const toolById = (id: string) => tools.find(t => t.id === id);
export const toolByRoute = (c: string, s: string) => tools.find(t => t.categorySlug === c && t.slug === s);
export const toolsIn = (category: string) => tools.filter(t => t.category === category);
/** The home page's Featured row: the Featured tools, then tools marked featured, which also stay in their own category. */
export const featuredTools: Tool[] = [...toolsIn('Featured'), ...tools.filter(t => t.featured && t.category !== 'Featured')];
export const guideBySlug = (s: string) => guides.find(g => g.slug === s);
export const postBySlug = (s: string) => posts.find(p => p.slug === s);
export const legalBySlug = (s: string) => legal.find(l => l.slug === s);
export const guidesForTool = (id: string) => guides.filter(g => g.tool === id);

/** Every page the site serves, for the sitemap and the route tests. */
export const allRoutes = (): string[] => [...new Set([...Object.values(routes), '/licenses'])];

export const fmtDate = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
