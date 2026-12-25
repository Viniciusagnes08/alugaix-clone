import { addDays, homeZone, nightsBetween, todayISO } from './rules.js';
export const br = (s) => s.split('-').reverse().join('/');
export function status(r, today = todayISO(new Date(), r.zone || homeZone)) {
  if (r.cancelled) return 'Cancelada';
  if (!r.user) return 'Bloqueio';
  if (r.departure) return 'Saída registrada';
  if (r.arrival) return r.end < today ? 'Saída pendente' : 'Hospedado';
  if (r.end <= today) return 'Encerrada';
  return r.start <= today ? 'Entrada pendente' : 'Confirmada';
}
export function metrics(listings, bookings, start, last) {
  const end = addDays(last, 1);
  const count = nightsBetween(start, end);
  if (!count || count > 366) throw new Error('Escolha de 1 a 366 dias.');
  const days = Array.from({ length: count }, (_, i) => ({
    date: addDays(start, i),
    occupied: 0,
    blocked: 0,
    cents: 0,
  }));
  const rows = listings.map((stay) => {
    const entries = bookings.filter((r) => r.stayId === stay.id && r.start < end && r.end > start);
    const row = {
      stay,
      entries,
      capacity: count,
      occupied: 0,
      blocked: 0,
      arrivals: 0,
      cancelled: 0,
      cents: 0,
      voidCents: 0,
    };
    for (const r of entries) {
      const first = r.start < start ? 0 : nightsBetween(start, r.start);
      const until = r.end >= end ? count : nightsBetween(start, r.end);
      if (r.user && r.start >= start) {
        const cents = Math.round(r.total * 100);
        if (r.cancelled) {
          row.cancelled++;
          row.voidCents += cents;
        } else {
          row.arrivals++;
          row.cents += cents;
          days[first].cents += cents;
        }
      }
      if (r.cancelled) continue;
      const field = r.user ? 'occupied' : 'blocked';
      row[field] += until - first;
      for (let i = first; i < until; i++) days[i][field]++;
    }
    row.free = count - row.blocked - row.occupied;
    return row;
  });
  const totals = {};
  for (const k of [
    'arrivals',
    'cancelled',
    'capacity',
    'occupied',
    'blocked',
    'free',
    'cents',
    'voidCents',
  ])
    totals[k] = rows.reduce((sum, r) => sum + r[k], 0);
  const entries = rows
    .flatMap((r) => r.entries)
    .filter((r) => r.user)
    .sort((a, b) => a.start.localeCompare(b.start));
  return { rows, entries, totals, days, start, last };
}
export function csvText(rows) {
  return (
    '\ufeff' +
    rows
      .map((row) =>
        row
          .map((value) => {
            let s = String(value ?? '');
            if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(';'),
      )
      .join('\r\n')
  );
}
export const occupancy = (r) =>
  r.capacity > r.blocked
    ? ((100 * r.occupied) / (r.capacity - r.blocked)).toLocaleString('pt-BR', {
        maximumFractionDigits: 1,
      }) + '%'
    : '—';
