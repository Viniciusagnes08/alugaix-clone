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
import { geocoder } from '../geo.js';
import { addDays, todayISO } from '../src/rules.js';

const picture = (n) =>
  'data:image/jpeg;base64,' + readFileSync(new URL('../public/images/stay-' + n + '.jpg', import.meta.url), 'base64');

test('edição completa do anúncio preserva o que o dono não controla', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-edit-'));
  const file = join(folder, 'test.sqlite');
  const place = { display_name: 'Lisboa, Portugal', lat: '38.71667', lon: '-9.13333', address: { city: 'Lisboa', suburb: 'Chiado', country_code: 'pt' } };
  const store = createApi(file, null, { geo: { wait: 0, fetcher: async () => new Response(JSON.stringify([place])) } });
  const app = express();
  app.use('/api', store.api);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const db = new DatabaseSync(file);
  t.after(async () => {
    db.close();
    server.close();
    await once(server, 'close');
    store.close();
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
      return data;
    };
  }
  const owner = client(), other = client();
  await other('places?q=Lisboa', undefined, 401);
  await owner('register', { name: 'Dona', email: 'dona@example.org', password: randomUUID() }, 200);
  await other('register', { name: 'Outro', email: 'outro@example.org', password: randomUUID() }, 200);
  await owner('places?q=Li', undefined, 400);
  assert.deepEqual((await owner('places?q=Lisboa', undefined, 200)).rows, [
    { label: 'Lisboa, Portugal', lat: 38.717, lng: -9.133, country: 'PT', city: 'Lisboa', area: 'Chiado' },
  ]);

  const listing = {
    name: 'Casa da Dona', country: 'PT', city: 'Lisboa', area: 'Chiado', description: 'Perto do rio e do elétrico',
    guests: 3, beds: 2, rooms: 1, baths: 1, price: 90, cleaning: 10, lat: 38.717, lng: -9.133, features: ['Wi-Fi'],
  };
  const { id } = await owner('listings', { ...listing, photos: [1, 2, 3, 4, 5].map(picture), terms: 1 }, 201);
  const mine = async () => (await owner('state')).list.find((s) => s.id === id);
  // Approved by the team, with a special rate already set.
  const start = addDays(todayISO(), 20);
  await owner('listings/' + id + '/calendar', { mode: 'rate', start, end: addDays(start, 1), price: 150 }, 200);
  db.prepare("UPDATE listings SET paused=0,data=json_remove(data,'$.review') WHERE id=?").run(id);
  const before = await mine();

  const route = 'listings/' + id;
  await other(route, { ...listing, photos: before.photos }, 404);
  await owner(route, { ...listing, photos: before.photos.slice(0, 4) }, 400);
  // Photos of another listing are not accepted by address.
  await owner(route, { ...listing, photos: [...before.photos.slice(0, 4), '/images/stay-1.jpg'] }, 400);

  const photos = [before.photos[2], picture(6), before.photos[0], before.photos[1], before.photos[3]];
  const edited = await owner(route, { ...listing, name: 'Casa nova', price: 95, features: ['TV', 'Piscina'], photos, review: false, rating: 5, demo: true }, 200);
  assert.equal(edited.review, false);
  const after = await mine();
  assert.equal(after.name, 'Casa nova');
  assert.deepEqual(after.features, ['TV', 'Piscina']);
  assert.equal(after.image, before.photos[2]);
  assert.equal(after.photos[2], before.photos[0]);
  assert.equal(after.rates[start], 150);
  assert.equal(after.rating, 0);
  assert.equal(after.demo, undefined);
  assert.equal(after.paused, false);
  assert.equal((await fetch(base + before.photos[4])).status, 404);
  assert.equal((await fetch(base + after.photos[1])).status, 200);

  // The capacity cannot fall below a confirmed booking.
  await other('bookings', { stayId: id, start, end: addDays(start, 1), guests: 3, total: 160, terms: 1 }, 201);
  await owner(route, { ...listing, guests: 2, photos: after.photos }, 409);

  // A new address goes back to the team.
  const moved = await owner(route, { ...listing, city: 'Porto', lat: 41.15, lng: -8.61, photos: after.photos }, 200);
  assert.equal(moved.review, true);
  assert.equal((await mine()).paused, true);
  assert.equal((await other('state')).list.some((s) => s.id === id), false);
});

test('busca de endereço usa cache, uma consulta por vez e recusa falhas', async () => {
  let calls = 0, running = 0;
  const search = geocoder({
    wait: 0,
    fetcher: async (url) => {
      calls++;
      assert.equal(++running, 1);
      await new Promise((ok) => setTimeout(ok, 5));
      running--;
      return url.includes('erro') ? new Response('', { status: 500 }) : new Response('[]');
    },
  });
  await Promise.all([search('Roma'), search('roma'), search('Paris')]);
  assert.equal(calls, 2);
  await assert.rejects(search('erro'));
  await assert.rejects(search('erro'));
  assert.equal(calls, 4);
});
