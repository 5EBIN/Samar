// BERT WordPiece tokenizer, written to match Hugging Face `tokenizers` for the blink-8M tokenizer.json:
// BertNormalizer (clean_text, handle_chinese_chars, strip accents, lowercase), BertPreTokenizer, WordPiece.
// No library: the golden test (tests/unit/static-embed-golden.test.ts) pins it to Python model2vec's vectors.

export interface WordPieceSpec {
  vocab: Record<string, number>;
  unkToken: string;
  prefix: string;
  maxInputCharsPerWord: number;
  lowercase: boolean;
  stripAccents: boolean;
  handleChineseChars: boolean;
  cleanText: boolean;
  /** Special tokens matched literally before normalisation (tokenizer.json added_tokens). */
  specials: Record<string, number>;
}

/** Reads the parts of a tokenizer.json that this tokenizer supports, and refuses anything else. */
export function specFromTokenizerJson(tj: unknown): WordPieceSpec {
  const t = tj as {
    normalizer?: { type?: string; clean_text?: boolean; handle_chinese_chars?: boolean; strip_accents?: boolean | null; lowercase?: boolean };
    pre_tokenizer?: { type?: string };
    model?: { type?: string; vocab?: Record<string, number>; unk_token?: string; continuing_subword_prefix?: string; max_input_chars_per_word?: number };
    added_tokens?: { id: number; content: string; special?: boolean }[];
  };
  const n = t.normalizer, m = t.model;
  if (n?.type !== 'BertNormalizer' || t.pre_tokenizer?.type !== 'BertPreTokenizer' || m?.type !== 'WordPiece' || !m.vocab || typeof m.unk_token !== 'string')
    throw new Error('Unsupported tokenizer');
  const lowercase = n.lowercase !== false;
  const specials: Record<string, number> = {};
  for (const a of t.added_tokens ?? []) specials[a.content] = a.id;
  return {
    vocab: m.vocab,
    unkToken: m.unk_token,
    prefix: m.continuing_subword_prefix ?? '##',
    maxInputCharsPerWord: m.max_input_chars_per_word ?? 100,
    lowercase,
    stripAccents: n.strip_accents ?? lowercase, // `null` follows lowercase, as in tokenizers
    handleChineseChars: n.handle_chinese_chars !== false,
    cleanText: n.clean_text !== false,
    specials,
  };
}

const RE_CONTROL = /\p{C}/u;
const RE_SPACE = /\p{White_Space}/u;
const RE_MARK = /\p{Mn}/gu;
const RE_PUNCT = /\p{P}/u;

const isWhitespace = (c: string) => c === '\t' || c === '\n' || c === '\r' || RE_SPACE.test(c);
const isControl = (c: string) => !(c === '\t' || c === '\n' || c === '\r') && RE_CONTROL.test(c);
const isPunct = (c: string) => {
  const k = c.codePointAt(0)!;
  return (k >= 33 && k <= 47) || (k >= 58 && k <= 64) || (k >= 91 && k <= 96) || (k >= 123 && k <= 126) || RE_PUNCT.test(c);
};
const isChinese = (k: number) =>
  (k >= 0x4e00 && k <= 0x9fff) || (k >= 0x3400 && k <= 0x4dbf) || (k >= 0x20000 && k <= 0x2a6df) || (k >= 0x2a700 && k <= 0x2b73f) ||
  (k >= 0x2b740 && k <= 0x2b81f) || (k >= 0x2b920 && k <= 0x2ceaf) || (k >= 0xf900 && k <= 0xfaff) || (k >= 0x2f800 && k <= 0x2fa1f);

export function normalize(text: string, s: Pick<WordPieceSpec, 'cleanText' | 'handleChineseChars' | 'stripAccents' | 'lowercase'>): string {
  let out = '';
  for (const c of text) {
    if (s.cleanText) {
      if (c === '\0' || c === '�' || isControl(c)) continue;
      if (isWhitespace(c)) { out += ' '; continue; }
    }
    out += s.handleChineseChars && isChinese(c.codePointAt(0)!) ? ` ${c} ` : c;
  }
  if (s.stripAccents) out = out.normalize('NFD').replace(RE_MARK, '');
  if (s.lowercase) out = out.toLowerCase();
  return out;
}

/** BertPreTokenizer: split on whitespace, and keep each punctuation character as its own word. */
export function preTokenize(text: string): string[] {
  const words: string[] = [];
  let cur = '';
  for (const c of text) {
    if (isWhitespace(c)) { if (cur) words.push(cur); cur = ''; }
    else if (isPunct(c)) { if (cur) words.push(cur); words.push(c); cur = ''; }
    else cur += c;
  }
  if (cur) words.push(cur);
  return words;
}

export function makeTokenizer(spec: WordPieceSpec) {
  const vocab = new Map(Object.entries(spec.vocab));
  const unk = vocab.get(spec.unkToken);
  if (unk === undefined) throw new Error('Unsupported tokenizer');
  const specialNames = Object.keys(spec.specials).sort((a, b) => b.length - a.length);

  const word = (w: string, out: number[]) => {
    const chars = Array.from(w);
    if (chars.length > spec.maxInputCharsPerWord) { out.push(unk); return; }
    const pieces: number[] = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length, found: number | undefined;
      while (start < end) {
        let sub = chars.slice(start, end).join('');
        if (start > 0) sub = spec.prefix + sub;
        found = vocab.get(sub);
        if (found !== undefined) break;
        end--;
      }
      if (found === undefined) { out.push(unk); return; }
      pieces.push(found);
      start = end;
    }
    out.push(...pieces);
  };

  const plain = (text: string, out: number[]) => { for (const w of preTokenize(normalize(text, spec))) word(w, out); };

  return {
    unkId: unk,
    /** Token ids without special tokens, like `tokenizer.encode(text, add_special_tokens=False).ids`. */
    encode(text: string): number[] {
      const out: number[] = [];
      let rest = text;
      while (rest) {
        let at = -1, name = '';
        for (const s of specialNames) { const i = rest.indexOf(s); if (i >= 0 && (at < 0 || i < at)) { at = i; name = s; } }
        if (at < 0) { plain(rest, out); break; }
        plain(rest.slice(0, at), out);
        out.push(spec.specials[name]!);
        rest = rest.slice(at + name.length);
      }
      return out;
    },
  };
}
