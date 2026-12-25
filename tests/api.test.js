import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { createApi } from '../api.js';
import { addDays, todayISO } from '../src/rules.js';

test('contas, imóvel, fotos, disputa por datas e persistência', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-test-'));
  let base, server, store;
  async function open() {
    store = createApi(join(folder, 'test.sqlite'));
    const app = express();
    app.use('/api', store.api);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  async function close() {
    server.close();
    await once(server, 'close');
    store.close();
  }
  await open();
  t.after(async () => {
    await close();
    rmSync(folder, { recursive: true, force: true });
  });
  function client() {
    let cookie = '';
    return async (route, body, status) => {
      const res = await fetch(base + '/api/' + route, {
        headers: { cookie, 'Content-Type': 'application/json', 'X-Nostay': '1' },
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
      });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      const data = await res.json();
      if (status) assert.equal(res.status, status, route + ' ' + (data.error || ''));
      return { ...data, status: res.status };
    };
  }
  const owner = client(),
    a = client(),
    b = client(),
    anon = client();
  const user = { name: 'Viajante', email: 'teste@example.org', password: randomUUID() };
  const initial = await anon('state', undefined, 200);
  assert.equal(initial.list.length, 8);
  assert.equal(initial.user, null);
  await anon('bookings', {}, 401);
  await owner('register', { ...user, email: 'host@example.org' }, 200);
  await a('register', user, 200);
  await b('register', user, 409);
  await b('register', { ...user, email: 'b@example.org' }, 200);
  await a('logout', {}, 200);
  assert.equal((await a('state')).user, null);
  await a('login', { ...user, password: randomUUID() }, 401);
  await a('login', user, 200);
  const listing = {
    name: 'Loft teste',
    country: 'BR',
    city: 'Toledo',
    area: 'Centro',
    description: 'Vista para o lago',
    guests: 3,
    beds: 2,
    rooms: 1,
    baths: 1,
    price: 90.25,
    cleaning: 10,
    lat: -24.723,
    lng: -53.742,
    features: ['Wi-Fi'],
    terms: initial.terms,
  };
  await owner('listings', { ...listing, photos: ['data:image/jpeg;base64,AA=='] }, 400);
  const photos = [1, 2, 3, 4, 5].map(
    (n) =>
      'data:image/jpeg;base64,' +
      readFileSync(new URL('../public/images/stay-' + n + '.jpg', import.meta.url), 'base64'),
  );
  await owner('listings', { ...listing, photos: photos.slice(0, 4) }, 400);
  const created = await owner('listings', { ...listing, photos }, 201);
  const { id } = created;
  assert.equal(created.review, true);
  assert.equal((await a('state')).list.some((s) => s.id === id), false);
  const saved = (await owner('state')).list.at(-1);
  assert.equal(saved.mine, true);
  assert.equal(saved.review, true);
  // A equipe aprova o anúncio antes de ele receber reservas.
  const approval = new DatabaseSync(join(folder, 'test.sqlite'));
  approval
    .prepare("UPDATE listings SET paused=0,data=json_remove(data,'$.review') WHERE id=?")
    .run(id);
  approval.close();
  assert.equal(saved.photos.length, 5);
  assert.equal(saved.image, saved.photos[0]);
  assert.equal((await fetch(base + saved.image)).headers.get('content-type'), 'image/webp');
  const start = addDays(todayISO(), 45),
    end = addDays(start, 3);
  const payload = { stayId: id, start, end, guests: 2, total: 280.75, terms: initial.terms };
  const calendar = 'listings/' + id + '/calendar';
  await a(calendar, { mode: 'block', start, end }, 404);
  await owner(calendar, { mode: 'block', start, end }, 200);
  assert.deepEqual((await a('state')).blocks, []);
  await a('bookings', payload, 409);
  const blockId = (await owner('state')).blocks[0].id;
  await owner(calendar, { mode: 'release', blockId }, 200);
  await owner(calendar, { mode: 'rate', start, end, price: 80 }, 200);
  assert.equal((await a('state')).list.at(-1).rates[start], 80);
  await a('bookings', payload, 409);
  await owner(calendar, { mode: 'reset', start, end }, 200);
  await a('bookings', { ...payload, guests: 4 }, 400);
  await a('bookings', { ...payload, end: start }, 400);
  await a('bookings', { ...payload, total: 1 }, 409);
  const result = await Promise.all([a('bookings', payload), b('bookings', payload)]);
  assert.deepEqual(result.map((r) => r.status).sort(), [201, 409]);
  const [winner, loser] = result[0].status === 201 ? [a, b] : [b, a];
  const booking = result.find((r) => r.status === 201);
  await close();
  await open();
  const state = await winner('state');
  assert.equal(state.mine.length, 1);
  assert.equal(state.mine[0].id, booking.id);
  assert.equal(state.list.at(-1).mine, false);
  assert.equal(state.list.at(-1).image, saved.image);
  assert.deepEqual(
    state.ranges.filter((r) => r.stayId === id),
    [{ stayId: id, start, end }],
  );
  assert.deepEqual((await loser('state')).mine, []);
  await owner(calendar, { mode: 'block', start, end }, 409);
  await owner(calendar, { mode: 'release', blockId: booking.id }, 404);
  const cancel = 'bookings/' + booking.id + '/cancel';
  await loser(cancel, {}, 409);
  await winner(cancel, {}, 200);
  assert.equal((await winner('state')).mine[0].cancelled, 1);
  await loser('bookings', payload, 201);
});
