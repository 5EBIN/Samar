// English word check for OCR (column layout fix, Sebin 12-16): the share of read words that are dictionary words, and
// the share that are dictionary words backwards (text read upside down: INFORMATION comes out as NOITAMROFNI-like
// letters in reverse order). The word list is the whole-word part of blink-8M's tokenizer.json (MIT), which the site
// already ships for Search your files: no new download, fetched only when OCR runs and cached like the other models.
import { fetchModel } from '@/core/model-store';
import lock from '../../models.lock.json';

const BLINK = lock['blink-8M'];
let fetchVocab: () => Promise<Uint8Array> = () => fetchModel({ url: BLINK.path + 'tokenizer.json', sha256: BLINK.files['tokenizer.json'] });
let words: Promise<Set<string> | null> | null = null;
/** For Node tests: where tokenizer.json's bytes come from. */
export function configureWords(f: () => Promise<Uint8Array>) { fetchVocab = f; words = null; }

/** Plain lower-case words of three letters or more from the vocabulary; null when it can't be had (the checks then
 *  count nothing, and OCR goes on by confidence alone). */
export function wordList(): Promise<Set<string> | null> {
  words ??= fetchVocab().then(b => {
    const j = JSON.parse(new TextDecoder().decode(b)) as { model?: { vocab?: Record<string, number> | [string, number][] } };
    const v = j.model?.vocab, keys = Array.isArray(v) ? v.map(x => x[0]) : Object.keys(v ?? {});
    return new Set(keys.filter(k => /^[a-z]{3,}$/.test(k)));
  }).catch(() => null);
  return words;
}

export type WordScore = { /** Latin words of three letters or more. */ n: number; /** Of those, dictionary words. */ dict: number; /** Of those, not words but words backwards. */ reversed: number;
  /** Devanagari words, and those well formed (no vowel sign, virama or nukta at the start, no two vowel signs in a row). */ deva: number; devaOk: number };

const DEV_WORD = /[ऀ-ॿ]+/g, MARK = /[ऺ-ॏॢॣऀ-ः़]/;
export function scoreText(text: string, dict: Set<string> | null): WordScore {
  const s: WordScore = { n: 0, dict: 0, reversed: 0, deva: 0, devaOk: 0 };
  for (const m of text.match(/[A-Za-z]{3,}/g) ?? []) {
    const wd = m.toLowerCase(); s.n++;
    if (!dict) continue;
    if (dict.has(wd)) s.dict++;
    else if (wd.length >= 4 && dict.has([...wd].reverse().join(''))) s.reversed++;
  }
  for (const m of text.match(DEV_WORD) ?? []) {
    s.deva++;
    const ok = !MARK.test(m[0]!) && !/[ा-ौ][ा-ौ]/.test(m);
    if (ok) s.devaOk++;
  }
  return s;
}
/** Share of words that are well formed: Latin words in the dictionary and well-formed Devanagari words, over all
 *  words of either script (1 when there are none). */
export const wordRatio = (s: WordScore, dict: boolean) => { const n = (dict ? s.n : 0) + s.deva; return n ? ((dict ? s.dict : 0) + s.devaOk) / n : 1; };
