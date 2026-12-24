import express from 'express';
import { randomUUID } from 'node:crypto';
import {additional,targets,roles,routes,installDelivery,planDelivery,renderDelivery} from './payment-delivery.js';
import { methods } from './src/billing.js';
import { allowed, record } from './admin.js';
import { summarize } from './src/billing.js';
import { todayISO, addDays } from './src/rules.js';
import { money } from './src/data.js';
import { br } from './src/reports.js';
import { channels } from './channels.js';
import { calendars } from './calendar-sync.js';

const rules = {
  ...additional,
  confirmed: [
    'Reserva confirmada',
    'Sua estadia em {imovel} foi confirmada para {entrada} a {saida}. Total de {total}.',
    0,
  ],
  changed: [
    'Reserva atualizada',
    'Sua reserva em {imovel} mudou. Confira o período de {entrada} a {saida} e o total de {total}.',
    0,
  ],
  cancelled: [
    'Reserva cancelada',
    'A reserva de {entrada} a {saida} em {imovel} foi cancelada. Consulte o histórico financeiro em Minhas viagens.',
    0,
  ],
  reminder: [
    'Lembrete de pagamento',
    'Sua estadia em {imovel} começa em {entrada}. O saldo em aberto é {saldo}. Confira os pagamentos em Minhas viagens.',
    3,
  ],
  checkin: [
    'Prepare seu check-in',
    'Sua entrada em {imovel} está prevista para {entrada}, a partir das 15h. Consulte as orientações em Minhas viagens.',
    1,
  ],
  checkout: [
    'Lembrete de saída',
    'O check-out de {imovel} é até as 10h de {saida}. Confira seus pertences antes de sair.',
    1,
  ],
  survey: [
    'Como foi sua estadia?',
    'Avalie sua experiência em {imovel} de 1 a 5 em Minhas viagens. Seu comentário será enviado à equipe.',
    0,
  ],
  payment: [
    'Pagamento recebido',
    'Registramos um pagamento de {valor} para {imovel}. Consulte o histórico em Minhas viagens.',
    0,
  ],
  refund: ['Estorno registrado', 'O estorno de {valor} da sua reserva em {imovel} foi registrado.', 0],
};
export function migrateAutomation(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS guest_options(user INTEGER PRIMARY KEY REFERENCES users,email INTEGER NOT NULL,whatsapp INTEGER NOT NULL,phone TEXT,changed INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS guest_guides(stay INTEGER PRIMARY KEY REFERENCES listings,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS feedback(booking TEXT PRIMARY KEY REFERENCES bookings,score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),comment TEXT NOT NULL,created INTEGER NOT NULL,handled INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS routines(kind TEXT PRIMARY KEY,body TEXT NOT NULL,days INTEGER,enabled INTEGER NOT NULL DEFAULT 1,email INTEGER DEFAULT 1,whatsapp INTEGER DEFAULT 1,crm INTEGER DEFAULT 1);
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
  for (const [key, [, body, days]] of Object.entries(rules)) add.run(key, body, days);
}
const localTime = (date, hour) =>
  Date.parse(date + 'T' + String(hour).padStart(2, '0') + ':00:00-03:00');
const afterStay = (r, now) => !!r.departure || now >= localTime(r.end, 10);
const ended = (r, now) => !r.cancelled && afterStay(r, now);
const names = { inbox: 'Minhas viagens', email: 'E-mail', whatsapp: 'WhatsApp', crm: 'CRM' };
const loaded = `SELECT b.*,j.rev,j.kind AS event,j.changed,l.data,u.email AS address,u.name,u.disabled,u.pending,
 coalesce(p.email,0) AS mailOpt,coalesce(p.whatsapp,0) AS waOpt,p.phone AS number
 FROM bookings b JOIN journeys j ON j.booking=b.id JOIN listings l ON l.id=b.stayId JOIN users u ON u.id=b.user LEFT JOIN guest_options p ON p.user=b.user`;
export function automation({
  db,
  transaction,
  api,
  fail,
  env = process.env,
  clock = Date.now,
  send,
  fetchCalendar,
}) {
  const cal = calendars({ db, transaction, env, clock, fetchCalendar });
  const transport = channels(env, send);
  const settings = () =>
    db
      .prepare('SELECT * FROM routines')
      .all()
      .map((r) => ({ ...r, title: rules[r.kind][0], audience:roles[targets[r.kind]], template:transport.templateFor(r.kind) }));
  const moves = (id) => db.prepare("SELECT * FROM movements WHERE booking=? AND kind='charge'").all(id);
  const situation = (r) =>
    summarize({ ...r, commission: 0, deposit: 0 }, moves(r.id), todayISO(new Date(clock())));
  const machine = (b) => db.prepare(loaded + ' WHERE b.id=?').get(b);
  const feedback = (b) => db.prepare('SELECT * FROM feedback WHERE booking=?').get(b);
  const save =
    db.prepare(`INSERT INTO outbox(id,booking,recipient,rev,kind,channel,source,scheduled,due,state,updated,live) VALUES(?,?,?,?,?,?,?,?,?,'waiting',?,?)
 ON CONFLICT(booking,rev,kind,channel,source) DO UPDATE SET scheduled=excluded.scheduled,due=excluded.due WHERE outbox.state='waiting' AND outbox.scheduled<>excluded.scheduled`);
  function plan() {
    const now = clock(),
      config = Object.fromEntries(settings().map((x) => [x.kind, x]));
    db.prepare(
      "UPDATE outbox SET state='check',info='Envio interrompido. Confira o provedor.' WHERE state='sending' AND updated<?",
    ).run(now - 120000);
    db.prepare(
      "UPDATE outbox SET state='skipped',info='Reserva alterada' WHERE state IN ('waiting','retry') AND rev>0 AND NOT EXISTS (SELECT 1 FROM journeys WHERE booking=outbox.booking AND rev=outbox.rev)",
    ).run();
    function enqueue(r, kind, when, source = '') {
      const demo = !!JSON.parse(r.data).demo;
      for (const channel of additional[kind]?['email','whatsapp']:Object.keys(names)) {
        const active = transport.live && !demo && transport.available(channel,kind) && config[kind].enabled && config[kind][channel];
        save.run(
          randomUUID(),
          r.id,
          r.user,
          source ? 0 : r.rev,
          kind,
          channel,
          source,
          when,
          when,
          now,
          active ? 1 : 0,
        );
      }
    }
    // Only replan reservations affected by a booking change or new reminder timing.
    for (const r of db.prepare(loaded + ' JOIN journey_pending q ON q.booking=b.id').all()) {
      if (r.event !== 'existing') enqueue(r, r.event, r.changed);
      if (!r.cancelled && !(r.event === 'existing' && localTime(r.end, 10) < r.changed)) {
        for (const [kind, date, hour] of [
          ['reminder', r.start, 9],
          ['checkin', r.start, 10],
          ['checkout', r.end, 17],
        ]) {
          const due = localTime(
            addDays(date, -config[kind].days),
            kind === 'checkout' && !config[kind].days ? 8 : hour,
          );
          const when = Math.max(r.changed, due);
          enqueue(r, kind, when);
        }
        enqueue(r, 'survey', r.departure ? Date.parse(r.departure) : localTime(r.end, 12));
      }
    }
    db.exec('DELETE FROM journey_pending');
    for (const notice of db.prepare('SELECT * FROM movement_notices').all()) {
      const r = machine(notice.booking);
      if (r?.user === notice.recipient)
        enqueue(r, notice.kind, Date.parse(notice.created), notice.source);
    }
    db.exec('DELETE FROM movement_notices');
    planDelivery(db,enqueue,now);
  }
  function render(job) {
    const r = machine(job.booking),
      rule = db.prepare('SELECT * FROM routines WHERE kind=?').get(job.kind);
    const now = clock(),
      channel = job.channel;
    if(additional[job.kind])return renderDelivery(db,job,r,rule);
    if (!r || r.user !== job.recipient || (job.rev && job.rev !== r.rev))
      return { skip: 'Reserva alterada' };
    if (!rule.enabled || (channel !== 'inbox' && !rule[channel])) return { skip: 'Regra desativada' };
    if (r.disabled || (r.pending && channel !== 'crm'))
      return { skip: 'Conta inativa ou convite pendente' };
    const stay = JSON.parse(r.data),
      s = situation(r);
    if (!job.source && job.kind !== 'cancelled' && r.cancelled) return { skip: 'Reserva cancelada' };
    if (
      ['confirmed', 'changed', 'checkout', 'checkin', 'reminder'].includes(job.kind) &&
      afterStay(r, now)
    )
      return { skip: 'Estadia encerrada' };
    if (['checkin', 'reminder'].includes(job.kind) && (r.arrival || now >= localTime(r.start, 15)))
      return { skip: 'Entrada iniciada' };
    if(job.kind==='reminder'&&db.prepare("SELECT 1 FROM pix_orders p JOIN movements m ON m.id=p.movement WHERE m.booking=? AND m.state='pending' AND p.reported IS NOT NULL").get(r.id))return {skip:'Pix informado em conferência'};
    if (job.kind === 'reminder' && (!s.due || s.review)) return { skip: 'Sem saldo exigível' };
    if (job.kind === 'survey' && (feedback(r.id) || !ended(r, now)))
      return { skip: 'Pesquisa respondida ou indisponível' };
    const m = job.source && moves(r.id).find((x) => x.id === job.source);
    if(job.channel!=='inbox'&&job.kind==='payment'&&r.cancelled)return {skip:'Reserva cancelada'};
    if (job.kind === 'payment' && (!m || m.state !== 'paid')) return { skip: 'Recebimento não vigente' };
    if (job.kind === 'refund' && (!m || m.state !== 'refunded')) return { skip: 'Estorno não vigente' };
    const values = {
      nome: r.name,
      metodo: m?methods[m.method]:'',
      imovel: stay.name,
      entrada: br(r.start),
      saida: br(r.end),
      total: money(r.total),
      saldo: money(s.due / 100),
      valor: m ? money(m.cents / 100) : '',
      codigo: r.id.slice(0, 8),
    };
    const content = {
      title: rules[job.kind][0],
      path:routes[targets[job.kind]],
      text: rule.body.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? ''),
    };
    const detail = {
      event: job.kind,
      booking: r.id,
      listing: r.stayId,
      guest: r.user,
      name: r.name,
      email: r.address,
      arrival: r.start,
      departure: r.end,
      totalCents: s.total,
      balanceCents: s.due,
      cancelled: !!r.cancelled,
      transaction: job.source || undefined,
    };
    if ((channel === 'email' && !r.mailOpt) || (channel === 'whatsapp' && (!r.waOpt || !r.number)))
      return { skip: 'Canal não autorizado pelo hóspede', content };
    return { content, to: { email: r.address, phone: r.number }, detail, demo: !!stay.demo };
  }
  function complete(job, state, info, body = null, delay = 0) {
    db.prepare('UPDATE outbox SET state=?,info=?,body=?,updated=?,due=? WHERE id=?').run(
      state,
      info,
      body,
      clock(),
      delay ? clock() + delay : job.due,
      job.id,
    );
  }
  function prepare(job) {
    const { skip, content, to, detail, demo } = render(job);
    if (skip) {
      complete(job, 'skipped', skip);
      return;
    }
    if (job.channel === 'inbox') {
      complete(job, 'published', 'Em Minhas viagens', content.text);
      return;
    }
    if (!job.live || !transport.live || !transport.available(job.channel,job.kind) || demo) {
      complete(job, 'preview', demo ? 'Imóvel de exemplo' : 'Envio externo desativado', content.text);
      return;
    }
    db.prepare("UPDATE outbox SET state='sending',updated=?,attempts=attempts+1,body=? WHERE id=?").run(
      clock(),
      content.text,
      job.id,
    );
    return [job.channel, job.id, content, to, detail];
  }
  function local() {
    transaction(() => {
      plan();
      const jobs = db
        .prepare(
          "SELECT * FROM outbox WHERE state='waiting' AND due<=? AND (channel='inbox' OR live=0) ORDER BY due LIMIT 1000",
        )
        .all(clock());
      for (const job of jobs) prepare(job);
    });
  }
  let working = false;
  async function run() {
    if (working) return;
    working = true;
    try {
      local();
      for (let i = 0; i < 35; i++) {
        const claim = transaction(() => {
          const job = db
            .prepare(
              "SELECT * FROM outbox WHERE state IN ('waiting','retry') AND due<=? AND channel<>'inbox' ORDER BY due LIMIT 1",
            )
            .get(clock());
          if (job) return { job, args: prepare(job) };
        });
        if (!claim) break;
        if (!claim.args) continue;
        const { state, info } = await transport.push(...claim.args);
        const { job } = claim;
        const retry = state === 'retry';
        complete(
          job,
          retry && job.attempts >= 3 ? 'failed' : state,
          info,
          claim.args[2].text,
          retry ? [60000, 300000, 1800000][job.attempts] : 0,
        );
      }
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
      .map((o) => ({ ...o, title: rules[o.kind][0] }));
    const trips = db
      .prepare(
        'SELECT b.*,g.body FROM bookings b LEFT JOIN guest_guides g ON g.stay=b.stayId WHERE user=?',
      )
      .all(user)
      .map((r) => {
        const now = clock();
        const released =
          !r.cancelled && !afterStay(r, now) && now >= localTime(addDays(r.start, -1), 10);
        return {
          id: r.id,
          guide: released
            ? r.body ||
              'Entrada a partir das 15h. Confira o imóvel e os horários antes de viajar. Saída até as 10h.'
            : '',
          canRate: ended(r, now),
          response: feedback(r.id),
        };
      });
    res.json({ options: options || {}, inbox, trips });
  }
  function guestAction(req, res) {
    const b = req.body,
      user = req.account.id;
    transaction(() => {
      if (b.action === 'preferences') {
        const phone = String(b.phone || '').replace(/[\s()-]/g, '');
        if ((phone && !/^\+[1-9]\d{7,14}$/.test(phone)) || (b.whatsapp && !phone))
          fail('Use o código do país, DDD e número, por exemplo +5545999999999.');
        db.prepare('INSERT OR REPLACE INTO guest_options VALUES(?,?,?,?,?)').run(
          user,
          +(b.email === true),
          +(b.whatsapp === true),
          phone,
          clock(),
        );
        record(
          db,
          user,
          'Preferências de contato',
          'Conta #' + user,
          'E-mail ' + (b.email ? 'sim' : 'não') + ' · WhatsApp ' + (b.whatsapp ? 'sim' : 'não'),
        );
      } else if (b.action === 'seen') {
        db.prepare(
          "UPDATE outbox SET seen=1 WHERE recipient=? AND channel='inbox' AND state='published'",
        ).run(user);
      } else if (b.action === 'rate') {
        const r = typeof b.booking === 'string' && machine(b.booking);
        if (!r || r.user !== user || !ended(r, clock())) fail('Avaliação indisponível.', 403);
        if (!Number.isInteger(b.score) || b.score < 1 || b.score > 5) fail('Escolha uma nota de 1 a 5.');
        if (
          !db
            .prepare('INSERT OR IGNORE INTO feedback(booking,score,comment,created) VALUES(?,?,?,?)')
            .run(
              r.id,
              b.score,
              String(b.comment || '')
                .trim()
                .slice(0, 1200),
              clock(),
            ).changes
        )
          fail('Esta estadia já foi avaliada.', 409);
      } else fail('Ação desconhecida.');
    });
    res.json({ ok: true });
  }
  function management(req, res) {
    local();
    const financial=allowed(req.account,'financeiro');
    const list = db
      .prepare(
        "SELECT * FROM outbox ORDER BY CASE WHEN state IN ('check','failed','retry') THEN 0 WHEN state='waiting' THEN 2 ELSE 1 END,CASE WHEN state='waiting' THEN due ELSE -updated END,state='skipped',rowid DESC LIMIT 1500",
      )
      .all()
      .filter(j=>!targets[j.kind]||financial)
      .map((j) => ({ ...j, audience:roles[targets[j.kind]],title: rules[j.kind][0], body: j.body || render(j).content?.text || '' }));
    res.json({
      list,
      financial,
      rules: settings().filter(r=>!targets[r.kind]||financial),
      names,
      live: transport.live,
      ready: transport.ready,
      meta:transport.meta,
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
    transaction(() => {
      if (b.action === 'routine') {
        if(targets[b.kind]&&!allowed(req.account,'financeiro'))fail('Acesso financeiro necessário.',403);
        const body = String(b.body || '').trim();
        if (
          !Object.hasOwn(rules, b.kind) ||
          !body ||
          body.length > 700 ||
          !Number.isInteger(b.days) ||
          b.days < 0 ||
          b.days > 30
        )
          fail('Confira o texto e os dias de antecedência.');
        if (/[{}]/.test(body.replace(additional[b.kind]?/\{(nome|imovel|codigo|valor|metodo)\}/g:/\{(nome|imovel|entrada|saida|total|saldo|valor|codigo|metodo)\}/g, '')))
          fail('Use somente os campos indicados no modelo.');
        db.prepare(
          'UPDATE routines SET enabled=?,body=?,days=?,email=?,whatsapp=?,crm=? WHERE kind=?',
        ).run(+!!b.enabled, body, b.days, +!!b.email, +!!b.whatsapp, +!!b.crm, b.kind);
        record(db, actor, 'Automação atualizada', rules[b.kind][0]);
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
        const old=db.prepare('SELECT kind FROM outbox WHERE id=?').get(String(b.id));
        if(targets[old?.kind]&&!allowed(req.account,'financeiro'))fail('Acesso financeiro necessário.',403);
        if (
          !db
            .prepare(
              "UPDATE outbox SET state='retry',attempts=0,due=? WHERE id=? AND state IN ('failed','check') AND live=1",
            )
            .run(clock(), b.id).changes
        )
          fail('Reenvio indisponível.');
        record(db, actor, 'Reenvio solicitado', b.id.slice(0, 8));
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
