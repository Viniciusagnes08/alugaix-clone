import express from 'express';
import { randomUUID } from 'node:crypto';
import { installDelivery, planDelivery, noticeOf, isNotice } from './payment-delivery.js';
import { accountAccess, allowed, record } from './admin.js';
import { sentBack, summarize } from './src/billing.js';
import { addDays, homeZone, todayISO, zoned } from './src/rules.js';
import { hourText, houseOf } from './src/policies.js';
import { catalog, audiences, fieldsFor, fill, formats, formerTexts, languages, openLabel, samples, textFor } from './message-texts.js';
import { calendars } from './calendar-sync.js';

export function migrateAutomation(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS guest_options(user INTEGER PRIMARY KEY REFERENCES users,email INTEGER NOT NULL,whatsapp INTEGER NOT NULL,phone TEXT,changed INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS guest_guides(stay INTEGER PRIMARY KEY REFERENCES listings,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS feedback(booking TEXT PRIMARY KEY REFERENCES bookings,score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),comment TEXT NOT NULL,created INTEGER NOT NULL,handled INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS routines(kind TEXT PRIMARY KEY,body TEXT NOT NULL,days INTEGER,enabled INTEGER NOT NULL DEFAULT 1,email INTEGER DEFAULT 1,whatsapp INTEGER DEFAULT 1);
 CREATE TABLE IF NOT EXISTS journeys(booking TEXT PRIMARY KEY REFERENCES bookings,rev INTEGER NOT NULL,kind TEXT NOT NULL,changed INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS journey_pending(booking TEXT PRIMARY KEY REFERENCES bookings);
 CREATE TRIGGER IF NOT EXISTS new_pending AFTER INSERT ON journeys BEGIN
 INSERT OR IGNORE INTO journey_pending VALUES(NEW.booking); END;
 CREATE TRIGGER IF NOT EXISTS revision_pending AFTER UPDATE ON journeys BEGIN
 INSERT OR IGNORE INTO journey_pending VALUES(NEW.booking); END;
 CREATE TRIGGER IF NOT EXISTS departure_pending AFTER UPDATE OF departure ON bookings WHEN NEW.user IS NOT NULL BEGIN
 INSERT OR IGNORE INTO journey_pending VALUES(NEW.id); END;
 CREATE TRIGGER IF NOT EXISTS timing_pending AFTER UPDATE OF days ON routines WHEN OLD.days<>NEW.days BEGIN
 INSERT OR IGNORE INTO journey_pending SELECT booking FROM journeys; END;
 CREATE TABLE IF NOT EXISTS movement_notices(source TEXT REFERENCES movements,kind TEXT,booking TEXT REFERENCES bookings,recipient INTEGER REFERENCES users,created TEXT,PRIMARY KEY(source,kind));
 CREATE TRIGGER IF NOT EXISTS manual_notice AFTER INSERT ON movements WHEN NEW.kind='charge' AND NEW.state='paid' BEGIN
 INSERT OR IGNORE INTO movement_notices SELECT NEW.id,'payment',NEW.booking,user,NEW.updated FROM bookings WHERE id=NEW.booking;
 END;
 CREATE TRIGGER IF NOT EXISTS status_notice AFTER UPDATE OF state ON movements WHEN NEW.kind='charge' AND NEW.state<>OLD.state AND NEW.state IN ('paid','refunded') BEGIN
 INSERT OR IGNORE INTO movement_notices SELECT NEW.id,CASE WHEN NEW.state='paid' THEN 'payment' ELSE 'refund' END,NEW.booking,user,NEW.updated FROM bookings WHERE id=NEW.booking;
 END;
 INSERT OR IGNORE INTO journeys SELECT id,1,'existing',unixepoch()*1000 FROM bookings WHERE user IS NOT NULL;
 CREATE TRIGGER IF NOT EXISTS journey_created AFTER INSERT ON bookings WHEN NEW.user IS NOT NULL BEGIN
 INSERT INTO journeys VALUES(NEW.id,1,'confirmed',unixepoch()*1000); END;
 CREATE TRIGGER IF NOT EXISTS journey_modified AFTER UPDATE OF user,start,end,guests,stayId,total,cancelled ON bookings WHEN NEW.user IS NOT NULL BEGIN
 UPDATE journeys SET rev=rev+1,kind=CASE WHEN NEW.cancelled=1 THEN 'cancelled' ELSE 'changed' END,changed=unixepoch()*1000 WHERE booking=NEW.id; END;
 CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,booking TEXT NOT NULL REFERENCES bookings,recipient INTEGER REFERENCES users,rev INTEGER NOT NULL,kind TEXT NOT NULL,channel TEXT NOT NULL,source TEXT NOT NULL DEFAULT '',scheduled INTEGER NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,attempts INTEGER DEFAULT 0,info TEXT,body TEXT,updated INTEGER NOT NULL,seen INTEGER DEFAULT 0,live INTEGER NOT NULL, UNIQUE(booking,rev,kind,channel,source));
 CREATE INDEX IF NOT EXISTS outboxDue ON outbox(state,due);
 CREATE INDEX IF NOT EXISTS outboxRecipient ON outbox(recipient,state);`);
  installDelivery(db);
  const add = db.prepare('INSERT OR IGNORE INTO routines(kind,body,days) VALUES(?,?,?)');
  for (const [kind, { body, days }] of Object.entries(catalog)) add.run(kind, body, days);
  for (const [kind, texts] of Object.entries(formerTexts))
    for (const old of texts) db.prepare('UPDATE routines SET body=? WHERE kind=? AND body=?').run(catalog[kind].body, kind, old);
  // A partial refund keeps the payment as received, so it needs its own notice.
  if (db.prepare('PRAGMA table_info(movements)').all().some((c) => c.name === 'back'))
    db.exec(`DROP TRIGGER IF EXISTS partial_refund_notice;
      CREATE TRIGGER partial_refund_notice AFTER UPDATE OF back ON movements WHEN NEW.kind='charge' AND NEW.state IN ('paid','confirmed') AND NEW.back>OLD.back BEGIN
      INSERT OR IGNORE INTO movement_notices SELECT NEW.id,'refund',NEW.booking,user,NEW.updated FROM bookings WHERE id=NEW.booking;
      DELETE FROM payment_notices WHERE movement=NEW.id AND NEW.mode<>'demo';
      INSERT INTO payment_notices(movement,status) SELECT NEW.id,'refunded' WHERE NEW.mode<>'demo'; END;`);
}
// Notices that do not belong to a booking: chat, listings, contact form and campaigns.
export function migrateDirect(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS direct_jobs(id TEXT PRIMARY KEY,kind TEXT NOT NULL,source TEXT NOT NULL,recipient INTEGER NOT NULL REFERENCES users,channel TEXT NOT NULL,data TEXT NOT NULL,
   created INTEGER NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,info TEXT,body TEXT,remote TEXT,receipt TEXT,updated INTEGER NOT NULL,UNIQUE(kind,source,recipient,channel));
  CREATE INDEX IF NOT EXISTS direct_due ON direct_jobs(state,due);
  CREATE INDEX IF NOT EXISTS direct_remote ON direct_jobs(remote) WHERE remote IS NOT NULL;
  CREATE INDEX IF NOT EXISTS direct_person ON direct_jobs(recipient,kind,updated);
  CREATE TABLE IF NOT EXISTS message_events(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,ref TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS listing_new_review AFTER INSERT ON listings WHEN json_extract(NEW.data,'$.review')=1 BEGIN
   INSERT INTO message_events(kind,ref) VALUES('listing_review',NEW.id); END;
  CREATE TRIGGER IF NOT EXISTS listing_back_review AFTER UPDATE OF data ON listings WHEN coalesce(json_extract(OLD.data,'$.review'),0)=0 AND json_extract(NEW.data,'$.review')=1 BEGIN
   INSERT INTO message_events(kind,ref) VALUES('listing_review',NEW.id); END;
  CREATE TRIGGER IF NOT EXISTS listing_released AFTER UPDATE OF data ON listings WHEN json_extract(OLD.data,'$.review')=1 AND coalesce(json_extract(NEW.data,'$.review'),0)=0 BEGIN
   INSERT INTO message_events(kind,ref) VALUES('listing_approved',NEW.id); END;
  CREATE TRIGGER IF NOT EXISTS contact_arrived AFTER INSERT ON contact_messages BEGIN
   INSERT INTO message_events(kind,ref) VALUES('contact_new',NEW.id); END;`);
}
// Each stay runs on the clock of its own place, with the times agreed at booking.
const stayClock = (r, date, time) => zoned(date, time, r.zone || homeZone);
const houseRules = (r) => houseOf(JSON.parse(r.house || '{}'));
const afterStay = (r, now) => !!r.departure || now >= stayClock(r, r.end, houseRules(r).checkout);
const ended = (r, now) => !r.cancelled && afterStay(r, now);
const names = { inbox: 'Minhas viagens', email: 'E-mail', whatsapp: 'WhatsApp', push: 'Notificação do app' };
const external = ['email', 'whatsapp', 'push'];
const hour = 3600000;
const loaded = `SELECT b.*,j.rev,j.kind AS event,j.changed,l.data,u.name,c.owner,t.house,t.zone,k.keep AS kept
 FROM bookings b JOIN journeys j ON j.booking=b.id JOIN listings l ON l.id=b.stayId JOIN users u ON u.id=b.user LEFT JOIN contracts c ON c.booking=b.id
 LEFT JOIN booking_rules t ON t.booking=b.id LEFT JOIN cancellations k ON k.booking=b.id`;
// Without a saved choice, booking e-mails go out and WhatsApp does not: Meta asks for an opt-in.
const reader = `SELECT u.id,u.name,u.email,u.lang,u.admin,u.disabled,u.pending,coalesce(o.phone,'') AS phone,coalesce(o.email,1) AS wants_email,coalesce(o.whatsapp,0) AS wants_whatsapp,
 coalesce(o.offers_email,0) AS offers_email,coalesce(o.offers_whatsapp,0) AS offers_whatsapp,EXISTS(SELECT 1 FROM verified_emails v WHERE v.user=u.id AND v.email=u.email) AS verified
 FROM users u LEFT JOIN guest_options o ON o.user=u.id WHERE u.id=?`;
const labels = {
  pt: { imovel: 'Imóvel', entrada: 'Entrada', saida: 'Saída', total: 'Total', saldo: 'Saldo em aberto', valor: 'Valor', metodo: 'Forma', codigo: 'Reserva', nome: 'Hóspede', devolucao: 'A devolver' },
  en: { imovel: 'Place', entrada: 'Check-in', saida: 'Check-out', total: 'Total', saldo: 'Open balance', valor: 'Amount', metodo: 'Method', codigo: 'Booking', nome: 'Guest', devolucao: 'Refund' },
  es: { imovel: 'Alojamiento', entrada: 'Entrada', saida: 'Salida', total: 'Total', saldo: 'Saldo pendiente', valor: 'Valor', metodo: 'Forma', codigo: 'Reserva', nome: 'Huésped', devolucao: 'A devolver' },
};
const methods = {
  pt: { PIX: 'Pix', BANK: 'Transferência', CREDIT_CARD: 'Cartão', CASH: 'Dinheiro' },
  en: { PIX: 'Pix', BANK: 'Bank transfer', CREDIT_CARD: 'Card', CASH: 'Cash' },
  es: { PIX: 'Pix', BANK: 'Transferencia', CREDIT_CARD: 'Tarjeta', CASH: 'Efectivo' },
};
const factsFor = (kind) =>
  isNotice(kind) || ['payment', 'refund'].includes(kind) ? ['codigo', 'imovel', 'metodo', 'valor']
    : kind === 'reminder' ? ['imovel', 'entrada', 'saida', 'saldo']
    : /^host_/.test(kind) ? ['imovel', 'nome', 'entrada', 'saida', 'total']
    : kind === 'cancelled' ? ['imovel', 'entrada', 'saida', 'total', 'devolucao', 'codigo']
    : kind === 'refund_due' ? ['codigo', 'imovel', 'nome', 'valor']
    : ['confirmed', 'changed'].includes(kind) ? ['imovel', 'entrada', 'saida', 'total', 'codigo']
    : kind === 'checkin' ? ['imovel', 'entrada', 'saida'] : [];
export function automation({ db, transaction, api, fail, env = process.env, clock = Date.now, fetchCalendar, channels, campaigns, reviews, pushes }) {
  const cal = calendars({ db, transaction, env, clock, fetchCalendar });
  const settings = () =>
    db
      .prepare('SELECT * FROM routines')
      .all()
      .filter((r) => catalog[r.kind])
      .map((r) => {
        const c = catalog[r.kind];
        const texts = Object.fromEntries(languages.filter((l) => l === 'pt' || c[l]).map((l) => [l, l === 'pt' ? r.body : r[l] || (r.body === c.body ? c[l][1] : '')]));
        return { ...r, title: c.title, audience: audiences[c.audience], money: !!c.money, fields: fieldsFor(r.kind), texts, titles: { pt: c.title, en: c.en?.[0], es: c.es?.[0] } };
      });
  const moves = (id) => db.prepare("SELECT * FROM movements WHERE booking=? AND kind='charge'").all(id);
  const situation = (r) =>
    summarize({ ...r, commission: 0, deposit: 0 }, moves(r.id), todayISO(new Date(clock())));
  const machine = (b) => db.prepare(loaded + ' WHERE b.id=?').get(b);
  const feedback = (b) => db.prepare('SELECT * FROM feedback WHERE booking=?').get(b);
  const save =
    db.prepare(`INSERT INTO outbox(id,booking,recipient,rev,kind,channel,source,scheduled,due,state,updated,live) VALUES(?,?,?,?,?,?,?,?,?,'waiting',?,0)
 ON CONFLICT(booking,rev,kind,channel,source) DO UPDATE SET scheduled=excluded.scheduled,due=excluded.due WHERE outbox.state='waiting' AND outbox.scheduled<>excluded.scheduled`);
  function plan() {
    const now = clock(),
      config = Object.fromEntries(settings().map((x) => [x.kind, x]));
    for (const table of ['outbox', 'direct_jobs'])
      db.prepare(`UPDATE ${table} SET state='check',info='Envio interrompido. Confira o provedor.' WHERE state='sending' AND updated<?`).run(now - 120000);
    db.prepare(
      "UPDATE outbox SET state='skipped',info='Reserva alterada' WHERE state IN ('waiting','retry') AND rev>0 AND NOT EXISTS (SELECT 1 FROM journeys WHERE booking=outbox.booking AND rev=outbox.rev)",
    ).run();
    function enqueue(r, kind, when, source = '') {
      const inside = catalog[kind].audience === 'guest' && !isNotice(kind);
      for (const channel of inside ? ['inbox', ...external] : external)
        save.run(randomUUID(), r.id, r.user, source ? 0 : r.rev, kind, channel, source, when, when, now);
    }
    // Only replan reservations affected by a booking change or new reminder timing.
    for (const r of db.prepare(loaded + ' JOIN journey_pending q ON q.booking=b.id').all()) {
      if (r.event !== 'existing') {
        enqueue(r, r.event, r.changed);
        if (r.owner && r.owner !== r.user) enqueue({ ...r, user: r.owner }, 'host_' + r.event, r.changed);
      }
      const house = houseRules(r);
      if (!r.cancelled && !(r.event === 'existing' && stayClock(r, r.end, house.checkout) < r.changed)) {
        for (const [kind, date, hour] of [
          ['reminder', r.start, '09:00'],
          ['checkin', r.start, '10:00'],
          ['checkout', r.end, '17:00'],
        ]) {
          const due = stayClock(r, addDays(date, -config[kind].days), kind === 'checkout' && !config[kind].days ? '08:00' : hour);
          const when = Math.max(r.changed, due);
          enqueue(r, kind, when);
        }
        enqueue(r, 'survey', r.departure ? Date.parse(r.departure) : stayClock(r, r.end, house.checkout) + 2 * 3600000);
      }
    }
    db.exec('DELETE FROM journey_pending');
    for (const notice of db.prepare('SELECT * FROM movement_notices').all()) {
      const r = machine(notice.booking);
      if (r?.user === notice.recipient)
        enqueue(r, notice.kind, Date.parse(notice.created), notice.source);
    }
    db.exec('DELETE FROM movement_notices');
    planDelivery(db, enqueue, now);
    planDirect(now);
    campaigns.plan();
  }
  function planDirect(now) {
    const add = db.prepare("INSERT OR IGNORE INTO direct_jobs(id,kind,source,recipient,channel,data,created,due,state,updated) VALUES(?,?,?,?,?,?,?,?,'waiting',?)");
    const put = (kind, source, user, values) => {
      for (const channel of external) add.run(randomUUID(), kind, source, user, channel, JSON.stringify(values), now, now, now);
    };
    const team = (...modules) =>
      db.prepare('SELECT id,admin,master,grants FROM users WHERE admin=1 AND disabled=0 AND pending=0').all().filter((u) => modules.some((m) => allowed(accountAccess(u), m)));
    for (const e of db.prepare('SELECT * FROM message_events').all()) {
      if (e.kind === 'contact_new') {
        const m = db.prepare('SELECT name FROM contact_messages WHERE id=?').get(e.ref);
        if (m) for (const u of team('usuarios', 'hospedes', 'proprietarios')) put(e.kind, e.ref, u.id, { nome: m.name });
        continue;
      }
      if (e.kind === 'system_alert') {
        const a = db.prepare('SELECT text FROM system_alerts WHERE id=?').get(Number(e.ref.slice(1)));
        if (a) for (const u of db.prepare('SELECT id FROM users WHERE master=1 AND disabled=0').all()) put(e.kind, e.ref, u.id, { aviso: a.text });
        continue;
      }
      if (e.kind.startsWith('identity_')) {
        const id = Number(e.ref.slice(1)),
          host = db.prepare('SELECT name FROM users WHERE id=?').get(id);
        if (!host) continue;
        // Only the master sees documents, so only the master is told.
        const people = e.kind === 'identity_new' ? db.prepare('SELECT id FROM users WHERE master=1 AND disabled=0').all() : [{ id }];
        for (const u of people) put(e.kind, id + ':' + e.id, u.id, { nome: host.name.trim().split(/\s+/)[0] });
        continue;
      }
      if (['report_new', 'listing_paused'].includes(e.kind)) {
        const l = db.prepare("SELECT owner,json_extract(data,'$.name') AS name FROM listings WHERE id=?").get(Number(e.ref.slice(1)));
        if (l) for (const id of e.kind === 'report_new' ? team('imoveis').map((u) => u.id) : [l.owner].filter(Boolean)) put(e.kind, e.ref + ':' + e.id, id, { imovel: l.name });
        continue;
      }
      if (e.kind.startsWith('review_')) {
        const r = machine(e.ref),
          f = r && feedback(r.id),
          stay = r && JSON.parse(r.data);
        if (f && !stay.demo && r.owner) put(e.kind, r.id, e.kind === 'review_new' ? r.owner : r.user, { nome: r.name.trim().split(/\s+/)[0], imovel: stay.name, nota: f.score + '/5' });
        continue;
      }
      if (e.kind === 'refund_due') {
        const r = machine(e.ref),
          back = r && situation(r).excess;
        if (back && !JSON.parse(r.data).demo)
          for (const u of team('financeiro')) put(e.kind, r.id, u.id, { nome: r.name, imovel: JSON.parse(r.data).name, codigo: r.id.slice(0, 8), valor: formats.money(back, 'pt') });
        continue;
      }
      const l = db.prepare('SELECT l.id,l.owner,l.data,u.name FROM listings l JOIN users u ON u.id=l.owner WHERE l.id=?').get(Number(e.ref));
      if (!l) continue;
      const values = { nome: l.name, imovel: JSON.parse(l.data).name };
      for (const id of e.kind === 'listing_approved' ? [l.owner] : team('imoveis').map((u) => u.id)) put(e.kind, l.id + ':' + e.id, id, values);
    }
    db.exec('DELETE FROM message_events');
    // One notice per batch of unread messages, after a few minutes: whoever is chatting is not disturbed.
    const unread = db.prepare(`SELECT min(m.id) AS first,min(m.ts) AS since,t.id,t.guest,t.host,l.data,CASE WHEN m.sender=t.guest THEN t.host ELSE t.guest END AS reader
      FROM chat_messages m JOIN threads t ON t.id=m.thread JOIN listings l ON l.id=t.stay WHERE m.seen=0 AND m.ts>? GROUP BY t.id,m.sender HAVING min(m.ts)<?`).all(now - 24 * hour, now - 180000);
    for (const m of unread) {
      const stay = JSON.parse(m.data);
      if (!stay.demo) put(m.reader === m.host ? 'chat_host' : 'chat_guest', m.id + ':' + m.first, m.reader, { nome: db.prepare('SELECT name FROM users WHERE id=?').get(m.guest).name, imovel: stay.name });
    }
  }
  const ownPhoto = (stay) => (/^\/api\/photos\//.test(stay.photos?.[0]) ? channels.base + stay.photos[0] : '');
  // Checks the booking again at the time of sending: what changed since then is not announced.
  function subject(job, r) {
    const now = clock();
    if (!r) return { skip: 'Reserva alterada' };
    if (isNotice(job.kind)) return noticeOf(db, job, r);
    const forHost = job.kind.startsWith('host_');
    if ((forHost ? r.owner : r.user) !== job.recipient || (job.rev && job.rev !== r.rev)) return { skip: 'Reserva alterada' };
    const kind = forHost ? job.kind.slice(5) : job.kind;
    if (!job.source && kind !== 'cancelled' && r.cancelled) return { skip: 'Reserva cancelada' };
    if (['confirmed', 'changed', 'checkout', 'checkin', 'reminder'].includes(kind) && afterStay(r, now)) return { skip: 'Estadia encerrada' };
    if (['checkin', 'reminder'].includes(kind) && (r.arrival || now >= stayClock(r, r.start, houseRules(r).checkin))) return { skip: 'Entrada iniciada' };
    if (kind === 'reminder') {
      const s = situation(r);
      if (db.prepare("SELECT 1 FROM pix_orders p JOIN movements m ON m.id=p.movement WHERE m.booking=? AND m.state='pending' AND p.reported IS NOT NULL").get(r.id)) return { skip: 'Pix informado em conferência' };
      if (!s.due || s.review) return { skip: 'Sem saldo exigível' };
    }
    if (kind === 'survey' && (feedback(r.id) || !ended(r, now))) return { skip: 'Pesquisa respondida ou indisponível' };
    const tx = job.source && moves(r.id).find((x) => x.id === job.source);
    if (job.channel !== 'inbox' && kind === 'payment' && r.cancelled) return { skip: 'Reserva cancelada' };
    if (kind === 'payment' && tx?.state !== 'paid') return { skip: 'Recebimento não vigente' };
    if (kind === 'refund' && !(tx && sentBack(tx))) return { skip: 'Estorno não vigente' };
    return { tx };
  }
  function compose(kind, person, values, extra = {}) {
    const lang = catalog[kind].audience === 'admin' ? 'pt' : languages.includes(person.lang) ? person.lang : 'pt';
    const text = textFor(kind, db.prepare('SELECT * FROM routines WHERE kind=?').get(kind), lang),
      said = values(text.lang);
    return {
      kind,
      lang: text.lang,
      title: text.title,
      text: fill(text.body, said),
      values: said,
      path: catalog[kind].path,
      facts: factsFor(kind).filter((k) => said[k]).map((k) => [labels[text.lang][k], said[k]]),
      ...extra,
    };
  }
  // Is this person reachable by this channel, and did they allow it?
  function refusal(person, channel) {
    if (!person || person.disabled || person.pending) return 'Conta inativa ou convite pendente';
    if (channel === 'push' && !pushes.count(person.id)) return 'Nenhum aparelho com notificações';
    if (channel === 'email' && !person.wants_email) return 'Canal não autorizado pela pessoa';
    if (channel === 'email' && !person.verified && !person.admin) return 'E-mail ainda não confirmado';
    if (channel === 'whatsapp' && (!person.wants_whatsapp || !person.phone)) return 'Canal não autorizado pela pessoa';
    return '';
  }
  function render(job) {
    const r = machine(job.booking),
      rule = db.prepare('SELECT * FROM routines WHERE kind=?').get(job.kind),
      { skip, tx } = subject(job, r);
    if (skip) return { skip };
    if (!rule?.enabled || (!['inbox', 'push'].includes(job.channel) && !rule[job.channel])) return { skip: 'Regra desativada' };
    const person = db.prepare(reader).get(job.recipient),
      stay = JSON.parse(r.data),
      s = situation(r);
    const house = houseRules(r),
      back = tx && ['refund', 'notice_refunded_host', 'notice_refunded_admin'].includes(job.kind) && sentBack(tx);
    const values = (lang) => ({
      nome: r.name,
      checkin: hourText(house.checkin, lang),
      checkout: hourText(house.checkout, lang),
      devolucao: formats.money(s.excess + s.refunded, lang),
      imovel: stay.name,
      codigo: r.id.slice(0, 8),
      entrada: formats.date(r.start, lang),
      saida: formats.date(r.end, lang),
      total: formats.money(s.total, lang),
      saldo: formats.money(s.due, lang),
      ...(tx ? { valor: formats.money(back || tx.cents, lang), metodo: methods[lang][tx.method] || tx.method } : {}),
    });
    const inside = job.channel === 'inbox';
    const message = compose(job.kind, inside ? { ...person, lang: 'pt' } : person, values, {
      photo: ['confirmed', 'checkin', 'host_confirmed'].includes(job.kind) ? ownPhoto(stay) : '',
    });
    const no = inside ? (!person || person.disabled || person.pending ? 'Conta inativa ou convite pendente' : '') : refusal(person, job.channel);
    if (no) return { skip: no, message };
    return { message, person, demo: !!stay.demo };
  }
  function renderDirect(job) {
    const person = db.prepare(reader).get(job.recipient);
    const no = refusal(person, job.channel);
    if (no) return { skip: no };
    if (job.kind === 'campaign') return { person, ...campaigns.render(job, person) };
    const rule = db.prepare('SELECT * FROM routines WHERE kind=?').get(job.kind);
    if (!rule?.enabled || (job.channel !== 'push' && !rule[job.channel])) return { skip: 'Regra desativada' };
    if (job.kind.startsWith('chat_') && !db.prepare('SELECT 1 FROM chat_messages WHERE id=? AND seen=0').get(Number(job.source.split(':')[1]))) return { skip: 'Mensagem já lida' };
    const values = JSON.parse(job.data);
    return { person, message: compose(job.kind, person, () => values) };
  }
  function complete(table, job, state, info, body = null, { due = job.due, remote = null } = {}) {
    db.prepare(`UPDATE ${table} SET state=?,info=?,body=coalesce(?,body),remote=coalesce(?,remote),updated=?,due=? WHERE id=?`).run(state, info, body, remote || null, clock(), due, job.id);
  }
  // Returns what must be sent, or records why nothing leaves.
  function prepare(table, job) {
    const born = job.scheduled ?? job.created;
    const { skip, message, person, demo } = table === 'outbox' ? render(job) : renderDirect(job);
    if (skip) return void complete(table, job, 'skipped', skip);
    if (job.channel === 'inbox') return void complete(table, job, 'published', 'Em Minhas viagens', message.text);
    const kind = message.kind;
    const reason = demo ? 'Imóvel de exemplo' : job.channel === 'push' ? (pushes.on() ? '' : 'Notificações do app desligadas') : channels.blocked(job.channel, { kind, lang: message.lang, admin: !!person?.admin, at: born });
    if (/^Modelo/.test(reason) && clock() - born < 24 * hour) return void complete(table, job, 'waiting', reason, message.text, { due: clock() + hour / 2 });
    if (reason) return void complete(table, job, 'preview', reason, message.text);
    db.prepare(`UPDATE ${table} SET state='sending',updated=?,attempts=attempts+1,body=?${table === 'outbox' ? ',live=1' : ''} WHERE id=?`).run(clock(), message.text, job.id);
    return { message, person };
  }
  const claim = {
    outbox: "SELECT * FROM outbox WHERE state IN ('waiting','retry') AND due<=? AND channel<>'inbox' ORDER BY due LIMIT 1",
    direct_jobs: "SELECT * FROM direct_jobs WHERE state IN ('waiting','retry') AND due<=? ORDER BY kind='campaign',due LIMIT 1",
  };
  function local() {
    transaction(() => {
      plan();
      // While everything is a simulation, the panel can show the result at once.
      const off = channels.mode() === 'off';
      for (const job of db.prepare(`SELECT * FROM outbox WHERE state IN ('waiting','retry') AND due<=? AND (channel='inbox'${off ? " OR channel<>'push'" : ''}) ORDER BY due LIMIT 1000`).all(clock())) prepare('outbox', job);
      if (off) for (const job of db.prepare("SELECT * FROM direct_jobs WHERE state IN ('waiting','retry') AND due<=? AND kind<>'campaign' AND channel<>'push' ORDER BY due LIMIT 1000").all(clock())) prepare('direct_jobs', job);
    });
  }
  async function dispatch(table) {
    const next = transaction(() => {
      const job = db.prepare(claim[table]).get(clock());
      return job && { job, out: prepare(table, job) };
    });
    if (!next) return false;
    if (!next.out) return true;
    const { job, out } = next,
      born = job.scheduled ?? job.created;
    const { state, info, until, remote } = await (job.channel === 'push' ? pushes.send(job.recipient, out.message, born) : channels.push(job.channel, out.message, out.person));
    if (state === 'hold') {
      // The channel is the problem, not this message: it waits without spending attempts, for two days at most.
      db.prepare(`UPDATE ${table} SET attempts=attempts-1 WHERE id=?`).run(job.id);
      const late = clock() - born > 48 * hour;
      complete(table, job, late ? 'failed' : 'waiting', info, null, { due: late ? job.due : until || clock() + 10 * 60000 });
    } else if (state === 'retry') {
      const last = job.attempts >= 3;
      complete(table, job, last ? 'failed' : 'retry', info, null, { due: last ? job.due : clock() + [60000, 300000, 1800000][job.attempts] });
    } else complete(table, job, state, info, null, { remote });
    return true;
  }
  let working = false;
  async function run() {
    if (working) return;
    working = true;
    try {
      local();
      const start = Date.now();
      // Bookings and payments first; offers use what is left of the minute.
      for (const table of ['outbox', 'direct_jobs'])
        for (let i = 0; i < 90 && Date.now() - start < 50000; i++) if (!(await dispatch(table))) break;
      transaction(() => campaigns.plan());
      await channels.tick();
      await cal.poll();
    } finally {
      working = false;
    }
  }
  function forGuest(req, res) {
    local();
    const user = req.account.id;
    const options = db.prepare('SELECT * FROM guest_options WHERE user=?').get(user);
    const inbox = db
      .prepare(
        "SELECT o.id,o.booking,o.kind,o.body,o.updated,o.seen FROM outbox o JOIN bookings b ON b.id=o.booking WHERE o.channel='inbox' AND o.recipient=? AND b.user=? AND o.state='published' ORDER BY o.updated DESC,o.rowid DESC LIMIT 100",
      )
      .all(user, user)
      .map((o) => ({ ...o, title: catalog[o.kind].title }));
    const trips = db
      .prepare(
        'SELECT b.*,g.body,t.house,t.zone FROM bookings b LEFT JOIN guest_guides g ON g.stay=b.stayId LEFT JOIN booking_rules t ON t.booking=b.id WHERE b.user=?',
      )
      .all(user)
      .map((r) => {
        const now = clock();
        const released = !r.cancelled && !afterStay(r, now) && now >= stayClock(r, addDays(r.start, -1), '10:00');
        return {
          id: r.id,
          released,
          guide: (released && r.body) || '',
          canRate: ended(r, now),
          response: reviews.mine(feedback(r.id)),
        };
      });
    const reach = { email: channels.live() && channels.ready('email'), whatsapp: channels.live() && channels.ready('whatsapp') };
    res.json({ options: options || { email: 1 }, reach, inbox, trips });
  }
  function guestAction(req, res) {
    const b = req.body,
      user = req.account.id;
    transaction(() => {
      if (b.action === 'preferences') {
        const phone = String(b.phone || '').replace(/[\s()-]/g, '');
        if ((phone && !/^\+[1-9]\d{7,14}$/.test(phone)) || (b.whatsapp && !phone))
          fail('Use o código do país, DDD e número, por exemplo +5545999999999.');
        const yes = (name) => +(b[name] === true);
        const offers = [yes('email') && yes('offersEmail'), yes('whatsapp') && yes('offersWhatsapp')];
        db.prepare(`INSERT INTO guest_options(user,email,whatsapp,phone,changed,offers_email,offers_whatsapp) VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(user) DO UPDATE SET email=excluded.email,whatsapp=excluded.whatsapp,phone=excluded.phone,changed=excluded.changed,offers_email=excluded.offers_email,offers_whatsapp=excluded.offers_whatsapp`)
          .run(user, yes('email'), yes('whatsapp'), phone, clock(), ...offers);
        const said = (n) => (n ? 'sim' : 'não');
        record(db, user, 'Preferências de contato', 'Conta #' + user,
          `E-mail ${said(yes('email'))} · WhatsApp ${said(yes('whatsapp'))} · Ofertas por e-mail ${said(offers[0])} · Ofertas por WhatsApp ${said(offers[1])}`);
      } else if (b.action === 'seen') {
        db.prepare(
          "UPDATE outbox SET seen=1 WHERE recipient=? AND channel='inbox' AND state='published'",
        ).run(user);
      } else if (b.action === 'rate') {
        const r = typeof b.booking === 'string' && machine(b.booking);
        if (!r || r.user !== user || r.owner === user || !ended(r, clock())) fail('Avaliação indisponível.', 403);
        if (!Number.isInteger(b.score) || b.score < 1 || b.score > 5) fail('Escolha uma nota de 1 a 5.');
        if (
          !db
            .prepare('INSERT OR IGNORE INTO feedback(booking,score,comment,created,review) VALUES(?,?,?,?,?)')
            .run(
              r.id,
              b.score,
              String(b.comment || '')
                .trim()
                .slice(0, 1200),
              clock(),
              reviews.publicText(b.review),
            ).changes
        )
          fail('Esta estadia já foi avaliada.', 409);
      } else if (b.action === 'unpublish') {
        if (typeof b.booking !== 'string' || machine(b.booking)?.user !== user) fail('Avaliação indisponível.', 403);
        reviews.unpublish(b.booking);
      } else fail('Ação desconhecida.');
    });
    res.json({ ok: true });
  }
  function management(req, res) {
    local();
    const financial = allowed(req.account, 'financeiro'),
      visible = (kind) => financial || !catalog[kind]?.money;
    const queue = db
      .prepare(
        "SELECT * FROM outbox WHERE NOT (channel='push' AND state='skipped') ORDER BY CASE WHEN state IN ('check','failed','retry') THEN 0 WHEN state='waiting' THEN 2 ELSE 1 END,CASE WHEN state='waiting' THEN due ELSE -updated END,state='skipped',rowid DESC LIMIT 1500",
      )
      .all()
      .filter((j) => catalog[j.kind] && visible(j.kind))
      .map((j) => ({ ...j, audience: audiences[catalog[j.kind].audience], title: catalog[j.kind].title, body: j.body || render(j).message?.text || '' }));
    const titles = Object.fromEntries(db.prepare('SELECT id,name FROM campaigns').all().map((c) => [c.id, c.name]));
    const direct = db
      .prepare("SELECT * FROM direct_jobs WHERE NOT (channel='push' AND state='skipped') ORDER BY state IN ('check','failed','retry') DESC,updated DESC LIMIT 800")
      .all()
      .map(({ data, ...j }) => ({ ...j, scheduled: j.created, booking: '', audience: j.kind === 'campaign' ? 'Campanha' : audiences[catalog[j.kind]?.audience], title: j.kind === 'campaign' ? titles[j.source] || 'Campanha' : catalog[j.kind]?.title }));
    res.json({
      list: [...queue, ...direct],
      financial,
      master: !!req.account.master,
      rules: settings().filter((r) => visible(r.kind)),
      names,
      samples,
      openLabel,
      channels: { ...channels.view(!!req.account.master), push: pushes.view() },
      campaigns: campaigns.view(),
      calendar: cal.read(),
      guides: db.prepare('SELECT * FROM guest_guides').all(),
      feedback: db.prepare('SELECT * FROM feedback ORDER BY created DESC').all(),
    });
  }
  async function manage(req, res) {
    const b = req.body,
      actor = req.account.id;
    if (['source', 'rotate', 'revoke', 'sync', 'disconnect'].includes(b.action))
      return res.json(await cal.action(b, actor));
    if (b.action === 'run') {
      await run();
      return res.json({ ok: true });
    }
    if (/^(channel|template)/.test(b.action)) return res.json({ ok: true, ...(await channels.act(b, req.account, req)) });
    if (b.action === 'pushSwitch') {
      pushes.act(b, req.account);
      return res.json({ ok: true });
    }
    if (/^campaign/.test(b.action)) return res.json({ ok: true, ...(await campaigns.act(b, req.account)) });
    transaction(() => {
      if (b.action === 'routine') {
        const c = Object.hasOwn(catalog, b.kind) && catalog[b.kind];
        if (!c) fail('Regra inexistente.');
        if (c.money && !allowed(req.account, 'financeiro')) fail('Acesso financeiro necessário.', 403);
        if (!Number.isInteger(b.days) || b.days < 0 || b.days > 30) fail('Confira os dias de antecedência.');
        const known = fieldsFor(b.kind);
        const texts = languages.map((lang) => {
          const body = String((lang === 'pt' ? b.body : b[lang]) || '').trim();
          if (lang === 'pt' ? !body : false) fail('Escreva a mensagem em português.');
          if (body.length > 700) fail('Cada mensagem tem até 700 letras.');
          if (/[{}]/.test(body.replace(/\{([a-z]+)\}/g, (all, k) => (known.includes(k) ? '' : all)))) fail('Use somente os campos indicados no modelo.');
          return body;
        });
        db.prepare('UPDATE routines SET enabled=?,body=?,en=?,es=?,days=?,email=?,whatsapp=? WHERE kind=?').run(
          +!!b.enabled, texts[0], c.en ? texts[1] || null : null, c.es ? texts[2] || null : null, b.days, +!!b.email, +!!b.whatsapp, b.kind);
        record(db, actor, 'Automação atualizada', c.title);
      } else if (b.action === 'guide') {
        if (!db.prepare('SELECT 1 FROM listings WHERE id=?').get(b.stay)) fail('Imóvel inválido.');
        db.prepare('INSERT OR REPLACE INTO guest_guides VALUES(?,?)').run(
          b.stay,
          String(b.body || '')
            .trim()
            .slice(0, 2000),
        );
        record(db, actor, 'Instruções atualizadas', 'Imóvel #' + b.stay);
      } else if (b.action === 'handled') {
        if (
          !db.prepare('UPDATE feedback SET handled=? WHERE booking=?').run(+!!b.handled, b.booking)
            .changes
        )
          fail('Avaliação inexistente.');
        record(db, actor, 'Avaliação revisada', b.booking.slice(0, 8));
      } else if (b.action === 'retry') {
        const id = String(b.id),
          table = db.prepare('SELECT 1 FROM outbox WHERE id=?').get(id) ? 'outbox' : 'direct_jobs';
        const old = db.prepare(`SELECT kind FROM ${table} WHERE id=?`).get(id);
        if (catalog[old?.kind]?.money && !allowed(req.account, 'financeiro')) fail('Acesso financeiro necessário.', 403);
        if (!db.prepare(`UPDATE ${table} SET state='retry',attempts=0,receipt=NULL,remote=NULL,due=? WHERE id=? AND state IN ('failed','check')`).run(clock(), id).changes) fail('Reenvio indisponível.');
        record(db, actor, 'Reenvio solicitado', id.slice(0, 8));
      } else fail('Ação inválida.');
    });
    res.json({ ok: true });
  }
  api.get('/guest-center', forGuest);
  api.post('/guest-center', express.json({ limit: '12kb' }), guestAction);
  api.get('/admin/automation', management);
  api.post('/admin/automation', express.json({ limit: '2mb' }), manage);
  return { run, serve: cal.serve };
}
