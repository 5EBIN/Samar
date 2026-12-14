// OCR + RAG evaluation set (Sebin, 2026-12-14, group 9 part 3). Deterministic: the same 50 source pages, their ground
// truth and the 40 retrieval questions every run. All text is written for this set (no third-party text), so the set
// carries no licence beyond the repo's own. Each source page is rendered twice by render.mjs: a clean "scan" and a
// simulated phone photo (blur, tilt, shear, uneven light, noise, JPEG). They are synthetic, not real scans or photos;
// see docs/DECISIONS.md for why and what real pages would add.
//
// Page types: clean (one column), multi (two columns), table, small (small print). Photos are their own type.
// Languages: 30 English, 10 Arabic, 10 Hindi source pages.

/** Small seeded PRNG (mulberry32), so the set is the same on every machine. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));

const EN_PLACES = ['Harbor Dental Clinic', 'Maple Street Bakery', 'Northside Library', 'Cedar Grove Pharmacy', 'Blue Door Cafe', 'Riverside Gym', 'Oakwood Primary School', 'Sunrise Laundry', 'Lakeview Vet Clinic', 'Granite Hardware', 'Palm Court Hotel', 'Willow Bookshop', 'Summit Physiotherapy', 'Copper Kettle Tea Room', 'Elm Park Community Centre'];
const EN_PEOPLE = ['Dr. Amira Haddad', 'Mr. Jonas Weller', 'Ms. Priya Nair', 'Mrs. Helen Ortiz', 'Mr. Samuel Okafor', 'Ms. Lena Fischer', 'Dr. Omar Siddiqui', 'Ms. Grace Tanaka'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const time = (h, m) => `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;

/** English sentence makers. Each returns [sentence, fact] where fact (if any) is the answer a question can ask for. */
const EN = [
  (r, p) => { const d = pick(r, DAYS), h = int(r, 7, 10), m = pick(r, [0, 15, 30, 45]); return [`On ${d} the ${p} opens at ${time(h, m)} and closes at ${time(int(r, 16, 20), pick(r, [0, 30]))}.`, { q: `What time does the ${p} open on ${d}?`, a: time(h, m) }]; },
  (r, p) => { const n = pick(r, [7, 10, 14, 21, 28, 30]); return [`Customers of the ${p} can return unused items within ${n} days if they bring the original receipt.`, { q: `How many days do customers of the ${p} have to return unused items?`, a: `${n} days` }]; },
  (r, p) => { const f = int(r, 12, 95); return [`A first consultation at the ${p} costs ${f} dollars and includes a written summary.`, { q: `How much does a first consultation at the ${p} cost?`, a: `${f} dollars` }]; },
  (r, p) => { const who = pick(r, EN_PEOPLE); return [`Questions about bookings at the ${p} go to ${who}, who answers messages within two working days.`, { q: `Who answers questions about bookings at the ${p}?`, a: who }]; },
  (r, p) => { const n = int(r, 3, 12); return [`Members of the ${p} may borrow up to ${n} items at a time and renew them twice online.`, { q: `How many items can members of the ${p} borrow at a time?`, a: `${n} items` }]; },
  (r, p) => { const mo = pick(r, MONTHS), d = int(r, 2, 27); return [`The ${p} will be closed for repairs from ${d} ${mo} for one week, and orders placed then will ship afterwards.`, { q: `From what date is the ${p} closed for repairs?`, a: `${d} ${mo}` }]; },
  (r, p) => { const n = int(r, 15, 60); return [`Parking behind the ${p} is free for the first ${n} minutes; after that the machine at the gate charges by the hour.`, { q: `How long is parking free behind the ${p}?`, a: `${n} minutes` }]; },
  (r, p) => { const ph = `04 ${int(r, 200, 899)} ${int(r, 1000, 9999)}`; return [`To change an appointment at the ${p}, call ${ph} at least one day ahead.`, { q: `What number do you call to change an appointment at the ${p}?`, a: ph }]; },
  () => ['Please keep your ticket until you leave the building, as it is checked again at the exit.', null],
  () => ['Children under twelve must be accompanied by an adult in the treatment rooms and the reading hall.', null],
  () => ['Lost property is kept at the front desk for thirty days and then donated to charity.', null],
  () => ['We accept cards and bank transfers; cheques are no longer accepted after the end of last year.', null],
  () => ['Large bags and umbrellas can be left in the lockers next to the stairs on the ground floor.', null],
  () => ['The lift is out of service on weekday mornings while the cleaners work on the upper floors.', null],
  () => ['Gift vouchers are valid for twelve months and can be used for any service except special events.', null],
  () => ['If the fire alarm sounds, leave by the nearest exit and wait in the car park opposite the main door.', null],
];

const AR_PLACES = ['عيادة النور', 'مخبز الواحة', 'مكتبة المدينة', 'صيدلية السلام', 'مقهى الياسمين', 'نادي الشاطئ', 'مغسلة الأمل', 'فندق النخيل'];
const AR = [
  (r, p) => { const h = int(r, 7, 10); return [`تفتح ${p} أبوابها الساعة ${h} صباحاً من يوم السبت إلى يوم الخميس.`, { q: `متى تفتح ${p} أبوابها؟`, a: `الساعة ${h} صباحاً` }]; },
  (r, p) => { const n = pick(r, [7, 10, 14, 30]); return [`يمكن لعملاء ${p} إرجاع المنتجات خلال ${n} يوماً مع الإيصال الأصلي.`, { q: `خلال كم يوماً يمكن لعملاء ${p} إرجاع المنتجات؟`, a: `${n} يوماً` }]; },
  (r, p) => { const f = int(r, 50, 400); return [`رسوم الاستشارة الأولى في ${p} ${f} درهماً وتشمل فحصاً كاملاً.`, { q: `كم رسوم الاستشارة الأولى في ${p}؟`, a: `${f} درهماً` }]; },
  (r, p) => { const ph = `04 ${int(r, 200, 899)} ${int(r, 1000, 9999)}`; return [`للحجز في ${p} اتصلوا بالرقم ${ph} أو زوروا الاستقبال.`, { q: `ما رقم الحجز في ${p}؟`, a: ph }]; },
  () => ['يرجى الحضور قبل الموعد بعشر دقائق لإكمال النموذج.', null],
  () => ['موقف السيارات متاح مجاناً خلف المبنى طوال اليوم.', null],
  () => ['تغلق الأبواب يوم الجمعة وفي العطل الرسمية.', null],
  () => ['يقدم المقهى القهوة العربية والشاي بالنعناع طوال اليوم.', null],
  () => ['نقبل الدفع بالبطاقات والتحويل البنكي فقط.', null],
  () => ['تحفظ المفقودات في مكتب الاستقبال لمدة ثلاثين يوماً.', null],
];

const HI_PLACES = ['आरोग्य क्लिनिक', 'गंगा बेकरी', 'नगर पुस्तकालय', 'शांति फार्मेसी', 'चाय घर', 'सरस्वती विद्यालय', 'कमल होटल', 'प्रगति जिम'];
const HI = [
  (r, p) => { const h = int(r, 7, 10); return [`${p} सुबह ${h} बजे खुलता है और शाम ${int(r, 5, 9)} बजे बंद होता है।`, { q: `${p} सुबह कितने बजे खुलता है?`, a: `${h} बजे` }]; },
  (r, p) => { const n = pick(r, [7, 10, 15, 30]); return [`${p} के ग्राहक रसीद के साथ ${n} दिनों के भीतर सामान वापस कर सकते हैं।`, { q: `${p} के ग्राहक कितने दिनों में सामान वापस कर सकते हैं?`, a: `${n} दिनों` }]; },
  (r, p) => { const f = int(r, 100, 900); return [`${p} में पहली जाँच का शुल्क ${f} रुपये है।`, { q: `${p} में पहली जाँच का शुल्क कितना है?`, a: `${f} रुपये` }]; },
  (r, p) => { const n = int(r, 2, 8); return [`${p} से एक बार में ${n} किताबें ली जा सकती हैं।`, { q: `${p} से एक बार में कितनी किताबें ली जा सकती हैं?`, a: `${n} किताबें` }]; },
  () => ['कृपया अपॉइंटमेंट से दस मिनट पहले पहुँचें।', null],
  () => ['इमारत के पीछे मुफ़्त पार्किंग उपलब्ध है।', null],
  () => ['रविवार और सरकारी छुट्टियों पर दफ़्तर बंद रहता है।', null],
  () => ['हम कार्ड और बैंक ट्रांसफ़र से भुगतान स्वीकार करते हैं।', null],
  () => ['खोई हुई चीज़ें तीस दिनों तक स्वागत कक्ष में रखी जाती हैं।', null],
];

const TITLES = { eng: p => `${p}: notice to visitors`, ara: p => `${p}: إعلان للزوار`, hin: p => `${p}: आगंतुकों के लिए सूचना` };
const TABLE_HEAD = { eng: ['Service', 'Day', 'Time', 'Price'], ara: ['الخدمة', 'اليوم', 'الوقت', 'السعر'], hin: ['सेवा', 'दिन', 'समय', 'शुल्क'] };
const SERVICES = {
  eng: ['Check-up', 'Cleaning', 'Fitting', 'Delivery', 'Repair', 'Class', 'Consultation', 'Pick-up'],
  ara: ['فحص', 'تنظيف', 'توصيل', 'إصلاح', 'استشارة', 'درس'],
  hin: ['जाँच', 'सफ़ाई', 'डिलीवरी', 'मरम्मत', 'परामर्श', 'कक्षा'],
};
const DAYS_L = { eng: DAYS, ara: ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'], hin: ['सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'] };
const CUR = { eng: n => `$${n}`, ara: n => `${n} درهم`, hin: n => `₹${n}` };

/**
 * One page. The ground truth is the page's text in reading order: title, then each paragraph (or each table row, cells
 * joined by a space), one block per line group. A question is asked about one sentence on the page.
 */
function makePage(id, lang, type, seed, n) {
  const r = rng(seed);
  const places = lang === 'eng' ? EN_PLACES : lang === 'ara' ? AR_PLACES : HI_PLACES;
  const makers = lang === 'eng' ? EN : lang === 'ara' ? AR : HI;
  const place = places[n % places.length];
  const title = TITLES[lang](place);
  const facts = [];
  const sentence = i => { const [s, f] = makers[i % makers.length](r, place); if (f) facts.push({ ...f, sentence: s }); return s; };
  const blocks = [];
  if (type === 'table') {
    const rows = [];
    for (let i = 0; i < int(r, 5, 8); i++) rows.push([pick(r, SERVICES[lang]), pick(r, DAYS_L[lang]), lang === 'eng' ? time(int(r, 8, 18), pick(r, [0, 30])) : `${int(r, 8, 18)}:${pick(r, ['00', '30'])}`, CUR[lang](int(r, 10, 250))]);
    blocks.push({ kind: 'p', text: sentence(0) });
    blocks.push({ kind: 'table', head: TABLE_HEAD[lang], rows });
    blocks.push({ kind: 'p', text: [sentence(1), sentence(makers.length - 1)].join(' ') });
  } else {
    const nPar = type === 'small' ? int(r, 6, 8) : type === 'multi' ? int(r, 6, 8) : int(r, 4, 6);
    const order = [...makers.keys()].sort(() => r() - 0.5);
    let k = 0;
    for (let i = 0; i < nPar; i++) {
      const n = int(r, 2, 3), parts = [];
      for (let j = 0; j < n; j++) parts.push(sentence(order[k++ % order.length]));
      blocks.push({ kind: 'p', text: parts.join(' ') });
    }
  }
  const gt = [title, ...blocks.map(b => b.kind === 'p' ? b.text : [b.head, ...b.rows].map(row => row.join(' ')).join('\n'))].join('\n\n');
  return { id, lang, type, title, blocks, gt, facts };
}

/** The 50 source pages: English 8 clean, 8 multi, 7 table, 7 small; Arabic and Hindi 3, 3, 2, 2 each. */
export function sourcePages() {
  const plan = [['eng', { clean: 8, multi: 8, table: 7, small: 7 }], ['ara', { clean: 3, multi: 3, table: 2, small: 2 }], ['hin', { clean: 3, multi: 3, table: 2, small: 2 }]];
  const out = [];
  let seed = 1000;
  for (const [lang, counts] of plan) {
    let k = 0;
    for (const [type, n] of Object.entries(counts)) for (let i = 0; i < n; i++) {
      seed += 17;
      out.push(makePage(`${lang}-${type}-${i + 1}`, lang, type, seed, k++));
    }
  }
  return out;
}

/** 40 questions: one per English page (30), five Arabic, five Hindi. The answer passage is the sentence holding it. */
export function questions(pages = sourcePages()) {
  const qs = [];
  const take = (lang, n) => {
    const ps = pages.filter(p => p.lang === lang && p.facts.length);
    // A question must have one answer in the whole set: skip a fact whose question is asked of another page too.
    const count = new Map();
    for (const p of pages) for (const f of new Map(p.facts.map(f => [f.q, f])).values()) count.set(f.q, (count.get(f.q) ?? 0) + 1);
    // First one question per page, then a second from pages with more facts, until there are n.
    let got = 0;
    for (let pass = 0; pass < 3 && got < n; pass++) for (const p of ps) {
      if (got >= n) break;
      const ok = p.facts.filter(f => count.get(f.q) === 1 && p.facts.filter(g => g.q === f.q).length === 1);
      const f = ok[pass];
      if (!f) continue;
      qs.push({ id: '', lang, page: p.id, q: f.q, a: f.a, sentence: f.sentence });
      got++;
    }
  };
  take('eng', 30); take('ara', 5); take('hin', 5);
  return qs.map((q, i) => ({ ...q, id: `q${i + 1}` }));
}
