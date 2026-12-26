import { available, minStay, normalize, nightsBetween, quote, addDays, todayISO } from './rules.js';
import { countries, countryName, countryOf, todayAt } from './places.js';
export { available, todayISO, addDays, nightsBetween } from './rules.js';
const STORAGE_KEY = 'nostay-demo-requests-v1';
export function formatDate(iso, fallback = 'Quando?') {
  if (iso && iso.slice(0, 4) !== todayISO().slice(0, 4)) {
    const code = globalThis.__vemoraLocale || 'pt';
    return code.startsWith('pt')
      ? iso.split('-').reverse().join('/')
      : new Date(`${iso}T12:00:00`).toLocaleDateString(code, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  return iso
    ? new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'short',
      })
    : fallback;
}

export function readRequests() {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(rows)
      ? rows.filter(
          (row) =>
            row &&
            Number.isInteger(row.stayId) &&
            typeof row.start === 'string' &&
            typeof row.end === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

export function saveRequest({ stayId, start, end, guests, total }) {
  const rows = readRequests();
  if (!available(stayId, start, end, rows))
    throw new Error('As datas escolhidas não estão disponíveis nesta simulação.');
  const row = {
    id: crypto.randomUUID(),
    stayId: Number(stayId),
    start,
    end,
    guests: Number(guests),
    total,
    createdAt: new Date().toISOString(),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify([row, ...rows]));
  return row;
}

export function removeRequest(id) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(readRequests().filter((row) => row.id !== id)));
}

export function readFilters(path) {
  const params = new URLSearchParams(path.split('?')[1] || '');
  const start = params.get('entrada') || '';
  const end = params.get('saida') || '';
  return {
    min: params.get('min') || '',
    max: params.get('max') || '',
    rooms: params.get('quartos') || '',
    beds: params.get('camas') || '',
    baths: params.get('banheiros') || '',
    features: params.getAll('item'),
    order: params.get('ordem') || '',
    city: params.get('cidade') || '',
    country: countries.includes(params.get('pais')) ? params.get('pais') : '',
    query: params.get('q') || '',
    start: nightsBetween(start, end) ? start : '',
    end: nightsBetween(start, end) ? end : '',
    guests: Math.max(0, Math.min(16, parseInt(params.get('hospedes'), 10) || 0)),
  };
}

export function searchURL(f) {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries({
    cidade: f.city,
    pais: f.country,
    q: f.query?.trim(),
    entrada: f.start,
    saida: f.end,
    hospedes: f.guests,
    min: f.min,
    max: f.max,
    quartos: f.rooms,
    camas: f.beds,
    banheiros: f.baths,
    ordem: f.order,
  }))
    if (value) p.set(key, value);
  f.features?.forEach((x) => p.append('item', x));
  return '/buscar' + (p.size ? '?' + p : '');
}
// Real places come first. Samples only fill the site while there are fewer than three of them.
export function publicStays(list) {
  const open = list.filter((s) => !s.paused),
    real = open.filter((s) => !s.demo);
  return real.length >= 3 ? real : [...real, ...open.filter((s) => s.demo)];
}
export function filterStays(list, f, rows = [], today) {
  if (f.start && f.end > addDays(today || todayISO(), 730)) return [];
  const terms = normalize(f.query).split(/\s+/);
  const cost = (s) => quote(s, f.start, f.end, { guests: f.guests || 1 })?.total ?? s.price;
  const out = publicStays(list).filter((s) => {
    const title = normalize([s.name, s.city, s.area, countryName(countryOf(s))].join(' '));
    return (
      (!f.city || normalize(f.city) === normalize(s.city)) &&
      (!f.country || f.country === countryOf(s)) &&
      terms.every((t) => title.includes(t)) &&
      (!f.guests || s.guests >= f.guests) &&
      (!f.rooms || s.rooms >= f.rooms) &&
      (!f.beds || s.beds >= f.beds) &&
      (!f.baths || s.baths >= f.baths) &&
      (!f.min || s.price >= Number(f.min)) &&
      (!f.max || s.price <= Number(f.max)) &&
      (!f.features?.length || f.features.every((x) => s.features.includes(x))) &&
      (!f.start || (available(s.id, f.start, f.end, rows, today || todayAt(s)) && nightsBetween(f.start, f.end) >= minStay(s)))
    );
  });
  if (f.order === 'menor' || f.order === 'maior')
    out.sort((a, b) => (cost(a) - cost(b)) * (f.order === 'maior' ? -1 : 1));
  if (f.order === 'nota') out.sort((a, b) => b.rating - a.rating);
  return out;
}
