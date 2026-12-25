import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/rules.js';
import { world, today } from './world.js';

// Behaves like Stripe's Checkout Sessions: form bodies in, JSON out, one session per idempotency key.
function stripe() {
  const sessions = new Map(),
    calls = [];
  const api = {
    sessions, calls, refuse: false, down: false,
    pay(id, { fee = 2500, available = Date.now() + 30 * 86400000, cents } = {}) {
      const s = sessions.get(id);
      Object.assign(s, {
        status: 'complete', payment_status: 'paid', url: null,
        payment_intent: { id: 'pi_1', latest_charge: { id: 'ch_1', disputed: false, refunded: false, amount_refunded: 0, balance_transaction: { fee, available_on: Math.floor(available / 1000) } } },
      });
      if (cents) s.amount_total = cents;
      return s;
    },
  };
  api.fetcher = async (url, init) => {
    const u = new URL(url),
      form = Object.fromEntries(new URLSearchParams(init.body || ''));
    calls.push({ path: u.pathname, method: init.method, form, headers: init.headers });
    if (api.down) throw new TypeError('fetch failed');
    const answer = (status, body) => new Response(JSON.stringify(body), { status });
    if (init.headers.Authorization !== 'Bearer rk_live_boa1234567890' || api.refuse) return answer(401, { error: { type: 'invalid_request_error', message: 'Invalid API Key' } });
    const [, id, step] = u.pathname.match(/^\/v1\/checkout\/sessions(?:\/([\w]+)(?:\/(\w+))?)?$/) || [];
    if (init.method === 'GET' && !id) return answer(200, { data: [] });
    if (!id) {
      const key = init.headers['Idempotency-Key'];
      const found = [...sessions.values()].find((s) => s.key === key);
      if (found) return answer(200, found);
      const s = {
        id: 'cs_live_' + (sessions.size + 1), key, object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_live_' + (sessions.size + 1), status: 'open', payment_status: 'unpaid',
        amount_total: Number(form['line_items[0][price_data][unit_amount]']), currency: form['line_items[0][price_data][currency]'], client_reference_id: form.client_reference_id, expires_at: Number(form.expires_at), payment_intent: null,
      };
      sessions.set(s.id, s);
      return answer(200, s);
    }
    const s = sessions.get(id);
    if (!s) return answer(404, { error: { message: 'No such session' } });
    if (step === 'expire') {
      if (s.status !== 'open') return answer(400, { error: { message: 'Only open sessions can be expired' } });
      s.status = 'expired';
    }
    return answer(200, s);
  };
  return api;
}
const key = 'rk_live_boa1234567890';
async function desk(t) {
  const api = stripe();
  let now = Date.now();
  const w = await world(t, { card: { fetcher: api.fetcher, now: () => now } });
  await w.master('finance', { action: 'configureCard', key });
  const id = w.book({ start: 40, ago: 1 });
  const charge = () => w.guest('finance', { action: 'charge', booking: id, method: 'CREDIT_CARD', part: 'total', cents: 68000 });
  return { ...w, api, id, charge, later: (ms) => (now += ms) };
}

test('o cartão começa desligado e só o master liga, com uma chave de produção que funcione', async (t) => {
  const api = stripe();
  const { master, helper, guest, db, book } = await world(t, { card: { fetcher: api.fetcher } });
  const id = book({ start: 40, ago: 1 });
  assert.deepEqual((await guest('finance')).ways, []);
  await guest('finance', { action: 'charge', booking: id, method: 'CREDIT_CARD', part: 'total', cents: 68000 }, 409);
  await helper('finance', { action: 'configureCard', key }, 403);
  await master('finance', { action: 'configureCard', key: 'sk_test_1234567890abc' }, 409);
  await master('finance', { action: 'configureCard', key: 'rk_live_errada1234567' }, 409);
  await master('finance', { action: 'configureCard', key });
  assert.deepEqual((await guest('finance')).ways, ['CREDIT_CARD']);
  const view = (await master('finance?admin=1')).card;
  assert.deepEqual([view.on, view.hint], [true, '7890']);
  assert.ok(!JSON.stringify(await master('finance?admin=1')).includes(key));
  assert.ok(!db.prepare('SELECT secret FROM card_link').get().secret.includes('rk_live'));
  assert.equal((await guest('finance')).card, undefined);
  await master('finance', { action: 'configureCard', disable: true });
  assert.deepEqual((await guest('finance')).ways, []);
});

test('pagamento com cartão: página própria, aprovação automática e liquidação depois', async (t) => {
  const { api, id, charge, guest, account, store, later, db } = await desk(t);
  await charge();
  const sent = api.calls.findLast((c) => c.method === 'POST');
  assert.deepEqual([sent.form.mode, sent.form['line_items[0][price_data][currency]'], sent.form['line_items[0][price_data][unit_amount]']], ['payment', 'brl', '68000']);
  assert.ok(sent.form.success_url.startsWith('https://vemora.example/pagar/' + id) && sent.form['payment_method_types[0]'] === 'card');
  const m = (await guest('finance')).accounts[0].moves[0];
  const { url } = await guest('finance', { action: 'pix', id: m.id });
  assert.equal(url, 'https://checkout.stripe.com/c/pay/cs_live_1');
  await charge().then(() => assert.fail('segunda cobrança'), () => {});
  api.pay('cs_live_1', { available: Date.now() + 5 * 86400000 });
  assert.equal((await guest('finance?watch=1')).accounts[0].status, 'A liquidar');
  let row = await account(id);
  assert.deepEqual([row.confirmed, row.due, row.moves[0].state, row.moves[0].fee], [68000, 0, 'confirmed', 2500]);
  // The money is only counted as received on the day the provider releases it.
  await store.watchCard();
  assert.equal((await account(id)).moves[0].state, 'confirmed');
  later(6 * 86400000);
  await store.watchCard();
  row = await account(id);
  assert.deepEqual([row.received, row.fees, row.commission, row.share, row.status], [68000, 2500, 6550, 58950, 'Pago']);
  assert.equal(db.prepare('SELECT reference FROM movements WHERE id=?').get(m.id).reference, 'pi_1');
});

test('sessão vencida, trocada ou de reserva cancelada não fica pagável', async (t) => {
  const { api, id, charge, guest, account, store } = await desk(t);
  await charge();
  const first = (await account(id)).moves[0];
  await guest('finance', { action: 'void', id: first.id });
  assert.equal(api.sessions.get('cs_live_1').status, 'expired');
  await charge();
  api.sessions.get('cs_live_2').status = 'expired';
  await store.watchCard();
  assert.equal((await account(id)).moves[0].state, 'void');
  await charge();
  await guest('bookings/' + id + '/cancel', {});
  await store.watchCard();
  assert.equal(api.sessions.get('cs_live_3').status, 'expired');
  assert.equal((await account(id)).status, 'Cancelada');
});

test('quem pagou na hora de desistir não perde o dinheiro: o valor entra na fila de devolução', async (t) => {
  const { api, id, charge, guest, account, store } = await desk(t);
  await charge();
  api.pay('cs_live_1');
  // The page was still open when the traveler gave up; the payment had just gone through.
  await guest('finance', { action: 'void', id: (await account(id)).moves[0].id }, 409);
  assert.equal((await account(id)).moves[0].state, 'confirmed');
  await charge().then(() => assert.fail('já pago'), () => {});
  await guest('bookings/' + id + '/cancel', { refund: 68000 });
  await store.watchCard();
  const row = await account(id);
  assert.deepEqual([row.status, row.excess, row.refund.plan], ['A devolver', 68000, [{ id: row.moves[0].id, cents: 68000 }]]);
});

test('valor diferente, contestação e queda do provedor pedem conferência em vez de adivinhar', async (t) => {
  const { api, id, charge, guest, account, store, master, later } = await desk(t);
  api.down = true;
  await guest('finance', { action: 'charge', booking: id, method: 'CREDIT_CARD', part: 'total', cents: 68000 }, 502);
  assert.equal((await account(id)).moves[0].state, 'void');
  api.down = false;
  await charge();
  const last = [...api.sessions.keys()].at(-1);
  api.pay(last, { cents: 100 });
  await store.watchCard();
  assert.deepEqual([(await account(id)).moves[0].state, (await account(id)).status], ['review', 'Revisar']);
  await master('finance', { action: 'void', id: (await account(id)).moves[0].id, checked: true });
  await charge();
  const s = api.pay([...api.sessions.keys()].at(-1));
  await store.watchCard();
  s.payment_intent.latest_charge.disputed = true;
  later(7 * 3600000);
  await store.watchCard();
  assert.equal((await account(id)).moves[0].state, 'review');
  assert.ok(addDays(today, 1) > today);
});
