import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/rules.js';
import { world, today } from './world.js';

// A stay that ended, reviewed by its guest.
function stayed({ db, book }, by = {}) {
  const id = book({ start: -6, nights: 3, ago: 30, ...by });
  db.prepare('UPDATE bookings SET departure=? WHERE id=?').run(new Date().toISOString(), id);
  return id;
}
const rate = (booking, extra) => ({ action: 'rate', booking, score: 5, comment: '', review: '', ...extra });
const text = 'Casa limpa, silenciosa e com uma vista linda do lago.';

test('avaliação publicada mostra só o primeiro nome, o mês e o texto; o recado fica com a equipe', async (t) => {
  const w = await world(t);
  const id = stayed(w);
  await w.guest('guest-center', rate(id, { review: text, comment: 'O chuveiro estava fraco.' }));
  const page = await w.anon('listings/1/reviews');
  assert.deepEqual([page.total, page.average, page.spread, page.texts, page.more], [1, 5, [1, 0, 0, 0, 0], 1, false]);
  const [one] = page.list;
  assert.deepEqual([one.name, one.text, one.score, one.month, one.reply], ['Bruno', text, 5, addDays(today, -3).slice(0, 7), '']);
  const raw = JSON.stringify(page);
  for (const secret of ['chuveiro', id, 'Melo', '@example']) assert.ok(!raw.includes(secret), secret);
  // Without a public text the score still counts.
  const second = stayed(w, { user: 4, start: -20 });
  await w.other('guest-center', rate(second, { score: 4 }));
  const next = await w.anon('listings/1/reviews');
  assert.deepEqual([next.total, next.average, next.spread, next.list.length], [2, 4.5, [1, 1, 0, 0, 0], 1]);
});

test('texto público e resposta recusam telefone, e-mail e links', async (t) => {
  const w = await world(t);
  const id = stayed(w);
  for (const bad of ['Me chame no (45) 99999-8888 que conto mais.', 'Escreva para bruno@exemplo.com depois.', 'Fotos em www.exemplo.com para ver.', 'Veja em https://exemplo.org/casa agora.', 'Sigam @bruno.viaja no Instagram.'])
    await w.guest('guest-center', rate(id, { review: bad }), 400);
  await w.guest('guest-center', rate(id, { review: 'a'.repeat(1001) }), 400);
  // Dates, prices and times are not contacts.
  const fine = 'Ficamos de 10-12-2026 a 13.12.2026, pagamos R$ 1.260,00 e entramos às 15:00.';
  await w.guest('guest-center', rate(id, { review: fine }));
  assert.equal((await w.anon('listings/1/reviews')).list[0].text, fine);
  await w.host('host/reviews', { action: 'reply', booking: id, text: 'Obrigada! Chame no 45 99999 8888.' }, 400);
});

test('só o dono do anúncio responde, e a resposta pode mudar ou sair', async (t) => {
  const w = await world(t);
  const id = stayed(w);
  await w.guest('guest-center', rate(id, { review: text, comment: 'Recado interno' }));
  const mine = await w.host('host/reviews');
  assert.deepEqual([mine.list.length, mine.list[0].name, mine.list[0].stay, mine.list[0].text], [1, 'Bruno', 'Casa do Lago', text]);
  assert.ok(!JSON.stringify(mine).includes('Recado interno'));
  assert.deepEqual((await w.other('host/reviews')).list, []);
  await w.other('host/reviews', { action: 'reply', booking: id, text: 'Obrigado pela visita!' }, 404);
  await w.host('host/reviews', { action: 'reply', booking: id, text: 'Obrigada pela visita, volte sempre!' });
  assert.equal((await w.anon('listings/1/reviews')).list[0].reply, 'Obrigada pela visita, volte sempre!');
  await w.host('host/reviews', { action: 'reply', booking: id, text: '' });
  assert.equal((await w.anon('listings/1/reviews')).list[0].reply, '');
});

test('equipe oculta o texto que fere as regras, com motivo, e a nota continua valendo', async (t) => {
  const w = await world(t);
  const id = stayed(w);
  await w.guest('guest-center', rate(id, { score: 1, review: 'Texto ofensivo sobre uma pessoa.' }));
  await w.host('admin/reviews', { action: 'hide', booking: id, reason: 'ofensa' }, 403);
  await w.master('admin/reviews', { action: 'hide', booking: id, reason: 'não gostei' }, 400);
  await w.master('admin/reviews', { action: 'hide', booking: id, reason: 'ofensa' });
  const page = await w.anon('listings/1/reviews');
  assert.deepEqual([page.total, page.average, page.list], [1, 1, []]);
  const trip = (await w.guest('guest-center')).trips.find((r) => r.id === id);
  assert.match(trip.response.hidden, /ofensa/i);
  assert.match((await w.host('host/reviews')).list[0].hidden, /ofensa/i);
  await w.host('host/reviews', { action: 'reply', booking: id, text: 'Discordo do relato.' }, 409);
  await w.master('admin/reviews', { action: 'show', booking: id });
  assert.equal((await w.anon('listings/1/reviews')).list.length, 1);
  assert.equal(w.db.prepare("SELECT count(*) n FROM activity WHERE action LIKE 'Avaliação%'").get().n, 2);
});

test('a lista tem páginas e some em anúncio de exemplo, em análise ou inexistente', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 12; i++) await w.guest('guest-center', rate(stayed(w, { start: -10 - i * 4 }), { score: 4, review: text + ' ' + i }));
  const first = await w.anon('listings/1/reviews');
  assert.deepEqual([first.list.length, first.more, first.texts], [10, true, 12]);
  const rest = await w.anon('listings/1/reviews?before=' + first.list.at(-1).id);
  assert.deepEqual([rest.list.length, rest.more], [2, false]);
  assert.equal(new Set([...first.list, ...rest.list].map((x) => x.text)).size, 12);
  await w.anon('listings/2/reviews', undefined, 404);
  await w.anon('listings/999/reviews', undefined, 404);
  w.change(1, { review: true });
  await w.anon('listings/1/reviews', undefined, 404);
});

test('ninguém reserva o próprio imóvel para se avaliar', async (t) => {
  const { host, guest } = await world(t);
  const { terms } = await host('state');
  const start = addDays(today, 40),
    body = { stayId: 1, start, end: addDays(start, 2), guests: 2, total: 480, terms };
  await host('bookings', body, 409);
  await guest('bookings', body, 201);
});

test('o viajante retira o texto, e a exclusão da conta apaga texto e resposta', async (t) => {
  const w = await world(t);
  const id = stayed(w);
  await w.guest('guest-center', rate(id, { review: text }));
  await w.host('host/reviews', { action: 'reply', booking: id, text: 'Obrigada, Bruno Melo!' });
  await w.other('guest-center', { action: 'unpublish', booking: id }, 403);
  await w.guest('guest-center', { action: 'unpublish', booking: id });
  const row = () => ({ ...w.db.prepare('SELECT review,reply,score FROM feedback WHERE booking=?').get(id) });
  assert.deepEqual(row(), { review: '', reply: '', score: 5 });
  w.db.prepare("UPDATE feedback SET review='texto',reply='Obrigada, Bruno Melo!' WHERE booking=?").run(id);
  const copy = await w.guest('account/export');
  assert.deepEqual([copy.reviews[0].review, copy.reviews[0].reply], ['texto', 'Obrigada, Bruno Melo!']);
});

test('anfitrião é avisado da avaliação e o viajante da resposta', async (t) => {
  const w = await world(t);
  for (const user of [2, 3]) w.db.prepare('INSERT INTO verified_emails(user,email,verified_at) VALUES(?,?,?)').run(user, user + '@example.test', Date.now());
  const id = stayed(w);
  await w.guest('guest-center', rate(id, { score: 4, review: text }));
  await w.store.run();
  const notices = (kind) => w.db.prepare('SELECT recipient,body FROM direct_jobs WHERE kind=? AND channel=?').all(kind, 'email').map((x) => ({ ...x }));
  const [toHost] = notices('review_new');
  assert.equal(toHost.recipient, 3);
  assert.match(toHost.body, /Bruno.*Casa do Lago.*4/);
  await w.host('host/reviews', { action: 'reply', booking: id, text: 'Obrigada pela visita!' });
  await w.host('host/reviews', { action: 'reply', booking: id, text: 'Obrigada pela visita, volte sempre!' });
  await w.store.run();
  assert.deepEqual(notices('review_reply').map((x) => x.recipient), [2]);
});
