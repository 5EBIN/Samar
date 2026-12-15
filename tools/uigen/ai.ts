// "Write it with AI" (Sebin, 2026-12-13, group 4): a prompt the user copies into any chatbot, and a reader for the
// CSV it answers with. Nothing is sent from this site: the user carries the text both ways.
// The rule: facts come from the user, words can come from the chatbot. The answer may set the name, headline,
// description, button, features, questions, audience and notes on the user's own services. Contact details, hours,
// prices, links, customer quotes, numbers and client names are never taken from it, because a chatbot makes them up.
import { FORMULA_START, parseCsv } from '@/lib/csv';
import { andList, parseHours, parseItems, parseLangs } from '@/engines/sitegen/brief';
import { featuresText, fromCsv, type CsvContent } from '@/engines/sitegen/gen';
import { RECIPES } from '@/engines/sitegen/recipes';
import { TYPE_NAMES } from '@/engines/sitegen/types';
import type { Options } from './tool';

/** Most text the reader takes from a pasted answer, and most rows it reads. */
export const MAX_ANSWER = 200_000;
const MAX_ROWS = 400;

const PART_ASK: Record<string, string> = {
  feat: 'feature 1 to feature 6: title and description',
  faq: 'faq 1 to faq 6: question and answer',
  items: 'item N: note',
  about: 'brand: audience',
};

/** The prompt for a chatbot, built from the brief as it stands. Empty fields are left out. */
export function aiPrompt(o: Options): string {
  const r = RECIPES[o.type], items = parseItems(o.items), hours = parseHours(o.hours), langs = parseLangs(o.langs);
  const facts: string[] = [
    o.name && `- Business name: ${o.name}`,
    `- Type: ${TYPE_NAMES[o.type]}`,
    o.tag && `- One-line offer: ${o.tag}`,
    o.sub && `- More about it: ${o.sub}`,
    o.area && `- Area: ${o.area}`,
    hours.length && `- Opening hours: ${hours.map(h => `${h[0]} ${h[1]}`).join('; ')}`,
    items.length && `- Services or menu:\n${items.map((x, i) => `  item ${i + 1}: ${x[0]}${x[1] ? ` (${x[1]})` : ''}${x[2] ? `, ${x[2]}` : ''}`).join('\n')}`,
    o.audience && `- Who it is for: ${o.audience}`,
    o.features.trim() && `- My notes:\n${o.features.trim().split('\n').map(l => `  ${l.trim()}`).filter(l => l.trim()).join('\n')}`,
  ].filter((x): x is string => !!x);
  const asks = [
    'brand,name: my business name as it is',
    'hero,headline: up to 10 words',
    'hero,description: one or two sentences',
    'cta,button: two to four words',
    PART_ASK.feat,
    ...(items.length ? [`item 1 to item ${items.length}: note (one short line each; same numbers as my list)`] : []),
    PART_ASK.faq + ' (only questions my brief answers; leave these out if it answers none)',
    ...(o.audience ? [] : [PART_ASK.about + ' (one sentence, only if my notes say who it is for)']),
  ];
  const tone = o.tone === 'auto' ? `the way a good ${TYPE_NAMES[o.type].toLowerCase()} would talk` : o.tone;
  return [
    'Write the words for a one-page website for my business. Reply with CSV only: no other text, no code fences.',
    '',
    'My brief (these are facts; do not change them or add new ones):',
    ...facts,
    '',
    'Write these rows:',
    ...asks.map(a => `- ${a}`),
    '',
    'Rules:',
    '- The first line is exactly: section,field,text',
    '- Every line has three columns. Put a text in double quotes if it has a comma, a quote mark or a line break, and double any quote mark inside it.',
    '- Never start a text with =, +, -, @ or a tab.',
    '- Do not write prices, opening hours, phone numbers, emails, addresses, links, customer quotes, ratings, numbers about the business or client names. I add those myself.',
    `- Write in ${langs.length ? andList(langs) : 'English'}. Tone: ${tone}. Plain words; no exclamation marks.`,
    `- A page for this kind of business usually covers: ${r.required.map(p => ({ items: 'the services or menu', visit: 'how to find or contact it', gallery: 'photos', feat: 'what makes it good', quote: 'what customers say', price: 'plans', faq: 'common questions', stats: 'numbers', logos: 'clients', about: 'who it is for' } as Record<string, string>)[p] ?? p).join(', ')}.`,
    '',
    'Example:',
    'section,field,text',
    'hero,headline,Fresh coffee and a quiet table',
    'feature 1,title,Beans roasted nearby',
    'feature 1,description,"Roasted every week, so every cup tastes fresh."',
  ].join('\n');
}

/** Rows the answer may set (words), by section kind and field. */
const WORDS: Record<string, string[]> = {
  brand: ['name', 'audience'], hero: ['headline', 'description'], cta: ['button'], feature: ['title', 'description'], faq: ['question', 'answer'], item: ['note'],
};
/** What a left-out fact row is called in the note. */
const FACT_NAME: Record<string, string> = {
  quote: 'customer quotes', stat: 'numbers', logo: 'client names', plan: 'plans and prices', contact: 'contact details', hours: 'opening hours',
  social: 'links', item: 'prices or service names', brand: 'type, area, tone or languages',
};

export type AiRead = { rows: string[][]; formulas: string[]; facts: string[]; unknown: number };

/** Finds the CSV in a pasted answer (with or without code fences or a line of chat around it) and sorts its rows:
 * words it may use, cells that look like spreadsheet formulas (left out whole), facts (left out), and rows it doesn't know. */
export function readAiAnswer(text: string): AiRead {
  if (text.length > MAX_ANSWER) throw new Error(`That answer is too long (over ${MAX_ANSWER / 1000} KB). Paste just the CSV.`);
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const h = lines.findIndex(l => /^\s*"?section"?\s*,\s*"?field"?\s*,\s*"?text"?\s*$/i.test(l));
  if (h < 0) throw new Error('No CSV found. The answer should start with the line section,field,text.');
  // Up to a closing code fence, if there is one; the CSV reader handles quoted line breaks itself.
  let body = lines.slice(h + 1);
  const fence = body.findIndex(l => /^\s*```/.test(l));
  if (fence >= 0) body = body.slice(0, fence);
  const rows = parseCsv(body.join('\n')).slice(0, MAX_ROWS);
  const out: AiRead = { rows: [], formulas: [], facts: [], unknown: 0 };
  const facts = new Set<string>();
  for (const r of rows) {
    if (r.every(x => !x.trim())) continue;
    if (r.length < 3) { out.unknown++; continue; }
    const s = r[0]!.trim().toLowerCase(), f = r[1]!.trim().toLowerCase(), t = r.slice(2).join(',').trim();
    const kind = (s.match(/^(brand|hero|cta|feature|faq|item|quote|stat|logo|plan|contact|hours|social)(?: (\d{1,2}))?$/) ?? [])[1];
    if (!kind) { out.unknown++; continue; }
    if (WORDS[kind]?.includes(f)) {
      // The formula guard on the way in: the prompt asks for no such cell, so one that comes back is left out, not tidied.
      if (FORMULA_START.test(t) || /^\s*[=@＝＠]/.test(t)) { out.formulas.push(`${s} ${f}`); continue; }
      out.rows.push([s, f, t]);
    } else if (FACT_NAME[kind]) facts.add(FACT_NAME[kind]);
    else out.unknown++;
  }
  out.facts = [...facts];
  return out;
}

/** Applies a pasted answer to the brief. Facts already in the brief stay; quotes, numbers, plans and client names
 * already imported stay. Returns the new options, the content to keep, and a note on what was used and left out. */
export function applyAi(o: Options, extra: CsvContent | undefined, text: string): { opts: Options; extra: CsvContent; note: string } {
  const a = readAiAnswer(text);
  const x = fromCsv([['section', 'field', 'text'], ...a.rows]);
  const opts = { ...o }, used: string[] = [];
  if (x.name) { opts.name = x.name.slice(0, 300); used.push('name'); }
  if (x.tag) { opts.tag = x.tag.slice(0, 300); used.push('headline'); }
  if (x.sub) { opts.sub = x.sub.slice(0, 1000); used.push('description'); }
  if (x.button) { opts.button = x.button.slice(0, 40); used.push('button'); }
  const feats = x.feats.filter(f => f[0]).slice(0, 6);
  if (feats.length >= 3) { opts.features = featuresText(feats); used.push(`${feats.length} features`); }
  const aud = a.rows.find(r => r[0] === 'brand' && r[1] === 'audience')?.[2];
  if (aud && !o.audience) { opts.audience = aud.slice(0, 600); used.push('audience'); }
  // Notes on the user's own services, by number; names and prices stay as the user wrote them.
  const items = parseItems(o.items);
  const notes = new Map(a.rows.filter(r => r[0]!.startsWith('item ') && r[1] === 'note').map(r => [+r[0]!.slice(5) - 1, r[2]!]));
  let n = 0;
  if (items.length && notes.size) {
    opts.items = items.map((it, i) => { const note = notes.get(i)?.replace(/[|\n]/g, ' ').trim(); if (note) n++; return [it[0], it[1], note || it[2]].filter(Boolean).join(' | '); }).join('\n').slice(0, 6000);
    if (n) used.push(n === 1 ? '1 service note' : `${n} service notes`);
  }
  const faqs = x.faqs.filter(q => q[0] && q[1]).slice(0, 12);
  if (faqs.length) used.push(faqs.length === 1 ? '1 question' : `${faqs.length} questions`);
  const keep: CsvContent = { feats: [], stats: [], quotes: [], plans: [], faqs: [], logos: [], ...extra };
  const next: CsvContent = { ...keep, feats: feats.length >= 3 ? feats : keep.feats, faqs: faqs.length ? faqs : keep.faqs };
  if (!used.length) throw new Error('Nothing in that answer could be used. Check it has rows like hero,headline,…');
  const left = [
    ...(a.facts.length ? [`${andList(a.facts)} (add your own)`] : []),
    ...(a.formulas.length ? [`${a.formulas.length} ${a.formulas.length === 1 ? 'cell' : 'cells'} that looked like spreadsheet formulas (${a.formulas.slice(0, 3).join(', ')})`] : []),
    ...(a.unknown ? [`${a.unknown} ${a.unknown === 1 ? 'row' : 'rows'} it didn't recognise`] : []),
  ];
  return { opts, extra: next, note: `Used from the answer: ${andList(used)}.` + (left.length ? ` Left out: ${left.join('; ')}.` : '') };
}
