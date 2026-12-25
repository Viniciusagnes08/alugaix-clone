import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filterStays, readFilters } from '../src/booking.js';
import { summarize } from '../src/billing.js';
import { addDays, minStay, quote, rate } from '../src/rules.js';
import { world, today } from './world.js';

// 2027-03-01 is a Monday, so the 5th and the 6th are the Friday and Saturday nights.
const stay = { id: 1, price: 100, weekend: 150, cleaning: 40, rates: { '2027-03-06': 180 }, weekly: 10, monthly: 25, minNights: 2, guests: 5, extra: { after: 2, fee: 30 }, features: [] };

test('fim de semana vale sexta e sábado, e a tarifa do dia vence as duas', () => {
  assert.deepEqual(['2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07'].map((d) => rate(stay, d)), [100, 150, 180, 100]);
  assert.equal(quote({ price: 100, rates: {} }, '2027-03-05', '2027-03-07').total, 200);
});

test('desconto por semana ou mês sai só das diárias e o maior prazo vence', () => {
  assert.equal(quote(stay, '2027-03-01', '2027-03-07').off, undefined);
  const week = quote(stay, '2027-03-01', '2027-03-08');
  assert.deepEqual([week.subtotal, week.offPercent, week.off, week.cleaning, week.total], [830, 10, 83, 40, 787]);
  const month = quote({ ...stay, weekend: 0, rates: {} }, '2027-03-01', '2027-03-29');
  assert.deepEqual([month.subtotal, month.offPercent, month.off, month.total], [2800, 25, 700, 2140]);
  assert.equal(quote({ ...stay, monthly: 0, weekend: 0, rates: {} }, '2027-03-01', '2027-03-29').offPercent, 10);
});

test('hóspede extra paga por noite, só acima do combinado', () => {
  assert.equal(quote(stay, '2027-03-01', '2027-03-03', { guests: 2 }).extra, undefined);
  const four = quote(stay, '2027-03-01', '2027-03-03', { guests: 4 });
  assert.deepEqual([four.people, four.extra, four.total, four.first], [2, 120, 360, 160]);
});

test('cupom desconta as noites, respeita o teto e nunca passa do valor delas', () => {
  const with_ = (coupon) => quote(stay, '2027-03-01', '2027-03-03', { guests: 2, coupon: { code: 'X', ...coupon } });
  assert.deepEqual(with_({ kind: 'percent', rate: 20 }).coupon.value, 40);
  assert.deepEqual(with_({ kind: 'percent', rate: 50, max: 30 }).coupon.value, 30);
  assert.deepEqual(with_({ kind: 'amount', rate: 500 }).coupon.value, 200);
  // Paid by the platform: at most its commission over the whole booking.
  const own = with_({ kind: 'percent', rate: 20, cap: 10 });
  assert.deepEqual([own.coupon.value, own.total, own.first], [24, 216, 88]);
});

test('cupom da Vemora sai da comissão e o anfitrião recebe o mesmo', () => {
  const move = { kind: 'charge', state: 'paid', cents: 61200, fee: 1000 };
  const plain = summarize({ total: 680, deposit: 0, commission: 1000, owner: 3, end: '2020-01-01' }, [{ ...move, cents: 68000 }], today);
  const used = summarize({ total: 612, deposit: 0, commission: 1000, owner: 3, end: '2020-01-01', subsidy: 6800 }, [move], today);
  assert.equal(plain.share, 60300);
  assert.deepEqual([used.share, used.commission, used.subsidy, used.margin], [60300, 6700, 6800, -100]);
  const half = summarize({ total: 612, deposit: 0, commission: 1000, owner: 3, cancelled: 1, kept: 30600, subsidy: 6800 }, [{ ...move, fee: 0, back: 30600 }], today);
  assert.deepEqual([half.subsidy, half.share], [3400, 30600]);
});

test('busca e reserva respeitam o mínimo de noites', async (t) => {
  assert.equal(minStay({}), 1);
  const path = (n) => readFilters(`/buscar?entrada=2027-03-01&saida=${addDays('2027-03-01', n)}`);
  assert.equal(filterStays([stay], path(1), [], today).length, 0);
  assert.equal(filterStays([stay], path(2), [], today).length, 1);
  const { guest, change } = await world(t);
  change(1, { minNights: 3, weekly: 10, extra: { after: 1, fee: 10 } });
  const { terms } = await guest('state');
  const start = addDays(today, 60);
  const send = (n, guests, total, status) => guest('bookings', { stayId: 1, start, end: addDays(start, n), guests, total, terms }, status);
  await send(2, 1, 480, 400);
  await send(7, 2, 1480, 409);
  await send(7, 2, 1410, 201); // 1400 - 140 + 70 + 80
});

test('o anúncio aceita só preços possíveis', async (t) => {
  const { host, db } = await world(t);
  const picture = (n) => 'data:image/jpeg;base64,' + readFileSync(new URL('../public/images/stay-' + n + '.jpg', import.meta.url), 'base64');
  const listing = { name: 'Chalé', country: 'BR', city: 'Gramado', area: 'Centro', description: 'Lareira e vista', guests: 4, beds: 1, rooms: 1, baths: 1, price: 300, cleaning: 0, lat: -29.37, lng: -50.87, features: [], photos: [1, 2, 3, 4, 5].map(picture), terms: 1 };
  for (const bad of [{ weekend: -1 }, { weekly: 61 }, { monthly: 10.5 }, { minNights: 0 }, { extra: { after: 5, fee: 10 } }, { extra: { after: 2, fee: -1 } }, { weekly: 20, monthly: 10 }])
    await host('listings', { ...listing, ...bad }, 400);
  const { id } = await host('listings', { ...listing, weekend: 380, weekly: 5, monthly: 15, minNights: 2, extra: { after: 2, fee: 45.5 } }, 201);
  const { weekend, weekly, monthly, minNights, extra } = JSON.parse(db.prepare('SELECT data FROM listings WHERE id=?').get(id).data);
  assert.deepEqual([weekend, weekly, monthly, minNights, extra], [380, 5, 15, 2, { after: 2, fee: 45.5 }]);
});
