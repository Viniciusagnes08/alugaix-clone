import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createApi } from '../api.js';
import { tokenHash } from '../admin.js';
import { metrics, occupancy, csvText } from '../src/reports.js';
import { todayISO, addDays, quote } from '../src/rules.js';
import { filterStays, readFilters } from '../src/booking.js';

test('ocupação recorta noites na virada do mês e receita segue o check-in', () => {
  const list = [{ id: 1 }, { id: 2 }];
  const rows = [
    { stayId: 1, user: 1, start: '2027-01-30', end: '2027-02-02', total: 300 },
    { stayId: 1, user: 2, start: '2027-02-02', end: '2027-02-08', total: 531.39 },
    { stayId: 2, start: '2027-02-01', end: '2027-02-03' },
    { stayId: 2, user: 3, start: '2027-02-02', end: '2027-02-04', total: 88.22, cancelled: 1 },
    { stayId: 1, user: 1, start: '2027-01-22', end: '2027-02-01', total: 900, cancelled: 1 },
  ];
  const { totals, days } = metrics(list, rows, '2027-02-01', '2027-02-03');
  assert.deepEqual(totals, {
    arrivals: 1,
    cancelled: 1,
    capacity: 6,
    occupied: 3,
    blocked: 2,
    free: 1,
    cents: 53139,
    voidCents: 8822,
  });
  assert.equal(occupancy(totals), '75%');
  assert.deepEqual(
    days.map((d) => d.cents),
    [0, 53139, 0],
  );
  assert.equal(occupancy(metrics([list[1]], rows, '2027-02-01', '2027-02-01').totals), '—');
  assert.throws(() => metrics([], [], '2027-02-02', '2027-02-01'));
});
test('CSV separa colunas, escapa aspas e neutraliza fórmulas', () => {
  assert.equal(csvText([['a;b', '"oi"', ' =1+1', '@abc']]), '\ufeff"a;b";"""oi""";"\' =1+1";"\'@abc"');
});
test('acesso administrativo, convites, reservas e permissões com persistência', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-admin-')),
    file = join(folder, 'old.sqlite');
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,salt TEXT NOT NULL,hash BLOB NOT NULL);INSERT INTO users VALUES(15,'existing@example.test','Conta original','abc',randomblob(64));",
  );
  const store = createApi(file),
    app = express();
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
  function client() {
    let cookie = '';
    return async (route, body, expected = 200) => {
      const r = await fetch(base + route, {
        method: body ? 'POST' : 'GET',
        headers: { cookie, 'Content-Type': 'application/json', 'X-Nostay': '1' },
        body: body ? JSON.stringify(body) : undefined,
      });
      cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      const data = await r.json();
      assert.equal(r.status, expected, route + ' ' + (data.error || ''));
      return data;
    };
  }
  const admin = client(),
    guest = client(),
    owner = client();
  const credentials = { name: 'Operador', email: 'ops@example.test', password: randomUUID(), admin: 1 };
  await guest('admin', null, 401);
  await admin('register', credentials);
  await admin('admin', null, 403);
  await admin('admin/activate', { code: 'invalid' }, 403);
  const code = randomUUID();
  db.prepare('INSERT INTO activation VALUES(1,?,?)').run(tokenHash(code), Date.now() + 30000);
  await admin('admin/activate', { code });
  const state = await admin('admin');
  assert.ok(state.people.some((p) => p.name === 'Conta original' && p.id === 15 && !p.admin));
  assert.ok(state.people.every((p) => !('hash' in p) && !('salt' in p)));
  const self = state.people.find((p) => p.admin);
  await admin('admin/people', { ...self, admin: false, disabled: false }, 409);
  await guest('register', { name: 'Visitante', email: 'guest@example.test', password: randomUUID() });
  await guest('admin/activate', { code }, 403);
  await guest('admin', null, 403);
  await guest('admin/listings', { id: 1 }, 403);
  const user = (await guest('state')).user.id;
  const info = { name: 'Anfitrião', host: true, email: 'host@example.test' };
  const first = await admin('admin/invite', info);
  const host = (await admin('admin')).people.find((p) => p.email === info.email);
  assert.ok(host.pending && host.host);
  const second = await admin('admin/invite', { id: host.id });
  const accept = { email: info.email, code: first.code, password: randomUUID() };
  await owner('accept', accept, 403);
  accept.code = second.code;
  await owner('accept', accept);
  await owner('accept', accept, 403);
  const stay = { ...state.listings[0], owner: host.id, paused: true };
  await admin('admin/listings', stay);
  const listings = (await owner('state')).list;
  assert.ok(listings[0].mine);
  assert.ok(!filterStays(listings, readFilters('')).some((x) => x.id === 1));
  const start = todayISO(),
    end = addDays(start, 2);
  const booking = {
    mode: 'create',
    user,
    stayId: 1,
    start,
    end,
    guests: 2,
    total: quote(stay, start, end).total,
  };
  await guest('bookings', booking, 400);
  await admin('admin/listings', { ...stay, paused: false });
  await admin('admin/bookings', booking);
  await admin('admin/bookings', booking, 409);
  const id = (await guest('state')).mine[0].id;
  await admin('admin/bookings', { ...booking, id, mode: 'edit', guests: 1 });
  assert.equal((await guest('state')).mine[0].guests, 1);
  await admin('admin/bookings', { mode: 'departure', id }, 409);
  await admin('admin/bookings', { mode: 'arrival', id });
  await guest('bookings/' + id + '/cancel', {}, 409);
  await admin('admin/bookings', { mode: 'departure', id });
  await admin('admin/bookings', { mode: 'cancel', id, reason: 'Teste' }, 409);
  const next = { ...booking, start: addDays(start, 40), end: addDays(start, 42) };
  await admin('admin/bookings', next);
  const more = (await guest('state')).mine[0];
  await admin('admin/bookings', { mode: 'cancel', id: more.id, reason: 'solicitação' });
  assert.equal((await guest('state')).mine[0].cancelled, 1);
  await admin('admin/people', {
    ...info,
    id: host.id,
    disabled: true,
    admin: false,
    notes: 'Reservado à equipe',
  });
  assert.equal((await owner('state')).user, null);
  await owner('login', accept, 401);
  assert.ok(!JSON.stringify(await guest('state')).includes('Reservado à equipe'));
  assert.ok((await admin('admin')).log.some((r) => r.reason === 'solicitação · Nada foi pago'));
  const reopened = createApi(file);
  reopened.close();
  assert.equal(db.prepare('SELECT count(*) as n FROM users WHERE admin=1').get().n, 1);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});
