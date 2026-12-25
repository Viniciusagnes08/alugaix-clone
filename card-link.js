// Credit card, optional and off until the master connects a Stripe account. The card number is typed
// on Stripe's page: this server only creates payment pages and reads how each one ended.
import { record } from './admin.js';
import { openText, sealText } from './mfa-storage.js';
import { todayISO } from './src/rules.js';

const source = 'https://api.stripe.com/v1/checkout/sessions';
const minute = 60000,
  lifetime = 40 * minute;
const locales = { pt: 'pt-BR', en: 'en', es: 'es-419' };

export function migrateCard(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS card_link(id INTEGER PRIMARY KEY CHECK(id=1),secret TEXT NOT NULL,hint TEXT NOT NULL,updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS card_orders(movement TEXT PRIMARY KEY REFERENCES movements,session TEXT UNIQUE,url TEXT NOT NULL DEFAULT '',expires INTEGER NOT NULL,next INTEGER NOT NULL,available INTEGER,done INTEGER NOT NULL DEFAULT 0);`);
}

function stripe(key, fetcher = fetch) {
  return async (path = '', form, idempotency) => {
    let res;
    try {
      res = await fetcher(source + path, {
        method: form ? 'POST' : 'GET',
        headers: {
          Authorization: 'Bearer ' + key,
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          ...(idempotency ? { 'Idempotency-Key': idempotency } : {}),
        },
        body: form && new URLSearchParams(form).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw Object.assign(new Error('Stripe'), { kind: 'network' });
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data;
    throw Object.assign(new Error('Stripe ' + res.status), {
      kind: [401, 403].includes(res.status) ? 'credentials' : res.status === 404 ? 'missing' : res.status >= 500 || res.status === 429 ? 'network' : 'refused',
    });
  };
}

export function cardLink({ db, check, transaction, find, save, received, secret, base, options = {} }) {
  const now = options.now || Date.now;
  const health = { at: null, problem: '' };
  let client = null,
    clientFor = '';
  const row = () => db.prepare('SELECT secret,hint FROM card_link WHERE id=1').get();
  const order = (id) => db.prepare('SELECT * FROM card_orders WHERE movement=?').get(id);
  function desk() {
    const saved = secret && row();
    if (!saved) return null;
    if (clientFor !== saved.secret) {
      try {
        client = stripe(openText(secret, saved.secret), options.fetcher);
      } catch {
        health.problem = 'credentials';
        client = null;
      }
      clientFor = saved.secret;
    }
    return client;
  }
  async function ask(...args) {
    try {
      const answer = await desk()(...args);
      Object.assign(health, { at: new Date(now()).toISOString(), problem: '' });
      return answer;
    } catch (e) {
      health.problem = ['refused', 'missing'].includes(e.kind) ? '' : e.kind || 'network';
      throw e;
    }
  }
  async function setup(b, u) {
    check(u.admin && u.master, 'Somente o administrador master pode configurar o recebimento.', 403);
    check(secret, 'O servidor ainda não tem a chave que protege as credenciais.');
    check(/^https?:\/\//.test(base), 'Defina o endereço público do site antes de ligar o cartão.');
    const open = db.prepare("SELECT 1 FROM card_orders o JOIN movements m ON m.id=o.movement WHERE m.state='pending' AND o.expires>?").get(now());
    check(!open || health.problem === 'credentials', 'Há pagamentos com cartão em aberto. Tente de novo em 40 minutos.');
    if (b.disable === true) {
      db.exec('DELETE FROM card_link');
      record(db, u.id, 'Cartão desligado', 'Vemora Host');
      return;
    }
    const key = String(b.key || '').trim();
    check(/^[sr]k_live_[A-Za-z0-9]{8,250}$/.test(key), 'Use uma chave de produção da Stripe, que começa com sk_live ou rk_live.');
    try {
      await stripe(key, options.fetcher)('?limit=1');
    } catch (e) {
      check(false, e.kind === 'network' ? 'A Stripe não respondeu. Tente de novo em alguns minutos.' : 'A Stripe recusou esta chave. Confira a permissão de Checkout Sessions.');
    }
    db.prepare('INSERT OR REPLACE INTO card_link VALUES(1,?,?,?)').run(sealText(secret, key), key.slice(-4), new Date(now()).toISOString());
    Object.assign(health, { at: new Date(now()).toISOString(), problem: '' });
    record(db, u.id, 'Cartão ligado', 'Vemora Host', 'Stripe, chave final ' + key.slice(-4));
  }
  const reserve = (m) => db.prepare('INSERT INTO card_orders(movement,expires,next) VALUES(?,?,?)').run(m.id, now() + lifetime, now());
  // Creates the payment page. The movement id makes a repeated request return the same page.
  async function issue(m, { title, user }) {
    const back = base + '/pagar/' + m.booking;
    const s = await ask(
      '',
      {
        mode: 'payment',
        'payment_method_types[0]': 'card',
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'brl',
        'line_items[0][price_data][unit_amount]': String(m.cents),
        'line_items[0][price_data][product_data][name]': title.slice(0, 200),
        client_reference_id: m.id,
        customer_email: user.email,
        locale: locales[user.lang] || 'auto',
        submit_type: 'book',
        expires_at: String(Math.floor((now() + lifetime) / 1000)),
        success_url: back + '?cartao=pago',
        cancel_url: back + '?cartao=voltou',
        'payment_intent_data[description]': 'Reserva ' + m.booking.slice(0, 8),
        'metadata[booking]': m.booking,
      },
      'vemora-' + m.id,
    );
    if (!/^cs_\w+$/.test(s.id) || !/^https:\/\/checkout\.stripe\.com\//.test(s.url)) throw Object.assign(new Error('Stripe'), { kind: 'network' });
    db.prepare('UPDATE card_orders SET session=?,url=? WHERE movement=?').run(s.id, s.url, m.id);
  }
  function quiet(m, detail) {
    save(m, { state: 'void' }, null, detail);
    db.prepare('DELETE FROM payment_notices WHERE movement=?').run(m.id);
  }
  const finish = (id) => db.prepare("UPDATE card_orders SET done=1,url='' WHERE movement=?").run(id);
  // What Stripe says about one page becomes the state of the payment. Doubts go to a person.
  function settle(id, s) {
    const m = find(id);
    if (s.status === 'open') return;
    if (s.status === 'expired') {
      finish(id);
      if (m.state === 'pending') quiet(m, 'Página do cartão vencida');
      return;
    }
    const charge = s.payment_intent?.latest_charge,
      money = charge?.balance_transaction;
    if (s.payment_status !== 'paid') return;
    if (!['pending', 'void', 'confirmed'].includes(m.state)) return finish(id);
    const odd =
      s.amount_total !== m.cents || s.currency !== 'brl' || s.client_reference_id !== m.id || charge?.disputed === true || !Number.isSafeInteger(money?.fee) || !Number.isFinite(money?.available_on);
    if (odd) {
      finish(id);
      return save(m, { state: 'review' }, null, charge?.disputed ? 'Pagamento contestado no cartão' : 'Conferir no painel da Stripe');
    }
    const ref = s.payment_intent.id,
      ready = money.available_on * 1000;
    db.prepare('UPDATE movements SET reference=? WHERE id=? AND reference IS NULL').run(ref, id);
    db.prepare("UPDATE card_orders SET available=?,next=?,url='' WHERE movement=?").run(ready, now() + 6 * 60 * minute, id);
    if (m.state !== 'confirmed') save(m, { state: 'confirmed', fee: money.fee }, null, 'Aprovado no cartão');
    received(m.booking);
    if (ready <= now()) {
      const day = todayISO(new Date(ready));
      save(find(id), { state: 'paid', fee: money.fee, creditDay: day <= todayISO() ? day : todayISO() }, null, 'Valor do cartão liberado');
      finish(id);
    }
  }
  const busy = new Map(),
    seen = new Map();
  function look(id, gap = 0) {
    if (busy.has(id)) return busy.get(id);
    if (now() - (seen.get(id) || 0) < gap) return Promise.resolve();
    const work = (async () => {
      const o = order(id);
      if (!o?.session || !desk()) return;
      let s = await ask('/' + o.session + '?expand[]=payment_intent.latest_charge.balance_transaction');
      // Closed here (another way to pay, cancelled booking): the page must stop accepting the card.
      if (s.status === 'open' && find(id).state === 'void')
        s = await ask('/' + o.session + '/expire', {}).catch((e) => {
          if (e.kind !== 'refused') throw e;
          return ask('/' + o.session + '?expand[]=payment_intent.latest_charge.balance_transaction');
        });
      transaction(() => settle(id, s));
    })().finally(() => {
      seen.set(id, now());
      if (seen.size > 500) seen.delete(seen.keys().next().value);
      busy.delete(id);
    });
    busy.set(id, work);
    return work;
  }
  // The traveler changes the way to pay: first the page is closed at Stripe, then here.
  async function close(m) {
    const o = order(m.id);
    if (o?.session) {
      let s;
      try {
        s = await ask('/' + o.session + '/expire', {});
      } catch (e) {
        if (e.kind !== 'refused') check(false, 'A página do cartão não respondeu. Tente de novo em alguns minutos.', 502);
        s = await ask('/' + o.session + '?expand[]=payment_intent.latest_charge.balance_transaction');
      }
      transaction(() => settle(m.id, s));
      check(find(m.id).state === 'void', 'O cartão acabou de ser aprovado. Confira o pagamento.');
      return;
    }
    transaction(() => {
      finish(m.id);
      quiet(find(m.id), 'Encerrada pelo viajante');
    });
  }
  async function watch() {
    const list = db
      .prepare(
        `SELECT m.id,m.state,m.created,o.session,o.expires FROM card_orders o JOIN movements m ON m.id=o.movement
         WHERE o.done=0 AND (m.state IN ('pending','void') OR (m.state='confirmed' AND (o.next<=? OR o.available<=?))) ORDER BY m.rowid LIMIT 100`,
      )
      .all(now(), now());
    for (const m of list) {
      if (!m.session) {
        // The server stopped before the page existed: nobody could have paid it.
        if (Date.parse(m.created) < now() - 2 * minute)
          transaction(() => {
            finish(m.id);
            if (m.state === 'pending') quiet(find(m.id), 'Página do cartão não criada');
          });
        continue;
      }
      try {
        if (desk()) await look(m.id);
        else if (m.state === 'pending' && m.expires < now() - 15 * minute) transaction(() => (finish(m.id), save(find(m.id), { state: 'review' }, null, 'Conferir no painel da Stripe')));
      } catch (e) {
        if (['network', 'credentials'].includes(e.kind)) return;
        if (m.state === 'pending' && m.expires < now() - 15 * minute) transaction(() => (finish(m.id), save(find(m.id), { state: 'review' }, null, 'Conferir no painel da Stripe')));
      }
    }
  }
  return {
    active: () => !!desk() && health.problem !== 'credentials',
    setup, reserve, issue, close, look, watch,
    drop: (m) => transaction(() => (finish(m.id), quiet(find(m.id), 'Página do cartão não criada'))),
    order: (id) => {
      const o = order(id);
      return o && { provider: 'card', txid: 'VH' + id.replaceAll('-', '').slice(0, 10).toUpperCase(), expires: o.expires, available: o.available };
    },
    link: (id) => ({ url: order(id)?.url || '' }),
    async peek(user) {
      const list = db
        .prepare("SELECT m.id FROM card_orders o JOIN movements m ON m.id=o.movement JOIN bookings b ON b.id=m.booking WHERE o.done=0 AND o.session IS NOT NULL AND m.state='pending' AND b.user=? LIMIT 3")
        .all(user);
      for (const { id } of list) await look(id, 4000).catch(() => {});
    },
    view: () => {
      const saved = row();
      return { available: !!secret && /^https?:\/\//.test(base), on: !!saved, hint: saved?.hint || '', at: health.at, problem: saved ? health.problem : '' };
    },
  };
}
