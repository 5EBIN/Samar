// Plain text into a slide outline (Sebin, 12-17: a typed report like a project write-up should make proper slides).
// Fixed written rules over the text's own structure, no model: separator and "Page N" lines are dropped; short
// numbered or ALL-CAPS lines are headings (a heading with nothing under it before the next one starts a section);
// "- ", "* ", "1. ", "a) " lines are lists; a line of dashes under a header row is a table; lines split by wide
// gaps are items, and three or more "name  number" rows are a two-column table; "Step 1 - NAME" lines are steps;
// "[1] …" lines are references. Slide text stays light: a paragraph's first sentence goes on the slide and the rest
// into the speaker notes; on a slide with a table or steps, paragraphs go to the notes. ALL-CAPS headings get the
// casing their words have elsewhere in the text (EEG stays EEG). The result is Markdown for parseMarkdown, so the
// slide type still comes only from the outline's markup (deck.ts design-around rule 1).

type L = { ind: number; t: string };
type S = { title: string; body: string[]; notes: string[]; steps: number; table: boolean; level: number; paras: string[] };

const RULE = /^[-=_*~#.]{5,}$/, PAGE = /^(page|p\.)\s*\d+(\s*(of|\/)\s*\d+)?$/i;
const NUMH = /^(\d+(?:\.\d+)*)\.?\s+(.+)$/, STEP = /^step\s+(\d+)\s*[-–—:.)]\s*(.+)$/i;
const LIST = /^([-*•·▪◦]|\d+[.)]|[a-z][.)]|\([a-z0-9]\))\s+(.*)$/i, REF = /^\[(\d+)\]\s+(.*)$/;
const GAP = /\S {2,}\S/, KV = /^[^:|]{1,40}:\s+\S/, DASHES = /^-{3,}( {1,}-{3,})+$/;
const CAPS = (s: string) => /[A-Z]{2,}/.test(s) && !/[a-z]/.test(s);
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const NUM = /^[+-]?[$€£₹¥]?\d[\d,]*(\.\d+)?\s?%?$/;
const ABBR = /(?:\b(?:e\.g|i\.e|etc|al|vs|fig|dr|mr|mrs|ms|prof|no|approx|cf)|\b[A-Z])\.$/i;

/** Sentences of a paragraph (a period after an abbreviation or an initial does not end one). */
export function sentences(p: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const part of p.split(/(?<=[.!?])\s+(?=["“(\[]?[A-Z0-9])/)) {
    cur = cur ? `${cur} ${part}` : part;
    if (!ABBR.test(cur)) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out;
}

/** Casing for ALL-CAPS headings: each word as it is written mid-sentence elsewhere in the text, else lower case. */
function casing(lines: string[]) {
  // The form a word has most often where it is not first in a sentence (ties: lower case).
  const counts = new Map<string, Map<string, number>>();
  for (const l of lines) {
    if (CAPS(l) || STEP.test(l)) continue;
    const ws = l.match(/(^|[.!?:]\s+)?[A-Za-z][A-Za-z'’-]*/g) ?? [];
    for (const raw of ws) {
      if (/^[.!?:\s]/.test(raw) || raw === ws[0]) continue; // may be capitalised only because it starts a sentence or line
      const w = raw.trim(), k = w.toLowerCase(), m = counts.get(k) ?? new Map<string, number>();
      m.set(w, (m.get(w) ?? 0) + 1); counts.set(k, m);
    }
  }
  const seen = new Map<string, string>();
  for (const [k, m] of counts) seen.set(k, [...m].sort((a, b) => b[1] - a[1] || (a[0] === k ? -1 : b[0] === k ? 1 : 0))[0]![0]);
  return (h: string) => {
    if (!CAPS(h)) return h;
    let first = true;
    return h.replace(/[A-Za-z][A-Za-z'’-]*/g, w => {
      const k = w.toLowerCase(), f = seen.get(k) ?? k, out = first && f === k ? k[0]!.toUpperCase() + k.slice(1) : f;
      first = false; return out;
    });
  };
}

const cell = (s: string) => s.replace(/\|/g, '/').trim();
const flat = (s: string) => s.replace(/\s{4,}/g, ' · ').replace(/\s{2,}/g, ' ').trim();

/** What the meaning model (plain-meaning.ts) settled, by paragraph text: which sentence goes on the slide, which
 *  heading-less paragraphs share a slide with the one before, and the title of a slide with no heading. */
export type Hints = { key?: Map<string, number>; join?: Set<string>; title?: Map<string, string> };
/** What the rules could not settle, for the meaning model. */
export type Open = { paras: { text: string; sentences: string[] }[]; pairs: [string, string][]; untitled: { text: string; candidates: string[] }[] };

export function plainToMarkdown(text: string, hints: Hints = {}, need?: Open): string {
  const raw = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/^\uFEFF/, '').split('\n').map(l => l.replace(/\s+$/, ''));
  const lines: (L | null)[] = raw.map(l => { const t = l.trim(); return !t || RULE.test(t) || PAGE.test(t) ? null : { ind: l.length - l.trimStart().length, t: t.replace(/^(\d+(?:\.\d+)*\.?|[-*•]) {2,}(?=\S)/, '$1 ') }; });
  const blocks: L[][] = [];
  let b: L[] = [];
  for (const l of lines) { if (l) b.push(l); else if (b.length) { blocks.push(b); b = []; } }
  if (b.length) blocks.push(b);
  const fix = casing(lines.flatMap(l => (l ? [l.t] : [])));
  if (!blocks.length) return '';

  // Title: the first block's ALL-CAPS lines run together (or its first line); its other lines, or the next block's
  // lines when it holds no heading, make the subtitle.
  const head = blocks.shift()!;
  let n = 1;
  while (n < head.length && CAPS(head[0]!.t) && CAPS(head[n]!.t) && !GAP.test(head[n]!.t)) n++;
  const title = fix(head.slice(0, n).map(l => l.t).join(' '));
  let subLines = head.slice(n).map(l => flat(l.t));
  if (!subLines.length && blocks[0] && !isHeading(blocks[0], 0) && blocks[0].every(l => !/[.!?]$/.test(l.t) && !LIST.test(l.t))) subLines = blocks.shift()!.map(l => flat(l.t));
  const md: string[] = [`# ${title}`, subLines.join(' · '), ''];

  const docWords = new Map<string, number>();
  for (const bl of blocks) for (const w of new Set(bl.map(l => l.t).join(' ').toLowerCase().match(/[a-z][a-z'’-]+/g) ?? [])) docWords.set(w, (docWords.get(w) ?? 0) + 1);
  docWords.set('', blocks.length);
  const refs: string[] = [];
  let s: S | null = null;
  const close = () => {
    if (!s) return;
    if (!s.body.length && !s.notes.length) md.push('---', `## ${s.title}`, '');
    else {
      const all = s.paras.join(' ') || [...s.body, ...s.notes].join(' ');
      if (!s.title) need?.untitled.push({ text: all, candidates: keyphrases(all, docWords, 8) });
      md.push(`## ${s.title || hints.title?.get(all) || keyphrase(all, docWords)}`, ...s.body, ...s.notes.map(x => `> ${x}`), '');
    }
    s = null;
  };
  const open = (title: string, level: number) => { close(); s = { title: fix(title), body: [], notes: [], steps: 0, table: false, level, paras: [] }; };
  const cur = () => (s ??= { title: '', body: [], notes: [], steps: 0, table: false, level: 9, paras: [] });
  const para = (p: string) => {
    const t = flat(p);
    if (!t) return;
    // Text with no headings: a slide per paragraph, unless the meaning model found it on the same subject.
    const prev = s?.paras.at(-1);
    if (s && !s.title && s.body.length && !s.table && !s.steps) {
      if (prev) need?.pairs.push([prev, t]);
      if (!prev || !hints.join?.has(t)) close();
    }
    const c = cur();
    c.paras.push(t);
    if (c.table || c.steps || /:$/.test(t)) { c.notes.push(t); return; }
    const ss = sentences(t);
    if (ss.length > 1) need?.paras.push({ text: t, sentences: ss });
    const k = Math.min(ss.length - 1, hints.key?.get(t) ?? 0);
    c.body.push(ss[k]!, ''); const rest = ss.filter((_, i) => i !== k); if (rest.length) c.notes.push(rest.join(' '));
  };

  function isHeading(bl: L[], k: number): string | null {
    const l = bl[k]!, t = l.t;
    if (GAP.test(t) || LIST.test(t) && !NUMH.test(t) || REF.test(t) || words(t) > 12 || /[.;,:]$/.test(t)) return null;
    const m = NUMH.exec(t);
    if (m) {
      const sub = m[1]!.includes('.');
      if (!sub && !CAPS(m[2]!) && bl.length > 1) return null; // "1. Fix the pumps" in a list
      if (/[.;,:]$/.test(m[2]!)) return null;
      return m[2]!;
    }
    if (CAPS(t) && words(t) <= 8) return t;
    // A short first line with more lines under it in the same block (the simple "Title / body" plain outline).
    if (k === 0 && bl.length > 1 && !STEP.test(t) && !t.includes(',') && (words(t) <= 6 || !/^[a-z]/.test(bl[1]!.t))) return t;
    return null;
  }

  for (const bl of blocks) {
    let k = 0;
    const h = isHeading(bl, 0);
    if (h !== null) { open(h, (NUMH.exec(bl[0]!.t)?.[1] ?? '').split('.').length); k = 1; }
    // Lines of the block, one kind at a time.
    let p: string[] = [];
    const kvBlock = bl.filter(x => KV.test(x.t) && !LIST.test(x.t)).length >= 3;
    const endPara = () => { if (p.length) para(p.join(' ').replace(/(\w)- (\w)/g, '$1-$2')); p = []; };
    while (k < bl.length) {
      const l = bl[k]!, t = l.t;
      // A dashed rule under a header row: a table, columns where the dashes are.
      if (k + 1 < bl.length && DASHES.test(bl[k + 1]!.t)) {
        endPara();
        const rule = bl[k + 1]!, cols: number[] = [];
        rule.t.replace(/-{3,}/g, (_m, at: number) => { cols.push(rule.ind + at); return ''; });
        const split = (x: L) => cols.map((c, i) => { const raw = ' '.repeat(x.ind) + x.t; return cell(raw.slice(i ? c : 0, cols[i + 1] ?? undefined)); });
        const rows = [split(l)];
        k += 2;
        while (k < bl.length && GAP.test(bl[k]!.t)) rows.push(split(bl[k++]!));
        const c = cur(); c.body.push(...rows.map((r, i) => `| ${r.join(' | ')} |${i === 0 ? `\n|${r.map(() => ' --- ').join('|')}|` : ''}`), ''); c.table = true;
        continue;
      }
      const st = STEP.exec(t);
      if (st) {
        endPara();
        const c = cur(), name = fix(st[2]!);
        c.body.push(`${++c.steps}. ${name}`);
        const detail: string[] = [];
        for (k++; k < bl.length && !STEP.test(bl[k]!.t); k++) detail.push(bl[k]!.t);
        if (detail.length) c.notes.push(`${name}: ${flat(detail.join(' '))}`);
        continue;
      }
      const ref = REF.exec(t);
      if (ref) {
        endPara();
        let r = ref[2]!;
        for (k++; k < bl.length && !REF.test(bl[k]!.t) && bl[k]!.ind > l.ind; k++) r += ' ' + bl[k]!.t;
        refs.push(`[${ref[1]}] ${flat(r)}`);
        continue;
      }
      // Rows split by wide gaps: three or more "name  number" rows are a two-column table, others are items.
      const row = (x: L) => !LIST.test(x.t) && !/:$/.test(x.t) && (GAP.test(x.t) || (kvBlock && KV.test(x.t)));
      if (row(l)) {
        endPara();
        const rows: L[] = [];
        for (; k < bl.length && row(bl[k]!); k++) {
          rows.push({ ...bl[k]! });
          while (k + 1 < bl.length && !row(bl[k + 1]!) && !LIST.test(bl[k + 1]!.t) && bl[k + 1]!.ind > bl[k]!.ind) rows[rows.length - 1]!.t += ' ' + bl[++k]!.t;
        }
        const pairs = rows.map(r => r.t.split(/ {2,}/));
        const c = cur();
        if (rows.length >= 3 && pairs.every(x => x.length === 2 && NUM.test(x[1]!.trim()))) {
          c.body.push('| | Value |', '| --- | --- |', ...pairs.map(x => `| ${cell(x[0]!)} | ${cell(x[1]!)} |`), ''); c.table = true;
        } else c.body.push(...rows.map(r => `- ${flat(r.t.replace(/^([^:]{1,40}):\s+/, '$1: '))}`), '');
        continue;
      }
      const li = LIST.exec(t);
      if (li) {
        endPara();
        const ordered = /^[\d(a-z]/i.test(li[1]!) && li[1] !== '·';
        const c = cur(), notes: string[] = [];
        let i = 0;
        while (k < bl.length) {
          const m = LIST.exec(bl[k]!.t);
          if (!m) break;
          let item = m[2]!;
          const at = bl[k]!.ind;
          for (k++; k < bl.length && !LIST.test(bl[k]!.t) && bl[k]!.ind > at; k++) item += ' ' + bl[k]!.t;
          const [first, ...rest] = sentences(flat(item));
          c.body.push(ordered ? `${++i}. ${first}` : `- ${first}`);
          if (rest.length) notes.push(rest.join(' '));
        }
        c.body.push(''); c.notes.push(...notes);
        continue;
      }
      // A heading inside a block (e.g. "LIMITATIONS" with its list under it).
      if (k > 0 && !p.length && isHeading(bl, k) !== null && CAPS(t)) { open(t, 9); k++; continue; }
      p.push(t); k++;
    }
    endPara();
  }
  close();
  if (refs.length) md.push('## References', ...refs.map(r => `- ${r}`), '');
  return md.join('\n').replace(/\n{3,}/g, '\n\n');
}

const STOP = new Set('a an and are as at be been but by can could do does for from had has have how if in into is it its may more most no not of on or our so such than that the their them then there these they this those to too very was we were what when which who will with would you your also about after all any because before between both each other only over same some under up us via vs while within without just like one two three'.split(' '));

/** A slide title for a paragraph with no heading: its strongest word run of one to three words (count in the
 *  paragraph, weighted by how few other paragraphs use it; longer runs preferred on a tie), as written. */
export function keyphrase(text: string, doc: Map<string, number>): string {
  const [best] = keyphrases(text, doc, 1);
  return best ? best[0]!.toUpperCase() + best.slice(1) : 'Notes';
}

/** The strongest word runs, best first, as written. */
export function keyphrases(text: string, doc: Map<string, number>, count: number): string[] {
  const toks = text.match(/[A-Za-z][A-Za-z'’-]*|\d[\d.,%]*/g) ?? [];
  const n = doc.get('') ?? 1, score = new Map<string, { s: number; form: string; at: number }>();
  for (let i = 0; i < toks.length; i++) for (let len = 1; len <= 3 && i + len <= toks.length; len++) {
    const run = toks.slice(i, i + len), low = run.map(w => w.toLowerCase());
    if (STOP.has(low[0]!) || STOP.has(low[len - 1]!) || low.some(w => /^\d/.test(w)) || low.some(w => w.length < 3 && !/[A-Z]{2}/.test(run[low.indexOf(w)]!))) continue;
    const idf = low.reduce((t, w) => t + Math.log(1 + n / (1 + (doc.get(w) ?? 0))), 0) / len;
    const k = low.join(' '), e = score.get(k);
    if (e) e.s += idf * (1 + 0.15 * len); else score.set(k, { s: idf * (1 + 0.15 * len), form: run.join(' '), at: i });
  }
  return [...score.values()].sort((a, b) => b.s - a.s || a.at - b.at).slice(0, count).map(x => x.form);
}
