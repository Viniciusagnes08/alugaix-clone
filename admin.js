import { externalRanges } from './availability.js';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { available, quote, todayISO } from './src/rules.js';

export const tokenHash = (value) => createHash('sha256').update(value).digest('hex');
export function migrate(db) {
  const additions = {
    users: {
      host: 'INTEGER NOT NULL DEFAULT 0',
      pending: 'INTEGER NOT NULL DEFAULT 0',
      admin: 'INTEGER NOT NULL DEFAULT 0',
      disabled: 'INTEGER NOT NULL DEFAULT 0',
      phone: "TEXT NOT NULL DEFAULT ''",
      notes: "TEXT NOT NULL DEFAULT ''",
    },
    listings: { paused: 'INTEGER NOT NULL DEFAULT 0' },
    bookings: { arrival: 'TEXT', departure: 'TEXT' },
  };
  for (const [table, fields] of Object.entries(additions)) {
    const names = db
      .prepare('PRAGMA table_info(' + table + ')')
      .all()
      .map((r) => r.name);
    for (const [field, type] of Object.entries(fields)) {
      if (!names.includes(field)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + field + ' ' + type);
    }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS invites(user INTEGER PRIMARY KEY REFERENCES users,digest TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS activation (id INTEGER PRIMARY KEY CHECK(id=1),digest TEXT,expires INTEGER);
    CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY,ts TEXT NOT NULL,actor INTEGER REFERENCES users,action TEXT NOT NULL,target TEXT NOT NULL,reason TEXT);`);
}
export function record(db, actor, action, target, reason = '') {
  db.prepare('INSERT INTO activity(ts,actor,action,target,reason) VALUES(?,?,?,?,?)').run(
    new Date().toISOString(),
    actor,
    action,
    String(target),
    reason,
  );
}

export function installAdmin({
  api,
  db,
  transaction,
  fail,
  clean,
  json,
  asStay,
  checkDates,
  integer,
  amount,
}) {
  const person = (id) =>
    Number.isSafeInteger(id) &&
    db.prepare('SELECT id,name,disabled,admin,pending FROM users WHERE id=?').get(id);
  api.post(
    '/admin/activate',
    rateLimit({ windowMs: 600000, limit: 10, message: { error: 'Aguarde antes de tentar novamente.' } }),
    json,
    (req, res) => {
      transaction(() => {
        const activation = db.prepare('SELECT * FROM activation WHERE id=1').get();
        if (
          !activation ||
          activation.expires < Date.now() ||
          tokenHash(clean(req.body.code)) !== activation.digest ||
          db.prepare('SELECT 1 FROM users WHERE admin=1').get()
        )
          fail('Código inválido, expirado ou já utilizado.', 403);
        db.exec('DELETE FROM activation');
        db.prepare('UPDATE users SET admin=1 WHERE id=?').run(req.account.id);
        db.prepare('DELETE FROM sessions WHERE user=? AND token<>?').run(req.account.id, req.token);
        record(db, req.account.id, 'Administração ativada', req.account.name);
      });
      res.json({ ok: true });
    },
  );
  api.use('/admin', (req, res, next) => {
    if (!req.account.admin) fail('Acesso restrito à administração.', 403);
    next();
  });
  api.get('/admin', (req, res) => {
    const people = db
      .prepare('SELECT id,name,email,phone,notes,disabled,admin,host,pending FROM users ORDER BY name')
      .all();
    const listings = db
      .prepare('SELECT * FROM listings ORDER BY id')
      .all()
      .map((r) => ({ ...asStay(r), owner: r.owner, paused: r.paused }));
    const bookings = db.prepare('SELECT * FROM bookings ORDER BY start DESC,rowid DESC').all();
    bookings.push(...externalRanges(db, bookings));
    const log = db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 300').all();
    res.json({ people, listings, bookings, log });
  });
  function mutate(route, apply) {
    api.post('/admin/' + route, json, (req, res) => {
      const output = transaction(() => {
        const actor = req.account.id;
        if (
          !db
            .prepare(
              'SELECT 1 FROM users JOIN sessions ON sessions.user=users.id WHERE id=? AND token=? AND admin=1 AND disabled=0 AND expires>?',
            )
            .get(actor, req.token, Date.now())
        )
          fail('Acesso expirado.', 403);
        return apply(req.body, actor, (name, target, reason) => record(db, actor, name, target, reason));
      });
      res.json({ ok: true, ...output });
    });
  }
  mutate('invite', (b, actor, log) => {
    let id = b.id;
    if (!id) {
      const email = clean(b.email, 254).toLowerCase(),
        name = clean(b.name, 70);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || name.length < 2)
        fail('Confira o nome e o e-mail.');
      const inserted = db
        .prepare(
          'INSERT OR IGNORE INTO users(email,name,phone,host,salt,hash,pending) VALUES(?,?,?,?,?,?,1)',
        )
        .run(email, name, clean(b.phone, 30), b.host ? 1 : 0, randomUUID(), randomBytes(64));
      if (!inserted.changes) fail('Este e-mail já tem cadastro. Use a busca para localizá-lo.', 409);
      id = inserted.lastInsertRowid;
    }
    const p = person(id);
    if (!p?.pending || p.disabled) fail('Este cadastro não aceita convites.', 409);
    const code = randomBytes(20).toString('hex');
    db.prepare('INSERT OR REPLACE INTO invites(user,digest,expires) VALUES(?,?,?)').run(
      id,
      tokenHash(code),
      Date.now() + 7 * 86400000,
    );
    log('Convite gerado', p.name + ' #' + id);
    return { code };
  });
  mutate('people', (b, actor, log) => {
    const p = person(b.id),
      name = clean(b.name, 70);
    if (!p || name.length < 2 || typeof b.disabled !== 'boolean' || typeof b.admin !== 'boolean')
      fail('Confira o cadastro.');
    if (actor === p.id && (b.disabled || !b.admin)) fail('Você não pode remover o próprio acesso.', 409);
    if (p.pending && b.admin) fail('O convite ainda não foi aceito.');
    if (b.disabled && b.admin) fail('Remova o acesso administrativo antes de suspender a conta.');
    const changed = !!p.admin !== b.admin || !!p.disabled !== b.disabled;
    db.prepare('UPDATE users SET name=?,phone=?,notes=?,disabled=?,admin=?,host=? WHERE id=?').run(
      name,
      clean(b.phone, 30),
      clean(b.notes, 1000),
      +b.disabled,
      +b.admin,
      b.host ? 1 : 0,
      p.id,
    );
    if (b.disabled) db.prepare('DELETE FROM invites WHERE user=?').run(p.id);
    if (changed) db.prepare('DELETE FROM sessions WHERE user=?').run(p.id);
    log(
      'Cadastro atualizado',
      name + ' #' + p.id,
      changed ? (b.disabled ? 'Suspenso' : b.admin ? 'Administrador' : 'Acesso comum') : '',
    );
  });
  mutate('listings', (b, actor, log) => {
    const row = Number.isSafeInteger(b.id) && db.prepare('SELECT * FROM listings WHERE id=?').get(b.id);
    if (!row) fail('Imóvel não encontrado.', 404);
    const stay = asStay(row);
    if (b.owner !== row.owner) {
      const owner = person(b.owner);
      if (!owner || owner.disabled) fail('Escolha uma conta ativa.');
    }
    if (
      !amount(b.price) ||
      !b.price ||
      !amount(b.cleaning) ||
      !integer(b.guests, 1, 16) ||
      typeof b.paused !== 'boolean'
    )
      fail('Confira os valores e a capacidade.');
    if (
      db
        .prepare('SELECT 1 FROM bookings WHERE stayId=? AND cancelled=0 AND end>? AND guests>?')
        .get(b.id, todayISO(), b.guests)
    )
      fail('Há uma reserva com mais hóspedes que o novo limite.', 409);
    const name = clean(b.name);
    if (name.length < 2) fail('Informe o nome do imóvel.');
    const data = {
      ...stay,
      name,
      price: b.price,
      cleaning: b.cleaning,
      guests: b.guests,
      description: clean(b.description, 2500),
    };
    db.prepare('UPDATE listings SET data=?,owner=?,paused=? WHERE id=?').run(
      JSON.stringify(data),
      b.owner,
      +b.paused,
      b.id,
    );
    log(
      'Imóvel atualizado',
      name + ' #' + b.id,
      (b.paused ? 'Pausado' : 'Publicado') +
        ' · Responsável ' +
        (b.owner ? '#' + b.owner : 'sem vínculo') +
        ' · Diária R$ ' +
        b.price.toFixed(2),
    );
  });
  mutate('bookings', (b, actor, log) => {
    const now = new Date().toISOString(),
      today = todayISO();
    const r =
      typeof b.id === 'string' &&
      db.prepare('SELECT * FROM bookings WHERE id=? AND user IS NOT NULL').get(b.id);
    const target = r ? 'Reserva ' + r.id.slice(0, 8) + ' · Imóvel #' + r.stayId : '';
    if (b.mode !== 'create' && (!r || r.cancelled || r.departure))
      fail('Reserva inexistente ou encerrada.', 409);
    if (b.mode === 'arrival') {
      if (r.arrival || r.start > today || r.end <= today)
        fail('Entrada fora do período da estadia.', 409);
      db.prepare('UPDATE bookings SET arrival=? WHERE id=?').run(now, r.id);
      return log('Check-in registrado', target);
    }
    if (b.mode === 'departure') {
      if (!r.arrival) fail('Registre a entrada primeiro.', 409);
      db.prepare('UPDATE bookings SET departure=? WHERE id=?').run(now, r.id);
      return log('Check-out registrado', target);
    }
    if (r && (r.arrival || r.start < today)) fail('A estadia já começou.', 409);
    if (b.mode === 'cancel') {
      const reason = clean(b.reason, 300);
      if (reason.length < 3) fail('Informe o motivo do cancelamento.');
      db.prepare('UPDATE bookings SET cancelled=1 WHERE id=?').run(r.id);
      return log('Reserva cancelada', target, reason);
    }
    if (!['create', 'edit'].includes(b.mode) || (b.mode === 'create' && b.id)) fail('Ação inválida.');
    if (
      r &&
      db
        .prepare("SELECT 1 FROM movements WHERE booking=? AND state NOT IN ('void','refunded')")
        .get(r.id)
    )
      fail('Encerre as cobranças e confira os pagamentos antes de editar esta reserva.', 409);
    const { stayId, user, start, end, guests, total } = b;
    const stay =
      Number.isSafeInteger(stayId) &&
      asStay(db.prepare('SELECT * FROM listings WHERE id=? AND paused=0').get(stayId));
    const guest = person(user);
    if (!stay || !guest || guest.disabled || !integer(guests, 1, stay.guests))
      fail('Confira o imóvel, o hóspede e a capacidade.');
    checkDates(start, end);
    const periods = db
      .prepare('SELECT stayId,start,end FROM bookings WHERE stayId=? AND cancelled=0 AND id<>?')
      .all(stayId, r?.id || '');
    if (
      db
        .prepare(
          'SELECT 1 FROM external_nights e JOIN calendar_sources s ON e.source=s.id WHERE s.stay=? AND e.start<? AND e.end>?',
        )
        .get(stayId, end, start) ||
      !available(stayId, start, end, periods)
    )
      fail('Há noites indisponíveis neste período.', 409);
    if (quote(stay, start, end).total !== total) fail('O preço mudou. Atualize o painel.', 409);
    const id = r?.id || randomUUID();
    if (r)
      db.prepare('UPDATE bookings SET stayId=?,user=?,start=?,end=?,guests=?,total=? WHERE id=?').run(
        stayId,
        user,
        start,
        end,
        guests,
        total,
        id,
      );
    else
      db.prepare(
        'INSERT INTO bookings(stayId,user,start,end,guests,total,id) VALUES(?,?,?,?,?,?,?)',
      ).run(stayId, user, start, end, guests, total, id);
    log(
      r ? 'Reserva alterada' : 'Reserva criada',
      'Reserva ' + id.slice(0, 8) + ' · ' + stay.name,
      start + ' a ' + end + ' · ' + guest.name + ' · R$ ' + total.toFixed(2),
    );
  });
}
