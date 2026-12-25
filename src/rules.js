export const amenities = [
  'Wi-Fi',
  'Cozinha equipada',
  'Ar-condicionado',
  'TV',
  'Estacionamento',
  'Piscina',
  'Aceita pets',
  'Máquina de lavar',
  'Mesa de trabalho',
  'Acessibilidade',
];
export const day = 86400000;
// The business runs on Brasília time; each stay follows the clock of its own place.
export const homeZone = 'America/Sao_Paulo';
export const todayISO = (d = new Date(), timeZone = homeZone) => new Intl.DateTimeFormat('sv-SE', { timeZone }).format(d);
const clocks = new Map();
function wallClock(at, timeZone) {
  if (!clocks.has(timeZone))
    clocks.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(clocks.get(timeZone).formatToParts(at).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
// The instant when the clocks of that place show this date and time.
export function zoned(date, time, timeZone = homeZone) {
  const wall = Date.parse(date + 'T' + time + ':00Z');
  const guess = wall - (wallClock(wall, timeZone) - wall);
  return wall - (wallClock(guess, timeZone) - guess);
}
export function validDate(s) {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().startsWith(s)
  );
}
export function addDays(s, n) {
  return new Date(Date.parse(s) + day * n).toISOString().slice(0, 10);
}
export const nightsBetween = (a, b) =>
  validDate(a) && validDate(b) && b > a ? (Date.parse(b) - Date.parse(a)) / day : 0;
export function available(stayId, start, end, rows = [], today = todayISO()) {
  return (
    start >= today &&
    nightsBetween(start, end) > 0 &&
    !rows.some((r) => r.stayId === stayId && r.start < end && start < r.end)
  );
}
// Friday and Saturday nights may have a price of their own; a rate set for the day wins over both.
export const weekendNight = (iso) => [5, 6].includes(new Date(iso).getUTCDay());
export const rate = (stay, iso) => stay.rates?.[iso] ?? (stay.weekend && weekendNight(iso) ? stay.weekend : stay.price);
export const minStay = (stay) => stay.minNights || 1;
const toCents = (n) => Math.round((n || 0) * 100);
// The full price of a stay, line by line. Discounts for long stays apply to the nights; a coupon also
// covers extra guests, and never the cleaning fee. `cap` limits a coupon to a share of the whole booking.
export function quote(stay, start, end, { guests = 1, coupon = null } = {}) {
  const nights = nightsBetween(start, end);
  if (!nights || nights > 730) return null;
  let base = 0;
  for (let i = 0; i < nights; i++) base += toCents(rate(stay, addDays(start, i)));
  const offPercent = (nights >= 28 && stay.monthly) || (nights >= 7 && stay.weekly) || 0,
    off = Math.round((base * offPercent) / 100);
  const people = stay.extra?.fee ? Math.max(0, guests - stay.extra.after) : 0,
    perNight = people * toCents(stay.extra?.fee),
    extra = perNight * nights;
  const lodging = base - off + extra,
    cleaning = toCents(stay.cleaning);
  let less = 0;
  if (coupon) {
    less = coupon.kind === 'percent' ? Math.round((lodging * coupon.rate) / 100) : toCents(coupon.rate);
    if (coupon.max) less = Math.min(less, toCents(coupon.max));
    if (coupon.cap !== undefined) less = Math.min(less, Math.floor(((lodging + cleaning) * coupon.cap) / 100));
    less = Math.min(less, lodging);
  }
  const total = lodging - less + cleaning;
  return {
    nights,
    subtotal: base / 100,
    ...(off ? { offPercent, off: off / 100 } : {}),
    ...(extra ? { people, extra: extra / 100 } : {}),
    ...(coupon ? { coupon: { ...coupon, value: less / 100 } } : {}),
    cleaning: stay.cleaning || 0,
    total: total / 100,
    // What the first night costs once every discount is spread over the stay.
    first: Math.round(((lodging - less) * (toCents(rate(stay, start)) + perNight)) / (base + extra)) / 100,
  };
}
export const normalize = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();
