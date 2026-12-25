// The rules of a stay, shared by the site and the server: arrival times, what the house allows
// and how much goes back to the traveler in a cancellation.
import { addDays, day, nightsBetween } from './rules.js';

export const houseDefaults = { checkin: '15:00', until: '', checkout: '10:00', children: true, smoking: false, parties: false, quiet: '', note: '' };
export const houseOf = (source) => ({ ...houseDefaults, ...source });
// Half-hour steps between two times of the same day.
export const hours = (from, to) => {
  const list = [];
  for (let m = from * 60; m <= to * 60; m += 30) list.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  return list;
};
export const houseHours = { checkin: hours(8, 23), until: hours(12, 23.5), checkout: hours(6, 18), quiet: hours(18, 23.5) };
// "15h", "3 pm" or "15 h", in the language of the reader.
export function hourText(time, lang = (globalThis.__vemoraLocale || 'pt').slice(0, 2)) {
  const [h, m] = time.split(':').map(Number),
    rest = m ? String(m).padStart(2, '0') : '';
  if (lang === 'en') return (h % 12 || 12) + (rest && ':' + rest) + (h < 12 ? ' am' : ' pm');
  return lang === 'es' ? h + (rest && ':' + rest) + ' h' : h + 'h' + rest;
}

// From how many days before check-in each rule applies, and what stays with the booking:
// a share of the nights (%) or the first night. The cleaning fee always goes back.
export const policies = {
  flexible: [{ days: 1, keep: 0 }, { days: 0, keep: 'night' }],
  moderate: [{ days: 5, keep: 0 }, { days: 0, keep: 50 }],
  strict: [{ days: 30, keep: 0 }, { days: 7, keep: 50 }, { days: 0, keep: 100 }],
};
export const freeDays = (policy) => policies[policy][0].days;
export const refundSteps = (policy, start) => policies[policy].map(({ days, keep }) => ({ until: addDays(start, -days), keep }));

const cents = (n) => Math.round((n || 0) * 100);
export function settlement({ policy, price, start, today, booked = 0, withdrawal = 0, now = Date.now() }) {
  if (booked && withdrawal && now - booked <= withdrawal * day) return { rule: 'withdrawal', keep: 0 };
  const nights = cents(price.total) - cents(price.cleaning),
    left = nightsBetween(today, start),
    { keep } = policies[policy].find((step) => left >= step.days);
  if (keep === 'night') return { rule: 'night', keep: Math.min(nights, price.first ? cents(price.first) : Math.round(nights / (price.nights || 1))) };
  return { rule: { 0: 'free', 50: 'half', 100: 'none' }[keep], keep: Math.round((nights * keep) / 100) };
}
