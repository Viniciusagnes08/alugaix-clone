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
import { todayISO, addDays } from '../src/rules.js';
import { provider, asaasState } from '../asaas.js';
import { entries, previewStatement } from '../src/billing.js';
const today = todayISO();
async function setup(t, gateway = null, demo = true) {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-fin-')),
    file = join(folder, 'test.sqlite');
  const store = createApi(file, gateway),
    app = express();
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
  const clients = [1, 2, 3].map((id) => {
    const token = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    db.prepare(
      "INSERT INTO users(id,email,name,salt,hash,admin,master) VALUES(?,?,?,'test',randomblob(64),?,?)",
    ).run(id, id + '@example.test', 'Nome ' + id, +(id === 1), +(id === 1));
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(
      createHash('sha256').update(token).digest('hex'),
      id,
      Date.now() + 600000,
    );
    return async (body, expected = 200, route = 'finance') => {
      const r = await fetch(base + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Nostay': '1', cookie: 'nostay=' + token },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json();
      if (expected) assert.equal(r.status, expected, JSON.stringify(data));
      return { ...data, status: r.status };
    };
  });
  const [admin, guest, owner] = clients;
  db.prepare("UPDATE listings SET owner=3,data=json_set(data,'$.demo',?) WHERE id=1").run(+demo);
  await admin({ action: 'policy', stay: 1, deposit: 3000, commission: 1000 });
  const book = randomUUID();
  db.prepare(
    'INSERT INTO bookings(id,stayId,user,start,end,guests,total) VALUES(?,1,2,?,?,1,431.01)',
  ).run(book, today, addDays(today, 2));
  const full = async () => (await admin(null, 200, 'finance?admin=1')).accounts[0];
  const checkOut = () =>
    db.prepare('UPDATE bookings SET departure=? WHERE id=?').run(new Date().toISOString(), book);
  const charge = {
    action: 'charge',
    method: 'PIX',
    part: 'deposit',
    cents: 12930,
    booking: book,
    document: '12345678901',
  };
  return { admin, guest, owner, book, full, db, charge, base, checkOut };
}

test('sinal, reserva concorrente, privacidade, saldo, comissão e repasse único', async (t) => {
  const { admin, guest, owner, book, full, db, charge, checkOut } = await setup(t);
  await admin({ action: 'policy', stay: 1, deposit: 5000, commission: 0 });
  assert.equal((await full()).depositDue, 12930);
  await guest(null, 403, 'finance?admin=1');
  await owner(charge, 404);
  await guest({ ...charge, cents: 1 }, 409);
  await guest({ ...charge, action: 'manual' }, 403);
  const result = await Promise.all([guest(charge, 0), guest(charge, 0)]);
  assert.deepEqual(result.map((r) => r.status).sort(), [200, 409]);
  const id = (await full()).moves[0].id;
  await guest({ action: 'simulate', id });
  await guest({ action: 'simulate', id }, 409);
  assert.equal((await full()).due, 30171);
  await guest({ ...charge, method: 'CREDIT_CARD', part: 'total', cents: 30171 });
  await guest({ action: 'simulate', id: (await full()).moves[0].id });
  assert.equal((await full()).ready, false);
  checkOut();
  db.prepare('UPDATE listings SET owner=1 WHERE id=1').run();
  const row = await full();
  assert.equal(row.owner, 3);
  assert.equal(row.commission, 4310);
  assert.equal(row.share, 38791);
  assert.equal(row.ready, true);
  const payout = { action: 'payout', owner: 3, cents: row.share, booking: book };
  await guest(payout, 403);
  await admin(payout);
  await admin(payout, 409);
  const transfer = (await full()).moves[0];
  await guest({ action: 'simulate', id: transfer.id }, 403);
  await admin({ action: 'simulate', id: transfer.id });
  await admin({ action: 'refund', id, reason: 'Teste', cents: 12930 }, 409);
  assert.equal((await owner()).owned[0].paidOut, 38791);
  assert.equal((await guest()).accounts[0].moves.length, 2);
  assert.equal((await owner()).accounts.length, 0);
});

test('manual, conciliação atômica e estorno após cancelamento', async (t) => {
  const { admin, guest, book, full, charge } = await setup(t, null, false);
  await guest(charge, 409);
  const manual = {
    booking: book,
    action: 'manual',
    cents: 32100,
    fee: 100,
    method: 'BANK',
    date: today,
    reference: 'Extrato-1',
  };
  await admin(manual);
  await admin({ ...manual, cents: 500 }, 409);
  const m = (await full()).moves[0];
  assert.equal(entries([m])[0].signed, 32000);
  const line = { id: m.id, cents: 32000, date: today, ref: 'Banco-123', side: 'settled' };
  await guest({ action: 'match', lines: [line] }, 403);
  await admin({ action: 'match', lines: [line, line] }, 409);
  assert.equal((await full()).moves[0].bankRef, null);
  await admin({ action: 'match', lines: [{ ...line, cents: 31000 }] }, 409);
  await admin({ action: 'match', lines: [line] });
  assert.equal((await full()).moves[0].bankRef, line.ref);
  await admin({ action: 'unmatch', ...line });
  await guest({}, 200, 'bookings/' + book + '/cancel');
  assert.equal((await full()).excess, 32100);
  await admin({ action: 'refund', id: m.id, cents: m.cents, reason: 'Comprovante 232' });
  const row = await full();
  assert.equal(row.refunded, 32100);
  assert.equal(row.excess, 0);
  assert.equal(row.due, 0);
  assert.equal(entries(row.moves)[1].signed, -32100);
});

function fakeApi(mode = 'sandbox') {
  const secret = randomUUID();
  const env = {
    NOSTAY_PAYMENTS: mode,
    ASAAS_API_KEY: randomUUID(),
    ASAAS_WEBHOOK_TOKEN: secret,
    NOSTAY_ENABLE_TRANSFERS: 'yes',
  };
  let remote = {},
    fails = false;
  const gateway = provider(env, async (url, init) => {
    const path = new URL(url).pathname;
    const b = init.body ? JSON.parse(init.body) : {};
    assert.equal(init.headers.access_token, env.ASAAS_API_KEY);
    if (path.endsWith('/customers'))
      return Response.json(init.method === 'GET' ? { data: [] } : { id: 'cus_test' });
    if (path.endsWith('/pixQrCode')) return Response.json({ payload: 'test', encodedImage: 'img' });
    if (path.endsWith('/refund')) remote.status = 'REFUNDED';
    if (path === '/v3/transfers') remote = { ...b, id: 'transfer-1', status: 'PENDING' };
    if (path === '/v3/payments') {
      if (init.method === 'GET') return Response.json({ data: [remote] });
      remote = {
        ...b,
        id: 'pay_qa',
        status: 'PENDING',
        netValue: b.value - 1,
        invoiceUrl: 'https://sandbox.asaas.com/i/test',
      };
      if (fails) throw Error('timeout');
    }
    return Response.json(remote);
  });
  return {
    gateway,
    secret,
    remote: () => remote,
    fail: () => {
      fails = true;
    },
  };
}

test('Asaas simulado, Pix, token do webhook, reconsulta, repetição, valor divergente e estorno', async (t) => {
  const mock = fakeApi();
  const { guest, admin, full, charge, base } = await setup(t, mock.gateway);
  await guest(charge);
  const m = (await full()).moves[0];
  assert.equal(m.mode, 'sandbox');
  assert.equal((await guest({ action: 'pix', id: m.id })).payload, 'test');
  await guest({ action: 'simulate', id: m.id }, 409);
  const webhook = async (token) =>
    (
      await fetch(base + 'webhooks/asaas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'asaas-access-token': token },
        body: JSON.stringify({
          event: 'PAYMENT_RECEIVED',
          payment: { id: m.remote, status: 'RECEIVED' },
        }),
      })
    ).status;
  assert.equal(await webhook('invalid'), 403);
  assert.equal(await webhook(mock.secret), 200);
  assert.equal((await full()).received, 0);
  mock.remote().status = 'CONFIRMED';
  await webhook(mock.secret);
  assert.equal((await full()).confirmed, 12930);
  mock.remote().status = 'RECEIVED';
  mock.remote().value++;
  assert.equal(await webhook(mock.secret), 502);
  mock.remote().value = 129.3;
  assert.equal(await webhook(mock.secret), 200);
  assert.equal(await webhook(mock.secret), 200);
  assert.equal((await full()).received, 12930);
  assert.equal((await full()).fees, 100);
  assert.equal((await full()).moves.length, 1);
  await admin({ action: 'refund', id: m.id, cents: m.cents, reason: 'Teste de devolução' });
  assert.equal((await full()).refunded, 12930);
});
test('timeout fica em revisão e recupera a cobrança pela referência sem emitir outra', async (t) => {
  const mock = fakeApi();
  const { guest, full, charge } = await setup(t, mock.gateway);
  mock.fail();
  await guest(charge, 502);
  await guest(charge, 409);
  const row = await full();
  assert.equal(row.review, true);
  await guest({ action: 'sync', id: row.moves[0].id });
  assert.equal((await full()).moves[0].remote, 'pay_qa');
});
test('adaptador com rede simulada, cartão hospedado, baixa e transferência Pix após checkout', async (t) => {
  const mock = fakeApi('live');
  const { guest, admin, full, charge, checkOut } = await setup(t, mock.gateway, false);
  await guest({ ...charge, cents: 43101, method: 'CREDIT_CARD', part: 'total' });
  const m = (await full()).moves[0];
  assert.ok(m.link);
  assert.equal(asaasState(m, { ...mock.remote(), invoiceUrl: 'https://example.com/' }).link, null);
  mock.remote().status = 'RECEIVED';
  await guest({ action: 'sync', id: m.id });
  checkOut();
  const row = await full();
  const data = {
    action: 'payout',
    owner: 3,
    booking: row.id,
    cents: row.share,
    key: 'test@example.test',
    type: 'EMAIL',
  };
  await admin(data, 409);
  await admin({ ...data, confirm: row.id.slice(0, 8) });
  assert.equal((await full()).paidOut, 0);
  mock.remote().status = 'DONE';
  await admin({ action: 'sync', id: (await full()).moves[0].id });
  assert.equal((await full()).paidOut, row.share);
});
test('prévia de extrato confere valor líquido, sinal, data, ID e referências repetidas', () => {
  const lines = [
    { id: 'a1', signed: 4210, side: 'settled', remote: 'abc' },
    { id: 'b1', signed: -100, side: 'settled' },
  ];
  const rows = previewStatement(
    [
      '"data";"referencia";"valor";"id"',
      today + ';Banco-1;42,10;abc',
      today + ';Banco-2;42,10;a1',
      today + ';Banco-1;-1;b1',
      today + ';Banco-3;1;b1',
      '2026-02-30;Banco-4;-1;b1',
      today + ';Banco-5;-1.00;b1',
    ].join('\n'),
    lines,
  );
  assert.deepEqual(
    rows.map((r) => r.ok),
    [true, false, false, false, false, true],
  );
  assert.equal(rows[0].id, 'a1');
  assert.throws(() => previewStatement('outras;colunas', lines));
});
