const STORAGE_KEY = 'nostay-demo-requests-v1';
const DAY = 86_400_000;

export function todayISO(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function addDays(iso, days) {
  const time = Date.parse(`${iso}T12:00:00Z`);
  return new Date(time + days * DAY).toISOString().slice(0, 10);
}

export function nightsBetween(start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) return 0;
  const nights = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / DAY);
  return Number.isFinite(nights) && nights > 0 ? nights : 0;
}

export function formatDate(iso, fallback = 'Quando?') {
  return iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : fallback;
}

export function readRequests() {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(rows) ? rows.filter(row => row && Number.isInteger(row.stayId) && typeof row.start === 'string' && typeof row.end === 'string') : [];
  } catch { return []; }
}

export function demoBlockedDates(stayId, today = todayISO()) {
  const first = 5 + (Number(stayId) % 5) * 2;
  const second = 19 + (Number(stayId) % 4) * 3;
  return new Set([first, first + 1, second, second + 1, second + 2].map(offset => addDays(today, offset)));
}

export function available(stayId, start, end, requests = [], today = todayISO()) {
  const nights = nightsBetween(start, end);
  if (!nights || nights > 30 || start < today) return false;
  const blocked = demoBlockedDates(stayId, today);
  for (let i = 0; i < nights; i++) if (blocked.has(addDays(start, i))) return false;
  return !requests.some(row => Number(row.stayId) === Number(stayId) && row.start < end && start < row.end);
}

export function saveRequest({ stayId, start, end, guests }) {
  const rows = readRequests();
  if (!available(stayId, start, end, rows)) throw new Error('As datas escolhidas não estão disponíveis nesta simulação.');
  const row = { id: crypto.randomUUID(), stayId: Number(stayId), start, end, guests: Number(guests), createdAt: new Date().toISOString() };
  localStorage.setItem(STORAGE_KEY, JSON.stringify([row, ...rows]));
  return row;
}

export function removeRequest(id) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(readRequests().filter(row => row.id !== id)));
}

export function readFilters(path) {
  const params = new URLSearchParams(path.split('?')[1] || '');
  const start = params.get('entrada') || '';
  const end = params.get('saida') || '';
  return {
    city: params.get('cidade') || '',
    query: params.get('q') || '',
    start: nightsBetween(start, end) ? start : '',
    end: nightsBetween(start, end) ? end : '',
    guests: Math.max(0, Math.min(16, Number(params.get('hospedes') || 0) || 0)),
  };
}

export function filterStays(stays, filters, requests = []) {
  const query = filters.query.trim().toLocaleLowerCase('pt-BR');
  return stays.filter(stay =>
    (!filters.city || stay.city === filters.city) &&
    (!query || `${stay.name} ${stay.area} ${stay.city}`.toLocaleLowerCase('pt-BR').includes(query)) &&
    (!filters.guests || stay.guests >= filters.guests) &&
    (!filters.start || available(stay.id, filters.start, filters.end, requests))
  );
}
