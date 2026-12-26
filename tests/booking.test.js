import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, available, filterStays, nightsBetween, readFilters } from '../src/booking.js';

const today = '2027-01-10';

test('conta noites através da virada de mês e rejeita saída antes da entrada', () => {
  assert.equal(nightsBetween('2027-01-30', '2027-02-02'), 3);
  assert.equal(nightsBetween('2027-02-02', '2027-01-30'), 0);
  assert.equal(nightsBetween('2027-02-02', '2027-02-02'), 0);
});

test('não permite período que cruza uma noite ocupada ou outra simulação', () => {
  const blocked = [{ stayId: 1, start: addDays(today, 6), end: addDays(today, 9) }];
  assert.equal(available(1, addDays(today, 5), addDays(today, 10), blocked, today), false);
  const start = addDays(today, 40),
    end = addDays(today, 43);
  assert.equal(available(1, start, end, [], today), true);
  assert.equal(
    available(1, start, end, [{ stayId: 1, start: addDays(today, 42), end: addDays(today, 45) }], today),
    false,
  );
  assert.equal(available(1, start, end, [{ stayId: 2, start, end }], today), true);
});

test('aplica cidade, hóspedes e disponibilidade aos resultados', () => {
  const stays = [
    { id: 1, name: 'Loft', area: 'Centro', city: 'Toledo', guests: 2 },
    { id: 2, name: 'Casa', area: 'Lago', city: 'Itaipulândia', guests: 5 },
  ];
  const path = `/buscar?cidade=Toledo&hospedes=2&entrada=${addDays(today, 40)}&saida=${addDays(today, 42)}`;
  const filters = readFilters(path);
  assert.deepEqual(filterStays(stays, filters, [], today), [stays[0]]);
  assert.deepEqual(
    filterStays(stays, filters, [{ stayId: 1, start: filters.start, end: filters.end }], today),
    [],
  );
});
import { quote, validDate } from '../src/rules.js';
import { searchURL } from '../src/booking.js';
test('permite entrada no checkout e saída na entrada seguinte', () => {
  const ranges = [{ stayId: 1, start: '2027-01-20', end: '2027-01-24' }];
  assert.ok(available(1, today, '2027-01-20', ranges, today));
  assert.ok(available(1, '2027-01-24', '2027-01-25', ranges, today));
  assert.equal(validDate('2027-02-29'), false);
  assert.equal(validDate('2028-02-29'), true);
});
test('diárias promocionais, centavos, limpeza única e estadias longas', () => {
  const s = { price: 119.9, cleaning: 20.21, rates: { [today]: 89.99 } };
  assert.deepEqual(quote(s, today, addDays(today, 2)), {
    nights: 2,
    subtotal: 209.89,
    cleaning: 20.21,
    total: 230.1,
    first: 89.99,
  });
  assert.equal(quote(s, today, addDays(today, 46)).nights, 46);
  assert.equal(quote(s, today, addDays(today, 731)), null);
});
test('preserva filtros combinados no link, aceita grafia sem acentos e ordena pelo total', () => {
  const f = readFilters(
    '/buscar?q=estudio&min=70&max=130&quartos=2&camas=3&banheiros=1&item=Piscina&item=Aceita+pets&ordem=menor&entrada=2027-01-10&saida=2027-01-12',
  );
  assert.deepEqual(readFilters(searchURL(f)), f);
  const s = {
    name: 'Estúdio',
    rooms: 2,
    beds: 3,
    baths: 1,
    price: 100,
    features: ['Piscina', 'Aceita pets'],
  };
  const list = [
    { ...s, id: 1, cleaning: 90 },
    { ...s, id: 2, price: 120 },
    { ...s, id: 3, beds: 1 },
    { ...s, id: 4, features: ['Piscina'] },
    { ...s, id: 5, price: 135 },
  ];
  assert.deepEqual(
    filterStays(list, f, [], today).map((s) => s.id),
    [2, 1],
  );
});

test('imóveis reais vêm antes dos exemplos, que somem quando há três reais', async () => {
  const { filterStays, publicStays } = await import('../src/booking.js');
  const stay = (id, extra) => ({ id, name: 'Casa ' + id, city: 'Toledo', area: 'Centro', guests: 4, rooms: 1, beds: 1, baths: 1, price: 100, features: [], ...extra });
  const list = [stay(1, { demo: true }), stay(2, { demo: true }), stay(3), stay(4, { paused: true }), stay(5)];
  assert.deepEqual(publicStays(list).map((s) => s.id), [3, 5, 1, 2]);
  assert.deepEqual(filterStays(list, { query: '' }).map((s) => s.id), [3, 5, 1, 2]);
  assert.deepEqual(publicStays([...list, stay(6)]).map((s) => s.id), [3, 5, 6]);
});
