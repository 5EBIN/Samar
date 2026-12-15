// Two full briefs, made up for the variety tests and the contact sheets (group 7 and 8). No real business.
import type { CsvContent } from '@/engines/sitegen/gen';
import { DEFAULTS, type Options } from '@/tools/uigen/tool';

export const CLINIC: { opts: Options; extra: CsvContent } = {
  opts: { ...DEFAULTS, type: 'clinic', name: 'Palm Grove Family Clinic', tag: 'Same-day doctors for the whole family', goal: 'book', button: 'Book a visit',
    sub: 'GPs, nurses and a small lab under one roof, with appointments the same day and short waits.',
    features: 'Same-day visits: Book online or call before noon.\nOn-site lab: Blood tests and results within a day.\nChild health: Check-ups and vaccines for every age.\nHome visits: For older patients who cannot travel.',
    area: 'Al Wasl', hours: 'Sat–Thu: 8 am – 9 pm\nFri: 2 pm – 9 pm', phone: '+971 4 555 0142', email: 'hello@palmgrove.example', address: '14 Al Wasl Road',
    items: 'GP consultation | AED 250 | 20 minutes\nChild check-up | AED 200\nBlood test panel | AED 180 | results next day\nHome visit | AED 450', audience: 'Families, older patients and anyone who needs a doctor today.',
    tone: 'auto', social: '', langs: 'English, Arabic, Hindi', style: 'auto', shape: 'auto', colour: null, dark: false, seed: 7, pick: 0 },
  extra: { feats: [], stats: [['4.8', 'patient rating'], ['15 min', 'average wait'], ['9', 'doctors and nurses']],
    quotes: [['Seen within the hour, and the doctor took her time.', 'Rana K.', 'Patient'], ['They come to my father at home every month.', 'Omar S.', 'Family']],
    plans: [], faqs: [['Do you take insurance?', 'Most major plans; bring your card.'], ['Can I walk in?', 'Yes, though booking saves a wait.'], ['Do you see children?', 'From newborns up.']], logos: [] },
};

export const CAFE: { opts: Options; extra: CsvContent } = {
  opts: { ...DEFAULTS, type: 'cafe', name: 'Saltbush Coffee', tag: 'Slow coffee, warm bread, a table by the window', goal: 'visit', button: '',
    sub: 'A small roastery café with bread from our own oven and room to sit for a while.',
    features: 'Roasted here: Beans roasted every Tuesday in the back room.\nBread at 7: Sourdough and buns from our oven.\nQuiet mornings: No music before ten.',
    area: 'Jumeirah 1', hours: 'Every day: 7 am – 7 pm', phone: '+971 4 555 0199', email: '', address: 'Villa 22, Street 13',
    items: 'Flat white | AED 18\nFilter of the day | AED 16\nCardamom bun | AED 14\nSourdough toast | AED 26 | with labneh and za\'atar\nIced latte | AED 20', audience: 'Neighbours, early walkers and anyone with a book.',
    tone: 'auto', social: 'Instagram: https://www.instagram.com/saltbush.example', langs: 'English, Arabic', style: 'auto', shape: 'auto', colour: null, dark: false, seed: 7, pick: 0 },
  extra: { feats: [], stats: [], quotes: [['The bun alone is worth the walk.', 'Leila M.', 'Regular'], ['Best flat white on the street.', 'Tom R.', '']],
    plans: [], faqs: [], logos: [] },
};
