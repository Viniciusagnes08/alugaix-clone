import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createApi } from '../api.js';
import { picpay, pixField, validCPF } from '../picpay.js';
import { brCode } from '../pix.js';
import { addDays, todayISO } from '../src/rules.js';

const today = todayISO();
const code = (cents) => brCode({ pixKey: 'chave@picpay.test', name: 'VEMORA HOST LTDA', city: 'TOLEDO' }, cents, 'PP1');

// Answers like the published contract of checkout-api.picpay.com.
function fakePicPay() {
  const bank = { charges: new Map(), calls: [], down: false, tokens: 0, secret: 'segredo_certo', refuse: false };
  bank.fetcher = async (url, init) => {
    const { pathname, host } = new URL(url);
    bank.calls.push(init.method === 'POST' ? 'POST ' + pathname : 'GET');
    assert.equal(host, 'checkout-api.picpay.com');
    if (bank.down) throw new Error('timeout');
    const body = init.body && JSON.parse(init.body);
    if (pathname === '/oauth2/token') {
      if (body.client_secret !== bank.secret) return Response.json({ error: 'invalid_client' }, { status: 401 });
      return Response.json({ access_token: 'a.b.' + ++bank.tokens, expires_in: 300, token_type: 'Bearer', scope: 'x' });
    }
    if (init.headers.Authorization !== 'Bearer a.b.' + bank.tokens) return Response.json({ message: 'Unauthorized' }, { status: 401 });
    if (pathname === '/api/v1/charge/pix') {
      if (bank.refuse) return Response.json({ message: 'inválido', success: false }, { status: 400 });
      bank.last = body;
      const cents = body.transactions[0].amount;
      bank.charges.set(body.merchantChargeId, {
        merchantChargeId: body.merchantChargeId, id: randomUUID(), chargeStatus: 'PRE_AUTHORIZED', amount: cents, originalAmount: cents, refundedAmount: 0,
        transactions: [{ paymentType: 'PIX', transactionStatus: 'PENDING', transactionId: randomUUID(), updatedAt: new Date().toISOString(), pix: { qrCode: code(cents), qrCodeBase64: '' } }],
      });
      return Response.json(bank.charges.get(body.merchantChargeId));
    }
    const found = bank.charges.get(pathname.split('/').pop());
    return found ? Response.json(found) : Response.json({ message: 'não encontrado', success: false }, { status: 404 });
  };
  bank.set = (id, chargeStatus, transactionStatus = chargeStatus, extra = {}) => {
    const c = bank.charges.get(id);
    Object.assign(c, { chargeStatus }, extra);
    c.transactions[0].transactionStatus = transactionStatus;
  };
  return bank;
}
async function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-pp-')),
    file = join(folder, 'test.sqlite');
  const bank = fakePicPay();
  const time = { shift: 0 };
  const store = createApi(file, null, {
    env: { NOSTAY_MFA_KEY: 'cd'.repeat(32) },
    picpay: { fetcher: bank.fetcher, now: () => Date.now() + time.shift },
  });
  const app = express();
  const db = new DatabaseSync(file);
  app.use('/api', store.api);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    store.close();
    db.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const [admin, guest, other] = [1, 2, 3].map((id) => {
    const token = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    db.prepare("INSERT INTO users(id,email,name,salt,hash,admin,master) VALUES(?,?,?,'test',randomblob(64),?,?)").run(
      id, id + '@example.test', ['', 'Vera Master', "Bruno D'Ávila-Melo", 'Ana Lima'][id], +(id === 1), +(id === 1),
    );
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 600000);
    return async (body, expected = 200, route = 'finance') => {
      const r = await fetch(base + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Nostay': '1', cookie: 'nostay=' + token },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json();
      assert.equal(r.status, expected, JSON.stringify(data));
      return data;
    };
  });
  db.prepare("UPDATE listings SET owner=3,data=json_set(data,'$.demo',json('false')) WHERE id<4").run();
  const book = (stay, start = 0) => {
    const id = randomUUID();
    db.prepare('INSERT INTO bookings(id,stayId,user,start,end,guests,total,created) VALUES(?,?,2,?,?,1,400,?)').run(id, stay, addDays(today, start), addDays(today, start + 2), Date.now());
    return id;
  };
  const account = async (id) => (await admin(null, 200, 'finance?admin=1')).accounts.find((a) => a.id === id);
  const link = (extra = {}, status = 200) => admin({ action: 'configureBank', clientId: 'cliente-1', clientSecret: 'segredo_certo', fee: 99, ...extra }, status);
  const charge = (booking, extra = {}) => ({ action: 'charge', booking, method: 'PIX', part: 'total', cents: 40000, document: '529.982.247-25', ...extra });
  return { admin, guest, other, db, store, bank, book, account, link, charge, time };
}

test('PicPay: credencial cifrada, código próprio e confirmação automática com tarifa', async (t) => {
  const { admin, guest, other, db, store, bank, book, account, link, charge } = await setup(t);
  await guest({ action: 'configureBank', clientId: 'x-1234', clientSecret: 'segredo_certo', fee: 0 }, 403);
  await link({ clientSecret: 'segredo_errado' }, 409);
  assert.equal((await guest()).mode, 'offline');
  await link();
  const saved = db.prepare('SELECT secret FROM bank_link').get().secret;
  assert.ok(!Buffer.from(saved, 'base64').toString('latin1').includes('segredo'));
  const seen = await admin(null, 200, 'finance?admin=1');
  assert.equal(seen.bank.client, 'cliente-1');
  assert.ok(!JSON.stringify(seen).includes('segredo') && !JSON.stringify(seen).includes(saved));
  assert.equal((await guest()).bank, undefined);

  const id = book(1);
  await guest(charge(id, { document: '111.111.111-11' }), 400);
  await other(charge(id), 404);
  await guest(charge(id));
  const m = (await account(id)).moves[0];
  assert.deepEqual(bank.last.customer, { name: 'Bruno D Ávila Melo', email: '2@example.test', document: '52998224725', documentType: 'CPF' });
  assert.equal(bank.last.merchantChargeId, m.id);
  assert.equal(m.pix.receiver, 'VEMORA HOST LTDA');
  assert.equal((await guest({ action: 'pix', id: m.id })).payload, code(40000));
  // The document is passed on and never kept.
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all())
    assert.ok(!JSON.stringify(db.prepare('SELECT * FROM ' + name).all().map((r) => Object.values(r).filter((v) => typeof v === 'string'))).includes('52998224725'), name);

  await store.watchBank();
  assert.equal((await account(id)).received, 0);
  bank.set(m.id, 'PAID');
  await store.watchBank();
  await store.watchBank();
  const paid = await account(id);
  assert.equal(paid.received, 40000);
  assert.equal(paid.fees, 396);
  assert.equal(paid.commission, 3960);
  assert.equal(paid.status, 'Pago');
  assert.equal((await guest(null, 200, 'payment-notices')).items[0].status, 'paid');
  assert.equal(bank.tokens, 2);
});

test('página aberta confirma na hora, e pagamento atrasado não se perde', async (t) => {
  const { guest, admin, store, bank, book, account, link, charge, time } = await setup(t);
  await link();
  const id = book(1);
  await guest(charge(id));
  const m = (await account(id)).moves[0];
  // The traveler gives up on this code but had already paid it.
  await guest({ action: 'void', id: m.id });
  await guest(charge(id));
  const second = (await account(id)).moves[0];
  bank.set(m.id, 'PAID');
  await store.watchBank();
  const row = await account(id);
  assert.equal(row.received, 40000);
  assert.equal(row.moves.find((x) => x.id === second.id).state, 'void');
  assert.equal(row.status, 'Pago');

  const next = book(2, 5);
  await guest(charge(next));
  const n = (await account(next)).moves[0];
  bank.set(n.id, 'PAID');
  time.shift = 6000;
  const page = await guest(null, 200, 'finance?watch=1');
  assert.equal(page.accounts.find((a) => a.id === next).received, 40000);

  const third = book(3, 9);
  await guest(charge(third));
  const k = (await account(third)).moves[0];
  await admin({ action: 'configureBank', disable: true }, 409);
  bank.set(k.id, 'PRE_AUTHORIZED', 'EXPIRED');
  await store.watchBank();
  assert.equal((await account(third)).moves[0].state, 'void');
  assert.equal((await guest(null, 200, 'payment-notices')).items.some((i) => i.status === 'void'), false);
  await admin({ action: 'configureBank', disable: true });
  assert.equal((await guest()).mode, 'offline');
});

test('valor diferente vai para revisão, e queda do PicPay volta para a chave própria', async (t) => {
  const { admin, guest, store, bank, book, account, link, charge } = await setup(t);
  await link();
  const id = book(1);
  await guest(charge(id));
  const m = (await account(id)).moves[0];
  bank.set(m.id, 'PAID', 'PAID', { originalAmount: 100 });
  await store.watchBank();
  assert.equal((await account(id)).review, true);
  assert.equal((await account(id)).received, 0);

  // Checked by hand at PicPay: closing it frees the booking for a new charge, and it stays closed.
  await guest({ action: 'void', id: m.id }, 403);
  await admin({ action: 'void', id: m.id, checked: true });
  await store.watchBank();
  assert.equal((await account(id)).moves[0].state, 'void');
  await guest(charge(id));
  const again = (await account(id)).moves[0];
  bank.set(again.id, 'PAID');
  await admin({ action: 'sync', id: again.id });
  assert.equal((await account(id)).received, 40000);

  const next = book(2, 5);
  bank.down = true;
  await guest(charge(next), 502);
  assert.equal((await account(next)).moves[0].state, 'void');
  assert.equal((await admin(null, 200, 'finance?admin=1')).bank.problem, 'network');
  await admin({ action: 'configurePix', pixKey: 'chave@example.org', name: 'Vemora Host', city: 'Toledo', checked: true });
  await guest(charge(next));
  const own = (await account(next)).moves[0];
  assert.equal(own.pix.provider, null);
  assert.ok((await guest({ action: 'pix', id: own.id })).payload.includes('chave@example.org'));
  bank.down = false;
  bank.refuse = true;
  await guest({ action: 'void', id: own.id });
  // Bad data is the traveler's to fix, so it does not silently change the way to pay.
  await guest(charge(next), 502);
  assert.equal((await account(next)).moves[0].state, 'void');
});

test('credencial revogada: dá para trocar na hora, e cobrança sem resposta pede conferência', async (t) => {
  const { admin, guest, store, bank, book, account, link, charge, time } = await setup(t);
  await link();
  const id = book(1);
  await guest(charge(id));
  await link({}, 409);
  bank.tokens++;
  bank.secret = 'segredo_novo';
  await store.watchBank();
  assert.equal((await admin(null, 200, 'finance?admin=1')).bank.problem, 'credentials');
  await link({ clientSecret: 'segredo_novo' });
  // A code nobody at PicPay knows anymore is not guessed as unpaid.
  bank.charges.clear();
  await store.watchBank();
  assert.equal((await account(id)).moves[0].state, 'pending');
  time.shift = 50 * 60000;
  await store.watchBank();
  assert.equal((await account(id)).moves[0].state, 'review');
});

test('cliente PicPay: um token por vez, repetição só após 401 e leitura do código', async () => {
  let tokens = 0, first = true;
  const client = picpay({
    clientId: 'a', clientSecret: 'b',
    fetcher: async (url) => {
      if (url.endsWith('/oauth2/token')) {
        await new Promise((ok) => setTimeout(ok, 5));
        return Response.json({ access_token: 't' + ++tokens, expires_in: 300 });
      }
      if (first) {
        first = false;
        return Response.json({}, { status: 401 });
      }
      return Response.json({ merchantChargeId: 'm', chargeStatus: 'PRE_AUTHORIZED', originalAmount: 1, transactions: [{ transactionStatus: 'PENDING' }] });
    },
  });
  const got = await Promise.all([client.read({ id: 'm', cents: 1 }), client.read({ id: 'm', cents: 1 })]);
  assert.deepEqual(got.map((g) => g.state), ['pending', 'pending']);
  assert.ok(tokens <= 2);
  assert.equal(pixField(code(100), '59'), 'VEMORA HOST LTDA');
  assert.equal(pixField('lixo', '59'), '');
  assert.deepEqual(['529.982.247-25', '52998224724', '00000000000', '123'].map(validCPF), [true, false, false, false]);
});
