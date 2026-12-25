// Trust: the identity of each host, checked by the master before a listing goes public, and reports about listings.
import { randomUUID } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import sharp from 'sharp';
import { allowed, record } from './admin.js';
import { identityKey, openSecret, sealSecret } from './mfa-storage.js';
import { countries } from './src/places.js';
import { documentKinds, refusalReasons, reportReasons } from './src/reasons.js';

const day = 86400000,
  sides = ['front', 'back', 'selfie'],
  wait = 30;

export function migrateSafety(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS host_identity(user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,state TEXT NOT NULL,name TEXT NOT NULL,
      country TEXT NOT NULL,kind TEXT NOT NULL,front BLOB,back BLOB,selfie BLOB,reason TEXT NOT NULL DEFAULT '',sent INTEGER NOT NULL,decided INTEGER,actor INTEGER REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS listing_reports(id TEXT PRIMARY KEY,stay INTEGER NOT NULL REFERENCES listings(id),user INTEGER REFERENCES users(id),email TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'open',note TEXT NOT NULL DEFAULT '',decided INTEGER,actor INTEGER REFERENCES users(id));
    CREATE INDEX IF NOT EXISTS reports_open ON listing_reports(state,created);
    CREATE TRIGGER IF NOT EXISTS identity_arrived AFTER INSERT ON host_identity BEGIN INSERT INTO message_events(kind,ref) VALUES('identity_new','u'||NEW.user); END;
    CREATE TRIGGER IF NOT EXISTS identity_again AFTER UPDATE OF state ON host_identity WHEN OLD.state<>NEW.state BEGIN
      INSERT INTO message_events(kind,ref) VALUES(CASE NEW.state WHEN 'ok' THEN 'identity_ok' WHEN 'refused' THEN 'identity_refused' ELSE 'identity_new' END,'u'||NEW.user); END;
    CREATE TRIGGER IF NOT EXISTS report_arrived AFTER INSERT ON listing_reports BEGIN INSERT INTO message_events(kind,ref) VALUES('report_new','r'||NEW.stay); END;`);
}

export function safety({ db, transaction, fail, clean, env, clock = Date.now }) {
  const key = identityKey(env);
  const small = (limit, windowMs, message) => rateLimit({ limit, windowMs, message: { error: message } });
  const row = (user) => db.prepare('SELECT * FROM host_identity WHERE user=?').get(user);
  const verified = (user) => !!user && row(user)?.state === 'ok';
  // The team's own listings and those without an owner do not go through this.
  function needed(user) {
    if (!key || !user) return false;
    const owner = db.prepare('SELECT admin FROM users WHERE id=?').get(user);
    return !!owner && !owner.admin && !verified(user);
  }
  async function read(value) {
    if (typeof value !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(value)) fail('Envie fotos em JPG, PNG ou WebP.');
    try {
      // A new file: location and camera data inside the original stay out.
      return await sharp(Buffer.from(value.split(',')[1], 'base64'), { limitInputPixels: 40000000 }).rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    } catch {
      fail('Não foi possível processar a foto selecionada.');
    }
  }
  const settle = (user, state, reason, actor) =>
    db.prepare('UPDATE host_identity SET state=?,reason=?,decided=?,actor=?,front=NULL,back=NULL,selfie=NULL WHERE user=?').run(state, reason, clock(), actor, user);

  // Anyone can report; the host never learns who did.
  function open(api, json) {
    api.post('/listings/:id/report', small(8, 3600000, 'Você já enviou várias denúncias. Tente novamente mais tarde.'), json, (req, res) => {
      const b = req.body || {},
        id = Number(req.params.id),
        user = req.account?.id ?? null;
      if (b.website) return res.status(201).json({ ok: true });
      const listing = Number.isSafeInteger(id) && db.prepare('SELECT data FROM listings WHERE id=?').get(id),
        stay = listing && JSON.parse(listing.data);
      if (!stay || stay.demo || stay.review) fail('Imóvel não encontrado.', 404);
      const body = clean(b.body, 2000),
        email = clean(b.email, 254).toLowerCase();
      if (!Object.hasOwn(reportReasons, b.reason)) fail('Escolha o motivo.');
      if (body.length < 10) fail('Conte um pouco mais (mínimo de 10 caracteres).');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Confira o e-mail.');
      if (user && db.prepare("SELECT 1 FROM listing_reports WHERE stay=? AND user=? AND state='open'").get(id, user)) fail('Você já denunciou este anúncio. A equipe está conferindo.', 409);
      db.prepare('INSERT INTO listing_reports(id,stay,user,email,reason,body,created) VALUES(?,?,?,?,?,?,?)').run(randomUUID(), id, user, user ? '' : email, b.reason, body, clock());
      res.status(201).json({ ok: true });
    });
  }
  function manage(api, json, large) {
    api.get('/host/identity', (req, res) => {
      const r = row(req.account.id);
      res.json({ needed: needed(req.account.id), state: r?.state || '', name: r?.name || '', kind: r?.kind || '', sent: r?.sent || null, reason: r?.reason ? refusalReasons[r.reason] || '' : '' });
    });
    api.post('/host/identity', small(12, 3600000, 'Muitas tentativas. Aguarde alguns minutos.'), large, async (req, res) => {
      const b = req.body || {},
        user = req.account.id,
        now = row(user);
      if (b.action === 'withdraw') {
        if (now?.state !== 'sent') fail('Não há envio aguardando análise.', 409);
        db.prepare('DELETE FROM host_identity WHERE user=?').run(user);
        record(db, user, 'Documento retirado pelo titular', 'Conta #' + user);
        return res.json({ ok: true });
      }
      if (b.action !== 'send') fail('Ação inválida.');
      if (!key) fail('A verificação de identidade está indisponível no momento.', 503);
      if (now && now.state !== 'refused') fail(now.state === 'ok' ? 'Sua identidade já foi verificada.' : 'Seu documento já está em análise.', 409);
      const name = clean(b.name, 120);
      if (name.length < 5 || !name.includes(' ')) fail('Informe o nome completo, como está no documento.');
      if (!Object.hasOwn(documentKinds, b.kind)) fail('Escolha o tipo de documento.');
      if (!countries.includes(b.country)) fail('Escolha o país do documento.');
      if (b.consent !== true) fail('Autorize o uso do documento para a verificação.');
      if (!b.front || !b.selfie || (b.kind !== 'passaporte' && !b.back)) fail('Envie todas as fotos pedidas.');
      const files = [];
      for (const side of sides) files.push(b[side] && (side !== 'back' || b.kind !== 'passaporte') ? sealSecret(key, await read(b[side]), user) : null);
      transaction(() => {
        db.prepare(`INSERT INTO host_identity(user,state,name,country,kind,front,back,selfie,sent) VALUES(?,'sent',?,?,?,?,?,?,?)
          ON CONFLICT(user) DO UPDATE SET state='sent',name=excluded.name,country=excluded.country,kind=excluded.kind,front=excluded.front,back=excluded.back,selfie=excluded.selfie,sent=excluded.sent,reason='',decided=NULL,actor=NULL`)
          .run(user, name, b.country, b.kind, ...files, clock());
        record(db, user, 'Documento enviado para verificação', 'Conta #' + user);
      });
      res.status(200).json({ ok: true });
    });

    const master = (req) => req.account.master || fail('Somente o administrador master confere documentos.', 403);
    api.get('/admin/identity', (req, res) => {
      master(req);
      const list = db.prepare(`SELECT i.user,i.state,i.name,i.country,i.kind,i.reason,i.sent,i.decided,i.back IS NOT NULL AS hasBack,u.name AS account,u.email,
        (SELECT count(*) FROM listings WHERE owner=i.user) AS listings FROM host_identity i JOIN users u ON u.id=i.user ORDER BY i.state<>'sent',coalesce(i.decided,i.sent) DESC LIMIT 200`).all();
      res.json({ available: !!key, list: list.map((r) => ({ ...r, reason: refusalReasons[r.reason] || '' })) });
    });
    api.get('/admin/identity/:user/:side', (req, res) => {
      master(req);
      const user = Number(req.params.user),
        side = req.params.side,
        r = Number.isSafeInteger(user) && sides.includes(side) && row(user);
      if (!r?.[side] || !key) fail('Documento não encontrado.', 404);
      record(db, req.account.id, 'Documento consultado', 'Conta #' + user, side);
      res.json({ image: 'data:image/webp;base64,' + openSecret(key, r[side], user).toString('base64') });
    });
    api.post('/admin/identity', json, (req, res) => {
      master(req);
      const { user, action, reason } = req.body || {};
      if (!['approve', 'refuse'].includes(action) || (action === 'refuse' && !Object.hasOwn(refusalReasons, reason))) fail('Escolha o motivo da recusa.');
      transaction(() => {
        if (!Number.isSafeInteger(user) || row(user)?.state !== 'sent') fail('Este documento não aguarda análise.', 409);
        settle(user, action === 'approve' ? 'ok' : 'refused', action === 'approve' ? '' : reason, req.account.id);
        record(db, req.account.id, action === 'approve' ? 'Identidade verificada' : 'Identidade recusada', 'Conta #' + user, action === 'approve' ? '' : refusalReasons[reason]);
      });
      res.json({ ok: true });
    });

    const team = (req) => allowed(req.account, 'imoveis') || fail('Módulo sem acesso.', 403);
    api.get('/admin/reports', (req, res) => {
      team(req);
      const list = db.prepare(`SELECT r.id,r.stay,r.reason,r.body,r.created,r.state,r.note,r.decided,coalesce(u.name,'') AS person,coalesce(u.email,r.email) AS email,l.paused,l.owner,json_extract(l.data,'$.name') AS listing
        FROM listing_reports r JOIN listings l ON l.id=r.stay LEFT JOIN users u ON u.id=r.user ORDER BY r.state<>'open',r.created DESC LIMIT 300`).all();
      res.json({ list: list.map((r) => ({ ...r, reasonLabel: reportReasons[r.reason] })) });
    });
    api.post('/admin/reports', json, (req, res) => {
      team(req);
      const { id, action } = req.body || {},
        note = clean(req.body?.note, 500);
      if (!['pause', 'keep'].includes(action)) fail('Ação inválida.');
      transaction(() => {
        const r = typeof id === 'string' && db.prepare("SELECT * FROM listing_reports WHERE id=? AND state='open'").get(id);
        if (!r) fail('Esta denúncia já foi encerrada.', 409);
        if (action === 'pause') {
          // Back to review: the host cannot publish it again without the team.
          const listing = db.prepare('SELECT data FROM listings WHERE id=?').get(r.stay);
          db.prepare('UPDATE listings SET data=?,paused=1 WHERE id=?').run(JSON.stringify({ ...JSON.parse(listing.data), review: true }), r.stay);
          db.prepare("INSERT INTO message_events(kind,ref) VALUES('listing_paused',?)").run('p' + r.stay);
        }
        db.prepare('UPDATE listing_reports SET state=?,note=?,decided=?,actor=? WHERE id=?').run(action === 'pause' ? 'paused' : 'kept', note, clock(), req.account.id, id);
        record(db, req.account.id, action === 'pause' ? 'Anúncio pausado por denúncia' : 'Denúncia encerrada', 'Imóvel #' + r.stay, note);
      });
      res.json({ ok: true });
    });
  }
  return {
    open,
    manage,
    needed,
    verified,
    allVerified: () => new Set(db.prepare("SELECT user FROM host_identity WHERE state='ok'").all().map((r) => r.user)),
    // Documents nobody decided about do not stay here.
    expire() {
      const late = db.prepare("SELECT user FROM host_identity WHERE state='sent' AND sent<?").all(clock() - wait * day);
      for (const { user } of late) settle(user, 'refused', 'prazo', null);
    },
    copy: (user) => {
      const r = row(user);
      return {
        identity: r ? { state: r.state, name: r.name, country: r.country, kind: documentKinds[r.kind], sentAt: r.sent, decidedAt: r.decided } : null,
        reports: db.prepare('SELECT stay,reason,body,created,state FROM listing_reports WHERE user=?').all(user),
      };
    },
    forget(user) {
      db.prepare('DELETE FROM host_identity WHERE user=?').run(user);
      db.prepare('UPDATE listing_reports SET user=NULL WHERE user=?').run(user);
    },
  };
}
