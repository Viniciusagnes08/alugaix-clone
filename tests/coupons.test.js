import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/rules.js';
import { world, today } from './world.js';
import { forgetCoupon, keepCoupon, savedCoupon } from '../src/coupon.js';

const start = addDays(today, 60),
  end = addDays(start, 3);
const ask = (code, extra = '') => `coupons/check?code=${code}&stay=1&start=${start}&end=${end}&guests=2${extra}`;
const vemora = { action: 'save', code: 'verao10', kind: 'percent', rate: 10, starts: today, ends: addDays(today, 30) };

test('cupom da Vemora: criação, limite pela comissão, uso único e repasse igual', async (t) => {
  const { master, helper, host, guest, other, anon, db, pay, account } = await world(t);
  await host('admin/coupons', undefined, 403);
  for (const bad of [{ code: 'a' }, { code: 'com espaço' }, { rate: 0 }, { rate: 101 }, { kind: 'xyz' }, { ends: addDays(today, -1) }, { stay: 99 }])
    await master('admin/coupons', { ...vemora, ...bad }, 400);
  await helper('admin/coupons', { ...vemora, rate: 50 });
  await master('admin/coupons', vemora, 409);
  // 50% of 600 would be 300, but the platform gives up at most its commission: 10% of 680.
  const look = await anon(ask('VERAO10'));
  assert.deepEqual([look.price.coupon.value, look.price.total, look.price.first], [68, 612, 177.33]);
  assert.equal(look.price.coupon.cap, undefined);
  await anon(ask('NADA'), undefined, 404);
  const { terms } = await guest('state');
  const body = { stayId: 1, start, end, guests: 2, total: 612, coupon: 'verao10', terms };
  await guest('bookings', { ...body, coupon: undefined }, 409);
  const { id } = await guest('bookings', body, 201);
  assert.equal(db.prepare('SELECT count(*) AS n FROM coupon_uses').get().n, 1);
  await guest(ask('VERAO10'), undefined, 409);
  await other(ask('VERAO10'));
  await pay(id, 61200);
  db.prepare('UPDATE bookings SET departure=? WHERE id=?').run(new Date().toISOString(), id);
  const row = await account(id);
  assert.deepEqual([row.share, row.commission, row.subsidy], [61200, 6800, 6800]);
  const owned = (await host('finance')).owned[0];
  assert.deepEqual([owned.share, owned.subsidy], [61200, 6800]);
  assert.equal((await master('admin/coupons')).list[0].uses, 1);
});

test('cupom do anfitrião vale só nos imóveis dele e sai do valor da reserva', async (t) => {
  const { host, guest, other, anon, db, account } = await world(t);
  db.prepare('UPDATE listings SET owner=4 WHERE id=2').run();
  await host('host/coupons', { action: 'save', code: 'LAGO50', kind: 'amount', rate: 50, minNights: 2 });
  await other('host/coupons', { action: 'save', code: 'LAGO50', kind: 'amount', rate: 10 }, 409);
  await guest('host/coupons', { action: 'save', code: 'SEMCASA', kind: 'amount', rate: 10 }, 403);
  assert.equal((await anon(ask('lago50'))).price.total, 630);
  await anon(ask('LAGO50').replace('stay=1', 'stay=2'), undefined, 409);
  await anon(ask('LAGO50').replace(end, addDays(start, 1)), undefined, 409);
  const { terms } = await guest('state');
  const { id } = await guest('bookings', { stayId: 1, start, end, guests: 2, total: 630, coupon: 'LAGO50', terms }, 201);
  assert.equal((await account(id)).subsidy, 0);
  await other('host/coupons', { action: 'toggle', code: 'LAGO50' }, 404);
  await host('host/coupons', { action: 'toggle', code: 'LAGO50' });
  await anon(ask('LAGO50'), undefined, 409);
  await host('host/coupons', { action: 'remove', code: 'LAGO50' }, 409);
  const mine = (await host('host/coupons')).list[0];
  assert.deepEqual([mine.code, mine.active, mine.uses], ['LAGO50', false, 1]);
});

test('validade, limite total e cancelamento que devolve o uso', async (t) => {
  const { master, guest, other, anon, db } = await world(t);
  await master('admin/coupons', { ...vemora, starts: addDays(today, 1) });
  await anon(ask('VERAO10'), undefined, 409);
  await master('admin/coupons', { ...vemora, code: 'UM', kind: 'amount', rate: 20, limit: 1 }, 400);
  await master('admin/coupons', { ...vemora, code: 'SOUM', kind: 'amount', rate: 20, limit: 1 });
  const { terms } = await guest('state');
  const body = { stayId: 1, start, end, guests: 2, total: 660, coupon: 'SOUM', terms };
  const { id } = await guest('bookings', body, 201);
  await other(ask('SOUM'), undefined, 409);
  await guest('bookings/' + id + '/cancel', {});
  await other('bookings', body, 201);
  assert.equal(db.prepare('SELECT count(*) AS n FROM coupon_uses').get().n, 2);
});

test('equipe altera a reserva com cupom e o desconto continua', async (t) => {
  const { master, guest, db } = await world(t);
  await master('admin/coupons', vemora);
  const { terms } = await guest('state');
  const { id } = await guest('bookings', { stayId: 1, start, end, guests: 2, total: 620, coupon: 'VERAO10', terms }, 201);
  const next = addDays(end, 1);
  const { price } = await master(`admin/price?stay=1&start=${start}&end=${next}&guests=2&booking=${id}`);
  assert.deepEqual([price.coupon.value, price.total], [80, 800]);
  await master('admin/bookings', { mode: 'edit', id, stayId: 1, user: 2, start, end: next, guests: 2, total: 880 }, 409);
  await master('admin/bookings', { mode: 'edit', id, stayId: 1, user: 2, start, end: next, guests: 2, total: 800 });
  assert.equal(JSON.parse(db.prepare('SELECT price FROM booking_rules WHERE booking=?').get(id).price).coupon.value, 80);
});

test('campanha leva o cupom no texto e no link', async (t) => {
  const { master, db } = await world(t);
  await master('admin/coupons', vemora);
  const draft = { action: 'campaignSave', name: 'Verão', channel: 'email', segment: 'all', path: '/buscar?pais=BR', coupon: 'VERAO10', texts: { pt: { title: 'Oferta de verão', text: 'Use o cupom {cupom} e viaje pagando menos, {nome}.', button: 'Ver estadias' } } };
  await master('admin/automation', { ...draft, coupon: 'FALSO' }, 400);
  await master('admin/automation', { ...draft, coupon: '' }, 400);
  await master('admin/automation', draft);
  const saved = JSON.parse(db.prepare('SELECT data FROM campaigns').get().data);
  assert.deepEqual([saved.coupon, saved.path], ['VERAO10', '/buscar?pais=BR']);
  const view = (await master('admin/automation')).campaigns.list[0];
  assert.deepEqual([view.coupon, view.link], ['VERAO10', '/buscar?pais=BR&cupom=VERAO10']);
});

test('o cupom do link vale durante a visita, em qualquer página', () => {
  const box = new Map(),
    store = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  keepCoupon('?pais=BR&cupom= verao10 ', store);
  assert.equal(savedCoupon(store), 'VERAO10');
  keepCoupon('?cidade=Toledo', store);
  assert.equal(savedCoupon(store), 'VERAO10');
  keepCoupon('?cupom=<script>', store);
  assert.equal(savedCoupon(store), 'VERAO10');
  keepCoupon('?cupom=OUTRO20', store);
  assert.equal(savedCoupon(store), 'OUTRO20');
  forgetCoupon(store);
  assert.equal(savedCoupon(store), '');
  const closed = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); } };
  keepCoupon('?cupom=VERAO10', closed);
  assert.equal(savedCoupon(closed), '');
});
