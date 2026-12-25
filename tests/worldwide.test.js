import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countries, countryName, countryOf, placeName, todayAt, zoneOf } from '../src/places.js';
import { filterStays, readFilters, searchURL } from '../src/booking.js';
import { world } from './world.js';

const picture = (n) => 'data:image/jpeg;base64,' + readFileSync(new URL('../public/images/stay-' + n + '.jpg', import.meta.url), 'base64');
const listing = {
  name: 'Casa em Alfama', city: 'Lisboa', area: 'Alfama', description: 'Varanda com vista para o Tejo', guests: 2, beds: 1, rooms: 1, baths: 1,
  price: 300, cleaning: 0, lat: 38.712, lng: -9.13, features: [], photos: [1, 2, 3, 4, 5].map(picture), terms: 1, country: 'PT',
};

test('lista de países completa, com nome em cada idioma', () => {
  assert.equal(countries.length, 249);
  assert.equal(new Set(countries).size, 249);
  assert.deepEqual(['pt-BR', 'en', 'es'].map((l) => countryName('DE', l)), ['Alemanha', 'Germany', 'Alemania']);
  for (const code of countries) assert.notEqual(countryName(code, 'en'), code, code);
  assert.equal(countryName('XX1', 'en'), 'XX1');
  assert.equal(placeName({ area: 'Centro', city: 'Toledo' }, 'en'), 'Centro, Toledo, Brazil');
});

test('o anúncio guarda país e fuso do ponto no mapa, e um imóvel antigo é do Brasil', async (t) => {
  const { host, db } = await world(t);
  await host('listings', { ...listing, country: 'ZZ' }, 400);
  await host('listings', { ...listing, country: undefined }, 400);
  const { id } = await host('listings', listing, 201);
  const saved = (await host('state')).list.find((s) => s.id === id);
  assert.deepEqual([saved.country, saved.timezone], ['PT', 'Europe/Lisbon']);
  const old = (await host('state')).list.find((s) => s.id === 1);
  assert.deepEqual([countryOf(old), zoneOf(old)], ['BR', 'America/Sao_Paulo']);
  assert.deepEqual(await host('places/zone?lat=35.68&lng=139.69'), { timezone: 'Asia/Tokyo' });
  await host('places/zone?lat=abc&lng=1', undefined, 400);
  // A new country is a new address, so the team checks it again.
  db.prepare("UPDATE listings SET paused=0,data=json_remove(data,'$.review') WHERE id=?").run(id);
  const { terms, ...edit } = listing;
  assert.equal((await host('listings/' + id, { ...edit, photos: saved.photos })).review, false);
  assert.equal((await host('listings/' + id, { ...edit, photos: saved.photos, country: 'ES' })).review, true);
});

test('hoje é o dia do lugar: reserva, cancelamento e entrada seguem o relógio do imóvel', async (t) => {
  let now = Date.parse('2027-01-10T16:00:00Z'); // 13h in Brasília, 1h of the 11th in Tokyo, 8h in Los Angeles
  const { db, guest, host, book, change } = await world(t, { clock: () => now });
  const { terms } = await guest('state');
  const reserve = (start, end, status) => guest('bookings', { stayId: 1, start, end, guests: 1, total: 280, terms }, status);
  change(1, { timezone: 'Asia/Tokyo', country: 'JP' });
  await reserve('2027-01-10', '2027-01-11', 400);
  const tokyo = await reserve('2027-01-11', '2027-01-12', 201);
  await host('host/bookings', { id: tokyo.id, mode: 'arrival' });
  now = Date.parse('2027-01-11T05:00:00Z'); // 2h of the 11th in Brasília, 21h of the 10th in Los Angeles
  change(1, { timezone: 'America/Los_Angeles', country: 'US' });
  const west = await reserve('2027-01-10', '2027-01-11', 201);
  assert.equal(db.prepare('SELECT zone FROM booking_rules WHERE booking=?').get(west.id).zone, 'America/Los_Angeles');
  // The night of the 10th is still taken there, although Brasília is already on the 11th.
  assert.ok((await guest('state')).ranges.some((r) => r.stayId === 1 && r.start === '2027-01-10'));
  assert.equal((await guest('bookings/' + west.id + '/cancellation')).rule, 'unpaid');
  now = Date.parse('2027-01-11T09:00:00Z'); // 1h of the 11th in Los Angeles
  await guest('bookings/' + west.id + '/cancellation', undefined, 409);
  assert.equal(book.length, 0);
});

test('busca encontra pelo país e separa cidades de mesmo nome', () => {
  const list = [
    { id: 1, name: 'Loft', area: 'Centro', city: 'Toledo', guests: 2, features: [] },
    { id: 2, name: 'Piso', area: 'Casco antiguo', city: 'Toledo', country: 'ES', timezone: 'Europe/Madrid', guests: 2, features: [] },
  ];
  const ids = (path) => filterStays(list, readFilters(path), []).map((s) => s.id);
  assert.deepEqual(ids('/buscar?cidade=Toledo'), [1, 2]);
  assert.deepEqual(ids('/buscar?cidade=Toledo&pais=ES'), [2]);
  assert.deepEqual(ids('/buscar?q=espanha'), [2]);
  assert.deepEqual(ids('/buscar?pais=BR'), [1]);
  assert.deepEqual(readFilters('/buscar?pais=es%22').country, '');
  assert.equal(searchURL({ city: 'Toledo', country: 'ES', features: [] }), '/buscar?cidade=Toledo&pais=ES');
  assert.match(todayAt(list[1]), /^\d{4}-\d\d-\d\d$/);
});
