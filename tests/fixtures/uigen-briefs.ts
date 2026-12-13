// The eight website briefs of the real-world pass (written for the tests), and every piece of text that the demo's
// sample page brought along. Shared by the unit tests and the browser pass of the landing page generator.
export type Brief = { type: string; name: string; tag: string; sub: string; features: string[]; goal: 'sell' | 'lead' };
// Written for this test; feature counts vary (3 to 6) because the grid has to divide them.
export const BRIEFS: Brief[] = [
  { type: 'SaaS', name: 'Shiftboard', tag: 'Rotas your team can swap themselves', sub: 'Plan shifts, swap them from a phone and see labour cost before you publish. Software for restaurants and clinics with 10 to 200 staff.', goal: 'sell',
    features: ['Drag-and-drop rota: Build next week in minutes from last week.', 'Shift swaps: Staff swap and you approve with one tap.', 'Labour cost: See wages against sales before you publish.', 'Time clock: Clock in from a shared tablet or a phone.', 'Leave: Requests and balances in one place.', 'Payroll export: CSV for the payroll tools you already use.'] },
  { type: 'Clinic', name: 'Marina Family Clinic', tag: 'Family doctors in Dubai Marina, open seven days', sub: 'GPs, paediatrics and vaccinations for the whole family. Same-day appointments and most insurance plans accepted.', goal: 'lead',
    features: ['Same-day appointments: Book before noon to be seen today.', 'Paediatrics: Check-ups and vaccinations from birth.', 'Insurance: Direct billing with most major plans.', 'Lab on site: Blood tests with results in 24 hours.', 'Teleconsult: Follow-ups by video from home.'] },
  { type: 'Restaurant', name: 'Qahwa House', tag: 'Specialty coffee and breakfast in Al Seef', sub: 'A small cafe and bakery by the creek: single-origin coffee, fresh bread every morning and a quiet table to work at.', goal: 'lead',
    features: ['Single-origin coffee: Roasted in small batches every week.', 'Bakery: Bread and pastries from 7 am.', 'Breakfast all day: Eggs, labneh and manakish.', 'Private room: Seats 12 for meetings and birthdays.'] },
  { type: 'Retail', name: 'Loom & Leaf', tag: 'Handwoven home textiles, made to last', sub: 'Cushions, throws and table linen woven by hand in small workshops. Free delivery across the UAE on orders over AED 300.', goal: 'sell',
    features: ['Handwoven: Every piece made on a hand loom.', 'Natural dyes: Plant-based colours that soften with time.', 'Free returns: 30 days, no questions.'] },
  { type: 'Portfolio', name: 'Noor Rahman Studio', tag: 'Architecture for quiet, light-filled homes', sub: 'An architect studio designing villas, courtyards and small public buildings across the Gulf. Selected projects and how we work.', goal: 'lead',
    features: ['Courtyard House: A family villa built around shade and cross-breeze.', 'Library Pavilion: A reading room for a school in Sharjah.', 'Studio process: Sketch, model, build, with you at every step.', 'Awards: Three regional design awards since 2021.'] },
  { type: 'Agency', name: 'Brightline Agency', tag: 'Websites and campaigns that bring in customers', sub: 'A small agency for growing brands: strategy, design, build and paid campaigns, measured against your sales, not clicks.', goal: 'lead',
    features: ['Strategy: Workshops to agree goals and audiences.', 'Brand: Logos, type and a design system you can grow.', 'Web: Fast sites built on tools your team can edit.', 'Campaigns: Search and social ads with weekly reports.', 'Content: Photo, video and copy in English and Arabic.', 'Analytics: Dashboards tied to revenue.'] },
  { type: 'Event', name: 'Dunes Sound Festival', tag: 'Three nights of music under the desert sky', sub: 'An open-air music festival with 40 artists on three stages, food trucks and camping. 14 to 16 February.', goal: 'sell',
    features: ['Three stages: Electronic, indie and acoustic sets each night.', 'Camping: Tents, showers and a quiet zone.', 'Food village: Thirty local food trucks.'] },
  { type: 'Course', name: 'Code Ready Academy', tag: 'Learn to code in 16 weeks, part-time', sub: 'An evening and weekend course for beginners: web basics to your first job-ready projects, with mentors who work in tech.', goal: 'sell',
    features: ['Live classes: Two evenings a week and Saturday mornings.', 'Mentors: Weekly one-to-one time with a working developer.', 'Projects: Build four portfolio projects.', 'Careers help: CV reviews and mock interviews.'] },
];

/** Text from the demo's Ledgerly sample (brief, stats, quotes, plans, questions, logos), its bar-chart mock and its
 * hard-coded headings and links (not the nav link "Customers": the neutral heading "What customers say" holds it). None of it may appear in a page made from another brief (Sebin, 2026-12-13). */
export const SAMPLE_TEXT = [
  'Ledgerly', 'Bookkeeping', 'closes itself', 'reconcile', 'bank feeds', 'receipt', 'month-end', 'finance teams', 'Close checklist', 'Audit trail',
  'Multi-currency', 'Approvers', 'accountant', 'AED', 'INR', 'USD', '4,210', '88,400', '1,950', '12,300',
  '3.2 days', 'saved per close', '94%', 'auto-matched', '1,200+', 'Priya', 'Northwind', 'Omar K.', 'Dunes Retail', 'Lena S.', 'Halcyon',
  'closed March', 'paid for it', 'Our auditor', '$29', '$79', '$199', 'Starter', 'Unlimited users', 'Priority support', 'Choose ', '/month', '/mo',
  'Is my data safe', 'from spreadsheets', '14-day free trial', 'Which banks', 'Meridian', 'Arcadia', 'Kestrel', 'Start free trial',
  'See a demo', 'Read how it works', 'Trusted by finance', 'does for you', 'Built for the whole month', 'evenings', 'Up and running', 'chart of accounts',
  'Invite your team', 'Teams on', 'Simple pricing', 'Questions, answered', 'Close next month', 'next close', 'Talk to us', 'Careers', 'Security',
  'Sample page', 'Log in', 'About',
];
/** The sample terms that a brief does not use itself ("AED" is in the retail brief's own words, for one). */
export const foreignTo = (b: Brief) => { const own = [b.name, b.tag, b.sub, ...b.features].join(' ').toLowerCase(); return SAMPLE_TEXT.filter(t => !own.includes(t.toLowerCase())); };
/** The buttons a page may show for a goal (no button text in the brief). */
export const GOAL_BUTTONS = { sell: ['Start free', 'Sign up'], lead: ['Contact us', 'Book a call'] } as const;
