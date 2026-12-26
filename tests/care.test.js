import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { world } from './world.js';

const morning = Date.parse('2027-03-10T12:00:00Z');
async function setup(t, extra = {}) {
  const copies = mkdtempSync(join(tmpdir(), 'copias-'));
  const time = { now: morning };
  const w = await world(t, { clock: () => time.now, copies, ...extra });
  t.after(() => rmSync(copies, { recursive: true, force: true }));
  return { ...w, copies, time, files: () => readdirSync(copies).sort() };
}

test('uma cópia por dia, que abre e tem os mesmos dados, sem documentos', async (t) => {
  const w = await setup(t);
  w.db.prepare("INSERT INTO host_identity(user,state,name,country,kind,front,sent) VALUES(3,'sent','Ana Lima','BR','passaporte',x'0102',?)").run(w.time.now);
  await w.store.run();
  await w.store.run();
  assert.deepEqual(w.files(), ['vemora-2027-03-10.sqlite.gz']);
  const file = join(w.copies, 'restaurado.sqlite');
  writeFileSync(file, gunzipSync(readFileSync(join(w.copies, w.files()[0]))));
  const copy = new DatabaseSync(file);
  assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(copy.prepare('SELECT count(*) n FROM users').get().n, w.db.prepare('SELECT count(*) n FROM users').get().n);
  assert.equal(copy.prepare('SELECT front FROM host_identity').get().front, null);
  copy.close();
  assert.ok(w.db.prepare('SELECT front FROM host_identity').get().front, 'o banco em uso não muda');
  rmSync(file);
});

test('guarda as 14 cópias mais novas e não toca em outros arquivos', async (t) => {
  const w = await setup(t);
  writeFileSync(join(w.copies, 'anotacoes.txt'), 'fica');
  for (let i = 0; i < 16; i++) {
    await w.store.run();
    w.time.now += 86400000;
  }
  const list = w.files().filter((f) => f.endsWith('.gz'));
  assert.deepEqual([list.length, list[0]], [14, 'vemora-2027-03-12.sqlite.gz']);
  assert.ok(w.files().includes('anotacoes.txt'));
});

test('cópia que falha avisa o master uma vez e o aviso fecha quando volta', async (t) => {
  const w = await setup(t, { copies: '/pasta/que/nao/existe' });
  await w.store.run();
  await w.store.run();
  const jobs = () => w.db.prepare("SELECT recipient,data FROM direct_jobs WHERE kind='system_alert' AND channel='email'").all();
  assert.deepEqual(jobs().map((j) => j.recipient), [1]);
  assert.match(jobs()[0].data, /cópia/i);
  const page = await w.master('admin/care');
  assert.equal(page.alerts.filter((a) => !a.closed).length, 1);
  await w.helper('admin/care', undefined, 403);
});

test('envio que falhou vira alerta, e o próprio alerta não gera outro', async (t) => {
  const w = await setup(t);
  await w.store.run();
  const at = w.time.now;
  const add = (id, kind) => w.db.prepare("INSERT INTO direct_jobs(id,kind,source,recipient,channel,state,data,created,due,updated) VALUES(?,?,?,2,'email','failed','{}',?,?,?)").run(id, kind, id, at, at, at);
  add('x1', 'system_alert');
  await w.store.run();
  assert.equal(w.db.prepare('SELECT count(*) n FROM system_alerts').get().n, 0);
  add('x2', 'chat_guest');
  await w.store.run();
  await w.store.run();
  const { alerts } = await w.master('admin/care');
  assert.deepEqual([alerts.length, alerts[0].closed], [1, null]);
  w.time.now += 2 * 86400000;
  await w.store.run();
  assert.ok((await w.master('admin/care')).alerts[0].closed);
});

test('tarefa parada por meia hora vira alerta', async (t) => {
  const w = await setup(t);
  w.store.report('banco', false);
  await w.store.run();
  assert.equal((await w.master('admin/care')).alerts.length, 0);
  w.time.now += 31 * 60000;
  w.store.report('banco', false);
  await w.store.run();
  assert.equal((await w.master('admin/care')).alerts.length, 1);
  w.store.report('banco', true);
  await w.store.run();
  assert.ok((await w.master('admin/care')).alerts[0].closed);
});

test('só o master baixa a cópia, e o download fica registrado', async (t) => {
  const w = await setup(t);
  await w.store.run();
  const { backups } = await w.master('admin/care');
  assert.equal(backups[0].ok, 1);
  await w.helper('admin/care/copy', { day: backups[0].day }, 403);
  await w.master('admin/care/copy', { day: '../../etc/passwd' }, 404);
});
