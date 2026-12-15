import { RECIPES } from './recipes';
// Business types for the landing page generator, each with a made-up sample brief that matches it (Sebin, 2026-12-13:
// "samples must match the chosen business type"; the demo's finance sample is gone). Recipes (sections, order rules,
// macrostructures, families, copy patterns) are added to the same table.
import type { Goal } from './gen';

export const TYPE_IDS = ['cafe', 'restaurant', 'clinic', 'salon', 'shop', 'gym', 'tutor', 'event', 'portfolio', 'saas', 'agency', 'nonprofit'] as const;
export type TypeId = (typeof TYPE_IDS)[number];

export type SampleBrief = { name: string; tag: string; sub: string; feats: [string, string][]; goal: Goal; area?: string; hours?: string; items?: string; audience?: string; langs?: string };

/** Display names, in picker order. */
export const TYPE_NAMES: Record<TypeId, string> = {
  cafe: 'Café', restaurant: 'Restaurant', clinic: 'Clinic', salon: 'Salon', shop: 'Shop', gym: 'Gym', tutor: 'Tutor or course',
  event: 'Event', portfolio: 'Portfolio', saas: 'Software (SaaS)', agency: 'Agency', nonprofit: 'Nonprofit',
};

/** One made-up sample per type, written for Localkit. Names are invented; none is a real business. */
export const SAMPLES: Record<TypeId, SampleBrief> = {
  cafe: { name: 'Corner Bean', tag: 'Coffee, fresh bakes and a quiet table', sub: 'A neighbourhood café with single-origin coffee, pastries baked each morning and space to read or work.', goal: 'visit',
    area: 'Old Town', hours: 'Mon–Fri: 7 am – 6 pm\nSat–Sun: 8 am – 4 pm', audience: 'Neighbours, students and anyone who works from a laptop.',
    items: 'Flat white | 14\nCold brew | 16\nAlmond croissant | 12\nBanana bread | 10',
    feats: [['Coffee', 'Espresso, filter and cold brew from small roasters.'], ['Bakery', 'Croissants, cookies and banana bread from 7 am.'], ['Breakfast', 'Eggs, granola and toast until noon.'], ['Work-friendly', 'Wi-Fi, sockets and long tables.']] },
  restaurant: { name: 'Olive & Ember', tag: 'Wood-fired plates to share', sub: 'A family-run restaurant cooking seasonal dishes over an open fire, with a garden terrace for long dinners.', goal: 'book',
    area: 'Riverside', hours: 'Tue–Thu: 6 pm – 11 pm\nFri–Sun: 12 pm – 11 pm',
    feats: [['Wood-fired', 'Flatbreads, vegetables and grills from the oven.'], ['Seasonal menu', 'Changes with what the market brings.'], ['Terrace', 'Garden seating when the weather is kind.'], ['Private dining', 'A room for up to 16 guests.']] },
  clinic: { name: 'Harbourside Clinic', tag: 'Family doctors, open seven days', sub: 'GPs and nurses for every age, with same-day appointments and on-site tests.', goal: 'book',
    area: 'Harbour district', hours: 'Every day: 8 am – 8 pm', audience: 'Families, older patients and anyone who needs a doctor today.',
    feats: [['Same-day visits', 'Book in the morning, be seen today.'], ['Children', 'Check-ups and vaccinations from birth.'], ['Tests on site', 'Blood tests with results the next day.'], ['Video follow-ups', 'Talk to your doctor from home.'], ['Health checks', 'Yearly check-ups for adults.'], ['Repeat requests', 'Ask for repeat prescriptions online.']] },
  salon: { name: 'Studio Fern', tag: 'Cuts, colour and calm', sub: 'A small hair salon for precise cuts, natural colour and treatments, in a bright room with no rush.', goal: 'book',
    hours: 'Tue–Sat: 9 am – 7 pm', items: 'Cut and finish | from 45\nGloss | 30\nBalayage | from 120',
    feats: [['Cuts', 'Restyles and trims for every hair type.'], ['Colour', 'Balayage, gloss and grey blending.'], ['Treatments', 'Repair and smoothing care.']] },
  shop: { name: 'Paper & Pine', tag: 'Stationery made to be used', sub: 'Notebooks, pens and desk goods chosen for how they write and how long they last, posted from our small shop.', goal: 'sell',
    feats: [['Notebooks', 'Dotted, lined and plain, in three sizes.'], ['Pens', 'Fountain pens, gel pens and refills.'], ['Gift wrap', 'Wrapped by hand with a note.'], ['Fast post', 'Orders leave the next working day.']] },
  gym: { name: 'Ironside Gym', tag: 'Strength training for every level', sub: 'A friendly strength gym with coached classes, open floor time and a programme that fits your week.', goal: 'sell',
    feats: [['Coached classes', 'Small groups with a coach every session.'], ['Open gym', 'Racks, plates and space from 6 am to 10 pm.'], ['Programmes', 'Plans for strength, fitness and first lifts.']] },
  tutor: { name: 'Bright Steps Tutoring', tag: 'Maths and science help that sticks', sub: 'One-to-one and small-group lessons for school students, online or at our centre, with progress reports each month.', goal: 'lead',
    feats: [['One-to-one', 'Lessons shaped around each student.'], ['Small groups', 'Up to four students per class.'], ['Exam prep', 'Past papers and timed practice.'], ['Progress reports', 'A short report for parents each month.']] },
  event: { name: 'Lantern Night Market', tag: 'Food, music and makers after dark', sub: 'An evening market with street food, live music and local makers, every Friday through the cool months.', goal: 'sell',
    feats: [['Street food', 'Thirty stalls from around the city.'], ['Live music', 'Acoustic sets from 7 pm.'], ['Makers', 'Prints, ceramics and gifts.']] },
  portfolio: { name: 'Mira Okafor', tag: 'Illustration for books and brands', sub: 'An illustrator drawing covers, maps and characters for publishers and small brands.', goal: 'lead',
    feats: [['Book covers', 'Fiction and non-fiction covers.'], ['Maps', 'Hand-drawn maps for stories and places.'], ['Characters', 'Mascots and characters for brands.'], ['Process', 'Sketch, colour and final art, with you at each step.']] },
  saas: { name: 'Tasklane', tag: 'Plan the week with your whole team', sub: 'A shared planner for small teams: tasks, owners and due dates on one board, with reminders that reach the right person.', goal: 'sell',
    feats: [['Shared board', 'Every task, owner and date in one view.'], ['Reminders', 'Nudges go to the person who owns the task.'], ['Templates', 'Start a project from one you used before.'], ['Calendar sync', 'Due dates show in the calendar you use.'], ['Comments', 'Discuss each task where it lives.'], ['Mobile', 'Check and tick off tasks from your phone.']] },
  agency: { name: 'Kitefield Studio', tag: 'Brands and websites for growing companies', sub: 'A small studio for brand identity, websites and launch campaigns, run by the people who do the work.', goal: 'lead',
    feats: [['Brand identity', 'Logos, type and colour that work everywhere.'], ['Websites', 'Fast sites your team can edit.'], ['Launch campaigns', 'Ads and content for the first months.'], ['Workshops', 'Agree goals and audience before we design.']] },
  nonprofit: { name: 'Green Shelf Food Bank', tag: 'Food for every neighbour who needs it', sub: 'A volunteer-run food bank collecting surplus food and sharing it with families each week.', goal: 'lead',
    feats: [['Weekly parcels', 'Food parcels for families every Saturday.'], ['Volunteer', 'Help sort, pack and deliver.'], ['Donate food', 'Drop off at our hall or a partner shop.']] },
};

/** Types with a place people come to (opening hours and "Visit us" make sense). */
const PLACE = new Set<TypeId>(['cafe', 'restaurant', 'clinic', 'salon', 'shop', 'gym', 'tutor', 'event', 'nonprofit']);
const ITEMS: Partial<Record<TypeId, [string, string]>> = {
  cafe: ['On the menu', 'Menu'], restaurant: ['Menu', 'Menu'], clinic: ['Services', 'Services'], salon: ['Services and prices', 'Prices'],
  shop: ['Products', 'Products'], gym: ['Memberships and classes', 'Prices'], tutor: ['Lessons and fees', 'Lessons'], event: ['Tickets', 'Tickets'],
  portfolio: ['Services', 'Services'], saas: ['Prices', 'Prices'], agency: ['Services', 'Services'], nonprofit: ['Ways to help', 'Help'],
};
const ABOUT: Partial<Record<TypeId, string>> = { clinic: 'Who we care for', tutor: 'Who we teach', nonprofit: 'Who we help', event: "Who it's for", agency: 'Who we work with', portfolio: 'Who I work with' };
/** Headings by business type: the recipe's copy patterns (recipes.ts); neutral ones with no type. */
export const COPY = {
  featHead: (t: TypeId | null) => (t ? RECIPES[t].copy.feat : 'What you get'),
  ctaHead: (t: TypeId | null, name: string, short = false) => (t ? RECIPES[t].copy.cta(name) : short ? 'Get started' : `Get started with ${name}`),
  quoteHead: (t: TypeId | null) => (t ? RECIPES[t].copy.quote : 'What customers say'),
  itemsHead: (t: TypeId | null) => (t && ITEMS[t]?.[0]) || 'Services and prices',
  itemsNav: (t: TypeId | null) => (t && ITEMS[t]?.[1]) || 'Services',
  aboutHead: (t: TypeId | null) => (t && ABOUT[t]) || "Who it's for",
  visitHead: (t: TypeId | null, area: string) => (!t || PLACE.has(t) ? (area ? `Visit us in ${area}` : 'Visit us') : 'Contact'),
  visitNav: (t: TypeId | null) => (!t || PLACE.has(t) ? 'Visit' : 'Contact'),
};
