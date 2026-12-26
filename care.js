// Care of the running site: one verified copy of the database per day and warnings for the master when something stops.
import { createReadStream, createWriteStream, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { record } from './admin.js';
import { todayISO } from './src/rules.js';

const hour = 3600000,
  keepDays = 14,
  named = /^vemora-(\d{4}-\d{2}-\d{2})\.sqlite\.gz$/;
const taskNames = { banco: 'A confirmação do Pix pelo PicPay', cartao: 'A confirmação do cartão', repasses: 'O ciclo de repasses', avisos: 'O ciclo de avisos e reservas' };

export function migrateCare(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS backup_runs(id INTEGER PRIMARY KEY,day TEXT NOT NULL,at INTEGER NOT NULL,ok INTEGER NOT NULL,size INTEGER NOT NULL DEFAULT 0,info TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS system_alerts(id INTEGER PRIMARY KEY,key TEXT NOT NULL,text TEXT NOT NULL,opened INTEGER NOT NULL,closed INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS alert_open ON system_alerts(key) WHERE closed IS NULL;`);
}

export function care({ db, copies, transaction, fail, json, reauth, clock = Date.now }) {
  const failing = new Map();
  let working = false;
  const last = (ok) => db.prepare('SELECT * FROM backup_runs WHERE ok=? ORDER BY id DESC LIMIT 1').get(ok);
  const files = () => (copies && existsSync(copies) ? readdirSync(copies).filter((f) => named.test(f)).sort() : []);

  async function copy() {
    if (working) return false;
    working = true;
    const day = todayISO(new Date(clock())),
      raw = join(copies, `.vemora-${day}.tmp`),
      file = join(copies, `vemora-${day}.sqlite.gz`);
    const clean = () => ['', '-wal', '-shm', '-journal'].forEach((x) => rmSync(raw + x, { force: true }));
    let result = { ok: 0, size: 0, info: '' };
    try {
      clean();
      await backup(db, raw);
      const box = new DatabaseSync(raw);
      try {
        // Identity documents have their own, shorter, time limit: they never enter a copy.
        box.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; UPDATE host_identity SET front=NULL,back=NULL,selfie=NULL;');
        if (box.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('integridade');
        if (!box.prepare('SELECT count(*) AS n FROM users').get().n && db.prepare('SELECT count(*) AS n FROM users').get().n) throw new Error('vazia');
      } finally {
        box.close();
      }
      await pipeline(createReadStream(raw), createGzip(), createWriteStream(file, { mode: 0o600 }));
      result = { ok: 1, size: statSync(file).size, info: '' };
      for (const old of files().slice(0, -keepDays)) rmSync(join(copies, old), { force: true });
    } catch (e) {
      result.info = String(e.code || e.message).slice(0, 120);
    } finally {
      try {
        clean();
      } catch {}
      working = false;
    }
    db.prepare('INSERT INTO backup_runs(day,at,ok,size,info) VALUES(?,?,?,?,?)').run(day, clock(), result.ok, result.size, result.info);
    db.prepare('DELETE FROM backup_runs WHERE at<?').run(clock() - 90 * 24 * hour);
    return !!result.ok;
  }

  // One open warning per subject: it is told once and closes by itself when things are back to normal.
  function watch(key, wrong, text) {
    const open = db.prepare('SELECT id FROM system_alerts WHERE key=? AND closed IS NULL').get(key);
    if (wrong && !open) {
      const id = db.prepare('INSERT INTO system_alerts(key,text,opened) VALUES(?,?,?)').run(key, text, clock()).lastInsertRowid;
      db.prepare("INSERT INTO message_events(kind,ref) VALUES('system_alert',?)").run('a' + id);
    } else if (!wrong && open) db.prepare('UPDATE system_alerts SET closed=? WHERE id=?').run(clock(), open.id);
  }
  function check() {
    const now = clock(),
      good = last(1),
      bad = last(0);
    if (copies) watch('copia', !!bad && (!good || bad.id > good.id), 'A cópia diária dos dados não foi feita. O site continua no ar.');
    const since = now - 24 * hour;
    const failed = ['outbox', 'direct_jobs'].reduce((n, t) => n + db.prepare(`SELECT count(*) AS n FROM ${t} WHERE state='failed' AND kind<>'system_alert' AND updated>?`).get(since).n, 0);
    watch('envio', failed > 0, 'Há mensagens que não puderam ser enviadas nas últimas 24 horas. Veja o motivo em Automações, na aba Registro.');
    for (const key of Object.keys(taskNames)) watch('tarefa-' + key, failing.has(key) && now - failing.get(key) >= 30 * 60000, taskNames[key] + ' está parado há mais de 30 minutos.');
  }
  async function run() {
    if (copies) {
      const day = todayISO(new Date(clock())),
        good = last(1),
        bad = last(0);
      // After 3 in the morning, when there is little traffic; a failure is tried again every hour.
      const early = Number(new Date(clock() - 3 * hour).toISOString().slice(11, 13)) < 3;
      if (good?.day !== day && !(early && good) && !(bad && bad.day === day && clock() - bad.at < hour)) await copy();
    }
    check();
  }
  function manage(api) {
    const master = (req) => req.account.master || fail('Somente o master pode ver esta página.', 403);
    api.get('/admin/care', (req, res) => {
      master(req);
      const stored = new Set(files().map((f) => f.match(named)[1]));
      res.json({
        copies: !!copies,
        keepDays,
        backups: db.prepare('SELECT day,at,ok,size,info FROM backup_runs ORDER BY id DESC LIMIT 20').all().map((b) => ({ ...b, stored: !!b.ok && stored.has(b.day) })),
        alerts: db.prepare('SELECT text,opened,closed FROM system_alerts ORDER BY closed IS NOT NULL,id DESC LIMIT 20').all(),
      });
    });
    api.post('/admin/care', json, async (req, res) => {
      master(req);
      if (!copies) fail('Defina NOSTAY_COPIES no servidor para guardar cópias.', 409);
      if (!(await copy())) fail('Não foi possível fazer a cópia agora. Tente de novo em alguns minutos.', 500);
      check();
      record(db, req.account.id, 'Cópia dos dados feita', 'Manual');
      res.json({ ok: true });
    });
    // The copy holds everyone's data: it asks for the two-step code and leaves a record.
    api.post('/admin/care/copy', json, (req, res) => {
      master(req);
      const file = files().find((f) => f.match(named)[1] === req.body?.day);
      if (!file) fail('Cópia não encontrada.', 404);
      transaction(() => {
        reauth(req);
        record(db, req.account.id, 'Cópia dos dados baixada', req.body.day);
      });
      res.download(join(copies, file), file, { dotfiles: 'allow' });
    });
  }
  return {
    run,
    manage,
    report(key, ok) {
      if (ok) failing.delete(key);
      else if (!failing.has(key)) failing.set(key, clock());
    },
  };
}
