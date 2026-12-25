// Keeps the PicPay credentials encrypted and turns PicPay's answers into payments.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { record } from './admin.js';
import { picpay, validCPF } from './picpay.js';
import { todayISO, validDate } from './src/rules.js';

const lifetime = 30 * 60; // seconds a code can be paid
const minute = 60000;

export function migrateBank(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS bank_link(
    id INTEGER PRIMARY KEY CHECK(id=1), client TEXT NOT NULL, secret TEXT NOT NULL, fee INTEGER NOT NULL, updated TEXT NOT NULL)`);
  const columns = db.prepare('PRAGMA table_info(pix_orders)').all().map((c) => c.name);
  if (!columns.includes('provider')) db.exec('ALTER TABLE pix_orders ADD COLUMN provider TEXT');
  if (!columns.includes('expires')) db.exec('ALTER TABLE pix_orders ADD COLUMN expires INTEGER');
}

export function bankLink({ db, check, transaction, find, save, received, secret, options = {} }) {
  const now = options.now || Date.now;
  const health = { at: null, problem: '' };
  let client = null,
    clientFor = '';
  const row = () => db.prepare('SELECT client,secret,fee,updated FROM bank_link WHERE id=1').get();
  function seal(text) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', secret, iv);
    return Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
  }
  function unseal(text) {
    const bytes = Buffer.from(text, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8');
  }
  const connect = (clientId, clientSecret) => picpay({ clientId, clientSecret, now, fetcher: options.fetcher });
  function bank() {
    const saved = secret && row();
    if (!saved) return null;
    if (clientFor !== saved.secret) {
      try {
        client = connect(saved.client, unseal(saved.secret));
      } catch {
        health.problem = 'credentials';
        client = null;
      }
      clientFor = saved.secret;
    }
    return client;
  }
  async function ask(work) {
    try {
      const answer = await work();
      Object.assign(health, { at: new Date(now()).toISOString(), problem: '' });
      return answer;
    } catch (e) {
      if (e.kind === 'refused' || e.kind === 'missing') Object.assign(health, { at: new Date(now()).toISOString(), problem: '' });
      else health.problem = e.kind || 'network';
      throw e;
    }
  }
  // Codes that can still be paid. If PicPay refuses the credentials, they must be replaceable at once.
  const open = () =>
    health.problem !== 'credentials' &&
    db.prepare("SELECT 1 FROM pix_orders o JOIN movements m ON m.id=o.movement WHERE o.provider='picpay' AND m.state='pending' AND o.expires>?").get(now());

  async function setup(b, u) {
    check(u.admin && u.master, 'Somente o administrador master pode configurar o recebimento.', 403);
    check(secret, 'O servidor ainda não tem a chave que protege as credenciais.');
    check(!open(), 'Há códigos Pix abertos no PicPay. Tente de novo em 30 minutos.');
    if (b.disable === true) {
      db.exec('DELETE FROM bank_link');
      record(db, u.id, 'PicPay desligado', 'Vemora Host');
      return;
    }
    const id = String(b.clientId || '').trim(),
      key = String(b.clientSecret || '').trim();
    check(/^[\w-]{6,200}$/.test(id) && /^[\w-]{6,400}$/.test(key), 'Confira o client_id e o client_secret.');
    check(Number.isInteger(b.fee) && b.fee >= 0 && b.fee <= 1000, 'A tarifa vai de 0 a 10%.');
    try {
      await connect(id, key).test();
    } catch (e) {
      check(false, e.kind === 'network' ? 'O PicPay não respondeu. Tente de novo em alguns minutos.' : 'O PicPay recusou estas credenciais. Gere um novo token de Checkout e tente de novo.');
    }
    db.prepare('INSERT OR REPLACE INTO bank_link VALUES(1,?,?,?,?)').run(id, seal(key), b.fee, new Date(now()).toISOString());
    Object.assign(health, { at: new Date(now()).toISOString(), problem: '' });
    record(db, u.id, 'PicPay ligado', 'Vemora Host', 'Tarifa ' + b.fee / 100 + '%');
  }
  // Who pays is asked by PicPay. The document goes to the bank and is not stored here.
  function payer(b, u, ip) {
    const passport = b.documentType === 'PASSPORT';
    const document = passport
      ? String(b.document || '').trim().toUpperCase()
      : String(b.document || '').replace(/\D/g, '');
    check(passport ? /^[A-Z0-9]{9}$/.test(document) : validCPF(document), passport ? 'O passaporte tem 9 letras e números.' : 'Confira o CPF.', 400);
    return { name: u.name, email: u.email, document, documentType: passport ? 'PASSPORT' : 'CPF', ip };
  }
  function reserve(m) {
    db.prepare("INSERT INTO pix_orders(movement,txid,payload,receiver,provider,expires) VALUES(?,?,'','','picpay',?)").run(
      m.id,
      'VH' + m.id.replaceAll('-', '').slice(0, 23).toUpperCase(),
      now() + lifetime * 1000,
    );
  }
  async function issue(m, who) {
    const made = await ask(() => bank().create({ id: m.id, cents: m.cents, seconds: lifetime, ...who }));
    db.prepare('UPDATE pix_orders SET payload=?,receiver=? WHERE movement=?').run(made.payload, made.receiver, m.id);
  }
  function quiet(m, detail) {
    save(m, { state: 'void' }, null, detail);
    db.prepare('DELETE FROM payment_notices WHERE movement=?').run(m.id);
  }
  // The code is over and PicPay cannot tell what happened (another account, link turned off): a person checks.
  const unknown = (id) => transaction(() => save(find(id), { state: 'review' }, null, 'Conferir no painel do PicPay'));
  const busy = new Map(),
    seen = new Map();
  // Asks PicPay about one charge. Money that arrives late is still recorded, so nothing gets lost.
  function look(id, gap = 0) {
    if (busy.has(id)) return busy.get(id);
    if (now() - (seen.get(id) || 0) < gap) return Promise.resolve();
    const work = (async () => {
      const m = find(id);
      if (!m || !bank()) return;
      const got = await ask(() => bank().read(m));
      transaction(() => {
        const fresh = find(id);
        if (!['pending', 'void'].includes(fresh.state)) return;
        if (got.state === 'pending') return;
        if (got.state === 'void') return fresh.state === 'pending' ? quiet(fresh, 'Código Pix vencido') : undefined;
        const ref = got.endToEnd.toUpperCase() || 'PicPay ' + got.transaction;
        const used = db.prepare('SELECT 1 FROM movements WHERE upper(reference)=upper(?) AND id<>?').get(ref, id);
        if (got.state === 'review' || used) return save(fresh, { state: 'review' }, null, 'Conferir no painel do PicPay');
        db.prepare('UPDATE movements SET reference=? WHERE id=?').run(ref, id);
        const day = todayISO(new Date(Number.isNaN(Date.parse(got.at)) ? now() : got.at));
        save(
          fresh,
          {
            state: 'paid',
            creditDay: validDate(day) && day <= todayISO() ? day : todayISO(),
            fee: Math.round((fresh.cents * (row()?.fee || 0)) / 10000),
          },
          null,
          'Confirmado pelo PicPay',
        );
        received(fresh.booking);
      });
    })().finally(() => {
      seen.set(id, now());
      if (seen.size > 500) seen.delete(seen.keys().next().value);
      busy.delete(id);
    });
    busy.set(id, work);
    return work;
  }
  async function watch() {
    const list = db
      .prepare(
        `SELECT m.id,m.state,m.created,o.payload,o.expires FROM pix_orders o JOIN movements m ON m.id=o.movement WHERE o.provider='picpay'
         AND (m.state='pending' OR (m.state='void' AND o.payload<>'' AND o.expires>?)) ORDER BY m.rowid LIMIT 100`,
      )
      .all(now() - 15 * minute);
    for (const m of list) {
      if (!m.payload) {
        // The server stopped before the code existed: nobody could have paid it.
        if (Date.parse(m.created) < now() - 2 * minute) transaction(() => quiet(find(m.id), 'Código Pix não gerado'));
        continue;
      }
      try {
        if (bank()) await look(m.id);
        else if (m.state === 'pending' && m.expires < now() - 15 * minute) unknown(m.id);
      } catch (e) {
        if (e.kind === 'network' || e.kind === 'credentials') return;
        if (e.kind === 'missing' && m.state === 'pending' && m.expires < now() - 15 * minute) unknown(m.id);
      }
    }
  }
  return {
    active: () => !!bank(),
    setup,
    payer,
    reserve,
    issue,
    look,
    watch,
    quiet,
    // Checks what this traveler has open while the payment page waits.
    async peek(user) {
      const list = db
        .prepare(
          `SELECT m.id FROM pix_orders o JOIN movements m ON m.id=o.movement JOIN bookings b ON b.id=m.booking
           WHERE o.provider='picpay' AND o.payload<>'' AND m.state='pending' AND b.user=? LIMIT 3`,
        )
        .all(user);
      for (const { id } of list) await look(id, 4000).catch(() => {});
    },
    view: () => {
      const saved = row();
      return { available: !!secret, client: saved?.client || '', fee: saved?.fee ?? 99, on: !!saved, at: health.at, problem: saved ? health.problem : '' };
    },
  };
}
