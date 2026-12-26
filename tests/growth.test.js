import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/rules.js';
import { world, today } from './world.js';

const offer = { action: 'founders', on: true, commission: 5, months: 6, seats: 2 };
const count = (w, step) => w.db.prepare('SELECT coalesce(sum(n),0) n FROM visit_counts WHERE step=?').get(step).n;

test('Instagram e oferta de fundadores só aparecem depois que o master define', async (t) => {
  const w = await world(t);
  assert.deepEqual((await w.anon('state')).site, { instagram: '', founders: null });
  await w.helper('admin/growth', { action: 'instagram', handle: 'vemorahost' }, 403);
  await w.master('admin/growth', { action: 'instagram', handle: 'https://www.instagram.com/vemora.host/?hl=pt' });
  await w.master('admin/growth', { action: 'instagram', handle: 'javascript:alert(1)' }, 400);
  await w.master('admin/growth', { ...offer, commission: 11 }, 400);
  await w.master('admin/growth', offer);
  assert.deepEqual((await w.anon('state')).site, { instagram: 'vemora.host', founders: { commission: 5, standard: 10, months: 6, left: 2 } });
  await w.master('admin/growth', { action: 'instagram', handle: '' });
  assert.equal((await w.anon('state')).site.instagram, '');
});

test('fundador garante a comissão ao enviar o anúncio, o prazo conta da publicação e depois volta ao padrão', async (t) => {
  const w = await world(t);
  await w.master('admin/growth', offer);
  w.store.growth.join(3);
  w.store.growth.join(3);
  // Switching the offer off keeps what was promised.
  await w.master('admin/growth', { ...offer, on: false });
  assert.equal((await w.anon('state')).site.founders, null);
  const rate = () => w.db.prepare('SELECT commission FROM current_terms WHERE id=1').get().commission;
  assert.equal(rate(), 500);
  w.store.growth.start(3);
  const { until } = w.db.prepare('SELECT until FROM founders WHERE user=3').get();
  assert.ok(until > addDays(today, 175) && until < addDays(today, 190));
  assert.deepEqual((await w.host('state')).user.founder, { commission: 5, until });
  const booking = w.book({ start: 5 });
  w.db.prepare('UPDATE founders SET until=? WHERE user=3').run(addDays(today, -2));
  assert.equal(rate(), 1000);
  assert.equal(w.db.prepare('SELECT commission FROM contracts WHERE booking=?').get(booking).commission, 500);
  w.store.growth.join(4);
  assert.equal(w.db.prepare('SELECT count(*) n FROM founders').get().n, 1);
});

test('vagas de fundador acabam', async (t) => {
  const w = await world(t);
  await w.master('admin/growth', { ...offer, seats: 1 });
  w.store.growth.join(3);
  w.store.growth.join(4);
  assert.equal(w.db.prepare('SELECT count(*) n FROM founders').get().n, 1);
  assert.equal((await w.anon('state')).site.founders, null);
});

test('visitas são somadas sem guardar quem visitou', async (t) => {
  const w = await world(t);
  const go = (client, body, status = 200, headers = {}) => client('visit', body, status, headers);
  await go(w.anon, { step: 'visit', source: 'instagram' });
  await go(w.anon, { step: 'stay', source: 'instagram', stay: 1 });
  await go(w.anon, { step: 'stay', source: 'instagram', stay: 1 });
  await go(w.anon, { step: 'visit', source: 'site-inventado' });
  await go(w.master, { step: 'visit', source: 'direto' });
  await go(w.anon, { step: 'visit', source: 'google' }, 200, { 'user-agent': 'Googlebot/2.1' });
  await go(w.anon, { step: 'invadir', source: 'direto' }, 400);
  await go(w.anon, { step: 'stay', source: 'direto', stay: 999 }, 400);
  assert.deepEqual([count(w, 'visit'), count(w, 'stay')], [2, 2]);
  const columns = w.db.prepare('PRAGMA table_info(visit_counts)').all().map((c) => c.name);
  assert.deepEqual(columns, ['day', 'step', 'source', 'stay', 'n']);
  const page = await w.master('admin/visits?days=30');
  assert.equal(page.steps.visit, 2);
  assert.deepEqual(page.sources.find((s) => s.source === 'instagram'), { source: 'instagram', visit: 1, stay: 2, reserve: 0, host: 0, listed: 0 });
  assert.deepEqual(page.stays[0], { id: 1, name: 'Casa do Lago', views: 2 });
  await w.host('admin/visits', undefined, 403);
});

test('lista de espera avisa uma vez quando a cidade ganha o primeiro anúncio e apaga o contato', async (t) => {
  const sent = [];
  const w = await world(t);
  w.store.channels.announce = async (to, m) => (sent.push([to, m.link, m.title]), { state: 'accepted' });
  const ask = { city: ' são  LUÍS ', country: 'BR', email: 'Leitor@Exemplo.com', consent: true, lang: 'en' };
  await w.anon('waitlist', { ...ask, consent: false }, 400);
  await w.anon('waitlist', { ...ask, email: 'nada' }, 400);
  await w.anon('waitlist', ask, 201);
  await w.anon('waitlist', ask, 201);
  await w.anon('waitlist', { ...ask, email: 'outro@exemplo.com', country: 'PT' }, 201);
  await w.store.run();
  assert.equal(sent.length, 0);
  assert.deepEqual((await w.master('admin/visits')).cities.map((c) => [c.city, c.country, c.n]), [['são LUÍS', 'BR', 1], ['são LUÍS', 'PT', 1]]);
  w.change(1, { city: 'São Luís', country: 'BR' });
  await w.store.run();
  await w.store.run();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'leitor@exemplo.com');
  assert.match(sent[0][1], /\/buscar\?cidade=S%C3%A3o\+Lu%C3%ADs&pais=BR/);
  assert.match(sent[0][2], /São Luís/);
  assert.equal(w.db.prepare('SELECT count(*) n FROM city_waitlist').get().n, 1);
  await w.anon('waitlist', ask, 409);
});

test('sem e-mail ligado o contato espera, e some depois de um ano', async (t) => {
  let now = Date.now();
  const w = await world(t, { clock: () => now });
  await w.anon('waitlist', { city: w.change(1, {}).city + 'x', country: 'BR', email: 'a@exemplo.com', consent: true }, 201);
  w.change(1, { city: w.change(1, {}).city + 'x' });
  await w.store.run();
  assert.equal(w.db.prepare('SELECT count(*) n FROM city_waitlist').get().n, 1);
  now += 366 * 86400000;
  await w.store.run();
  assert.equal(w.db.prepare('SELECT count(*) n FROM city_waitlist').get().n, 0);
});
