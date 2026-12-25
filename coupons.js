// Discount codes. Vemora's own come out of its commission, so hosts receive the same; a host may
// also create codes for their own places, paid from the price of the booking.
import { record } from './admin.js';
import { quote, todayISO, validDate } from './src/rules.js';

export function migrateCoupons(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS coupons(id INTEGER PRIMARY KEY,code TEXT UNIQUE NOT NULL,owner INTEGER REFERENCES users,kind TEXT NOT NULL CHECK(kind IN ('percent','amount')),
      rate REAL NOT NULL CHECK(rate>0),max REAL,stay INTEGER REFERENCES listings,minNights INTEGER NOT NULL DEFAULT 1,starts TEXT,ends TEXT,uses INTEGER,each INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,created INTEGER NOT NULL,actor INTEGER REFERENCES users);
    CREATE TABLE IF NOT EXISTS coupon_uses(booking TEXT PRIMARY KEY REFERENCES bookings,coupon INTEGER NOT NULL REFERENCES coupons,user INTEGER NOT NULL REFERENCES users,at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS coupon_used ON coupon_uses(coupon);`);
}
export const tidyCode = (code) => String(code || '').trim().toUpperCase();

export function coupons({ db, transaction, fail, json, amount, integer, clock = Date.now }) {
  const find = (code) => db.prepare('SELECT * FROM coupons WHERE code=?').get(tidyCode(code));
  // A cancelled booking gives the use back.
  const used = (id, user) =>
    db.prepare(`SELECT count(*) AS n FROM coupon_uses u JOIN bookings b ON b.id=u.booking WHERE u.coupon=? AND b.cancelled=0 ${user ? 'AND u.user=?' : ''}`).get(...[id, user].filter(Boolean)).n;
  const commission = (stay) => (db.prepare('SELECT commission FROM current_terms WHERE id=?').get(stay)?.commission || 0) / 100;
  // The discount as the price calculation needs it.
  const terms = (c, stay) => ({ code: c.code, kind: c.kind, rate: c.rate, ...(c.max ? { max: c.max } : {}), ...(c.owner ? { payer: 'host' } : { payer: 'vemora', cap: commission(stay) }) });
  function price(stay, owner, { start, end, guests, code, user }) {
    const plain = quote(stay, start, end, { guests });
    if (!code || !plain) return plain;
    const c = find(code),
      today = todayISO(new Date(clock()));
    if (!c) fail('Cupom não encontrado.', 404);
    if (!c.active || (c.starts && c.starts > today) || (c.ends && c.ends < today)) fail('Este cupom não está valendo hoje.', 409);
    if ((c.stay && c.stay !== stay.id) || (c.owner && c.owner !== owner)) fail('Este cupom não vale para este imóvel.', 409);
    if (plain.nights < c.minNights) fail('Este cupom vale a partir de ' + c.minNights + ' noites.', 409);
    if (c.uses && used(c.id) >= c.uses) fail('Este cupom já foi todo usado.', 409);
    if (user && used(c.id, user) >= c.each) fail('Você já usou este cupom.', 409);
    const full = quote(stay, start, end, { guests, coupon: terms(c, stay.id) });
    if (!full.coupon.value) fail('Este cupom não dá desconto nesta estadia.', 409);
    return full;
  }
  const use = (booking, user, code) => db.prepare('INSERT INTO coupon_uses(booking,coupon,user,at) VALUES(?,?,?,?)').run(booking, find(code).id, user, clock());
  // A booking changed by the team keeps the discount it already had.
  const kept = (booking) => {
    const saved = booking && db.prepare('SELECT price FROM booking_rules WHERE booking=?').get(booking)?.price;
    const { value, ...coupon } = (saved && JSON.parse(saved).coupon) || {};
    return coupon.code ? coupon : null;
  };
  // The commission behind the cap is nobody else's business.
  const open = (full) => {
    if (!full?.coupon) return full;
    const { cap, payer, ...coupon } = full.coupon;
    return { ...full, coupon };
  };
  function list(owner) {
    return db
      .prepare(`SELECT c.*,json_extract(l.data,'$.name') AS stayName FROM coupons c LEFT JOIN listings l ON l.id=c.stay WHERE c.owner IS ? ORDER BY c.active DESC,c.created DESC`)
      .all(owner)
      .map(({ actor, owner: ignored, uses: limit, ...c }) => ({ ...c, active: !!c.active, limit, uses: used(c.id) }));
  }
  function act(b, user, owner) {
    const code = tidyCode(b.code),
      c = find(code);
    if (b.action === 'save') {
      if (!/^[A-Z0-9]{3,20}$/.test(code)) fail('O código tem de 3 a 20 letras e números, sem espaço.');
      if (c) fail('Já existe um cupom com este código.', 409);
      const day = (d) => (d ? d : null),
        percent = b.kind === 'percent';
      if (!['percent', 'amount'].includes(b.kind) || (percent ? !integer(b.rate, 1, 100) : !amount(b.rate) || !b.rate)) fail('Confira o desconto.');
      if (b.max && (!percent || !amount(b.max))) fail('Confira o desconto máximo.');
      if (b.stay && !db.prepare(`SELECT 1 FROM listings WHERE id=? ${owner ? 'AND owner=?' : ''}`).get(...[Number(b.stay), owner].filter(Boolean))) fail('Escolha um imóvel da lista.');
      if (!integer(b.minNights ?? 1, 1, 90) || (b.limit && !integer(b.limit, 1, 100000)) || !integer(b.each ?? 1, 1, 100)) fail('Confira os limites do cupom.');
      for (const d of [b.starts, b.ends]) if (d && !validDate(d)) fail('Confira as datas do cupom.');
      if (b.ends && (b.ends < todayISO(new Date(clock())) || (b.starts && b.ends < b.starts))) fail('A data final já passou ou vem antes da inicial.');
      db.prepare('INSERT INTO coupons(code,owner,kind,rate,max,stay,minNights,starts,ends,uses,each,created,actor) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
        code, owner, b.kind, b.rate, b.max || null, Number(b.stay) || null, b.minNights ?? 1, day(b.starts), day(b.ends), b.limit || null, b.each ?? 1, clock(), user.id,
      );
      record(db, user.id, 'Cupom criado', code, percent ? b.rate + '%' : 'R$ ' + b.rate.toFixed(2));
      return;
    }
    if (!c || c.owner !== owner) fail('Cupom não encontrado.', 404);
    if (b.action === 'toggle') {
      db.prepare('UPDATE coupons SET active=1-active WHERE id=?').run(c.id);
      return record(db, user.id, c.active ? 'Cupom pausado' : 'Cupom reativado', code);
    }
    if (b.action === 'remove') {
      if (db.prepare('SELECT 1 FROM coupon_uses WHERE coupon=?').get(c.id)) fail('Este cupom já foi usado. Pause em vez de excluir.', 409);
      db.prepare('DELETE FROM coupons WHERE id=?').run(c.id);
      return record(db, user.id, 'Cupom excluído', code);
    }
    fail('Ação inválida.');
  }
  // Hosts manage their own codes; the panel (financial module) manages the ones Vemora pays for.
  function desk(api, route, guard, whose) {
    api.get(route, (req, res) => {
      guard(req.account);
      res.json({ list: list(whose(req.account)) });
    });
    api.post(route, json, (req, res) => {
      guard(req.account);
      transaction(() => act(req.body, req.account, whose(req.account)));
      res.json({ ok: true });
    });
  }
  // Vemora's codes that a campaign may announce today.
  const codes = () =>
    db.prepare('SELECT code FROM coupons WHERE owner IS NULL AND active=1 AND (ends IS NULL OR ends>=?) ORDER BY created DESC').all(todayISO(new Date(clock()))).map((c) => c.code);
  return { price, use, kept, open, desk, codes, valid: (code) => codes().includes(tidyCode(code)) };
}
