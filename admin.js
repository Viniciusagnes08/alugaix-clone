import { externalRanges } from './availability.js';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { available, quote, todayISO, validDate } from './src/rules.js';

export const modules = ['inicio','hoje','reservas','ocupacao','imoveis','hospedes','proprietarios','faturamento','financeiro','relatorios','automacoes','usuarios','atividade'];
export const allowed = (u, key) => !!u?.admin && (u.master === 1 || u.modules?.includes(key) === true);
export function accountAccess(row) {
  if (!row) return row;
  const { grants, master, ...account } = row;
  if (!row.admin) return account;
  return { ...account, master, modules: master ? modules : modules.filter(k => JSON.parse(grants).includes(k)) };
}
export const tokenHash = (value) => createHash('sha256').update(value).digest('hex');
export function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS cleaning(
    booking TEXT PRIMARY KEY REFERENCES bookings,
    assignee TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '',
    stage TEXT NOT NULL DEFAULT 'waiting', version INTEGER NOT NULL DEFAULT 0
  );`);
  db.exec(`CREATE TABLE IF NOT EXISTS access_profiles(
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, canonical TEXT UNIQUE NOT NULL,
    grants TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)`);
  const additions = {
    users: {
      marketMode: "TEXT CHECK(marketMode IN ('traveler','host'))",
      profileId: 'INTEGER REFERENCES access_profiles(id) ON DELETE RESTRICT',
      master: 'INTEGER NOT NULL DEFAULT 0 CHECK(master IN (0,1))',
      grants: "TEXT NOT NULL DEFAULT '[]'",
      host: 'INTEGER NOT NULL DEFAULT 0',
      pending: 'INTEGER NOT NULL DEFAULT 0',
      admin: 'INTEGER NOT NULL DEFAULT 0',
      disabled: 'INTEGER NOT NULL DEFAULT 0',
      phone: "TEXT NOT NULL DEFAULT ''",
      notes: "TEXT NOT NULL DEFAULT ''",
    },
    listings: { paused: 'INTEGER NOT NULL DEFAULT 0' },
    bookings: { arrival: 'TEXT', departure: 'TEXT', created: 'INTEGER' },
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
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS sole_master ON users(master) WHERE master=1');
  if (process.env.NOSTAY_MASTER_ID && !db.prepare('SELECT id FROM users WHERE master=1').get()) {
    const id = Number(process.env.NOSTAY_MASTER_ID);
    const updated = db.prepare('UPDATE users SET master=1 WHERE id=? AND admin=1 AND pending=0 AND disabled=0 AND EXISTS(SELECT 1 FROM google_accounts WHERE user=?)').run(id, id);
    if (updated.changes !== 1) throw Error('Conta master não confirmada');
    record(db, null, 'Administrador master definido', '#' + id);
  }
  db.prepare(`INSERT OR IGNORE INTO cleaning(booking)
    SELECT id FROM bookings WHERE user IS NOT NULL AND cancelled=0
      AND date(departure, '-3 hours')=?`).run(todayISO());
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
  inbox,
  ending,
  dayAt,
  coupons,
  trust,
  growth,
}) {
  const person = (id) =>
    Number.isSafeInteger(id) &&
    db.prepare('SELECT id,name,host,disabled,admin,pending,grants,master,profileId FROM users WHERE id=?').get(id);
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
        db.prepare('UPDATE users SET admin=1,master=1 WHERE id=?').run(req.account.id);
        db.prepare('DELETE FROM sessions WHERE user=? AND token<>?').run(req.account.id, req.token);
        record(db, req.account.id, 'Administração ativada', req.account.name);
      });
      res.json({ ok: true });
    },
  );
  api.use('/admin', (req, res, next) => {
    if (!req.account.admin || !req.account.modules.length) fail('Acesso restrito à administração.', 403);
    next();
  });
  api.get('/admin', (req, res) => {
    const u = req.account;
    const can = (...keys) => keys.some(key => allowed(u, key));
    const page = req.query.module;
    if (page !== undefined && !(page === 'contatos' ? can('usuarios', 'hospedes', 'proprietarios') : page === 'cupons' ? can('financeiro') : page === 'seguranca' ? can('imoveis') : page === 'visitas' ? can('relatorios') : ['saude', 'divulgacao'].includes(page) ? !!u.master : allowed(u, page))) fail('Módulo sem acesso.', 403);
    const people = db
      .prepare('SELECT id,name,email,phone,notes,disabled,admin,host,pending,master,grants,profileId FROM users ORDER BY name')
      .all().map(accountAccess);
    const listings = db
      .prepare('SELECT * FROM listings ORDER BY id')
      .all()
      .map((r) => ({ ...asStay(r), owner: r.owner, paused: r.paused }));
    const bookings = db
      .prepare('SELECT b.*,q.policy,q.house,q.zone FROM bookings b LEFT JOIN booking_rules q ON q.booking=b.id ORDER BY b.start DESC,b.rowid DESC')
      .all()
      .map((r) => (r.house ? { ...r, house: JSON.parse(r.house) } : r));
    bookings.push(...externalRanges(db, bookings));
    const log = db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 300').all();
    const cleaning = db.prepare('SELECT * FROM cleaning').all();
    const guides = db.prepare("SELECT stay,body FROM guest_guides WHERE trim(body)<>''").all();
    const conflicts = db.prepare(`SELECT DISTINCT b.id FROM bookings b
      JOIN calendar_sources s ON b.stayId=s.stay JOIN external_nights e ON e.source=s.id
      WHERE b.user IS NOT NULL AND b.cancelled=0 AND b.end>? AND b.start<e.end AND e.start<b.end`)
      .all(todayISO()).map((row) => row.id);
    if (u.master) {
      const profiles = db.prepare('SELECT id,name,version,grants FROM access_profiles ORDER BY canonical')
        .all().map(({grants,...row}) => ({...row,modules:JSON.parse(grants)}));
      return res.json({ profiles, people, listings, bookings, log, cleaning, guides, conflicts,
        contacts: inbox ? inbox.list() : [] });
    }
    const owners = new Set(listings.map(s => s.owner));
    const directory = p => can('usuarios','hospedes') || (can('proprietarios') && (p.host || owners.has(p.id)));
    const contacts = new Set(bookings.map(b => b.user));
    const money = can('inicio','reservas','relatorios','faturamento','financeiro');
    const list = people.flatMap(p => {
      const { modules: ignored, profileId: hidden, ...profile } = p;
      if (directory(p)) return [profile];
      if (can('reservas') || (can('hoje') && contacts.has(p.id)))
        return [{ id:p.id, name:p.name, email:p.email, phone:p.phone, disabled:p.disabled }];
      if (can('imoveis') || (can('atividade') && log.some(e => e.actor === p.id)) ||
          (can('inicio','ocupacao','relatorios','financeiro','automacoes','faturamento') && (owners.has(p.id) || contacts.has(p.id))))
        return [{ id:p.id, name:p.name, disabled:p.disabled }];
      return [];
    });
    const stays = can('inicio','hoje','reservas','ocupacao','imoveis','relatorios','financeiro','automacoes','faturamento','hospedes','proprietarios');
    const records = can('inicio','hoje','reservas','ocupacao','relatorios','financeiro','automacoes','faturamento','hospedes','proprietarios');
    res.json({ people:list, listings:stays ? listings : [],
      bookings:records ? bookings.map(b => money ? b : {...b,total:undefined}) :
        can('imoveis') ? bookings.filter(b => !b.user) : [],
      log:can('atividade') ? log : [], cleaning:can('hoje') ? cleaning : [],
      guides:can('hoje') ? guides : [], conflicts:can('hoje','reservas','ocupacao') ? conflicts : [],
      contacts: inbox && can('usuarios','hospedes','proprietarios') ? inbox.list() : [] });
  });
  api.get('/admin/bookings/:id/cancellation', (req, res) => {
    if (!allowed(req.account, 'reservas')) fail('Módulo sem acesso.', 403);
    const look = ending.outcome(req.params.id);
    res.json({ ...look, byRule: look.refund, refund: look.paid });
  });
  api.get('/admin/price', (req, res) => {
    if (!allowed(req.account, 'reservas')) fail('Módulo sem acesso.', 403);
    const { start, end, booking } = req.query,
      stay = asStay(db.prepare('SELECT * FROM listings WHERE id=?').get(Number(req.query.stay) || 0));
    res.json({ price: (stay && quote(stay, start, end, { guests: Number(req.query.guests) || 1, coupon: coupons.kept(booking) })) || null });
  });
  api.get('/host/bookings', (req,res) => {
    const rows = db.prepare(`SELECT b.id,b.stayId,b.start,b.end,b.guests,b.total,b.cancelled,b.arrival,b.departure,
      (SELECT zone FROM booking_rules WHERE booking=b.id) AS zone,u.name AS guest, EXISTS(SELECT 1 FROM movements m WHERE m.booking=b.id AND m.state NOT IN ('void','refunded')) AS hasPayment
      FROM bookings b JOIN listings l ON b.stayId=l.id JOIN contracts c ON c.booking=b.id
      JOIN users u ON b.user=u.id WHERE l.owner=? AND c.owner=l.owner ORDER BY b.start,b.id`).all(req.account.id);
    res.json({rows});
  });
  function hostAction(route, apply) {
    api.post('/host/' + route, json, (req,res) => {
      const actor = req.account.id;
      transaction(() => {
        const {id,mode} = req.body || {};
        let payload;
        if (route === 'listings') {
          if (!Number.isSafeInteger(id) || !db.prepare('SELECT 1 FROM listings WHERE id=? AND owner=?').get(id,actor))
            fail('Imóvel não encontrado.',404);
          if (clean(req.body.description,2500).length < 2) fail('Informe a descrição.');
          const current = JSON.parse(db.prepare('SELECT data FROM listings WHERE id=?').get(id).data);
          if (current.review && req.body.paused === false)
            fail('O anúncio está em análise. A equipe publica assim que aprovar.', 409);
          payload = {...req.body,owner:actor};
        } else {
          if (!['arrival','departure','cancel'].includes(mode)) fail('Ação inválida.');
          if (typeof id !== 'string' || !db.prepare(`SELECT 1 FROM bookings b JOIN listings l ON b.stayId=l.id
            JOIN contracts c ON c.booking=b.id WHERE b.id=? AND l.owner=? AND c.owner=l.owner`).get(id,actor))
            fail('Reserva não encontrada.',404);
          payload = {id,mode,reason:req.body.reason,side:'host'};
        }
        apply(payload,actor,(action,target,reason)=>record(db,actor,action,target,reason));
      });
      res.json({ok:true});
    });
  }
  function mutate(route, apply) {
    if (route === 'listings' || route === 'bookings') hostAction(route,apply);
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
        const access = accountAccess(db.prepare('SELECT admin,master,grants FROM users WHERE id=?').get(actor));
        const permit = key => allowed(access,key);
        if (route === 'profiles' && !access.master) fail('Somente o master pode alterar perfis.',403);
        const rights = { contact:['usuarios','hospedes','proprietarios'], profiles:['usuarios'], listings:['imoveis'], cleaning:['hoje'], bookings:['reservas'],
          invite:['usuarios',req.body.host ? 'proprietarios' : 'hospedes'], people:['usuarios','hospedes','proprietarios'] };
        if (route === 'bookings' && ['arrival','departure'].includes(req.body.mode)) rights.bookings.push('hoje');
        if (route === 'bookings' && req.body.mode === 'settle') rights.bookings.push('financeiro');
        if (!rights[route].some(permit)) fail('Módulo sem acesso.',403);
        if (!access.master && (route === 'people' || route === 'invite')) {
          const target = person(req.body.id);
          if (target?.admin || req.body.admin || req.body.master || req.body.modules !== undefined || req.body.profileId != null)
            fail('Somente o master pode definir administradores e módulos.',403);
          if (target && !permit('usuarios') && !permit('hospedes') && !target.host &&
              !db.prepare('SELECT 1 FROM listings WHERE owner=?').get(target.id)) fail('Cadastro sem acesso.',403);
          if (route === 'people' && !permit('usuarios') && !!target?.disabled !== !!req.body.disabled)
            fail('Sem acesso à suspensão de contas.',403);
        }
        return apply(req.body, actor, (name, target, reason) => record(db, actor, name, target, reason));
      });
      res.json({ ok: true, ...output });
    });
  }
  if (inbox) mutate('contact', (b, actor) => inbox.mark(b, actor));
  mutate('profiles', (b, actor, log) => {
    const current = Number.isSafeInteger(b.id) && db.prepare('SELECT * FROM access_profiles WHERE id=?').get(b.id);
    if (b.id != null && (!current || current.version !== b.version))
      fail('O perfil mudou. Atualize a lista antes de continuar.',409);
    const count = current ? db.prepare('SELECT count(*) AS n FROM users WHERE profileId=?').get(b.id).n : 0;
    if (b.remove === true) {
      if (!current) fail('Perfil inválido.');
      if (count) fail('Desvincule os usuários antes de excluir este perfil.',409);
      db.prepare('DELETE FROM access_profiles WHERE id=?').run(b.id);
      log('Perfil excluído', current.name + ' #' + b.id);
      return {};
    }
    const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g,' ') : '';
    const canonical = name.normalize('NFKC').toLowerCase();
    if (name.length < 2 || name.length > 60 || ['master','administrador master','individual','permissões individuais'].includes(canonical))
      fail('Escolha um nome de perfil válido e diferente dos acessos reservados.');
    if (!Array.isArray(b.modules) || !b.modules.length || b.modules.some(k=>!modules.includes(k)))
      fail('Selecione pelo menos um módulo válido.');
    if (db.prepare('SELECT id FROM access_profiles WHERE canonical=? AND id<>?').get(canonical,b.id ?? 0))
      fail('Já existe um perfil com esse nome.',409);
    const grants = JSON.stringify(modules.filter(k=>b.modules.includes(k)));
    if (!current) {
      const id = db.prepare('INSERT INTO access_profiles(name,canonical,grants) VALUES(?,?,?)').run(name,canonical,grants).lastInsertRowid;
      log('Perfil criado', name + ' #' + id, JSON.parse(grants).join(', '));
      return { id };
    }
    db.prepare('UPDATE access_profiles SET name=?,canonical=?,grants=?,version=version+1 WHERE id=?').run(name,canonical,grants,b.id);
    if (current.grants !== grants) {
      db.prepare('UPDATE users SET grants=? WHERE profileId=? AND master=0 AND admin=1').run(grants,b.id);
      db.prepare('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE profileId=? AND master=0)').run(b.id);
    }
    log('Perfil atualizado', name + ' #' + b.id, count + ' vínculos · ' + JSON.parse(grants).join(', '));
    return { id:b.id };
  });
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
    if (b.original) {
      const current = db.prepare('SELECT name,phone,notes,host,admin,disabled,pending FROM users WHERE id=?').get(p.id);
      if (Object.keys(current).some(k => current[k] !== b.original[k]))
        fail('Este cadastro mudou. Feche a janela e abra o cadastro atualizado.', 409);
    }
    if (actor === p.id && (b.disabled || !b.admin)) fail('Você não pode remover o próprio acesso.', 409);
    if (p.pending && b.admin) fail('O convite ainda não foi aceito.');
    if (b.disabled && b.admin) fail('Remova o acesso administrativo antes de suspender a conta.');
    if (b.master !== undefined && +b.master !== (p.master || 0)) fail('O master é fixo.',403);
    if (p.master && (!b.admin || b.disabled || b.modules !== undefined)) fail('A conta master é protegida.',403);
    if (b.original && p.admin && !p.master && JSON.stringify(b.original.modules) !== p.grants)
      fail('As permissões mudaram. Reabra o cadastro.',409);
    if (b.original && (b.original.profileId ?? null) !== p.profileId)
      fail('O perfil da conta mudou. Reabra o cadastro.',409);
    const profileId = b.profileId ?? null;
    let profile;
    if (profileId !== null) {
      if (!b.admin || p.master || !Number.isSafeInteger(profileId) || b.modules !== undefined)
        fail('Este vínculo não é permitido.',403);
      profile = db.prepare('SELECT * FROM access_profiles WHERE id=?').get(profileId);
      if (!profile || profile.version !== b.profileVersion)
        fail('O perfil mudou. Atualize a página e confira os módulos.',409);
    }
    const selected = profile ? JSON.parse(profile.grants) : b.admin && !p.master ? b.modules : [];
    if (!Array.isArray(selected) || (b.admin && !p.master && !selected.length) ||
        selected.some(k => !modules.includes(k))) fail('Escolha pelo menos um módulo válido.');
    const grants = JSON.stringify(modules.filter(k => selected.includes(k)));
    const changed = !!p.admin !== b.admin || !!p.disabled !== b.disabled || grants !== p.grants || profileId !== p.profileId;
    db.prepare('UPDATE users SET grants=?,profileId=? WHERE id=?').run(grants,profileId,p.id);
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
      changed ? (b.disabled ? 'Suspenso' : b.admin ? (profile ? 'Perfil ' + profile.name + ' · ' : 'Administrador · ') + JSON.parse(grants).join(', ') : 'Acesso comum') : '',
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
        .get(b.id, dayAt(stay), b.guests)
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
    delete data.id;
    const approved = !!stay.review && !b.paused;
    if (approved && trust.needed(b.owner))
      fail('Confira a identidade do anfitrião em Segurança antes de publicar este anúncio.', 409);
    if (approved) delete data.review;
    db.prepare('UPDATE listings SET data=?,owner=?,paused=? WHERE id=?').run(
      JSON.stringify(data),
      b.owner,
      +b.paused,
      b.id,
    );
    if (approved) growth.start(b.owner);
    if (approved) log('Anúncio aprovado e publicado', name + ' #' + b.id);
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
  mutate('cleaning', (b, actor, log) => {
    const assignee = clean(b.assignee, 80);
    const due = clean(b.due, 20);
    const labels = { waiting: 'Pendente', working: 'Em andamento', ready: 'Pronto' };
    if (typeof b.booking !== 'string' || !Number.isInteger(b.version) ||
        !Object.hasOwn(labels, b.stage) || typeof b.stage !== 'string')
      fail('Confira a tarefa.');
    if (!assignee || !validDate(due.slice(0, 10)) || !/^T([01]\d|2[0-3]):[0-5]\d$/.test(due.slice(10)))
      fail('Informe responsável e prazo válidos.');
    const changed = db.prepare(
      'UPDATE cleaning SET assignee=?,due=?,stage=?,version=version+1 WHERE booking=? AND version=?',
    ).run(assignee, due, b.stage, b.booking, b.version).changes;
    if (!changed) fail('A tarefa mudou. Feche e abra a limpeza novamente.', 409);
    log('Limpeza · ' + labels[b.stage], 'Reserva ' + b.booking.slice(0, 8), assignee + ' · ' + due);
  });
  mutate('bookings', (b, actor, log) => {
    const now = new Date().toISOString();
    const r =
      typeof b.id === 'string' &&
      db.prepare('SELECT b.*,q.zone FROM bookings b LEFT JOIN booking_rules q ON q.booking=b.id WHERE b.id=? AND b.user IS NOT NULL').get(b.id);
    const today = dayAt({ timezone: r?.zone });
    const target = r ? 'Reserva ' + r.id.slice(0, 8) + ' · Imóvel #' + r.stayId : '';
    if (b.mode === 'settle') {
      const reason = clean(b.reason, 300);
      if (reason.length < 3) fail('Informe o motivo da mudança.');
      return ending.settle(b.id, actor, { reason, refund: b.refund });
    }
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
      db.prepare('INSERT INTO cleaning(booking) VALUES(?)').run(r.id);
      return log('Check-out registrado', target);
    }
    if (r && (r.arrival || r.start < today)) fail('A estadia já começou.', 409);
    if (b.mode === 'cancel') {
      const reason = clean(b.reason, 300),
        side = b.side === 'host' ? 'host' : 'team';
      if (reason.length < 3) fail('Informe o motivo do cancelamento.');
      const money = ending.cancel(r.id, side, actor, { reason, refund: b.refund });
      return log(side === 'host' ? 'Reserva cancelada pelo anfitrião' : 'Reserva cancelada', target, reason + ' · ' + money);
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
    const local = dayAt(stay);
    checkDates(start, end, local);
    const periods = db
      .prepare('SELECT stayId,start,end FROM bookings WHERE stayId=? AND cancelled=0 AND id<>?')
      .all(stayId, r?.id || '');
    if (
      db
        .prepare(
          'SELECT 1 FROM external_nights e JOIN calendar_sources s ON e.source=s.id WHERE s.stay=? AND e.start<? AND e.end>?',
        )
        .get(stayId, end, start) ||
      !available(stayId, start, end, periods, local)
    )
      fail('Há noites indisponíveis neste período.', 409);
    const price = quote(stay, start, end, { guests, coupon: coupons.kept(r?.id) });
    if (price.total !== total) fail('O preço mudou. Atualize o painel.', 409);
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
    ending.keepPrice(id, price);
    log(
      r ? 'Reserva alterada' : 'Reserva criada',
      'Reserva ' + id.slice(0, 8) + ' · ' + stay.name,
      start + ' a ' + end + ' · ' + guest.name + ' · R$ ' + total.toFixed(2),
    );
  });
}
