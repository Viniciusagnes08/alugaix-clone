// Outgoing channels: e-mail, WhatsApp and the CRM webhook. The master connects them in the panel;
// credentials stay encrypted in the database and never go back to the screen.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { record } from './admin.js';
import { mailTransport, isEmail, smtpHosts } from './mail-transport.js';
import { channelKey, contactLinkKey, openText, sealText } from './mfa-storage.js';
import { catalog, languages, openLabel, samples, textFor, fill } from './message-texts.js';
import { emailHtml, emailText } from './src/communication.js';
import { buildTemplate, fieldsOf, metaLanguages, signedBy, validWhatsApp, whatsapp } from './whatsapp.js';

const day = 86400000;
const version = 'v26.0';
// Part of the daily limit each kind of message may use, so offers never block a password reset.
const share = { account: 1, notice: 0.9, offer: 0.6 };
const stopWords = /^\s*(parar|pare|sair|cancelar|descadastrar|stop|unsubscribe|quit|baja|salir|detener)\s*[.!]?\s*$/i;

export function migrateChannels(db) {
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  const add = (table, name, type) => columns(table).includes(name) || db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  add('users', 'lang', "TEXT NOT NULL DEFAULT 'pt'");
  add('outbox', 'remote', 'TEXT');
  add('outbox', 'receipt', 'TEXT');
  add('routines', 'en', 'TEXT');
  add('routines', 'es', 'TEXT');
  add('guest_options', 'offers_email', 'INTEGER NOT NULL DEFAULT 0');
  add('guest_options', 'offers_whatsapp', 'INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE TABLE IF NOT EXISTS message_channels(channel TEXT PRIMARY KEY,data TEXT NOT NULL,since INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS message_mode(id INTEGER PRIMARY KEY CHECK(id=1),mode TEXT NOT NULL,since INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mail_log(ts INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS mail_log_time ON mail_log(ts);
    CREATE TABLE IF NOT EXISTS wa_templates(name TEXT NOT NULL,lang TEXT NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL,category TEXT NOT NULL,
      status TEXT NOT NULL,reason TEXT,created INTEGER NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(name,lang));
    CREATE INDEX IF NOT EXISTS wa_template_kind ON wa_templates(kind,lang,status);
    CREATE TABLE IF NOT EXISTS wa_people(contact TEXT PRIMARY KEY,user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS outbox_remote ON outbox(remote) WHERE remote IS NOT NULL;`);
  if (db.prepare("INSERT OR IGNORE INTO message_mode VALUES(1,'off',0)").run().changes)
    // Meta charges per message, so WhatsApp starts only in the notices that people act on.
    for (const [kind, c] of Object.entries(catalog))
      if (!c.essential) db.prepare('UPDATE routines SET whatsapp=0 WHERE kind=?').run(kind);
}

export function createChannels({ db, transaction, fail, env, clock = Date.now, fetcher, makeSmtp, reauth = () => {} }) {
  const key = channelKey(env),
    linkKey = contactLinkKey(env);
  const check = (ok, message, code = 400) => ok || fail(message, code);
  let base = '';
  try {
    const url = new URL(env.NOSTAY_PUBLIC_URL);
    if (url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) base = url.origin;
  } catch {}
  // The server can lock everything in simulation; otherwise the panel decides.
  const locked = ['preview', 'offline'].includes(env.NOSTAY_SEND) || !key || !base;
  const health = { email: { problem: '', at: null }, whatsapp: { problem: '', at: null } };
  const cache = new Map();
  const modeRow = () => db.prepare('SELECT mode,since FROM message_mode WHERE id=1').get();
  const mode = () => (locked ? 'off' : modeRow().mode);
  function config(channel) {
    const row = key && db.prepare('SELECT data,since FROM message_channels WHERE channel=?').get(channel);
    if (!row) return null;
    if (cache.get(channel)?.sealed !== row.data) {
      let data = null;
      try {
        data = JSON.parse(openText(key, row.data));
      } catch {
        health[channel].problem = 'credentials';
      }
      cache.set(channel, { sealed: row.data, data });
    }
    const { data } = cache.get(channel);
    return data && { ...data, since: row.since };
  }
  function keep(channel, data, since) {
    db.prepare('INSERT INTO message_channels VALUES(?,?,?) ON CONFLICT(channel) DO UPDATE SET data=excluded.data,since=excluded.since')
      .run(channel, sealText(key, JSON.stringify(data)), since);
    Object.assign(health[channel], { problem: '', at: clock() });
  }
  const mailer = (c) => mailTransport(c, { fetcher, makeSmtp });
  const meta = (c) => whatsapp(c, { fetcher });

  const crm = (() => {
    try {
      return new URL(env.NOSTAY_CRM_WEBHOOK).protocol === 'https:' && env.NOSTAY_CRM_SECRET?.length >= 32;
    } catch {
      return false;
    }
  })();
  const ready = (channel) => (channel === 'crm' ? crm : !!config(channel));

  // ---- WhatsApp templates
  const rule = (kind) => db.prepare('SELECT * FROM routines WHERE kind=?').get(kind);
  function wanted(kind, lang) {
    const c = catalog[kind],
      text = textFor(kind, rule(kind), lang);
    if (text.lang !== lang) return null;
    return buildTemplate({ kind, lang, title: text.title, text: text.body, samples: samples[lang], button: openLabel[lang], url: base + c.path, category: 'UTILITY' });
  }
  const approved = (kind, lang) =>
    db.prepare("SELECT name,lang,body FROM wa_templates WHERE kind=? AND lang=? AND status='APPROVED' ORDER BY created DESC,rowid DESC LIMIT 1").get(kind, lang);
  // The last approved text keeps going out while Meta reviews a newer one.
  const templateFor = (kind, lang) => approved(kind, lang) || approved(kind, 'pt');
  function templates() {
    return Object.keys(catalog)
      .map((kind) => ({ kind, r: rule(kind) }))
      .filter(({ r }) => r?.enabled && r.whatsapp)
      .map(({ kind }) => ({
        kind,
        title: catalog[kind].title,
        audience: catalog[kind].audience,
        langs: Object.fromEntries(
          languages.filter((l) => l === 'pt' || catalog[kind][l]).map((lang) => {
            const want = base && wanted(kind, lang);
            const row = want && db.prepare('SELECT status,reason FROM wa_templates WHERE name=? AND lang=?').get(want.name, lang);
            return [lang, { status: row?.status || 'NONE', reason: row?.reason || '', older: !!approved(kind, lang) && row?.status !== 'APPROVED', own: !!want }];
          }),
        ),
      }));
  }
  const work = { running: false, done: 0, total: 0, error: '' };
  const saveTemplate = (t, lang, kind, status, reason = null) =>
    db.prepare(`INSERT INTO wa_templates VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(name,lang) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated=excluded.updated`)
      .run(t.name, lang, kind, t.body, t.payload.category, status, reason, clock(), clock());
  async function submit(list) {
    const c = config('whatsapp');
    Object.assign(work, { running: true, done: 0, total: list.length, error: '' });
    try {
      for (const { kind, lang, t } of list) {
        try {
          const made = await meta(c).create(t.payload);
          saveTemplate(t, lang, kind, String(made.status || 'PENDING').toUpperCase());
        } catch (e) {
          if (!e.status || meta(c).login(e)) throw e;
          saveTemplate(t, lang, kind, 'ERROR', e.message);
        }
        work.done++;
      }
      await syncTemplates();
    } catch (e) {
      work.error = e.status ? 'A Meta recusou o acesso. Confira o token.' : 'A Meta não respondeu. Tente de novo em alguns minutos.';
    } finally {
      work.running = false;
    }
  }
  async function syncTemplates() {
    const c = config('whatsapp');
    if (!c) return;
    const codes = Object.fromEntries(Object.entries(metaLanguages).map(([k, v]) => [v, k]));
    for (const r of await meta(c).templates())
      if (codes[r.language])
        db.prepare('UPDATE wa_templates SET status=?,reason=?,category=coalesce(?,category),updated=? WHERE name=? AND lang=?')
          .run(String(r.status).toUpperCase(), r.rejected_reason && r.rejected_reason !== 'NONE' ? r.rejected_reason : null, r.category || null, clock(), r.name, codes[r.language]);
    health.whatsapp.synced = clock();
  }

  // ---- E-mail quota (rolling 24 hours, like the providers count it)
  function room(priority) {
    const limit = Math.floor((config('email')?.daily || 0) * share[priority]),
      now = clock();
    const { n } = db.prepare('SELECT count(*) n FROM mail_log WHERE ts>?').get(now - day);
    if (n < limit) return 0;
    const first = db.prepare('SELECT ts FROM mail_log WHERE ts>? ORDER BY ts LIMIT 1 OFFSET ?').get(now - day, Math.max(0, n - limit));
    return (first?.ts || now) + day + 1000;
  }
  const spend = () => {
    db.prepare('INSERT INTO mail_log VALUES(?)').run(clock());
    db.prepare('DELETE FROM mail_log WHERE ts<?').run(clock() - 2 * day);
  };

  // ---- Links inside messages: they open without a login and only change contact preferences
  const seal = (id) => createHmac('sha256', linkKey).update('contact:' + id).digest('base64url').slice(0, 27);
  const contactLink = (id) => (linkKey ? base + '/api/avisos/' + id + '.' + seal(id) : '');
  function fromLink(token) {
    const [id, mark] = String(token).split('.');
    if (!linkKey || !/^\d{1,12}$/.test(id) || !/^[\w-]{27}$/.test(mark || '')) return null;
    if (!timingSafeEqual(Buffer.from(mark), Buffer.from(seal(id)))) return null;
    return db.prepare('SELECT id,lang FROM users WHERE id=? AND disabled=0').get(Number(id));
  }

  // Why a message would not leave right now ('' when it can).
  function blocked(channel, { kind, lang = 'pt', admin = false, at = Infinity } = {}) {
    if (channel === 'crm') return mode() !== 'live' ? 'Envio em simulação' : crm ? '' : 'CRM não configurado';
    if (mode() === 'off') return 'Envio em simulação';
    if (mode() === 'test' && !admin) return 'Modo de teste: só a equipe recebe';
    const c = config(channel);
    if (!c) return channel === 'email' ? 'E-mail não configurado' : 'WhatsApp não configurado';
    if (at < Math.max(modeRow().since, c.since)) return 'Aconteceu antes de ligar o envio';
    if (channel === 'whatsapp' && !templateFor(kind, lang)) return 'Modelo aguardando aprovação da Meta';
    return '';
  }
  async function sendMail(to, message, priority) {
    const c = config('email');
    if (!c) return { state: 'hold', info: 'E-mail não configurado' };
    const until = room(priority);
    if (until) return { state: 'hold', until, info: 'Limite diário de e-mails atingido' };
    spend();
    const result = await mailer(c).send({
      to,
      subject: message.title.replace(/[\r\n]+/g, ' ') + (message.offer ? '' : ' · Vemora Host'),
      html: emailHtml({ ...message, base }),
      text: emailText(message),
      unsubscribe: message.offer ? message.settings : '',
    });
    Object.assign(health.email, { problem: result.problem || (result.state === 'accepted' ? '' : health.email.problem), at: clock() });
    return result;
  }
  // message: {kind, lang, title, text, values, path, button, photo, facts, offer}
  async function push(channel, message, to, { id, detail, priority = 'notice' } = {}) {
    if (channel === 'crm') return pushCrm(id, detail);
    if (channel === 'email')
      return sendMail(
        to.email,
        { ...message, button: message.button || openLabel[message.lang], link: message.path ? (/^https:/.test(message.path) ? message.path : base + message.path) : '', settings: contactLink(to.id) },
        message.offer ? 'offer' : priority,
      );
    const t = templateFor(message.kind, message.lang);
    if (!t) return { state: 'hold', info: 'Modelo aguardando aprovação da Meta' };
    const result = await meta(config('whatsapp')).send({ to: to.phone, template: t, language: metaLanguages[t.lang], values: message.values || {} });
    if (result.gone) db.prepare("UPDATE wa_templates SET status='PAUSED',updated=? WHERE name=? AND lang=?").run(clock(), t.name, t.lang);
    Object.assign(health.whatsapp, { problem: result.problem || (result.state === 'accepted' ? '' : health.whatsapp.problem), at: clock() });
    return result;
  }
  async function pushCrm(id, detail) {
    const body = JSON.stringify({ eventId: id, ...detail });
    try {
      const res = await (fetcher || fetch)(env.NOSTAY_CRM_WEBHOOK, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': id, 'X-Nostay-Signature': createHmac('sha256', env.NOSTAY_CRM_SECRET).update(body).digest('hex') },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      const info = 'HTTP ' + res.status;
      return { state: res.ok ? 'accepted' : res.status === 429 || res.status >= 500 ? 'retry' : 'failed', info };
    } catch {
      return { state: 'retry', info: 'Sem confirmação do provedor' };
    }
  }

  // ---- Account messages: confirm the address, create a new password
  const accountTexts = {
    reset: {
      pt: ['Crie uma nova senha', 'Recebemos um pedido para trocar a senha da sua conta. O botão vale por 30 minutos e funciona uma vez.\nSe não foi você, ignore este e-mail. Sua senha continua a mesma.', 'Criar nova senha'],
      en: ['Create a new password', 'We received a request to change the password of your account. The button works once, for 30 minutes.\nIf it was not you, ignore this email. Your password stays the same.', 'Create new password'],
      es: ['Crea una nueva contraseña', 'Recibimos un pedido para cambiar la contraseña de tu cuenta. El botón funciona una vez, durante 30 minutos.\nSi no fuiste tú, ignora este correo. Tu contraseña sigue igual.', 'Crear nueva contraseña'],
    },
    verify: {
      pt: ['Confirme seu e-mail', 'Confirme este endereço para reservar e anunciar. O botão vale por 24 horas.\nSe você não criou uma conta, ignore este e-mail.', 'Confirmar e-mail'],
      en: ['Confirm your email', 'Confirm this address to book and to list a place. The button works for 24 hours.\nIf you did not create an account, ignore this email.', 'Confirm email'],
      es: ['Confirma tu correo', 'Confirma esta dirección para reservar y anunciar. El botón vale por 24 horas.\nSi no creaste una cuenta, ignora este correo.', 'Confirmar correo'],
    },
  };
  // In test mode only the team receives messages, so travelers are not asked to confirm anything yet.
  const accountReady = (admin = false) => !!config('email') && (mode() === 'live' || (mode() === 'test' && admin));
  async function sendAccount(user, purpose, token) {
    const lang = languages.includes(user.lang) ? user.lang : 'pt',
      [title, text, button] = accountTexts[purpose][lang];
    const link = base + '/entrar#' + new URLSearchParams({ [purpose === 'reset' ? 'redefinir' : 'confirmar']: token });
    const { state } = await sendMail(user.email, { lang, title, text, button, link }, 'account');
    if (!['accepted', 'check'].includes(state)) throw new Error('Account email delivery failed');
  }

  // ---- Panel actions
  async function act(b, user, req) {
    check(user.admin && user.master, 'Somente o administrador master configura os canais.', 403);
    if (b.action === 'templateSubmit') {
      check(config('whatsapp'), 'Conecte o WhatsApp antes de enviar os modelos.');
      check(!work.running, 'O envio dos modelos já está em andamento.');
      const list = templates().flatMap(({ kind, langs }) =>
        Object.entries(langs).filter(([, l]) => l.own && ['NONE', 'ERROR'].includes(l.status)).map(([lang]) => ({ kind, lang, t: wanted(kind, lang) })),
      );
      check(list.length, 'Todos os modelos já foram enviados para a Meta.');
      record(db, user.id, 'Modelos enviados para a Meta', list.length + ' modelos');
      submit(list);
      return { sent: list.length };
    }
    if (b.action === 'templateSync') {
      check(config('whatsapp'), 'Conecte o WhatsApp antes de consultar os modelos.');
      await syncTemplates().catch(() => fail('A Meta não respondeu. Tente de novo em alguns minutos.', 502));
      return {};
    }
    if (b.action === 'channelTest') return test(b, user);
    check(key, 'O servidor precisa da variável NOSTAY_MFA_KEY para guardar as credenciais.');
    check(base, 'O servidor precisa do endereço público do site em NOSTAY_PUBLIC_URL.');
    transaction(() => reauth(req));
    if (b.action === 'channelMode') {
      check(['off', 'test', 'live'].includes(b.mode), 'Escolha um modo de envio.');
      check(!locked, 'O servidor está travado em simulação.');
      check(b.mode === 'off' || config('email') || config('whatsapp'), 'Conecte o e-mail ou o WhatsApp antes de ligar o envio.');
      transaction(() => {
        db.prepare('UPDATE message_mode SET mode=?,since=? WHERE id=1').run(b.mode, clock());
        record(db, user.id, 'Modo de envio', { off: 'Simulação', test: 'Teste com a equipe', live: 'Ativo' }[b.mode]);
      });
      return {};
    }
    const channel = b.action === 'channelEmail' ? 'email' : 'whatsapp',
      old = config(channel);
    if (b.disable === true) {
      db.prepare('DELETE FROM message_channels WHERE channel=?').run(channel);
      record(db, user.id, (channel === 'email' ? 'E-mail' : 'WhatsApp') + ' desconectado', 'Vemora Host');
      return {};
    }
    return channel === 'email' ? setupMail(b, user, old) : setupWhatsApp(b, user, old);
  }
  const text = (value, max) => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, max);
  async function setupMail(b, user, old) {
    const daily = Number(b.daily) || 1000,
      name = text(b.name, 60) || 'Vemora Host';
    check(Number.isInteger(daily) && daily >= 20 && daily <= 50000, 'O limite diário vai de 20 a 50.000 e-mails.');
    let next;
    if (b.provider === 'api') {
      const token = text(b.token, 500) || (old?.provider === 'api' ? old.token : '');
      check(token.length >= 20, 'Cole o token da API de e-mail da Hostinger.');
      let boxes;
      try {
        boxes = await mailer({ provider: 'api', token }).mailboxes();
      } catch {
        fail('A Hostinger não respondeu. Tente de novo em alguns minutos.', 502);
      }
      check(boxes, 'A Hostinger recusou este token. Gere outro e tente de novo.');
      check(boxes.length, 'Este token não alcança nenhuma caixa de e-mail.');
      const wish = text(b.address, 254).toLowerCase() || old?.address;
      const box = boxes.length === 1 ? boxes[0] : boxes.find((m) => m.address === wish);
      if (!box) return { choose: boxes.map((m) => m.address) };
      next = { provider: 'api', token, mailbox: box.id, address: box.address, name, daily };
    } else {
      check(b.provider === 'smtp', 'Escolha como enviar os e-mails.');
      const [host, port] = smtpHosts[b.service] || [text(b.host, 200).toLowerCase(), Number(b.port)];
      const mail = text(b.user, 254).toLowerCase(),
        address = text(b.address, 254).toLowerCase() || mail,
        password = String(b.password || '') || (old?.provider === 'smtp' && old.user === mail && old.host === host ? old.password : '');
      check(/^(?=.{4,200}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) && [465, 587, 2525].includes(port), 'Confira o servidor e a porta (465 ou 587).');
      check(isEmail(mail) && isEmail(address), 'Informe o endereço completo da caixa de e-mail.');
      check(password && password.length <= 500, 'Informe a senha da caixa de e-mail.');
      next = { provider: 'smtp', service: smtpHosts[b.service] ? b.service : 'other', host, port, user: mail, password, address, name, daily };
      const result = await mailer(next).verify();
      check(result.ok, result.credentials ? 'O servidor recusou o usuário ou a senha.' : 'O servidor de e-mail não respondeu. Confira o endereço e a porta.');
    }
    keep('email', next, old?.address === next.address ? old.since : clock());
    record(db, user.id, 'E-mail conectado', next.address);
    return {};
  }
  async function setupWhatsApp(b, user, old) {
    const next = {
      phoneId: text(b.phoneId, 30),
      wabaId: text(b.wabaId, 30),
      version: text(b.version, 6) || old?.version || version,
      token: text(b.token, 1000) || old?.token || '',
      appSecret: text(b.appSecret, 200) || old?.appSecret || '',
      verify: old?.verify || randomBytes(18).toString('base64url'),
    };
    check(validWhatsApp(next), 'Confira os dois identificadores, a versão da API e o token.');
    check(/^[a-f0-9]{32}$/i.test(next.appSecret), 'Confira a chave secreta do aplicativo. Ela tem 32 letras e números.');
    try {
      Object.assign(next, { profile: await meta(next).profile() });
      await meta(next).templates();
    } catch (e) {
      check(false, !e.status ? 'A Meta não respondeu. Tente de novo em alguns minutos.' : 'A Meta recusou os dados: ' + e.message);
    }
    next.subscribed = await meta(next).subscribe().then(() => true, () => false);
    const same = old?.wabaId === next.wabaId;
    transaction(() => {
      keep('whatsapp', next, old?.phoneId === next.phoneId ? old.since : clock());
      if (!same) db.exec('DELETE FROM wa_templates');
      record(db, user.id, 'WhatsApp conectado', next.profile.phone || next.phoneId);
    });
    await syncTemplates().catch(() => {});
    return {};
  }
  async function test(b, user) {
    check(!locked, 'O servidor está travado em simulação.');
    const lang = 'pt',
      values = { ...samples.pt, nome: user.name },
      c = catalog.confirmed;
    if (b.channel === 'email') {
      check(config('email'), 'Conecte o e-mail antes de testar.');
      const r = await sendMail(user.email, {
        lang, title: 'Teste de envio', text: 'Se você está lendo esta mensagem, o e-mail do Vemora Host está funcionando.\nAbaixo, um exemplo de reserva.',
        facts: [['Imóvel', values.imovel], ['Entrada', values.entrada], ['Saída', values.saida], ['Total', values.total]],
        button: openLabel.pt, link: base + '/admin?aba=automacoes',
      }, 'account');
      check(r.state === 'accepted', 'O teste não saiu. ' + r.info, 502);
      return { to: user.email };
    }
    check(b.channel === 'whatsapp' && config('whatsapp'), 'Conecte o WhatsApp antes de testar.');
    const phone = String(b.phone || '').replace(/[\s()-]/g, '');
    check(/^\+[1-9]\d{7,14}$/.test(phone), 'Use o código do país, DDD e número, por exemplo +5545999999999.');
    const kind = ['confirmed', ...Object.keys(catalog)].find((k) => approved(k, 'pt'));
    check(kind, 'A Meta ainda não aprovou nenhum modelo. Envie os modelos e aguarde a aprovação.');
    const r = await push('whatsapp', { kind, lang, title: c.title, text: fill(c.body, values), values }, { phone });
    check(r.state === 'accepted', 'O teste não saiu. ' + r.info, 502);
    return { to: phone };
  }

  // ---- What Meta reports: approvals, deliveries, replies and people who do not want messages
  function hear(body, signature, { reply = () => {} } = {}) {
    const c = config('whatsapp');
    if (!c || !signedBy(c.appSecret, body, signature)) return false;
    let data;
    try {
      data = JSON.parse(body.toString('utf8'));
    } catch {
      return false;
    }
    const codes = Object.fromEntries(Object.entries(metaLanguages).map(([k, v]) => [v, k]));
    const rank = { sent: 1, delivered: 2, read: 3, failed: 4 };
    const person = (...ids) => {
      for (const id of ids.filter(Boolean)) {
        const known = db.prepare('SELECT user FROM wa_people WHERE contact=?').get(String(id));
        if (known) return known.user;
        if (/^\d{8,15}$/.test(id)) {
          const same = db.prepare("SELECT user FROM guest_options WHERE phone IN (?,?) ORDER BY changed DESC").get('+' + id, '+' + id.replace(/^(55\d\d)(\d{8})$/, '$19$2'));
          if (same) return same.user;
        }
      }
      return null;
    };
    transaction(() => {
      for (const change of (data.entry || []).flatMap((e) => e.changes || [])) {
        const v = change.value || {};
        if (change.field === 'message_template_status_update' && codes[v.message_template_language])
          db.prepare('UPDATE wa_templates SET status=?,reason=?,updated=? WHERE name=? AND lang=?').run(
            String(v.event || '').toUpperCase(), v.reason && v.reason !== 'NONE' ? String(v.reason).slice(0, 200) : null, clock(), String(v.message_template_name), codes[v.message_template_language]);
        for (const s of v.statuses || []) {
          if (!Object.hasOwn(rank, s.status)) continue;
          for (const table of ['outbox', 'direct_jobs']) {
            const job = db.prepare(`SELECT id,recipient,receipt FROM ${table} WHERE remote=?`).get(String(s.id));
            if (!job) continue;
            if (s.recipient_user_id && job.recipient)
              db.prepare('INSERT OR REPLACE INTO wa_people VALUES(?,?)').run(String(s.recipient_user_id), job.recipient);
            if ((rank[s.status] || 0) <= (rank[job.receipt] || 0)) continue;
            if (s.status === 'failed')
              db.prepare(`UPDATE ${table} SET receipt='failed',state='failed',info=? WHERE id=?`).run(('Meta: ' + (s.errors?.[0]?.title || 'entrega recusada')).slice(0, 180), job.id);
            else db.prepare(`UPDATE ${table} SET receipt=? WHERE id=?`).run(s.status, job.id);
          }
        }
        for (const p of v.user_preferences || []) {
          const user = person(p.user_id, p.wa_id);
          if (user && p.value === 'stop') stop(user, 'offers_whatsapp', 'Pedido feito no WhatsApp');
        }
        for (const m of v.messages || []) {
          const who = v.contacts?.find((x) => x.wa_id === m.from || x.user_id === m.from_user_id) || v.contacts?.[0];
          const user = person(m.from_user_id, m.from);
          const said = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || '';
          if (stopWords.test(said)) {
            if (user) stop(user, 'whatsapp', 'Respondeu "' + said.trim().slice(0, 20) + '"');
          } else reply({ id: m.id, user, name: who?.profile?.name, phone: m.from ? '+' + m.from : '', body: said || 'Enviou um arquivo ou áudio pelo WhatsApp.' });
        }
      }
    });
    return true;
  }
  const greet = (mode, token) => {
    const c = config('whatsapp');
    const a = Buffer.from(String(token || '')),
      z = Buffer.from(c?.verify || '');
    return mode === 'subscribe' && z.length > 0 && a.length === z.length && timingSafeEqual(a, z);
  };
  function stop(user, what, reason) {
    const all = what === 'whatsapp';
    const row = db.prepare('SELECT * FROM guest_options WHERE user=?').get(user);
    if (!row) {
      // Only e-mail notices go out without a saved choice.
      if (what === 'email' || what === 'offers_email')
        db.prepare("INSERT INTO guest_options(user,email,whatsapp,phone,changed) VALUES(?,?,0,'',?)").run(user, what === 'email' ? 0 : 1, clock());
    } else db.prepare(`UPDATE guest_options SET ${what}=0${all ? ',offers_whatsapp=0' : what === 'email' ? ',offers_email=0' : ''},changed=? WHERE user=?`).run(clock(), user);
    record(db, user, 'Pediu para não receber', { whatsapp: 'WhatsApp', offers_whatsapp: 'Ofertas por WhatsApp', email: 'E-mail', offers_email: 'Ofertas por e-mail' }[what], reason);
  }

  function view(master) {
    const mail = config('email'),
      wa = config('whatsapp');
    const { n } = db.prepare('SELECT count(*) n FROM mail_log WHERE ts>?').get(clock() - day);
    return {
      mode: mode(),
      locked,
      lockReason: !key ? 'key' : !base ? 'url' : locked ? 'server' : '',
      email: mail ? { on: true, provider: mail.provider, service: mail.service, address: mail.address, name: mail.name, daily: mail.daily, used: n, ...health.email,
        ...(master && mail.provider === 'smtp' ? { host: mail.host, port: mail.port, user: mail.user } : {}) } : { on: false },
      whatsapp: wa ? { on: true, ...wa.profile, subscribed: wa.subscribed, ...health.whatsapp,
        ...(master ? { phoneId: wa.phoneId, wabaId: wa.wabaId, version: wa.version, hook: base + '/api/hooks/whatsapp', verify: wa.verify } : {}) } : { on: false, version },
      crm: { on: crm },
      templates: wa ? templates() : [],
      work: { ...work },
    };
  }
  return {
    base, mode, ready, blocked, push, act, view, hear, greet, stop, fromLink, contactLink, accountReady, sendAccount, templateFor, wanted, approved, config,
    live: () => mode() === 'live',
    createTemplate: async (kind, lang, t) => {
      const made = await meta(config('whatsapp')).create(t.payload);
      saveTemplate(t, lang, kind, String(made.status || 'PENDING').toUpperCase());
    },
    // Approvals normally arrive by themselves; this covers an account whose webhook is not set yet.
    async tick() {
      if (!config('whatsapp') || clock() - (health.whatsapp.synced || 0) < 15 * 60000) return;
      if (db.prepare("SELECT 1 FROM wa_templates WHERE status IN ('PENDING','IN_APPEAL','SUBMITTING')").get()) await syncTemplates().catch(() => {});
    },
  };
}
