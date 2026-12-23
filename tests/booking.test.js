import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, available, demoBlockedDates, filterStays, nightsBetween, readFilters } from '../src/booking.js';

const today = '2027-01-10';

test('conta noites através da virada de mês e rejeita saída antes da entrada', () => {
  assert.equal(nightsBetween('2027-01-30', '2027-02-02'), 3);
  assert.equal(nightsBetween('2027-02-02', '2027-01-30'), 0);
  assert.equal(nightsBetween('2027-02-02', '2027-02-02'), 0);
});

test('não permite período que cruza uma noite ocupada ou outra simulação', () => {
  const blocked = [...demoBlockedDates(1, today)].sort();
  assert.equal(available(1, addDays(blocked[0], -1), addDays(blocked[0], 1), [], today), false);
  const start = addDays(today, 40), end = addDays(today, 43);
  assert.equal(available(1, start, end, [], today), true);
  assert.equal(available(1, start, end, [{ stayId: 1, start: addDays(today, 42), end: addDays(today, 45) }], today), false);
  assert.equal(available(1, start, end, [{ stayId: 2, start, end }], today), true);
});

test('aplica cidade, hóspedes e disponibilidade aos resultados', () => {
  const stays = [{ id: 1, name: 'Loft', area: 'Centro', city: 'Toledo', guests: 2 }, { id: 2, name: 'Casa', area: 'Lago', city: 'Itaipulândia', guests: 5 }];
  const path = `/buscar?cidade=Toledo&hospedes=2&entrada=${addDays(today, 40)}&saida=${addDays(today, 42)}`;
  const filters = readFilters(path);
  assert.deepEqual(filterStays(stays, filters, []), [stays[0]]);
  assert.deepEqual(filterStays(stays, filters, [{ stayId: 1, start: filters.start, end: filters.end }]), []);
});
