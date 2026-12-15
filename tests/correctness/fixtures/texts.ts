// Twenty texts for the counters. `sentences` and `paragraphs` are counted by hand; words and characters come from the
// reference counters in text.test.ts. Written for this project.
const long = (() => {
  const s = 'The quick brown fox jumps over the lazy dog while the river runs past the old mill. ';
  return s.repeat(Math.ceil(200_000 / 17)).trim();
})();
// Hindi characters are counted by hand: graphemer (the reference) follows Unicode 13, where a conjunct such as क्ष is
// split; Unicode 15.1 (rule GB9c, used by browsers) keeps a conjunct together, which is what a reader sees.
export const TEXTS: { name: string; text: string; sentences?: number; paragraphs?: number; chars?: number; noSpaces?: number }[] = [
  { name: 'English prose', text: 'We open at seven. Bread comes out of the oven at eight, and the first coffee is free for early walkers.', sentences: 2, paragraphs: 1 },
  { name: 'English, two paragraphs', text: 'First paragraph here.\n\nSecond paragraph, with a question? Yes!', sentences: 3, paragraphs: 2 },
  { name: 'Contractions', text: "I don't think it's ready, but we'll ship what's done.", sentences: 1, paragraphs: 1 },
  { name: 'Hyphenated words', text: 'A state-of-the-art, well-known, e-mail tool for long-term users.', sentences: 1, paragraphs: 1 },
  { name: 'Numbers and money', text: 'It costs AED 1,250.50 or $340 (about 3.5% more) from 1 March 2026.', sentences: 1, paragraphs: 1 },
  { name: 'URLs and emails', text: 'Write to hello@example.com or visit https://example.com/path?q=1 today.', sentences: 1, paragraphs: 1 },
  { name: 'Arabic', text: 'نفتح أبوابنا كل يوم من السابعة صباحاً. القهوة طازجة والخبز من فرننا.', sentences: 2, paragraphs: 1 },
  { name: 'Arabic with diacritics', text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', sentences: 1, paragraphs: 1 },
  { name: 'Hindi', text: 'हम हर दिन सुबह सात बजे खुलते हैं। कॉफ़ी ताज़ा है और ब्रेड हमारे ओवन से आती है।', sentences: 2, paragraphs: 1, chars: 55, noSpaces: 38 },
  { name: 'Hindi conjuncts', text: 'क्षत्रिय ज्ञान श्रद्धा द्वार', sentences: 1, paragraphs: 1, chars: 12, noSpaces: 9 },
  { name: 'Emoji, simple', text: 'Great coffee ☕ and cake 🍰 every day 😀', sentences: 1, paragraphs: 1 },
  { name: 'Emoji, ZWJ and skin tones', text: 'Family 👨‍👩‍👧‍👦 team 👩🏽‍💻 thumbs 👍🏿 heart ❤️‍🔥', sentences: 1, paragraphs: 1 },
  { name: 'Flags', text: 'Teams from 🇦🇪 🇮🇳 🇬🇧 and 🏴󠁧󠁢󠁳󠁣󠁴󠁿 joined.', sentences: 1, paragraphs: 1 },
  { name: 'Combining accents', text: 'Café crème, naïve coöperation, résumé.', sentences: 1, paragraphs: 1 },
  { name: 'Mixed English and Arabic', text: 'The menu says قهوة عربية for Arabic coffee.', sentences: 1, paragraphs: 1 },
  { name: 'Windows line ends and tabs', text: 'Line one\r\n\tLine two\r\n\r\nLine three', paragraphs: 2 },
  { name: 'Bullet list', text: '- Apples\n- Oranges and pears\n- 3 lemons', paragraphs: 1 },
  { name: 'Only spaces', text: '   \n\t  ', sentences: 0, paragraphs: 0 },
  { name: 'Empty', text: '', sentences: 0, paragraphs: 0 },
  { name: '200,000 words', text: long, paragraphs: 1 },
];
