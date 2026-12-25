import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { world } from './world.js';

const picture = async (c) => 'data:image/jpeg;base64,' + (await sharp({ create: { width: 900, height: 600, channels: 3, background: c } }).jpeg().withExif({ IFD0: { Copyright: 'segredo-exif' } }).toBuffer()).toString('base64');
const papers = async (extra = {}) => ({ action: 'send', name: 'Ana Maria Lima', country: 'BR', kind: 'identidade', front: await picture('red'), back: await picture('blue'), selfie: await picture('green'), consent: true, ...extra });
const listing = (w, id) => w.db.prepare('SELECT * FROM listings WHERE id=?').get(id);
const approve = { id: 1, name: 'Casa do Lago', description: 'Casa clara perto do lago.', price: 200, cleaning: 80, guests: 4, paused: false, owner: 3 };

test('anúncio só é publicado depois de a identidade do anfitrião ser conferida', async (t) => {
  const w = await world(t);
  w.change(1, { review: true });
  w.db.prepare('UPDATE listings SET paused=1 WHERE id=1').run();
  await w.master('admin/listings', approve, 409);
  assert.equal((await w.host('host/identity')).state, '');
  await w.host('host/identity', await papers());
  assert.equal((await w.host('host/identity')).state, 'sent');
  await w.master('admin/listings', approve, 409);
  await w.master('admin/identity', { user: 3, action: 'approve' });
  await w.master('admin/listings', approve);
  assert.equal(listing(w, 1).paused, 0);
  assert.equal((await w.anon('state')).list.find((s) => s.id === 1).verified, true);
  assert.equal((await w.anon('state')).list.find((s) => s.id === 2).verified, false);
});

test('documentos ficam cifrados, só o master vê, cada consulta é registrada e somem na decisão', async (t) => {
  const w = await world(t);
  await w.host('host/identity', await papers());
  const row = () => w.db.prepare('SELECT * FROM host_identity WHERE user=3').get();
  assert.ok(!Buffer.from(row().front).includes(Buffer.from('WEBP')));
  await w.helper('admin/identity', undefined, 403);
  await w.host('admin/identity', undefined, 403);
  const { list } = await w.master('admin/identity');
  assert.deepEqual([list.length, list[0].user, list[0].name, list[0].account], [1, 3, 'Ana Maria Lima', 'Ana Lima']);
  assert.ok(!JSON.stringify(list).includes('front'));
  await w.helper('admin/identity/3/front', undefined, 403);
  const shown = await w.master('admin/identity/3/front');
  const image = Buffer.from(shown.image.split(',')[1], 'base64');
  assert.equal((await sharp(image).metadata()).exif, undefined);
  assert.equal(w.db.prepare("SELECT count(*) n FROM activity WHERE action='Documento consultado'").get().n, 1);
  await w.master('admin/identity', { user: 3, action: 'refuse', reason: '' }, 400);
  await w.master('admin/identity', { user: 3, action: 'refuse', reason: 'ilegivel' });
  assert.deepEqual([row().front, row().back, row().selfie], [null, null, null]);
  const mine = await w.host('host/identity');
  assert.deepEqual([mine.state, mine.reason], ['refused', 'Foto ilegível ou cortada']);
  await w.master('admin/identity/3/front', undefined, 404);
  await w.host('host/identity', await papers({ kind: 'passaporte', back: null }));
  assert.equal(row().state, 'sent');
});

test('envio confere os campos, exige autorização e pode ser desfeito', async (t) => {
  const w = await world(t);
  await w.host('host/identity', await papers({ consent: false }), 400);
  await w.host('host/identity', await papers({ back: null }), 400);
  await w.host('host/identity', await papers({ kind: 'cracha' }), 400);
  await w.host('host/identity', await papers({ front: 'data:text/html;base64,AAAA' }), 400);
  await w.host('host/identity', await papers());
  await w.host('host/identity', { action: 'withdraw' });
  assert.equal(w.db.prepare('SELECT count(*) n FROM host_identity').get().n, 0);
  await w.host('host/identity', await papers());
  await w.master('admin/identity', { user: 3, action: 'approve' });
  await w.host('host/identity', { action: 'withdraw' }, 409);
  await w.host('host/identity', await papers(), 409);
});

test('documento sem decisão em 30 dias é apagado', async (t) => {
  let now = Date.now();
  const w = await world(t, { clock: () => now });
  await w.host('host/identity', await papers());
  now += 31 * 86400000;
  await w.store.run();
  assert.equal(w.db.prepare('SELECT front FROM host_identity WHERE user=3').get().front, null);
  assert.equal((await w.host('host/identity')).state, 'refused');
});

test('sem a chave do servidor a verificação não trava a aprovação', async (t) => {
  const w = await world(t, { env: { NOSTAY_PUBLIC_URL: 'https://vemora.example' } });
  w.change(1, { review: true });
  assert.equal((await w.host('host/identity')).needed, false);
  await w.master('admin/listings', approve);
});

test('qualquer pessoa denuncia um anúncio, e a equipe pausa sem revelar quem avisou', async (t) => {
  const w = await world(t);
  const body = { reason: 'falso', body: 'As fotos são de outra casa, na praia.', email: 'leitor@exemplo.com' };
  await w.anon('listings/1/report', { ...body, reason: 'x' }, 400);
  await w.anon('listings/1/report', { ...body, body: 'curto' }, 400);
  await w.anon('listings/2/report', body, 404);
  await w.anon('listings/1/report', body, 201);
  await w.guest('listings/1/report', body, 201);
  await w.guest('listings/1/report', body, 409);
  await w.host('admin/reports', undefined, 403);
  const { list } = await w.helper('admin/reports');
  assert.equal(list.length, 2);
  assert.match(list[0].reasonLabel, /falsas/);
  await w.helper('admin/reports', { id: list[0].id, action: 'pause', note: 'Conferir as fotos' });
  assert.equal(listing(w, 1).paused, 1);
  // Only the team can publish it again.
  await w.host('host/listings', { ...approve }, 409);
  await w.helper('admin/reports', { id: list[1].id, action: 'keep', note: 'Mesmo caso' });
  assert.equal((await w.helper('admin/reports')).list.filter((r) => r.state === 'open').length, 0);
  await w.helper('admin/reports', { id: list[1].id, action: 'keep', note: '' }, 409);
  await w.store.run();
  const kinds = w.db.prepare("SELECT DISTINCT kind,recipient,data FROM direct_jobs WHERE channel='email'").all();
  assert.ok(kinds.some((k) => k.kind === 'report_new' && k.recipient === 1));
  const told = kinds.find((k) => k.kind === 'listing_paused');
  assert.equal(told.recipient, 3);
  assert.ok(!/Bruno|leitor/.test(told.data));
});

test('exclusão da conta apaga a identidade e o vínculo das denúncias', async (t) => {
  const w = await world(t);
  await w.guest('listings/1/report', { reason: 'golpe', body: 'Pediu pagamento por fora do site.', email: '' }, 201);
  const copy = await w.guest('account/export');
  assert.equal(copy.reports.length, 1);
  w.db.prepare('UPDATE listings SET owner=NULL WHERE id=1').run();
  await w.host('host/identity', await papers());
  assert.equal((await w.host('account/export')).identity.state, 'sent');
});
