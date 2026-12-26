import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { record } from './admin.js';
import { hashPassword, matchesPassword } from './security.js';
import {
  mfaKey,
  sealSecret,
  openSecret,
  replaceRecoveryCodes,
  consumeMfaFactor,
} from './mfa-storage.js';
import { encodeBase32, newTotpSecret, verifyTotp } from './totp.js';
import { todayISO } from './src/rules.js';

const issuer = 'Vemora Host';

// Account self-service: two-factor enrollment, profile, data export and deletion.
export function installAccount({ api, db, transaction, fail, json, limit, clean, env = process.env, trust, growth }) {
  async function checkPassword(id, password) {
    if (typeof password !== 'string' || !password || password.length > 128)
      fail('Confirme sua senha atual.', 401);
    const row = db.prepare('SELECT salt,hash FROM users WHERE id=?').get(id);
    if (!row || !matchesPassword(await hashPassword(password, row.salt), row.hash))
      fail('Senha atual incorreta.', 401);
  }
  const key = () => {
    const value = mfaKey(env);
    if (!value) fail('A autenticação em duas etapas não está configurada neste servidor.', 503);
    return value;
  };
  const mfaRow = (id) => db.prepare('SELECT enabled FROM user_mfa WHERE user=?').get(id);

  api.get('/account/mfa', (req, res) => {
    const row = mfaRow(req.account.id);
    res.json({
      available: !!mfaKey(env),
      enabled: !!row?.enabled,
      recoveryLeft: row?.enabled
        ? db.prepare('SELECT count(*) AS n FROM mfa_recovery WHERE user=?').get(req.account.id).n
        : 0,
    });
  });

  api.post('/mfa/setup', limit, json, async (req, res) => {
    const secretKey = key();
    await checkPassword(req.account.id, req.body?.password);
    if (mfaRow(req.account.id)?.enabled) fail('A verificação em duas etapas já está ativa.', 409);
    const secret = newTotpSecret();
    db.prepare(
      `INSERT INTO user_mfa(user,secret,enabled,last_counter) VALUES(?,?,0,-1)
       ON CONFLICT(user) DO UPDATE SET secret=excluded.secret,last_counter=-1 WHERE user_mfa.enabled=0`,
    ).run(req.account.id, sealSecret(secretKey, secret, req.account.id));
    const base32 = encodeBase32(secret);
    const label = encodeURIComponent(issuer + ':' + req.account.email);
    const uri =
      'otpauth://totp/' +
      label +
      '?secret=' +
      base32 +
      '&issuer=' +
      encodeURIComponent(issuer) +
      '&algorithm=SHA1&digits=6&period=30';
    const qr = await QRCode.toString(uri, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#1c1b18', light: '#ffffff' },
    });
    res.json({ secret: base32.match(/.{1,4}/g).join(' '), uri, qr });
  });

  api.post('/mfa/enable', limit, json, (req, res) => {
    const secretKey = key();
    const user = req.account.id;
    const codes = transaction(() => {
      const row = db.prepare('SELECT secret FROM user_mfa WHERE user=? AND enabled=0').get(user);
      if (!row) fail('Comece a configuração novamente.', 409);
      const counter = verifyTotp(
        openSecret(secretKey, row.secret, user),
        String(req.body?.code || '').replace(/\s/g, ''),
        Date.now(),
        -1,
      );
      if (counter === null)
        fail('Código incorreto. Confira se o horário do celular está automático e tente de novo.');
      db.prepare('UPDATE user_mfa SET enabled=1,last_counter=? WHERE user=? AND enabled=0').run(
        counter,
        user,
      );
      db.prepare('DELETE FROM sessions WHERE user=? AND token<>?').run(user, req.token);
      record(db, user, 'Verificação em duas etapas ativada', 'Conta #' + user);
      return replaceRecoveryCodes(db, user);
    });
    res.json({ ok: true, codes });
  });

  async function confirmFactor(req) {
    const secretKey = key();
    await checkPassword(req.account.id, req.body?.password);
    return (fn) =>
      transaction(() => {
        const code = String(req.body?.code || '')
          .trim()
          .toLowerCase()
          .replace(/\s/g, '');
        if (!consumeMfaFactor(db, secretKey, req.account.id, code))
          fail('Informe um código válido do aplicativo ou de recuperação.', 401);
        return fn();
      });
  }

  api.post('/mfa/disable', limit, json, async (req, res) => {
    const user = req.account.id;
    (await confirmFactor(req))(() => {
      db.prepare('DELETE FROM mfa_recovery WHERE user=?').run(user);
      db.prepare('DELETE FROM user_mfa WHERE user=?').run(user);
      record(db, user, 'Verificação em duas etapas desativada', 'Conta #' + user);
    });
    res.json({ ok: true });
  });

  api.post('/mfa/recovery', limit, json, async (req, res) => {
    const user = req.account.id;
    const codes = (await confirmFactor(req))(() => {
      record(db, user, 'Códigos de recuperação renovados', 'Conta #' + user);
      return replaceRecoveryCodes(db, user);
    });
    res.json({ ok: true, codes });
  });

  api.get('/account/profile', (req, res) => {
    res.json(db.prepare('SELECT name,email,phone FROM users WHERE id=?').get(req.account.id));
  });

  api.post('/account/profile', json, (req, res) => {
    const name = clean(req.body?.name, 70);
    const phone = String(req.body?.phone || '').replace(/[\s()-]/g, '');
    if (name.length < 2) fail('Informe seu nome.');
    if (phone && !/^\+?[1-9]\d{7,14}$/.test(phone)) fail('Confira o telefone, com código do país se for de fora do Brasil.');
    transaction(() => {
      db.prepare('UPDATE users SET name=?,phone=? WHERE id=?').run(name, phone, req.account.id);
      record(db, req.account.id, 'Perfil atualizado', 'Conta #' + req.account.id);
    });
    res.json({ ok: true });
  });

  api.get('/account/export', (req, res) => {
    const id = req.account.id;
    const all = (sql, ...args) => db.prepare(sql).all(...args);
    const listings = all('SELECT id,data,paused FROM listings WHERE owner=?', id).map((row) => {
      const data = JSON.parse(row.data);
      return { id: row.id, paused: !!row.paused, ...data };
    });
    const bookings = all(
      'SELECT id,stayId,start,end,guests,total,cancelled,arrival,departure FROM bookings WHERE user=?',
      id,
    );
    const payload = {
      exportedAt: new Date().toISOString(),
      notice:
        'Cópia dos dados pessoais associados à sua conta no Vemora Host. Guarde este arquivo em local privado.',
      profile: db.prepare('SELECT id,name,email,phone,host FROM users WHERE id=?').get(id),
      emailVerifiedAt:
        db.prepare('SELECT verified_at FROM verified_emails WHERE user=?').get(id)?.verified_at ?? null,
      twoFactorEnabled: !!mfaRow(id)?.enabled,
      contactPreferences:
        db.prepare('SELECT email,whatsapp,phone,changed,offers_email,offers_whatsapp FROM guest_options WHERE user=?').get(id) ??
        null,
      bookings,
      payments: all(
        `SELECT m.booking,m.kind,m.method,m.part,m.cents,m.state,m.created,m.settled,m.returned
         FROM movements m JOIN bookings b ON b.id=m.booking WHERE b.user=? ORDER BY m.created`,
        id,
      ),
      reviews: all(
        'SELECT f.booking,f.score,f.comment,f.review,f.reply,f.created FROM feedback f JOIN bookings b ON b.id=f.booking WHERE b.user=?',
        id,
      ),
      acceptedTerms: all('SELECT version,context,ref,at FROM terms_accepted WHERE user=? ORDER BY at', id),
      cancellations: all('SELECT c.booking,c.side,c.rule,c.keep,c.at FROM cancellations c JOIN bookings b ON b.id=c.booking WHERE b.user=?', id),
      messages: all(
        "SELECT booking,kind,channel,state,body,updated FROM outbox WHERE recipient=? AND state IN ('published','accepted','preview') ORDER BY updated",
        id,
      ),
      contactRequests: all(
        'SELECT created,topic,body FROM contact_messages WHERE user=? OR email=? ORDER BY created',
        id,
        req.account.email,
      ),
      ...trust.copy(id),
      ...growth.copy(id, db.prepare('SELECT email FROM users WHERE id=?').get(id).email),
      listings,
      activity: all(
        'SELECT ts,action,target,reason FROM activity WHERE actor=? ORDER BY id DESC LIMIT 2000',
        id,
      ),
    };
    res
      .type('application/json')
      .set('Content-Disposition', 'attachment; filename="nostay-meus-dados.json"')
      .send(JSON.stringify(payload, null, 2));
  });

  api.post('/account/delete', limit, json, async (req, res) => {
    const id = req.account.id;
    if (req.body?.confirm !== 'EXCLUIR') fail('Digite EXCLUIR para confirmar.');
    await checkPassword(id, req.body?.password);
    transaction(() => {
      if (req.account.admin)
        fail('Contas administrativas precisam perder o acesso antes da exclusão.', 409);
      if (db.prepare('SELECT 1 FROM listings WHERE owner=?').get(id))
        fail(
          'Há imóveis vinculados à sua conta. Peça à equipe a transferência ou remoção antes de excluir.',
          409,
        );
      if (
        db
          .prepare('SELECT 1 FROM bookings WHERE user=? AND cancelled=0 AND departure IS NULL AND end>?')
          .get(id, todayISO())
      )
        fail('Cancele ou conclua suas reservas em andamento antes de excluir a conta.', 409);
      const address = db.prepare('SELECT email FROM users WHERE id=?').get(id).email;
      db.prepare(
        "UPDATE users SET name='Conta excluída',email=?,phone='',notes='',salt=?,hash=?,disabled=1,pending=0,host=0 WHERE id=?",
      ).run('excluida-' + id + '@conta.invalid', randomBytes(16).toString('hex'), randomBytes(64), id);
      for (const table of [
        'sessions',
        'guest_options',
        'wa_people',
        'push_devices',
        'user_mfa',
        'mfa_recovery',
        'account_tokens',
        'verified_emails',
        'invites',
      ])
        db.prepare('DELETE FROM ' + table + ' WHERE user=?').run(id);
      db.prepare(
        "UPDATE outbox SET state='skipped',info='Conta excluída' WHERE recipient=? AND state IN ('waiting','retry')",
      ).run(id);
      db.prepare('UPDATE outbox SET body=NULL WHERE recipient=?').run(id);
      db.prepare(
        "UPDATE direct_jobs SET body=NULL,data='{}',state=CASE WHEN state IN ('waiting','retry') THEN 'skipped' ELSE state END WHERE recipient=?",
      ).run(id);
      db.prepare(
        "UPDATE feedback SET comment='',review='',reply='' WHERE booking IN (SELECT id FROM bookings WHERE user=?)",
      ).run(id);
      db.prepare("UPDATE contact_messages SET name='Conta excluída',email='',body='' WHERE user=?").run(
        id,
      );
      trust.forget(id);
      growth.forget(id, address);
      record(db, id, 'Conta excluída pelo titular', 'Conta #' + id);
    });
    res.clearCookie('nostay', { path: '/' }).json({ ok: true });
  });
}
