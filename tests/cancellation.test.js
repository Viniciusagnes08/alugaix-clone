import test from 'node:test';
import assert from 'node:assert/strict';
import { settlement, refundSteps } from '../src/policies.js';
import { refundPlan, summarize } from '../src/billing.js';
import { addDays, zoned } from '../src/rules.js';
import { world, today } from './world.js';

const price = { total: 680, cleaning: 80, first: 200 };
const at = (policy, days, extra = {}) => settlement({ policy, price, start: addDays(today, days), today, ...extra });

test('cada política retém o que promete e a limpeza sempre volta', () => {
  assert.deepEqual(at('flexible', 1), { rule: 'free', keep: 0 });
  assert.deepEqual(at('flexible', 0), { rule: 'night', keep: 20000 });
  assert.deepEqual(at('moderate', 5), { rule: 'free', keep: 0 });
  assert.deepEqual(at('moderate', 4), { rule: 'half', keep: 30000 });
  assert.deepEqual(at('strict', 30), { rule: 'free', keep: 0 });
  assert.deepEqual(at('strict', 29), { rule: 'half', keep: 30000 });
  assert.deepEqual(at('strict', 7), { rule: 'half', keep: 30000 });
  assert.deepEqual(at('strict', 6), { rule: 'none', keep: 60000 });
});

test('dentro do prazo de arrependimento volta tudo, em qualquer política', () => {
  const now = Date.now(),
    hours = (n) => now - n * 3600000;
  assert.deepEqual(at('strict', 2, { withdrawal: 7, booked: hours(7 * 24 - 1), now }), { rule: 'withdrawal', keep: 0 });
  assert.equal(at('strict', 2, { withdrawal: 7, booked: hours(7 * 24 + 1), now }).rule, 'none');
  assert.equal(at('strict', 2, { withdrawal: 0, booked: hours(1), now }).rule, 'none');
});

test('uma reserva antiga, sem detalhe de preço, usa a média por noite', () => {
  assert.deepEqual(
    settlement({ policy: 'flexible', price: { total: 300, nights: 3 }, start: today, today }),
    { rule: 'night', keep: 10000 },
  );
});

test('os prazos viram datas para o viajante conferir', () => {
  assert.deepEqual(refundSteps('strict', '2027-03-31'), [
    { until: '2027-03-01', keep: 0 },
    { until: '2027-03-24', keep: 50 },
    { until: '2027-03-31', keep: 100 },
  ]);
  assert.deepEqual(refundSteps('flexible', '2027-03-31'), [
    { until: '2027-03-30', keep: 0 },
    { until: '2027-03-31', keep: 'night' },
  ]);
});

test('devolução parcial: o que fica com a reserva paga comissão e anfitrião', () => {
  const move = (id, cents, extra = {}) => ({ id, kind: 'charge', state: 'paid', cents, fee: 0, back: 0, ...extra });
  const r = { total: 680, deposit: 3000, commission: 1000, owner: 3, cancelled: 1, kept: 30000, end: '2099-01-02' };
  const moves = [move('saldo', 47600), move('sinal', 20400)];
  const open = summarize(r, moves, today);
  assert.equal(open.excess, 38000);
  assert.equal(open.status, 'A devolver');
  assert.equal(open.ready, false);
  assert.deepEqual(refundPlan(moves, open.excess), [{ id: 'saldo', cents: 38000 }]);
  assert.deepEqual(refundPlan(moves, 60000), [{ id: 'saldo', cents: 47600 }, { id: 'sinal', cents: 12400 }]);
  const done = summarize(r, [move('saldo', 47600, { back: 38000 }), moves[1]], today);
  assert.deepEqual([done.received, done.refunded, done.commission, done.share, done.excess, done.ready, done.status], [30000, 38000, 3000, 27000, 0, true, 'Cancelada']);
});

test('viajante vê a devolução antes de cancelar e confirma o mesmo valor', async (t) => {
  const { db, guest, other, host, book, pay, account, change } = await world(t);
  change(1, { cancellation: 'moderate' });
  const id = book({ start: 3, ago: 20 });
  // The host changing the rule later does not change this booking.
  change(1, { cancellation: 'strict' });
  await pay(id, 68000);
  await other('bookings/' + id + '/cancellation', undefined, 404);
  const look = await guest('bookings/' + id + '/cancellation');
  assert.deepEqual([look.policy, look.rule, look.paid, look.refund], ['moderate', 'half', 68000, 38000]);
  await guest('bookings/' + id + '/cancel', {}, 409);
  await guest('bookings/' + id + '/cancel', { refund: 68000 }, 409);
  await guest('bookings/' + id + '/cancel', { refund: 38000 });
  const row = await account(id);
  assert.deepEqual([row.status, row.excess, row.refund.side, row.refund.rule], ['A devolver', 38000, 'guest', 'half']);
  assert.deepEqual(row.refund.plan, [{ id: row.moves[0].id, cents: 38000 }]);
  const mine = (await guest('finance')).accounts[0];
  assert.deepEqual([mine.back.due, mine.back.done], [38000, 0]);
  assert.equal(mine.moves[0].reference, undefined);
  // The host already sees what stays, but nothing is released before the refund.
  const { share, ready, returning } = (await host('finance')).owned[0];
  assert.deepEqual([share, ready, returning], [27000, false, 38000]);
  assert.equal(db.prepare('SELECT reason FROM cancellations').get().reason, null);
});

test('sem pagamento não há o que devolver, e um Pix atrasado volta inteiro', async (t) => {
  const { guest, book, pay, account, db } = await world(t);
  const id = book({ start: 1, ago: 20 });
  assert.equal((await guest('bookings/' + id + '/cancellation')).rule, 'unpaid');
  await guest('bookings/' + id + '/cancel', {});
  assert.equal((await account(id)).status, 'Cancelada');
  db.prepare("INSERT INTO movements(id,booking,kind,mode,method,part,cents,state,created,updated,settled) VALUES('late',?,'charge','manual','PIX','total',68000,'paid','x','x',?)").run(id, today);
  const row = await account(id);
  assert.deepEqual([row.excess, row.status, row.refund.plan], [68000, 'A devolver', [{ id: 'late', cents: 68000 }]]);
  await pay(id, 100).then(() => assert.fail('reserva cancelada não recebe'), () => {});
});

test('anfitrião cancela com devolução total e a equipe registra cada devolução uma vez', async (t) => {
  const { master, host, guest, helper, book, pay, account } = await world(t);
  const id = book({ start: 6, ago: 20 });
  await pay(id, 20400);
  await pay(id, 47600);
  await host('host/bookings', { id, mode: 'cancel', reason: 'Vazamento no banheiro' });
  const row = await account(id);
  assert.deepEqual([row.excess, row.refund.side, row.refund.reason], [68000, 'host', 'Vazamento no banheiro']);
  const [last, first] = row.refund.plan;
  assert.deepEqual([last.cents, first.cents], [47600, 20400]);
  const refund = (step, cents = step.cents) => ({ action: 'refund', id: step.id, cents, reason: 'Pix devolvido E123' });
  await guest('finance', refund(last), 403);
  await master('finance', refund(last, 47601), 409);
  await master('finance', refund(last, 0), 409);
  await helper('finance', refund(last));
  await master('finance', refund(last), 409);
  await master('finance', refund(first, 20000));
  const half = await account(id);
  assert.deepEqual([half.refunded, half.excess, half.status], [67600, 400, 'A devolver']);
  await master('finance', refund(first, 401), 409);
  await master('finance', refund(first, 400));
  const done = await account(id);
  assert.deepEqual([done.refunded, done.status, done.share, done.moves[1].state], [68000, 'Cancelada', 0, 'refunded']);
});

test('equipe escolhe quanto devolver, e o que ficou é repassado ao anfitrião', async (t) => {
  const { master, guest, host, book, pay, account } = await world(t);
  const id = book({ start: 10, ago: 20 });
  await pay(id, 68000);
  const look = await master('admin/bookings/' + id + '/cancellation');
  assert.deepEqual([look.paid, look.refund], [68000, 68000]);
  await master('admin/bookings', { id, mode: 'cancel', reason: 'Acordo por mensagem', refund: 68001 }, 409);
  await master('admin/bookings', { id, mode: 'cancel', reason: 'Acordo por mensagem', refund: 50000 });
  await master('finance', { action: 'recordPayout', booking: id, method: 'BANK', cents: 1, owner: 3, date: today, reference: 'antes' }, 409);
  await master('finance', { action: 'refund', id: (await account(id)).refund.plan[0].id, cents: 50000, reason: 'Devolvido no banco' });
  const row = await account(id);
  assert.deepEqual([row.received, row.commission, row.share, row.ready], [18000, 1800, 16200, true]);
  const seen = (await guest('finance')).accounts[0];
  assert.deepEqual([seen.refunded, seen.back.due, seen.back.done], [50000, 0, 50000]);
  await master('finance', { action: 'recordPayout', booking: id, method: 'BANK', cents: 16200, owner: 3, date: today, reference: 'repasse 1' });
  const owned = (await host('finance')).owned[0];
  assert.deepEqual([owned.paidOut, owned.kept], [16200, 18000]);
});

test('devolução parcial só existe em reserva cancelada', async (t) => {
  const { master, book, pay, account } = await world(t);
  const id = book({ start: 10, ago: 1 });
  await pay(id, 68000);
  const move = (await account(id)).moves[0];
  await master('finance', { action: 'refund', id: move.id, cents: 1000, reason: 'Desconto combinado' }, 409);
  await master('finance', { action: 'refund', id: move.id, cents: 68000, reason: 'Pagou em dobro' });
  assert.equal((await account(id)).due, 68000);
});

test('arrependimento: quem reservou ontem recebe tudo mesmo na política rígida', async (t) => {
  const { master, guest, book, pay, change } = await world(t);
  change(1, { cancellation: 'strict' });
  const id = book({ start: 2, ago: 1 });
  await pay(id, 68000);
  const look = await guest('bookings/' + id + '/cancellation');
  assert.deepEqual([look.rule, look.refund], ['withdrawal', 68000]);
  await master('admin/site', { action: 'withdrawal', days: 0 });
  assert.equal((await guest('bookings/' + id + '/cancellation')).refund, 8000);
});

test('a reserva feita pelo site guarda preço, regras e termos aceitos', async (t) => {
  const { db, guest, change } = await world(t);
  change(1, { cancellation: 'moderate', house: { checkin: '14:00', checkout: '11:30' } });
  const { terms } = await guest('state');
  const body = { stayId: 1, start: addDays(today, 40), end: addDays(today, 43), guests: 2, total: 680 };
  await guest('bookings', body, 409);
  const { id } = await guest('bookings', { ...body, terms }, 201);
  const row = db.prepare('SELECT * FROM booking_rules WHERE booking=?').get(id);
  assert.equal(row.policy, 'moderate');
  assert.deepEqual(JSON.parse(row.price), { nights: 3, subtotal: 600, cleaning: 80, total: 680, first: 200 });
  const trip = (await guest('state')).mine.find((r) => r.id === id);
  assert.deepEqual([trip.policy, trip.house.checkin, trip.house.checkout], ['moderate', '14:00', '11:30']);
  assert.deepEqual({ ...db.prepare('SELECT user,version,context,ref FROM terms_accepted').get() }, { user: 2, version: terms, context: 'booking', ref: id });
});

test('mensagens usam o horário do imóvel, o valor a devolver e avisam a equipe', async (t) => {
  // Noon of tomorrow, the day before check-in: the reminder of 10 am is already due.
  const { store, db, guest, book, pay, change, master, account } = await world(t, { clock: () => zoned(addDays(today, 1), '12:00') });
  change(1, { cancellation: 'moderate', house: { checkin: '14:30', checkout: '11:00' } });
  const id = book({ start: 2, ago: 20 });
  await pay(id, 68000);
  await store.run();
  const text = (kind, channel = 'inbox') => db.prepare('SELECT body FROM outbox WHERE booking=? AND kind=? AND channel=?').get(id, kind, channel)?.body || '';
  assert.match(text('checkin'), /a partir das 14h30/);
  await guest('bookings/' + id + '/cancel', { refund: 38000 });
  await store.run();
  assert.match(text('cancelled'), /R\$ 380,00/);
  const job = db.prepare("SELECT recipient,body FROM direct_jobs WHERE kind='refund_due' AND channel='email' AND recipient=1").get();
  assert.match(job.body, /R\$ 380,00/);
  await master('finance', { action: 'refund', id: (await account(id)).refund.plan[0].id, cents: 38000, reason: 'Pix devolvido' });
  await store.run();
  assert.match(text('refund'), /R\$ 380,00/);
});
