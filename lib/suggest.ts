// Which tools to offer for a file dropped on the home page (the demo's drop-zone suggestions).
// Only public tools are offered: the caller passes the registry's public ids, so a tool switched off never appears.
const BY_KIND: [test: (type: string, name: string) => boolean, ids: string[]][] = [
  [(t, n) => t === 'application/pdf' || n.endsWith('.pdf'), ['pdfcompress', 'pdforg', 'pdfredact', 'pdfmerge', 'pdfsplit', 'pdftext', 'ocr', 'pdfsign', 'encrypt', 'ats']],
  [t => t.startsWith('image/'), ['imgcompress', 'imgkb', 'imgconvert', 'imgresize', 'blurimg', 'exif', 'ocr', 'portfolio', 'sketch', 'bgremove', 'imgpdf']],
  [t => t.startsWith('audio/') || t.startsWith('video/'), ['stt']],
  [(_, n) => n.endsWith('.csv') || n.endsWith('.tsv'), ['csv', 'survtext', 'nps', 'csvjoin', 'csvsplit', 'csvmerge', 'csvanon', 'jsoncsv', 'excel']],
  [(_, n) => /\.xls[xm]$/.test(n), ['excel', 'survtext', 'nps']],
  [(_, n) => n.endsWith('.epw'), ['climate']],
  [(_, n) => n.endsWith('.json'), ['json', 'json2ts', 'jsoncsv', 'survtext']],
  [(_, n) => n.endsWith('.zip'), ['zip']],
  [(_, n) => n.endsWith('.lkenc'), ['encrypt']],
  [(_, n) => n.endsWith('.md'), ['markdown']],
];
const FALLBACK = ['words', 'survtext', 'tokens', 'pii', 'zip', 'encrypt'];

/** Tool ids to offer for a file of this type and name, in order, limited to the public ids given. */
export function suggestFor(type: string, name: string, publicIds: ReadonlySet<string>): string[] {
  const n = name.toLowerCase();
  const ids = BY_KIND.find(([test]) => test(type, n))?.[1] ?? FALLBACK;
  const shown = ids.filter(id => publicIds.has(id));
  return shown.length ? shown : FALLBACK.filter(id => publicIds.has(id));
}
