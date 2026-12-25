// A running API with a few people and listings, shared by the newer tests.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createApi } from '../api.js';
import { addDays, todayISO } from '../src/rules.js';

export const today = todayISO();
export const dayMs = 86400000;
// 1 master, 2 guest, 3 host of listing 1, 4 another guest, 5 administrator with a few modules.
export async function world(t, options = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'vemora-')),
    file = join(folder, 'test.sqlite');
  const store = createApi(file, null, { env: { NOSTAY_MFA_KEY: 'ab'.repeat(32), NOSTAY_PUBLIC_URL: 'https://vemora.example' }, ...options });
  const db = new DatabaseSync(file),
    app = express();
  app.use('/api', store.api);
  options.extend?.(app, store);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    store.close();
    db.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const client = (cookie = '') => async (route, body, expected = 200, headers = {}) => {
    const r = await fetch(origin + '/api/' + route, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Nostay': '1', cookie, ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json();
    assert.equal(r.status, expected, route + ' ' + JSON.stringify(data).slice(0, 300));
    return data;
  };
  const people = ['Vera Master', 'Bruno Melo', 'Ana Lima', 'Caio Souza', 'Rita Apoio'].map((name, i) => {
    const id = i + 1,
      token = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    db.prepare("INSERT INTO users(id,email,name,salt,hash,admin,master,grants) VALUES(?,?,?,'test',randomblob(64),?,?,?)").run(
      id, id + '@example.test', name, +(id === 1 || id === 5), +(id === 1), '["reservas","financeiro","imoveis"]',
    );
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 600000);
    return client('nostay=' + token);
  });
  const change = (id, part) => {
    const data = { ...JSON.parse(db.prepare('SELECT data FROM listings WHERE id=?').get(id).data), ...part };
    db.prepare('UPDATE listings SET data=? WHERE id=?').run(JSON.stringify(data), id);
    return data;
  };
  db.prepare('UPDATE listings SET owner=3 WHERE id=1').run();
  db.prepare('DELETE FROM bookings WHERE stayId=1').run();
  change(1, { demo: false, price: 200, cleaning: 80, rates: {}, name: 'Casa do Lago' });
  const [master, guest, host, other, helper] = people;
  // A booking made some days ago, straight in the database, with its price breakdown.
  function book({ user = 2, stay = 1, start = 0, nights = 3, ago = 0, total = 680, price = { total, cleaning: 80, first: 200 } } = {}) {
    const id = randomUUID();
    db.prepare('INSERT INTO bookings(id,stayId,user,start,end,guests,total,created) VALUES(?,?,?,?,?,2,?,?)').run(
      id, stay, user, addDays(today, start), addDays(today, start + nights), total, Date.now() - ago * dayMs,
    );
    db.prepare('UPDATE booking_rules SET price=? WHERE booking=?').run(JSON.stringify(price), id);
    return id;
  }
  let receipts = 0;
  const pay = (booking, cents, method = 'BANK') =>
    master('finance', { action: 'manual', booking, method, cents, fee: 0, date: today, reference: 'Recibo ' + ++receipts });
  const account = async (id) => (await master('finance?admin=1')).accounts.find((a) => a.id === id);
  return { store, db, origin, client, anon: client(), master, guest, host, other, helper, book, pay, account, change };
}
