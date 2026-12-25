import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { catalog } from '../message-texts.js';
import { migrateAutomation } from '../automation.js';
import { baseTexts } from '../terms-text.js';
import { hourText } from '../src/policies.js';
import { zoned } from '../src/rules.js';
import { world, today } from './world.js';

test('termos: página pública, dados da empresa só depois de informados e versão nova a cada mudança', async (t) => {
  const { db, anon, master, helper, guest } = await world(t);
  const first = await anon('terms?lang=pt');
  assert.equal(first.version, 1);
  assert.ok(!/\{\w+\}/.test(first.text) && first.text.includes('7 dias depois de reservar'));
  assert.ok((await anon('terms?lang=en')).text.includes('within 7 days of booking'));
  await helper('admin/site', undefined, 403);
  await helper('admin/site', { action: 'withdrawal', days: 0 }, 403);
  await master('admin/site', { action: 'company', name: 'X', document: '', address: '', email: '' }, 400);
  await master('admin/site', { action: 'company', name: 'Vemora Exemplo Ltda', document: '00.000.000/0001-00', address: 'Rua das Flores, 10, Toledo', email: 'contato@example.org' });
  const second = await anon('terms?lang=es');
  assert.equal(second.version, 2);
  assert.ok(second.text.includes('Vemora Exemplo Ltda'));
  // Saving the same data again is not a new version.
  await master('admin/site', { action: 'withdrawal', days: 7 });
  assert.equal((await anon('state')).terms, 2);
  await master('admin/site', { action: 'withdrawal', days: 0 });
  assert.ok(!(await anon('terms')).text.includes('dias depois de reservar'));
  await master('admin/site', { action: 'terms', pt: 'curto', en: 'x', es: 'x' }, 400);
  await master('admin/site', { action: 'terms', pt: baseTexts.pt + '\n\nMais uma linha.', en: baseTexts.en, es: baseTexts.es });
  const panel = await master('admin/site');
  assert.deepEqual([panel.version, panel.standard, panel.history.length, panel.withdrawal], [4, false, 4, 0]);
  // The older acceptance no longer counts for a new booking.
  const body = { stayId: 1, start: today, end: '', guests: 1, total: 1, terms: 1 };
  await guest('bookings', body, 400);
  assert.equal(db.prepare('SELECT count(*) AS n FROM terms_accepted').get().n, 0);
});

test('criar a conta guarda a versão dos termos mostrada na tela', async (t) => {
  const { db, client } = await world(t);
  const person = { name: 'Nova', email: 'nova@example.test', password: 'senha-forte-123' };
  await client()('register', { ...person, terms: 1 });
  await client()('register', { ...person, email: 'velha@example.test', terms: 9 });
  assert.deepEqual(db.prepare('SELECT version,context FROM terms_accepted').all().map((r) => ({ ...r })), [{ version: 1, context: 'account' }]);
});

test('regras da casa: horários válidos, política conhecida e histórico das mudanças', async (t) => {
  const { host, db, anon } = await world(t);
  const picture = (n) => 'data:image/jpeg;base64,' + readFileSync(new URL('../public/images/stay-' + n + '.jpg', import.meta.url), 'base64');
  const listing = {
    name: 'Chalé', country: 'BR', city: 'Gramado', area: 'Centro', description: 'Lareira e vista para o vale', guests: 2, beds: 1, rooms: 1, baths: 1,
    price: 300, cleaning: 0, lat: -29.37, lng: -50.87, features: [], photos: [1, 2, 3, 4, 5].map(picture), terms: 1,
  };
  await host('listings', { ...listing, terms: undefined }, 409);
  await host('listings', { ...listing, cancellation: 'constructor' }, 400);
  await host('listings', { ...listing, house: { checkin: '15:10' } }, 400);
  await host('listings', { ...listing, house: { checkin: '16:00', until: '16:00' } }, 400);
  const { id } = await host('listings', { ...listing, cancellation: 'strict', house: { checkin: '16:00', until: '22:00', checkout: '11:00', smoking: 'sim', parties: true, children: false, quiet: '22:00', note: '  Tire os sapatos.  ', extra: 1 } }, 201);
  const saved = (await host('state')).list.find((s) => s.id === id);
  assert.equal(saved.cancellation, 'strict');
  assert.deepEqual(saved.house, { checkin: '16:00', until: '22:00', checkout: '11:00', children: false, smoking: false, parties: true, quiet: '22:00', note: 'Tire os sapatos.' });
  const { terms, ...edit } = listing;
  await host('listings/' + id, { ...edit, photos: saved.photos, cancellation: 'moderate', house: saved.house });
  assert.match(db.prepare("SELECT reason FROM activity WHERE action='Anúncio editado'").get().reason, /Política de cancelamento/);
  assert.equal((await anon('state')).list.some((s) => s.id === id), false);
});

test('horários aparecem do jeito de cada idioma e respeitam o relógio do lugar', () => {
  assert.deepEqual(['pt', 'en', 'es'].map((l) => hourText('15:00', l)), ['15h', '3 pm', '15 h']);
  assert.deepEqual(['pt', 'en', 'es'].map((l) => hourText('11:30', l)), ['11h30', '11:30 am', '11:30 h']);
  assert.equal(new Date(zoned('2027-01-10', '15:00')).toISOString(), '2027-01-10T18:00:00.000Z');
  assert.equal(new Date(zoned('2027-07-10', '15:00', 'Europe/Lisbon')).toISOString(), '2027-07-10T14:00:00.000Z');
  assert.equal(new Date(zoned('2027-03-28', '12:00', 'Europe/Lisbon')).toISOString(), '2027-03-28T11:00:00.000Z');
  assert.equal(new Date(zoned('2027-01-10', '10:00', 'Asia/Tokyo')).toISOString(), '2027-01-10T01:00:00.000Z');
});

test('textos padrão antigos acompanham a versão nova e os alterados no painel ficam como estão', async (t) => {
  const { db } = await world(t);
  const old = 'Sua entrada em {imovel} está prevista para {entrada}, a partir das 15h. Consulte as orientações em Minhas viagens.';
  db.prepare("UPDATE routines SET body=? WHERE kind='checkin'").run(old);
  db.prepare("UPDATE routines SET body='Meu texto' WHERE kind='checkout'").run();
  migrateAutomation(db);
  assert.equal(db.prepare("SELECT body FROM routines WHERE kind='checkin'").get().body, catalog.checkin.body);
  assert.equal(db.prepare("SELECT body FROM routines WHERE kind='checkout'").get().body, 'Meu texto');
  assert.ok(catalog.checkin.body.includes('{checkin}') && catalog.checkout.body.includes('{checkout}'));
  assert.ok(db instanceof DatabaseSync);
});
