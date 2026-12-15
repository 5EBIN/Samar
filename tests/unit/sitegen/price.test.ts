import { describe, expect, it } from 'vitest';
import { parsePrice, priceLabel } from '@/engines/sitegen/price';

const L = (s: string) => priceLabel(parsePrice(s));
describe('parsePrice (part 6D)', () => {
  it.each([
    ['AED 18', 'AED 18'], ['18 AED', 'AED 18'], ['aed18', 'AED 18'], ['Dhs 250', 'AED 250'], ['250 dhs', 'AED 250'], ['$12.50', '$12.50'],
    ['12.50 $', '$12.50'], ['€9', '€9'], ['£1,250', '£1,250'], ['₹ 499', '₹499'], ['Rs. 499', 'INR 499'], ['18', '18'],
  ])('amount %s → %s', (i, o) => expect(L(i)).toEqual({ now: o, was: null }));
  it.each([['from AED 120', 'From AED 120'], ['From $40', 'From $40'], ['starting at 99 USD', 'From USD 99'], ['AED 120+', 'From AED 120']])(
    '"from" %s → %s', (i, o) => expect(L(i)).toEqual({ now: o, was: null }));
  it.each([
    ['AED 15 (was AED 20)', 'AED 15', 'AED 20'], ['AED 15, was 20', 'AED 15', 'AED 20'], ['now $15 was $20', '$15', '$20'],
    ['was 20 now 15 AED', 'AED 15', 'AED 20'], ['AED 20 → AED 15', 'AED 15', 'AED 20'], ['20 -> 15', '15', '20'],
  ])('sale %s', (i, now, was) => expect(L(i)).toEqual({ now, was }));
  it.each(['Free', 'AED 18 per hour', 'Ask us', '18/hr', 'AED 15 (was $20)', 'AED 20 (was AED 15)', '1-2 AED', 'call', '12.345'])(
    'unsure keeps the user text: %s', s => { const p = parsePrice(s); expect(p.sure).toBe(false); expect(priceLabel(p)).toEqual({ now: s, was: null }); });
  it('empty stays empty', () => expect(L('  ')).toEqual({ now: '', was: null }));
});
