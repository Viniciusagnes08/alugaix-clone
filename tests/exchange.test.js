import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { installExchange } from '../exchange.js';

const hour = 3600000;
const reply = (body, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => body });
const good = { base: 'BRL', date: '2026-12-24', rates: { USD: 0.17702, EUR: 0.16551 } };

test('cotação é guardada, reaproveitada e some quando fica velha', async () => {
  let time = Date.parse('2026-12-24T20:00:00Z'), calls = 0;
  const get = reply(good);
  const exchange = installExchange(new DatabaseSync(':memory:'), { fetcher: (...a) => (calls++, get(...a)), now: () => time });
  assert.equal(exchange.current(), null);
  assert.equal(await exchange.refresh(), true);
  assert.deepEqual(exchange.current(), { date: '2026-12-24', USD: 0.17702, EUR: 0.16551 });
  time += 2 * hour;
  assert.equal(await exchange.refresh(), false);
  assert.equal(calls, 1);
  time += 11 * hour;
  assert.equal(await exchange.refresh(), true);
  time += 8 * 24 * hour;
  assert.equal(exchange.current(), null);
});

test('resposta inválida não substitui a cotação e a nova tentativa espera uma hora', async () => {
  let time = Date.parse('2026-12-24T20:00:00Z'), fetcher = reply({ ...good, rates: { USD: 0, EUR: 'x' } }), calls = 0;
  const exchange = installExchange(new DatabaseSync(':memory:'), { fetcher: (...a) => (calls++, fetcher(...a)), now: () => time });
  await assert.rejects(exchange.refresh());
  assert.equal(await exchange.refresh(), false);
  assert.equal(calls, 1);
  time += hour;
  fetcher = reply({}, false);
  await assert.rejects(exchange.refresh());
  assert.equal(exchange.current(), null);
});
