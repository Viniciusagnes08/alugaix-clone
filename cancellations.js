// What was agreed at booking time (policy, house rules, price) and how a cancellation ends.
import { record } from './admin.js';
import { refundSteps, settlement } from './src/policies.js';
import { day, homeZone, nightsBetween, todayISO } from './src/rules.js';

export function migrateCancellations(db) {
  const terms = (where) => `SELECT ${where},coalesce(json_extract(l.data,'$.cancellation'),'flexible'),coalesce(json_extract(l.data,'$.house'),'{}'),coalesce(json_extract(l.data,'$.timezone'),'${homeZone}')`;
  db.exec(`CREATE TABLE IF NOT EXISTS booking_rules(booking TEXT PRIMARY KEY REFERENCES bookings,policy TEXT NOT NULL,house TEXT NOT NULL,zone TEXT NOT NULL,booked INTEGER NOT NULL,price TEXT);
    CREATE TABLE IF NOT EXISTS cancellations(booking TEXT PRIMARY KEY REFERENCES bookings,side TEXT NOT NULL CHECK(side IN ('guest','host','team')),actor INTEGER REFERENCES users,
      reason TEXT,rule TEXT NOT NULL,keep INTEGER NOT NULL CHECK(keep>=0),at INTEGER NOT NULL);
    INSERT OR IGNORE INTO booking_rules(booking,policy,house,zone,booked) ${terms('b.id')},coalesce(b.created,0) FROM bookings b JOIN listings l ON l.id=b.stayId WHERE b.user IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS booking_rules_new AFTER INSERT ON bookings WHEN NEW.user IS NOT NULL BEGIN
      INSERT INTO booking_rules(booking,policy,house,zone,booked) ${terms('NEW.id')},coalesce(NEW.created,unixepoch()*1000) FROM listings l WHERE l.id=NEW.stayId; END;
    CREATE TRIGGER IF NOT EXISTS booking_rules_moved AFTER UPDATE OF stayId ON bookings WHEN NEW.stayId<>OLD.stayId AND NEW.user IS NOT NULL BEGIN
      INSERT OR REPLACE INTO booking_rules(booking,policy,house,zone,booked) ${terms('NEW.id')},(SELECT booked FROM booking_rules WHERE booking=NEW.id) FROM listings l WHERE l.id=NEW.stayId; END;
    CREATE TRIGGER IF NOT EXISTS cancellation_made AFTER INSERT ON cancellations BEGIN
      INSERT INTO message_events(kind,ref) VALUES('refund_due',NEW.booking); END;`);
}

export function cancellations({ db, fail, billing, withdrawal, clock = Date.now }) {
  const load = (id) =>
    typeof id === 'string' &&
    db.prepare('SELECT b.*,q.policy,q.price,q.booked,q.zone FROM bookings b JOIN booking_rules q ON q.booking=b.id WHERE b.id=? AND b.user IS NOT NULL').get(id);
  const keepPrice = (id, price) => db.prepare('UPDATE booking_rules SET price=? WHERE booking=?').run(JSON.stringify(price), id);
  function outcome(id) {
    const r = load(id);
    if (!r) fail('Reserva não encontrada.', 404);
    const today = todayISO(new Date(clock()), r.zone);
    if (r.cancelled || r.arrival || r.start < today) fail('Esta reserva não pode ser cancelada.', 409);
    // "waiting" is a payment the guest reported and the bank has not shown yet.
    const { paid, waiting } = billing.standing(id),
      days = withdrawal();
    const price = r.price ? JSON.parse(r.price) : { total: r.total, nights: nightsBetween(r.start, r.end) };
    const { rule, keep } =
      paid || waiting ? settlement({ policy: r.policy, price, start: r.start, today, booked: r.booked, withdrawal: days, now: clock() }) : { rule: 'unpaid', keep: 0 };
    return {
      policy: r.policy, rule, keep, paid, waiting, refund: Math.max(0, paid - keep), steps: refundSteps(r.policy, r.start),
      regret: r.booked && days ? r.booked + days * day : null,
    };
  }
  // The guest follows the rule of the booking; the host returns everything; the team decides the amount.
  function cancel(id, side, actor, { reason = '', refund } = {}) {
    const look = outcome(id);
    let { rule, keep } = look;
    if (side === 'guest' && look.paid && refund !== look.refund)
      fail(refund === undefined ? 'Confira o valor da devolução antes de cancelar.' : 'O valor da devolução mudou. Confira antes de cancelar.', 409);
    if (side !== 'guest') {
      const back = side === 'host' || refund === undefined ? look.paid : refund;
      if (!Number.isSafeInteger(back) || back < 0 || back > look.paid) fail('O valor da devolução vai de zero até o total pago.', 409);
      rule = look.paid ? (back === look.paid ? 'full' : 'agreed') : 'unpaid';
      keep = look.paid - back;
    }
    if (!db.prepare('UPDATE bookings SET cancelled=1 WHERE id=? AND cancelled=0').run(id).changes) fail('Esta reserva não pode ser cancelada.', 409);
    db.prepare('INSERT INTO cancellations(booking,side,actor,reason,rule,keep,at) VALUES(?,?,?,?,?,?,?)').run(id, side, actor, reason || null, rule, keep, clock());
    billing.closeOpen(id, actor, { guest: 'Reserva cancelada pelo viajante', host: 'Reserva cancelada pelo anfitrião', team: 'Reserva cancelada pela equipe' }[side]);
    return look.paid ? 'Devolver R$ ' + (Math.max(0, look.paid - keep) / 100).toFixed(2) + ' de R$ ' + (look.paid / 100).toFixed(2) : 'Nada foi pago';
  }
  // The team may settle a different amount later, while nothing was paid out to the host.
  function settle(id, actor, { reason, refund }) {
    const r = load(id),
      row = r && db.prepare('SELECT * FROM cancellations WHERE booking=?').get(id);
    if (!row) fail('Reserva não encontrada.', 404);
    const { paid } = billing.standing(id);
    if (billing.paidOut(id)) fail('O repasse desta reserva já foi feito.', 409);
    if (!Number.isSafeInteger(refund) || refund < 0 || refund > paid) fail('O valor da devolução vai de zero até o total pago.', 409);
    db.prepare("UPDATE cancellations SET keep=?,rule='agreed' WHERE booking=?").run(paid - refund, id);
    record(db, actor, 'Devolução alterada', 'Reserva ' + id.slice(0, 8), 'Devolver R$ ' + (refund / 100).toFixed(2) + ' · ' + reason);
  }
  return { outcome, cancel, settle, keepPrice };
}
