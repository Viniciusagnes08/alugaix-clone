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
export const todayISO = (d = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(d);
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
export const rate = (stay, iso) => stay.rates?.[iso] ?? stay.price;
export function quote(stay, start, end) {
  const nights = nightsBetween(start, end);
  if (!nights || nights > 730) return null;
  let cents = 0;
  for (let i = 0; i < nights; i++) cents += Math.round(rate(stay, addDays(start, i)) * 100);
  return {
    nights,
    subtotal: cents / 100,
    cleaning: stay.cleaning || 0,
    total: (cents + Math.round((stay.cleaning || 0) * 100)) / 100,
  };
}
export const normalize = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();
