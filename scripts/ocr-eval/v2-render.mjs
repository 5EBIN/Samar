#!/usr/bin/env node
// OCR regression set v2 (Sebin, 2026-12-16, "OCR column layout: quality regression fix", step 1). Committed before any
// fix and not changed after its first run. Everything is synthetic and written for this project: no real ID documents,
// no third-party text, no photos of people (a card's "photo" is drawn shapes, its "QR code" random squares). ID numbers
// are made up but pass the Verhoeff check, as the redactor and the clean-up test them.
//
// 31 images: single column (4), two columns (4), label:value forms (4: two ruled, two not; two in Hindi and English),
// receipts (4), low-resolution phone photos (4), and a four-face ID sheet (front and back of two cards, Hindi and English,
// QR, photo, about 1:2 like the failing picture) in 3 designs at 320, 800 and 1600 px wide (9). Added 12-16 after the
// first runs: one card face at 225 px (card-1) and a masked card at 552 px (masked-1), rendered the same way.
// Added 12-16 for router vs pure PaddleOCR (Sebin), committed before their first run: two blurry phone photos of cards
// (phone-card-1, phone-masked-1: tilted, out of focus, on a grey table, noisy, JPEG 60) and a 20-page synthetic
// scanned PDF (scan-20.pdf: 9 single-column pages, 9 two-column pages, 2 table pages; each page an A4 scan at 150 dpi,
// slightly turned, noisy, JPEG 80), scored page by page (pdf-p01 … pdf-p20).
// Ground truth per image: blocks in reading order, each { text, kind: text|qr|photo, script: eng|hin|mixed }.
//   PLAYWRIGHT_BROWSERS_PATH=/tmp/pwb node scripts/ocr-eval/v2-render.mjs [outDir]   (default /tmp/ocr-v2)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { rng } from './pages.mjs';

const OUT = path.resolve(process.argv[2] || '/tmp/ocr-v2');
fs.mkdirSync(OUT, { recursive: true });
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r = rng(2026_12_16_2);
const pick = a => a[Math.floor(r() * a.length)];
const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const shuffle = a => [...a].sort(() => r() - 0.5);
const DEV = /[ऀ-ॿ]/, LAT = /[A-Za-z]/;
const script = t => (DEV.test(t) && LAT.test(t) ? 'mixed' : DEV.test(t) ? 'hin' : 'eng');
const T = text => ({ text, kind: 'text', script: script(text) });

// Verhoeff (1969), our own code from the published tables.
const VD = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]];
const VP = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]];
const VINV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];
const checkDigit = s => { let c = 0; [...s].reverse().forEach((d, i) => { c = VD[c][VP[(i + 1) % 8][+d]]; }); return VINV[c]; };
const idNumber = (n = 12) => { let s = String(int(2, 9)); while (s.length < n - 1) s += int(0, 9); s += checkDigit(s); return s.match(/.{4}/g).join(' '); };

const EN = [
  'The office is open from Monday to Friday and closes early on the last working day of each month.',
  'Please bring the printed letter and one proof of address when you come for your appointment.',
  'Parking behind the building is free for the first thirty minutes; after that the machine charges by the hour.',
  'Members may borrow up to six books at a time and renew them twice from the website.',
  'Lost property is kept at the front desk for thirty days and then given to charity.',
  'Children under twelve must be with an adult in the reading hall and the computer room.',
  'Large bags can be left in the lockers next to the stairs on the ground floor.',
  'The lift is out of service on weekday mornings while the upper floors are cleaned.',
  'Gift vouchers are valid for twelve months and can be used for any service except special events.',
  'Orders placed after four in the afternoon are packed the next morning and sent the same day.',
  'Cards and bank transfers are accepted; cheques are no longer taken after the end of last year.',
  'If the weather is bad, the outdoor class moves to the small hall on the first floor.',
  'The garden behind the hall is open to visitors in the morning, but closed during private events.',
  'New patients fill in a short health form before their first visit, which takes about ten minutes.',
  'Tickets for the evening show are sold at the door from half past six, cash and cards both accepted.',
  'The reading room is quiet, so phones should be kept silent and calls taken outside in the corridor.',
  'Repairs are done in the order they arrive; urgent jobs can be booked for a small extra charge.',
  'A free shuttle bus runs from the station every twenty minutes until nine in the evening.',
  'Staff will help you carry heavy items to your car if you ask at the counter before paying.',
  'The kitchen closes thirty minutes before the cafe, so late orders are drinks and cakes only.',
  'Bring comfortable shoes and a bottle of water; the walk takes about two hours with short stops.',
  'Changes to a booking can be made online up to one day before, without any extra fee.',
  'Our team answers emails within two working days and phone calls during opening hours.',
  'Printed copies of this notice are available at the entrance and in the waiting area.',
];
const HI = [
  'कार्यालय सोमवार से शुक्रवार तक खुला रहता है और महीने के अंतिम दिन जल्दी बंद होता है।',
  'कृपया अपने साथ पता प्रमाण की एक प्रति और छपा हुआ पत्र लेकर आएं।',
  'इमारत के पीछे पहले तीस मिनट तक पार्किंग मुफ़्त है।',
  'सदस्य एक समय में छह किताबें ले सकते हैं और उन्हें दो बार नवीनीकृत कर सकते हैं।',
  'यह कार्ड केवल परीक्षण के लिए बनाया गया एक नमूना है।',
  'अपना नंबर किसी के साथ साझा न करें और कार्ड को सुरक्षित रखें।',
];
const NAMES = [['Asha Verma', 'आशा वर्मा'], ['Rohan Mehta', 'रोहन मेहता'], ['Kavya Iyer', 'काव्या अय्यर'], ['Imran Sheikh', 'इमरान शेख'], ['Neha Kapoor', 'नेहा कपूर'], ['Arjun Rao', 'अर्जुन राव']];
const STREETS = ['14 Lotus Lane', '7 Banyan Road', '22 Lake View Street', '3 Temple Square', '51 Garden Colony', '9 River Bank Road'];
const CITIES = ['Pune 411001', 'Jaipur 302001', 'Kochi 682001', 'Lucknow 226001', 'Indore 452001', 'Mysuru 570001'];

const qr = (px = 84) => {
  const n = 21, s = px / n; let cells = '';
  const finder = (x, y) => `<rect x="${x * s}" y="${y * s}" width="${7 * s}" height="${7 * s}"/><rect x="${(x + 1) * s}" y="${(y + 1) * s}" width="${5 * s}" height="${5 * s}" fill="#fff"/><rect x="${(x + 2) * s}" y="${(y + 2) * s}" width="${3 * s}" height="${3 * s}"/>`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const inF = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12); if (!inF && r() < 0.5) cells += `<rect x="${x * s}" y="${y * s}" width="${s}" height="${s}"/>`; }
  return `<svg class="qr" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}">${cells}${finder(0, 0)}${finder(14, 0)}${finder(0, 14)}</svg>`;
};
const art = (w = 72, h = 88) => {
  let s = `<rect width="${w}" height="${h}" fill="#bbb"/>`;
  for (let i = 0; i < 10; i++) s += `<circle cx="${int(0, w)}" cy="${int(0, h)}" r="${int(6, 20)}" fill="rgb(${int(40, 200)},${int(40, 200)},${int(40, 200)})"/>`;
  return `<svg class="ph" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
};
const PHOTO = { text: '', kind: 'photo', script: 'eng' }, QR = { text: '', kind: 'qr', script: 'eng' };

function single() {
  const title = pick(['Visitor information', 'Notice to members', 'Before your visit', 'House rules']);
  const ps = shuffle(EN).slice(0, 5);
  return { html: `<h1>${title}</h1>${ps.map(p => `<p>${esc(p)}</p>`).join('')}`, blocks: [T(title), ...ps.map(T)], kind: 'single' };
}
function twocol() {
  const ps = shuffle(EN).slice(0, 8), a = ps.slice(0, 4), b = ps.slice(4);
  const title = pick(['Members newsletter', 'Weekly update', 'Community notes']), head = pick(['Changes from next month', 'What members asked us', 'Opening hours and booking']);
  const col = x => `<div class="cols">${x.map(p => `<p>${esc(p)}</p>`).join('')}</div>`;
  return { html: `<h1>${title}</h1>${col(a)}<h2>${head}</h2>${col(b)}`, blocks: [T(title), ...a.map(T), T(head), ...b.map(T)], kind: 'twocol' };
}
function form(n, ruled, hindi) {
  const [name, hname] = NAMES[n % NAMES.length];
  const f = [
    [hindi ? 'नाम / Name' : 'Full name', hindi ? `${hname} / ${name}` : name],
    [hindi ? 'जन्म तिथि / DOB' : 'Date of birth', `${String(int(1, 28)).padStart(2, '0')}/${String(int(1, 12)).padStart(2, '0')}/${int(1960, 2004)}`],
    [hindi ? 'मोबाइल / Mobile' : 'Phone', `9${int(100000000, 999999999)}`],
    [hindi ? 'पता / Address' : 'Street', STREETS[(n + 2) % STREETS.length]],
    [hindi ? 'शहर / City' : 'City', CITIES[(n + 1) % CITIES.length]],
    [hindi ? 'सदस्य संख्या / Member no' : 'Member no', String(int(10000, 99999))],
    [hindi ? 'योजना / Plan' : 'Plan', pick(['Monthly', 'Yearly'])],
    [hindi ? 'शुल्क / Fee' : 'Fee', `Rs ${int(2, 9)}00`],
  ];
  const title = hindi ? 'सदस्यता फ़ॉर्म / Membership form' : pick(['Library membership form', 'Gym joining form', 'Club registration form']);
  const body = ruled
    ? `<table class="form">${f.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`
    : `<div class="kv">${f.map(([k, v]) => `<div><span class="k">${esc(k)}:</span><span>${esc(v)}</span></div>`).join('')}</div>`;
  const note = pick(EN);
  return { html: `<h1>${title}</h1>${body}<p>${esc(note)}</p>`, blocks: [T(title), ...f.map(([k, v]) => T(ruled ? `${k} ${v}` : `${k}: ${v}`)), T(note)], kind: 'form' };
}
function receipt() {
  const shop = pick(['Blue Door Cafe', 'Maple Street Bakery', 'Granite Hardware', 'Sunrise Laundry']), street = pick(STREETS), city = pick(CITIES);
  const items = shuffle([['Masala tea', 30], ['Butter croissant', 85], ['Paint brush set', 240], ['Wash and fold 3 kg', 180], ['Veg sandwich', 120], ['Cold coffee', 110], ['Wall hooks pack', 95], ['Ironing 5 shirts', 75]]).slice(0, 5)
    .map(([n, p]) => { const q = int(1, 3); return [`${n} x${q}`, (p * q).toFixed(2)]; });
  const total = items.reduce((s, [, p]) => s + Number(p), 0).toFixed(2);
  const date = `${String(int(1, 28)).padStart(2, '0')}/${String(int(1, 12)).padStart(2, '0')}/2026 ${int(9, 20)}:${String(int(0, 59)).padStart(2, '0')}`;
  const bill = `Bill no ${int(1000, 9999)}`;
  const html = `<div class="rc"><h1>${shop}</h1><p class="c">${street}, ${city}</p><p class="c">${date} · ${bill}</p><div class="hr"></div>${items.map(([n, p]) => `<div class="li"><span>${esc(n)}</span><span>${p}</span></div>`).join('')}<div class="hr"></div><div class="li b"><span>Total</span><span>${total}</span></div><p class="c">Thank you, please visit again</p></div>`;
  return { html, blocks: [T(shop), T(`${street}, ${city}`), T(`${date} · ${bill}`), ...items.map(([n, p]) => T(`${n} ${p}`)), T(`Total ${total}`), T('Thank you, please visit again')], kind: 'receipt', width: 420 };
}

/** Four card faces stacked on a 640 x 1280 sheet (front and back of two cards), as a downloaded e-card print. */
function idsheet(n) {
  const [name, hname] = NAMES[n % NAMES.length], [name2, hname2] = NAMES[(n + 3) % NAMES.length];
  const dob = `${String(int(1, 28)).padStart(2, '0')}/${String(int(1, 12)).padStart(2, '0')}/${int(1960, 2004)}`;
  const g = pick([['Female', 'महिला'], ['Male', 'पुरुष']]), no = idNumber(), vid = idNumber(16), no2 = idNumber();
  const street = STREETS[n % STREETS.length], city = CITIES[n % CITIES.length];
  const face = (inner) => `<div class="face">${inner}</div>`;
  const faces = [
    { html: `<div class="hd">Sample Identity Authority / नमूना पहचान प्राधिकरण</div><div class="row">${art()}<div class="tx"><p>नाम / Name: ${hname} / ${name}</p><p>जन्म तिथि / DOB: ${dob}</p><p>${g[1]} / ${g[0]}</p></div></div><div class="no">${no}</div>`,
      gt: [T('Sample Identity Authority / नमूना पहचान प्राधिकरण'), PHOTO, T(`नाम / Name: ${hname} / ${name}`), T(`जन्म तिथि / DOB: ${dob}`), T(`${g[1]} / ${g[0]}`), T(no)] },
    { html: `<div class="hd">Address / पता</div><div class="row"><div class="tx"><p>${street}</p><p>Near the post office</p><p>${city}</p></div>${qr()}</div><div class="no">${no}</div>`,
      gt: [T('Address / पता'), T(street), T('Near the post office'), T(city), QR, T(no)] },
    { html: `<div class="hd big">INFORMATION</div><div class="tx"><p>This card is a sample made for testing.</p><p>Keep it safe and do not share the number.</p><p>Check the details online before you use it.</p></div><div class="no">VID: ${vid}</div>`,
      gt: [T('INFORMATION'), T('This card is a sample made for testing.'), T('Keep it safe and do not share the number.'), T('Check the details online before you use it.'), T(`VID: ${vid}`)] },
    { html: `<div class="hd">सूचना</div><div class="row"><div class="tx"><p>${HI[4]}</p><p>${HI[5]}</p><p>नाम / Name: ${hname2} / ${name2}</p></div>${qr(72)}</div><div class="no">${no2}</div>`,
      gt: [T('सूचना'), T(HI[4]), T(HI[5]), T(`नाम / Name: ${hname2} / ${name2}`), QR, T(no2)] },
  ];
  return { html: `<div class="sheet">${faces.map(f => face(f.html)).join('')}</div>`, blocks: faces.flatMap(f => f.gt), kind: 'idsheet', width: 640 };
}

/** One card face with a photo (about 11% of the card, as on a real ID card), a QR code, an emblem and a coloured band (Sebin
 *  12-16, item e), at 225 px wide: the
 *  emblem and the band must get no label, the photo [photo] and the code [QR]. */
function card() {
  const [name, hname] = NAMES[1], dob = `${String(int(1, 28)).padStart(2, '0')}/${String(int(1, 12)).padStart(2, '0')}/${int(1960, 2004)}`, no = idNumber();
  const emblem = `<svg class="em" width="28" height="28" viewBox="0 0 34 34"><circle cx="17" cy="17" r="15" fill="none" stroke="#335" stroke-width="2"/><path d="M17 4 L20 14 L30 14 L22 20 L25 30 L17 24 L9 30 L12 20 L4 14 L14 14 Z" fill="none" stroke="#335" stroke-width="1.5"/></svg>`;
  return {
    html: `<div class="cardx"><div class="band"></div><div class="top">${emblem}<div class="hd">Sample Identity Authority</div></div><div class="row">${art(86, 104)}<div class="tx"><p>Name: ${name}</p><p>DOB: ${dob}</p><p>Female</p></div>${qr(70)}</div><div class="no">${no}</div></div>`,
    blocks: [T('Sample Identity Authority'), PHOTO, T(`Name: ${name}`), T(`DOB: ${dob}`), T('Female'), QR, T(no)], kind: 'card', width: 360,
  };
}

/** A masked e-card print (Sebin 12-16, second round, from his tests): text on an orange and a green band, a photo, a
 *  normal-size QR code beside left-aligned name, DOB and gender lines, an emblem, the masked number, and a line printed
 *  close to the card's edge ("MASKED SAMPLE"). 552 px wide. All text is made up. */
function masked() {
  const [name, hname] = NAMES[2], dob = `${String(int(1, 28)).padStart(2, '0')}/${String(int(1, 12)).padStart(2, '0')}/${int(1960, 2004)}`;
  const last = String(int(1000, 9999)), code = qr(104), photo = art(78, 96);
  const emblem = `<svg class="em" width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="15" fill="none" stroke="#7a4a12" stroke-width="2"/><path d="M17 4 L20 14 L30 14 L22 20 L25 30 L17 24 L9 30 L12 20 L4 14 L14 14 Z" fill="none" stroke="#7a4a12" stroke-width="1.5"/><circle cx="17" cy="17" r="4" fill="#7a4a12"/></svg>`;
  return {
    html: `<div class="mk"><div class="top">${emblem}<div class="bands"><div class="b1">भारत सरकार</div><div class="b2">GOVERNMENT OF INDIA</div></div></div><div class="row">${photo}<div class="tx"><p>${hname}</p><p>${name}</p><p>जन्म तिथि/DOB: ${dob}</p><p>महिला/ FEMALE</p></div>${code}</div><div class="no">XXXX XXXX ${last}</div><div class="ms">MASKED SAMPLE</div></div>`,
    blocks: [T('भारत सरकार'), T('GOVERNMENT OF INDIA'), PHOTO, T(hname), T(name), T(`जन्म तिथि/DOB: ${dob}`), T('महिला/ FEMALE'), QR, T(`XXXX XXXX ${last}`), T('MASKED SAMPLE')], kind: 'masked', width: 400,
  };
}

/** A table page for the scanned PDF: a heading, a ruled table of three columns, a note. */
function tablePage() {
  const title = pick(['Class timetable', 'Price list', 'Room bookings']);
  const rows = shuffle([['Monday', 'Yoga', '07:00'], ['Tuesday', 'Pilates', '18:30'], ['Wednesday', 'Spin class', '06:45'], ['Thursday', 'Swimming', '19:00'], ['Friday', 'Boxing', '17:15'], ['Saturday', 'Dance', '10:00'], ['Sunday', 'Stretching', '09:30'], ['Monday', 'Circuit', '12:15']]).slice(0, 7);
  const note = pick(EN);
  return { html: `<h1>${title}</h1><table class="form tb">${rows.map(c => `<tr>${c.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</table><p>${esc(note)}</p>`, blocks: [T(title), ...rows.map(c => T(c.join(' '))), T(note)], kind: 'pdf' };
}

const CSS = `body{margin:0;background:#fff}
#page{box-sizing:border-box;padding:48px 56px;font-family:"DejaVu Sans","FreeSans",sans-serif;font-size:15px;line-height:1.45;color:#111;background:#fff}
h1{font-size:22px;margin:0 0 16px} h2{font-size:18px;margin:16px 0 10px} p{margin:0 0 10px}
.cols{columns:2;column-gap:40px}
table.form{border-collapse:collapse;width:100%;margin-bottom:16px} table.form td{border:1.5px solid #222;padding:8px 10px} td.k{font-weight:bold;width:34%}
.kv div{display:flex;gap:24px;margin:0 0 10px} .kv .k{width:210px;font-weight:bold}
.rc{font-family:"DejaVu Sans Mono",monospace;font-size:14px} .rc h1{text-align:center;font-size:20px} .c{text-align:center}
.hr{border-top:1.5px dashed #222;margin:10px 0} .li{display:flex;justify-content:space-between;margin:0 0 6px} .b{font-weight:bold}
#page.sheet{padding:0}
.sheet{width:640px} .face{box-sizing:border-box;height:320px;margin:0;border:2px solid #333;border-radius:10px;padding:16px 20px;font-size:14px;line-height:1.4;position:relative}
.face .hd{font-weight:bold;font-size:15px;margin-bottom:10px} .face .hd.big{font-size:20px;letter-spacing:1px}
.face .row{display:flex;gap:18px;align-items:flex-start;justify-content:space-between} .face .row .tx{flex:1}
.face .tx p{margin:0 0 6px} .face .no{position:absolute;bottom:14px;left:0;right:0;text-align:center;font-size:20px;font-weight:bold;letter-spacing:2px}
#page.card{padding:0} .cardx{box-sizing:border-box;width:360px;height:226px;border:2px solid #333;border-radius:10px;padding:0 14px 12px;font-size:13px;line-height:1.35;position:relative;overflow:hidden}
.cardx .band{height:10px;margin:0 -14px 8px;background:linear-gradient(90deg,#e8892b,#ffffff 50%,#2e8b57)} .cardx .top{display:flex;gap:10px;align-items:center;margin-bottom:8px}
.cardx .hd{font-weight:bold;font-size:14px} .cardx .row{display:flex;gap:12px;align-items:flex-start} .cardx .row .tx{flex:1} .cardx .tx p{margin:0 0 5px}
.cardx .no{position:absolute;bottom:10px;left:0;right:0;text-align:center;font-size:17px;font-weight:bold;letter-spacing:2px}
#page.masked{padding:0} .mk{box-sizing:border-box;width:400px;height:252px;padding:8px 12px;font-size:13px;line-height:1.35;position:relative;background:#fff}
.mk .top{display:flex;gap:8px;align-items:center;margin-bottom:10px} .mk .bands{flex:1}
.mk .b1{background:#f4a340;color:#fff;font-weight:bold;font-size:14px;padding:2px 8px} .mk .b2{background:#3f9c49;color:#fff;font-weight:bold;font-size:13px;letter-spacing:1px;padding:2px 8px}
.mk .row{display:flex;gap:6px;align-items:flex-start} .mk .row .tx{flex:1} .mk .tx p{margin:0 0 5px}
.mk .no{position:absolute;bottom:22px;left:0;right:0;text-align:center;font-size:18px;font-weight:bold;letter-spacing:2px}
.mk .ms{position:absolute;bottom:-1px;right:0;line-height:1;font-size:11px;font-weight:bold;letter-spacing:1px;color:#333}
table.tb td{width:33%}`;

async function degrade({ png, seed, photo, scale, phone, scan }) {
  let a = seed >>> 0;
  const rr = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const img = await createImageBitmap(await (await fetch(png)).blob());
  if (phone) {
    // A blurry phone photo of a card on a grey table: tilted 3 to 5 degrees, out of focus, darker at one corner, noisy.
    const w = Math.round(img.width * scale), h = Math.round(img.height * scale), W = Math.round(w * 1.35), H = Math.round(h * 1.5);
    const s = document.createElement('canvas'); s.width = W; s.height = H;
    const x = s.getContext('2d');
    x.fillStyle = '#8a8a86'; x.fillRect(0, 0, W, H);
    x.translate(W / 2, H / 2); x.rotate((rr() < 0.5 ? -1 : 1) * (3 + 2 * rr()) * Math.PI / 180); x.filter = 'blur(1.3px)';
    x.drawImage(img, -w / 2, -h / 2, w, h); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
    const gr = x.createLinearGradient(0, 0, W, H); gr.addColorStop(0, 'rgba(255,250,235,0.10)'); gr.addColorStop(1, 'rgba(40,30,0,0.35)');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    const d = x.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) { const n = (rr() - 0.5) * 30; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0);
    return s.toDataURL('image/jpeg', 0.6);
  }
  const W = Math.round(img.width * scale), H = Math.round(img.height * scale);
  const s = document.createElement('canvas'); s.width = W; s.height = H;
  const x = s.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  if (photo) { x.translate(W / 2, H / 2); x.rotate((rr() - 0.5) * 3 * Math.PI / 180); x.translate(-W / 2, -H / 2); x.filter = 'blur(0.7px)'; }
  // A flatbed scan: turned under a degree, a little soft, light speckle.
  if (scan) { x.translate(W / 2, H / 2); x.rotate((rr() - 0.5) * 1.6 * Math.PI / 180); x.translate(-W / 2, -H / 2); x.filter = 'blur(0.4px)'; }
  x.drawImage(img, 0, 0, W, H); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
  if (photo) {
    const gr = x.createLinearGradient(0, 0, W, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(60,40,0,0.28)');
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    const d = x.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) { const n = (rr() - 0.5) * 22; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0);
  }
  if (scan) { const d = x.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) { const n = (rr() - 0.5) * 14; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0); }
  return s.toDataURL('image/jpeg', photo ? 0.7 : scan ? 0.8 : 0.9);
}

const pages = [];
for (let i = 0; i < 4; i++) pages.push({ id: `single-${i + 1}`, ...single() });
for (let i = 0; i < 4; i++) pages.push({ id: `twocol-${i + 1}`, ...twocol() });
for (let i = 0; i < 4; i++) pages.push({ id: `form-${i + 1}`, ...form(i, i % 2 === 0, i >= 2) });
for (let i = 0; i < 4; i++) pages.push({ id: `receipt-${i + 1}`, ...receipt() });
for (let i = 0; i < 4; i++) pages.push({ id: `photo-${i + 1}`, ...(i < 2 ? single() : i === 2 ? twocol() : receipt()), photo: true, kind: 'photo' });
for (let i = 0; i < 3; i++) pages.push({ id: `idsheet-${i + 1}`, ...idsheet(i) });
// Added 12-16 (Sebin item e) after the pages above, so their random draws and images stay as they were.
pages.push({ id: 'card-1', ...card() });
// Added 12-16, second round (Sebin's masked card), after card-1 for the same reason.
pages.push({ id: 'masked-1', ...masked() });
// Added 12-16, router vs pure PaddleOCR (Sebin), after masked-1 for the same reason.
pages.push({ id: 'phone-card-1', ...card(), phone: 520 });
pages.push({ id: 'phone-masked-1', ...masked(), phone: 640 });
const PDF = 'scan-20.pdf', pdfPages = [];
for (let i = 0; i < 20; i++) pdfPages.push({ id: `pdf-p${String(i + 1).padStart(2, '0')}`, ...(i === 6 || i === 15 ? tablePage() : i % 2 === 0 ? single() : twocol()), kind: 'pdf', scan: true });
pages.push(...pdfPages);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const manifest = [];
for (const [i, p] of pages.entries()) {
  const width = p.width ?? 794, sheet = p.kind === 'idsheet', cardx = p.kind === 'card', mk = p.kind === 'masked';
  const pdfPage = p.kind === 'pdf';
  const ctx = await browser.newContext({ viewport: { width: width + 40, height: 1400 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="page" class="${sheet ? 'sheet' : cardx ? 'card' : mk ? 'masked' : ''}" style="width:${width}px${pdfPage ? ';min-height:1123px' : ''}">${p.html}</div></body></html>`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const png = `data:image/png;base64,${(await page.locator('#page').screenshot({ type: 'png' })).toString('base64')}`;
  const langs = p.blocks.some(b => b.script !== 'eng') ? ['eng', 'hin'] : ['eng'];
  const sizes = p.phone ? [{ suffix: '', scale: p.phone / (width * 2), w: p.phone }] : pdfPage ? [{ suffix: '', scale: 1240 / (width * 2), w: 1240 }]
    : sheet ? [320, 800, 1600].map(w => ({ suffix: `-${w}`, scale: w / (width * 2), w })) : cardx ? [{ suffix: '-225', scale: 225 / (width * 2), w: 225 }] : mk ? [{ suffix: '-552', scale: 552 / (width * 2), w: 552 }] : [{ suffix: '', scale: p.photo ? 0.5 : 1 }];
  for (const sz of sizes) {
    const url = await page.evaluate(degrade, { png, seed: 7000 + i * 31, photo: !!p.photo, scale: sz.scale, phone: !!p.phone, scan: !!p.scan });
    const id = `${p.id}${sz.suffix}`, file = `${id}.jpg`;
    // Images already made are kept as they are (the set is fixed once run); FORCE=1 makes them again.
    if (process.env.FORCE || !fs.existsSync(path.join(OUT, file))) fs.writeFileSync(path.join(OUT, file), Buffer.from(url.split(',')[1], 'base64'));
    manifest.push({ id, page: p.id, type: p.phone ? 'card' : p.kind, width: sz.w, langs, image: file, blocks: `${p.id}.blocks.json`,
      ...(pdfPage ? { pdf: PDF, pdfPage: pdfPages.indexOf(p) + 1 } : {}), ...(p.phone ? { phone: true } : {}) });
  }
  fs.writeFileSync(path.join(OUT, `${p.id}.blocks.json`), JSON.stringify(p.blocks, null, 1));
  await ctx.close();
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ set: 'ocr-v2', pages: manifest }, null, 1));
// The scanned PDF: each page's scan on an A4 page (595 x 842 pt), as a scanner's PDF holds it.
if (process.env.FORCE || !fs.existsSync(path.join(OUT, PDF))) {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (const p of pdfPages) {
    const jpg = await doc.embedJpg(fs.readFileSync(path.join(OUT, `${p.id}.jpg`)));
    const pg = doc.addPage([595.28, 841.89]), k = Math.min(595.28 / jpg.width, 841.89 / jpg.height);
    pg.drawImage(jpg, { x: 0, y: 841.89 - jpg.height * k, width: jpg.width * k, height: jpg.height * k });
  }
  fs.writeFileSync(path.join(OUT, PDF), await doc.save({ useObjectStreams: false }));
}
await browser.close();
console.log(`ocr-v2: ${pages.length} pages, ${manifest.length} images in ${OUT}`);
