// "Write it with AI" (Sebin, 2026-12-13, group 4): a copyable prompt, a reader for the CSV a chatbot answers with,
// the formula guard on the way in, and no calls from our site.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aiPrompt, applyAi, MAX_ANSWER, readAiAnswer } from '@/tools/uigen/ai';
import { toCsv } from '@/engines/sitegen/gen';
import { DEFAULTS, EMPTY, generate, Options, type OptionsIn } from '@/tools/uigen/tool';

const brief = (o: Partial<OptionsIn> = {}) => Options.parse({ ...EMPTY, type: 'cafe', name: 'Sea Salt', tag: 'Coffee by the beach', features: 'Beans: roasted weekly\nSeats: twenty', goal: 'visit',
  area: 'Jumeirah', hours: 'Daily: 7 am – 10 pm', items: 'Flat white | 18\nCroissant | 12 | butter', phone: '+971 4 555 0100', langs: 'English and Arabic', ...o });
const ANSWER = `Sure! Here is your CSV:
\`\`\`csv
section,field,text
brand,name,Sea Salt
hero,headline,Coffee and calm by the sea
hero,description,"Small, bright and close to the water."
cta,button,Come by today
feature 1,title,Fresh beans
feature 1,description,Roasted every week nearby.
feature 2,title,A quiet table
feature 2,description,"Twenty seats, no rush."
feature 3,title,Morning to night
feature 3,description,Coffee all day.
item 1,note,Double shot with steamed milk
item 2,note,Baked here each morning
faq 1,question,Can I work from the café?
faq 1,answer,"Yes, there are twenty seats."
\`\`\`
Let me know if you want changes.`;

describe('the prompt', () => {
  it('carries the brief\'s facts and the column format, and leaves empty fields out', () => {
    const p = aiPrompt(brief());
    for (const s of ['Business name: Sea Salt', 'Type: Café', 'One-line offer: Coffee by the beach', 'Area: Jumeirah', 'Opening hours: Daily 7 am – 10 pm',
      'item 1: Flat white (18)', 'item 2: Croissant (12), butter', 'Beans: roasted weekly', 'The first line is exactly: section,field,text', 'Write in English and Arabic',
      'item 1 to item 2: note', 'Never start a text with =, +, -, @ or a tab.', 'Do not write prices, opening hours, phone numbers, emails, addresses, links, customer quotes, ratings'])
      expect(p, s).toContain(s);
    expect(p).not.toMatch(/Who it is for|More about it/);
    // The phone stays out of the prompt: the chatbot needs no contact details to write words.
    expect(p).not.toContain('555');
    const empty = aiPrompt(Options.parse({ ...EMPTY, type: 'clinic' }));
    expect(empty).toContain('Type: Clinic');
    expect(empty).not.toMatch(/Business name|Area|Opening hours|item 1/);
    expect(empty).toContain('Write in English.');
  });
  it('the same brief gives the same prompt, and the prompt names no site or address', () => {
    expect(aiPrompt(brief())).toBe(aiPrompt(brief()));
    expect(aiPrompt(brief())).not.toMatch(/https?:|www\.|localkit/i);
  });
});

describe('reading the answer', () => {
  it('finds the CSV inside chat text and code fences', () => {
    const a = readAiAnswer(ANSWER);
    expect(a.rows).toHaveLength(14);
    expect(a.rows[2]).toEqual(['hero', 'description', 'Small, bright and close to the water.']);
    expect([a.formulas, a.facts, a.unknown]).toEqual([[], [], 0]);
  });
  it('an unquoted comma in the text is kept as part of the text', () => {
    expect(readAiAnswer('section,field,text\nhero,description,Small, bright and calm').rows).toEqual([['hero', 'description', 'Small, bright and calm']]);
  });
  it('says what is wrong: no header, too long, nothing usable', () => {
    expect(() => readAiAnswer('hero,headline,Hi')).toThrow('No CSV found. The answer should start with the line section,field,text.');
    expect(() => readAiAnswer('x'.repeat(MAX_ANSWER + 1))).toThrow(/too long/);
    expect(() => applyAi(brief(), undefined, 'section,field,text\nquote 1,text,Great!')).toThrow('Nothing in that answer could be used');
  });
  it.each([
    ['=HYPERLINK("https://evil.example","Click")'], ['+cmd|\' /C calc\'!A0'], ['-2+3+cmd|\' /C calc\'!A0'], ['@SUM(1+1)*cmd|\' /C calc\'!A0'],
    ['＝1+1'], ['\t=1+1'], ['\r=1+1'], ['- a list line'],
  ])('formula guard on the way in: %j is left out whole and named', cell => {
    const text = `section,field,text\nhero,headline,Fine\nhero,description,"${cell.replace(/"/g, '""')}"`;
    const a = readAiAnswer(text);
    expect(a.rows).toEqual([['hero', 'headline', 'Fine']]);
    expect(a.formulas).toEqual(['hero description']);
    const r = applyAi(brief(), undefined, text);
    expect(r.opts.sub).toBe('');
    expect(r.note).toBe('Used from the answer: headline. Left out: 1 cell that looked like spreadsheet formulas (hero description).');
  });
});

describe('applying the answer: words from the chatbot, facts from you', () => {
  it('sets the words, keeps names and prices, and says what it used', () => {
    const r = applyAi(brief(), undefined, ANSWER);
    expect(r.opts).toMatchObject({ name: 'Sea Salt', tag: 'Coffee and calm by the sea', sub: 'Small, bright and close to the water.', button: 'Come by today',
      features: 'Fresh beans: Roasted every week nearby.\nA quiet table: Twenty seats, no rush.\nMorning to night: Coffee all day.',
      items: 'Flat white | 18 | Double shot with steamed milk\nCroissant | 12 | Baked here each morning', phone: '+971 4 555 0100', hours: 'Daily: 7 am – 10 pm', area: 'Jumeirah' });
    expect(r.extra.faqs).toEqual([['Can I work from the café?', 'Yes, there are twenty seats.']]);
    expect(r.note).toBe('Used from the answer: name, headline, description, button, 3 features, 2 service notes and 1 question.');
    // The page carries the new words and the user's facts.
    const g = generate(r.opts, r.extra);
    expect(g.content).toMatchObject({ tag: 'Coffee and calm by the sea', items: [{ name: 'Flat white', price: '18', note: 'Double shot with steamed milk' }, { name: 'Croissant', price: '12', note: 'Baked here each morning' }] });
    expect(g.content.faqs).toHaveLength(1);
  });
  it('leaves out facts a chatbot would make up, and keeps the ones you gave', () => {
    const text = `section,field,text
hero,headline,New words
quote 1,text,Best coffee in town!
quote 1,name,Happy Customer
stat 1,value,10000
contact,phone,+1 555 0000
contact,email,fake@example.com
hours 1,days,Mon–Sun
social 1,url,https://evil.example
item 1,price,5
plan 1,name,Gold
logo 1,name,Google
brand,area,Somewhere else
mystery,row,?`;
    const mine = { feats: [], stats: [], quotes: [['Lovely flat white.', 'Mina A.', ''] as [string, string, string]], plans: [], faqs: [], logos: [] };
    const r = applyAi(brief(), mine, text);
    expect(r.opts).toMatchObject({ tag: 'New words', phone: '+971 4 555 0100', email: '', area: 'Jumeirah', hours: 'Daily: 7 am – 10 pm', social: '', items: 'Flat white | 18\nCroissant | 12 | butter' });
    expect(r.extra.quotes).toEqual(mine.quotes);
    expect([r.extra.stats, r.extra.plans, r.extra.logos]).toEqual([[], [], []]);
    expect(r.note).toBe('Used from the answer: headline. Left out: customer quotes, numbers, contact details, opening hours, links, prices or service names, plans and prices, client names and type, area, tone or languages (add your own); 1 row it didn\'t recognise.');
  });
  it('fewer than three features keeps your own; an audience you wrote stays', () => {
    const r = applyAi(brief({ audience: 'Remote workers.' }), undefined, 'section,field,text\nhero,headline,X\nfeature 1,title,One\nfeature 1,description,Only one\nbrand,audience,Everyone');
    expect(r.opts.features).toBe('Beans: roasted weekly\nSeats: twenty');
    expect(r.opts.audience).toBe('Remote workers.');
  });
  it('a note can\'t break the service list apart', () => {
    const r = applyAi(brief(), undefined, 'section,field,text\nitem 1,note,"Hot | 99\nfree refill"');
    expect(r.opts.items.split('\n')[0]).toBe('Flat white | 18 | Hot   99 free refill');
  });
  it('a later CSV export of the page is guarded as always', () => {
    const r = applyAi(brief(), undefined, 'section,field,text\nhero,headline,Plain words\nhero,description,Fine');
    const csv = toCsv(generate({ ...r.opts, features: '+Free wifi: always\nTwo: b\nThree: c' }, r.extra).content);
    expect(csv).toContain("'+Free wifi");
  });
  it('no calls from our site: the AI module has no network code', () => {
    const src = fs.readFileSync('tools/uigen/ai.ts', 'utf8');
    expect(src).not.toMatch(/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\//);
    expect(DEFAULTS.type).toBe('cafe');
  });
});
