// Slide maker outline: Markdown (the main format), plain text and CSV, read into slides, and each slide's type from
// what its content is (docs/slide-maker.md §4–§6). Every rule here reads the content's markup and patterns only:
// never how long the text is, how many items there are, a picture's size or the slide's position (design-around
// rule 1, US11615233). A model may later *suggest* a type for a slide these rules leave as Text; it never sets one.
import { parseCsv } from '@/lib/csv';

export const SLIDE_TYPES = ['title', 'section', 'quote', 'number', 'steps', 'list', 'comparison', 'chart', 'image', 'text'] as const;
export type SlideType = (typeof SLIDE_TYPES)[number];
/** Types a user may force with a `type:` line or pick in the type list (Title comes only from the `#` line). */
export const PICKABLE: readonly SlideType[] = SLIDE_TYPES.filter(t => t !== 'title');

export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h3'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'table'; rows: string[][] };

export type Slide = {
  title: string;
  blocks: Block[];
  notes: string[];
  /** Set by a `type:` line in the outline; always wins over detection. */
  forced?: SlideType;
  /** `chart: bar|line|pie` line. */
  chart?: 'bar' | 'line' | 'pie';
  /** `[image]` in the title, or an `image: …` line. */
  image?: boolean;
  /** What the picture should show, from an `image: …` line (the picture box's hint). */
  imageNote?: string;
};
export type Deck = { title: string; subtitle: string; slides: Slide[] };

const TYPE_LINE = /^type:\s*([a-z]+)\s*$/i;
const CHART_LINE = /^chart:\s*(bar|line|pie)\s*$/i;
const UL = /^\s*[-*•]\s+(.*)$/;
const OL = /^\s*\d+[.)]\s+(.*)$/;
const ROW = /^\s*\|(.*)\|\s*$/;
const RULE_ROW = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const IMAGE = /^\[image\]\s*/i;
/** `image: what to show` or `[image: what to show]` on a line of its own (Sebin 12-17: the AI prompt's picture line). */
const IMAGE_LINE = /^\[?image:\s*(.*?)\]?$/i;

const cells = (line: string) => ROW.exec(line)![1]!.split('|').map(c => c.trim());

/** Body lines of one slide into blocks. */
function blocksOf(lines: string[], slide: Slide): Block[] {
  const out: Block[] = [];
  let para: string[] = [], blank = false;
  const flush = () => { if (para.length) { out.push({ kind: 'p', text: para.join(' ') }); para = []; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m: RegExpExecArray | null;
    if (!line.trim()) { flush(); blank = true; continue; }
    const after = blank; blank = false;
    if ((m = TYPE_LINE.exec(line.trim())) && !out.length && !para.length) {
      const t = m[1]!.toLowerCase() as SlideType;
      if ((PICKABLE as readonly string[]).includes(t)) { slide.forced = t; continue; }
    }
    if ((m = CHART_LINE.exec(line.trim()))) { flush(); slide.chart = m[1]!.toLowerCase() as Slide['chart']; continue; }
    if ((m = IMAGE_LINE.exec(line.trim()))) { flush(); slide.image = true; if (m[1]!.trim()) slide.imageNote = m[1]!.trim(); continue; }
    if (/^\s*>\s?/.test(line)) { flush(); slide.notes.push(line.replace(/^\s*>\s?/, '')); continue; }
    if (/^\s*###\s+/.test(line)) { flush(); out.push({ kind: 'h3', text: line.replace(/^\s*###\s+/, '').trim() }); continue; }
    // A blank line ends a list or a table: the next one is a new block (two lists side by side make a comparison).
    const last = after ? undefined : out.at(-1);
    if ((m = UL.exec(line))) { flush(); if (last?.kind === 'ul') last.items.push(m[1]!.trim()); else out.push({ kind: 'ul', items: [m[1]!.trim()] }); continue; }
    if ((m = OL.exec(line))) { flush(); if (last?.kind === 'ol') last.items.push(m[1]!.trim()); else out.push({ kind: 'ol', items: [m[1]!.trim()] }); continue; }
    if (ROW.test(line)) {
      flush();
      if (RULE_ROW.test(line)) continue;
      if (last?.kind === 'table') last.rows.push(cells(line)); else out.push({ kind: 'table', rows: [cells(line)] });
      continue;
    }
    // An attribution line (— Name) is a paragraph of its own.
    if (ATTRIBUTION.test(line.trim())) { flush(); out.push({ kind: 'p', text: line.trim() }); continue; }
    // Each line is its own line on the slide (Sebin 12-17: "plain short lines" from the AI prompt ran together).
    flush(); para.push(line.trim());
  }
  flush();
  return out;
}

/** What a chatbot adds around an outline (Sebin 12-17): code fences, a byte-order mark, bold and italic markers, and
 *  headings, notes or dividers indented by a space or two. Lists keep their indent rule (UL, OL). */
function tidy(text: string): string[] {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
    .filter(l => !/^\s*```/.test(l))
    .map(l => (/^\s{1,3}(#{1,3}\s|>|---\s*$)/.test(l) ? l.trimStart() : l))
    .map(l => l.replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2').replace(/(^|[\s(])\*(?=\S)([^*]+?)(?<=\S)\*(?=[\s.,;:!?)]|$)/g, '$1$2'));
}

/** A Markdown outline: `#` deck title (next line subtitle), `##` slides, `---` section dividers. */
export function parseMarkdown(text: string): Deck {
  const deck: Deck = { title: '', subtitle: '', slides: [] };
  const lines = tidy(text);
  let cur: { slide: Slide; body: string[]; divider?: boolean } | null = null, pendingSection = false, inTitle = false;
  // After a --- line, a heading with nothing under it is the section's title slide; one with content under it is a
  // content slide that starts the section (Sebin 12-17: "## 95.7%" right after --- came out as a section slide).
  const close = () => {
    if (!cur) return;
    cur.slide.blocks = blocksOf(cur.body, cur.slide);
    if (cur.divider && !cur.slide.forced && !cur.slide.blocks.length && !cur.slide.image && !cur.slide.chart) cur.slide.forced = 'section';
    deck.slides.push(cur.slide); cur = null;
  };
  for (const line of lines) {
    if (/^#\s+/.test(line) && !deck.title && !deck.slides.length && !cur) { deck.title = line.replace(/^#\s+/, '').trim(); inTitle = true; continue; }
    if (inTitle) { if (line.trim() && !/^(##|---)/.test(line.trim())) { if (!deck.subtitle) deck.subtitle = line.trim(); continue; } if (!line.trim()) continue; inTitle = false; }
    if (/^---\s*$/.test(line.trim())) { close(); pendingSection = true; continue; }
    if (/^##\s+/.test(line) && !/^###/.test(line)) {
      close();
      let title = line.replace(/^##\s+/, '').trim();
      const image = IMAGE.test(title);
      if (image) title = title.replace(IMAGE, '').trim();
      cur = { slide: { title, blocks: [], notes: [], ...(image ? { image: true } : {}) }, body: [], divider: pendingSection };
      pendingSection = false;
      continue;
    }
    if (cur) cur.body.push(line);
    else if (line.trim() && !inTitle) { cur = { slide: { title: '', blocks: [], notes: [] }, body: [line] }; }
  }
  close();
  if (pendingSection) deck.slides.push({ title: '', blocks: [], notes: [], forced: 'section' });
  return deck;
}

/** Plain text: blank-line-separated blocks, the first line of each is its title; the first block is the deck title. */
export function parsePlain(text: string): Deck {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(b => b.split('\n').filter(l => l.trim())).filter(b => b.length);
  const [head, ...rest] = blocks;
  const md = [`# ${head?.[0] ?? ''}`, ...(head?.slice(1, 2) ?? []), '', ...rest.flatMap(b => [`## ${b[0]}`, ...b.slice(1), ''])];
  return parseMarkdown(md.join('\n'));
}

/** CSV with columns slide,type,title,body (body lines joined by newlines inside the quoted cell). Row with slide 0,
 *  or type "title", is the deck title (body = subtitle). */
export function parseCsvOutline(text: string): Deck {
  const rows = parseCsv(text).filter(r => r.some(c => c.trim()));
  const head = rows[0]?.map(c => c.trim().toLowerCase()) ?? [];
  const col = (n: string) => head.indexOf(n);
  if (col('title') < 0) throw new Error('The CSV needs a title column (columns: slide, type, title, body).');
  const md: string[] = [];
  for (const r of rows.slice(1)) {
    const type = (r[col('type')] ?? '').trim().toLowerCase(), title = (r[col('title')] ?? '').replace(/\s+/g, ' ').trim(), body = col('body') >= 0 ? r[col('body')] ?? '' : '';
    if (type === 'title' || (r[col('slide')] ?? '').trim() === '0') { md.unshift(`# ${title}`, body.split('\n')[0] ?? '', ''); continue; }
    if (type === 'section') { md.push('---', `## ${title}`, ''); continue; }
    md.push(`## ${title}`);
    if ((PICKABLE as readonly string[]).includes(type)) md.push(`type: ${type}`);
    md.push(...body.split(/\r?\n/), '');
  }
  return parseMarkdown(md.join('\n'));
}

export type OutlineFormat = 'markdown' | 'text' | 'csv';
export function parseOutline(text: string, format: OutlineFormat = 'markdown'): Deck {
  return format === 'csv' ? parseCsvOutline(text) : format === 'text' ? parsePlain(text) : parseMarkdown(text);
}

// ── Slide types ────────────────────────────────────────────────────────────────────────────────────────────────

const QUOTED = /^["“'‘«].+["”'’»]$/s;
const ATTRIBUTION = /^(—|–|--|~)\s*\S/;
/** A figure: optional currency, digits with separators, optional decimal, optional unit / suffix. */
const FIGURE = /^[+-]?[$€£₹¥]?\s?\d[\d,. ]*(?:\.\d+)?\s?(%|x|×|k|m|bn|b|mn|million|billion|thousand|hrs?|h|min|s|kg|km|m²|°c|°f|\+)?$/i;
const VS = /\s(?:vs\.?|versus)\s/i;
const isNum = (s: string) => /^[+-]?[$€£₹¥]?\s?-?\d[\d,]*(?:\.\d+)?\s?%?$/.test(s.trim());

const textOf = (b: Block) => (b.kind === 'p' || b.kind === 'h3' ? b.text : b.kind === 'table' ? '' : b.items.join(' '));

/**
 * The slide's type, by a fixed order of written rules over the outline's structure. Order: a forced type; section;
 * [image]; chart; comparison; quote; number; steps; list; text.
 */
export function detectType(s: Slide): SlideType {
  if (s.forced) return s.forced;
  if (s.image) return 'image';
  const tables = s.blocks.filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table');
  const lists = s.blocks.filter(b => b.kind === 'ul' || b.kind === 'ol');
  if (s.chart) return 'chart';
  if (tables.length) {
    const rows = tables[0]!.rows, body = rows.slice(1), valueCols = (rows[0]?.length ?? 1) - 1;
    const numericCol = (c: number) => body.length > 0 && body.every(r => isNum(r[c] ?? ''));
    if (valueCols >= 1 && Array.from({ length: valueCols }, (_, i) => i + 1).every(numericCol)) return 'chart';
    if (valueCols >= 2 && valueCols <= 3) return 'comparison';
  }
  if (VS.test(s.title) && lists.length === 2) return 'comparison';
  const paras = s.blocks.filter(b => b.kind === 'p').map(textOf);
  if (QUOTED.test(s.title.trim()) || (paras.length && QUOTED.test(paras[0]!.trim()) && paras.slice(1).some(p => ATTRIBUTION.test(p)))
    || (paras.some(p => ATTRIBUTION.test(p)) && !lists.length && !tables.length)) return 'quote';
  if (FIGURE.test(s.title.trim())) return 'number';
  if (!s.title.trim() && paras.length && FIGURE.test(paras[0]!.trim())) return 'number';
  if (lists.length && lists.every(l => l.kind === 'ol')) return 'steps';
  if (lists.length) return 'list';
  return 'text';
}

export type TypedSlide = Slide & { type: SlideType };
/** Slides with their types; the deck's title slide first. */
export function typedSlides(deck: Deck): TypedSlide[] {
  const title: TypedSlide = { title: deck.title, blocks: deck.subtitle ? [{ kind: 'p', text: deck.subtitle }] : [], notes: [], type: 'title' };
  return [...(deck.title ? [title] : []), ...deck.slides.map(s => ({ ...s, type: detectType(s) }))];
}
