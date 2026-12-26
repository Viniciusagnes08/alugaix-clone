import {migratePix,internalPix} from './pix.js';
import {migrateBank,bankLink} from './bank-link.js';
import { cardLink, migrateCard } from './card-link.js';
import {migratePayouts,payouts} from './payouts.js';
import { randomUUID } from 'node:crypto';
import { record } from './admin.js';

import { summarize, entries, states, methods, refundPlan } from './src/billing.js';
import { todayISO, validDate } from './src/rules.js';

export function migrateFinance(db) {
  migratePayouts(db);
  migratePix(db);
  migrateBank(db);
  migrateCard(db);
  db.exec(`CREATE TABLE IF NOT EXISTS policies(stay INTEGER PRIMARY KEY REFERENCES listings,deposit INTEGER NOT NULL,commission INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS contracts(booking TEXT PRIMARY KEY REFERENCES bookings,owner INTEGER REFERENCES users,deposit INTEGER NOT NULL,commission INTEGER NOT NULL,demo INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS movements(
 id TEXT PRIMARY KEY,booking TEXT NOT NULL REFERENCES bookings,kind TEXT NOT NULL,mode TEXT NOT NULL,method TEXT NOT NULL,
 part TEXT NOT NULL,cents INTEGER NOT NULL CHECK(cents>0),fee INTEGER NOT NULL DEFAULT 0,state TEXT NOT NULL,
 remote TEXT,link TEXT,created TEXT NOT NULL,updated TEXT NOT NULL,settled TEXT,returned TEXT,
 reference TEXT,reason TEXT,bankRef TEXT,returnRef TEXT,UNIQUE(mode,remote),UNIQUE(mode,reference));
 CREATE INDEX IF NOT EXISTS movement_booking ON movements(booking);
 CREATE TABLE IF NOT EXISTS statement_lines(ref TEXT PRIMARY KEY,move TEXT NOT NULL REFERENCES movements,side TEXT NOT NULL,day TEXT NOT NULL,cents INTEGER NOT NULL, UNIQUE(move,side));
 CREATE TABLE IF NOT EXISTS platform_terms(id INTEGER PRIMARY KEY CHECK(id=1),commission INTEGER NOT NULL CHECK(commission BETWEEN 0 AND 10000));
 CREATE TABLE IF NOT EXISTS founders(user INTEGER PRIMARY KEY REFERENCES users,commission INTEGER NOT NULL,months INTEGER NOT NULL,joined INTEGER NOT NULL,until TEXT);
 DROP VIEW IF EXISTS current_terms;
 CREATE VIEW current_terms AS SELECT l.id,l.owner,coalesce(p.deposit,3000) AS deposit,coalesce(p.commission,(SELECT f.commission FROM founders f WHERE f.user=l.owner AND (f.until IS NULL OR f.until>=date('now','-3 hours'))),(SELECT commission FROM platform_terms WHERE id=1),0) AS commission,coalesce(json_extract(l.data,'$.demo'),0) AS demo FROM listings l LEFT JOIN policies p ON p.stay=l.id;
 INSERT OR IGNORE INTO contracts SELECT b.id,t.owner,t.deposit,t.commission,t.demo FROM bookings b JOIN current_terms t ON t.id=b.stayId WHERE b.user IS NOT NULL;
 INSERT OR IGNORE INTO platform_terms(id,commission) VALUES(1,1000);
 CREATE TRIGGER IF NOT EXISTS booking_terms AFTER INSERT ON bookings WHEN NEW.user IS NOT NULL BEGIN
 INSERT INTO contracts SELECT NEW.id,owner,deposit,commission,demo FROM current_terms WHERE id=NEW.stayId; END;
 CREATE TRIGGER IF NOT EXISTS move_terms AFTER UPDATE OF stayId ON bookings WHEN NEW.stayId<>OLD.stayId AND NEW.user IS NOT NULL BEGIN
 INSERT OR REPLACE INTO contracts SELECT NEW.id,owner,deposit,commission,demo FROM current_terms WHERE id=NEW.stayId; END;`);
  // Part of a payment that already went back to the traveler.
  if (!db.prepare('PRAGMA table_info(movements)').all().some((c) => c.name === 'back'))
    db.exec('ALTER TABLE movements ADD COLUMN back INTEGER NOT NULL DEFAULT 0 CHECK(back>=0)');
}
export function finance({ db, transaction, fail, gateway, payoutSecret, bankSecret, bankOptions, cardSecret, cardOptions, base = '', reauth = () => {}, holdHours = 0 }) {
  const find = (id) =>
    typeof id === 'string' && db.prepare('SELECT * FROM movements WHERE id=?').get(id);
  const rows = (id) => db.prepare('SELECT * FROM movements WHERE booking=? ORDER BY rowid DESC').all(id);
  const contract = (id) =>
    typeof id === 'string' &&
    db
      .prepare(
        `SELECT b.*,c.owner,c.deposit,c.commission,c.demo,k.keep AS kept,k.side,k.rule,k.reason AS cause,k.at AS cancelledAt,
         CASE WHEN json_extract(q.price,'$.coupon.payer')='vemora' THEN CAST(round(json_extract(q.price,'$.coupon.value')*100) AS INTEGER) ELSE 0 END AS subsidy
         FROM bookings b JOIN contracts c ON c.booking=b.id LEFT JOIN cancellations k ON k.booking=b.id LEFT JOIN booking_rules q ON q.booking=b.id WHERE b.id=?`,
      )
      .get(id);
  const check = (ok, message = 'Operação indisponível.', code = 409) => {
    if (!ok) fail(message, code);
  };
  const admin = (u) => check(u?.admin, 'Acesso restrito à administração.', 403);
  const authorize = (r, u) => check(r && (u.admin || r.user === u.id), 'Reserva não encontrada.', 404);
  const log = (actor, action, m, detail = '') =>
    record(
      db,
      actor,
      action,
      'Reserva ' + m.booking.slice(0, 8) + ' · ' + m.id.slice(0, 8),
      [m.mode, (m.cents / 100).toFixed(2), detail].join(' · '),
    );
  const requireProvider = (m) =>
    check(gateway && gateway.mode === m.mode, 'O ambiente do provedor mudou. Confira a configuração.');
  // One credit settles the booking: close any other code still open for it.
  const received=(booking)=>{
    const r=contract(booking);
    if(!summarize(r,rows(booking),todayISO()).due)closeOpen(booking,null,'Reserva já paga');
  };
  const bank=bankLink({db,check,transaction,find,save,received,secret:gateway?null:bankSecret,options:bankOptions});
  const card=cardLink({db,check,transaction,find,save,received,secret:gateway?null:cardSecret,base,options:cardOptions});
  const pix=internalPix({db,check,log,save,bank,card});
  const mode=()=>gateway?.mode||(pix.ways().length?'internal':'offline');
  // Hours to pay and the moment that rule started: the panel setting wins over the environment.
  const hold=()=>{const s=pix.settings();return s.since?s:{hold:holdHours,since:0}};
  const ticking=()=>{const s=hold();return s.since&&mode()!=='internal'?{hold:0,since:0}:s};
  const deadline=(r,list)=>{
    const {hold:h,since}=ticking();
    if(!h||!r.created||r.created<since||r.cancelled||r.arrival)return null;
    if(list.some(m=>m.state!=='void'&&!(m.mode==='internal'&&m.state==='pending'&&!m.pix?.reported)))return null;
    return r.created+h*3600000;
  };
  const environment = (r, list) => {
    const used = list.find((m) => m.state !== 'void')?.mode;
    if (used === 'sandbox' || used === 'demo') return used;
    if (r.demo) return gateway?.mode === 'sandbox' ? 'sandbox' : 'demo';
    return gateway?.mode==='sandbox'?'offline':mode();
  };
  function account(r, isAdmin) {
    const all = rows(r.id).map(m=>m.mode==='internal'?{...m,pix:pix.order(m.id)||card.order(m.id)}:m),
      summary = summarize(r, all, todayISO());
    const mode = environment(r, all);
    const common = {
      id: r.id,
      mode,
      deposit: r.deposit,
      due: summary.due,
      depositDue: summary.deposit,
      total: summary.total,
      confirmed: summary.confirmed,
      received: summary.received,
      refunded: summary.refunded,
      status: summary.status,
      cancelled: r.cancelled,
      back: r.cancelled && (summary.excess || summary.refunded) ? { due: summary.excess, done: summary.refunded, side: r.side } : null,
      deadline: ['internal','demo'].includes(mode) ? deadline(r, all) : null,
    };
    if (isAdmin)
      return {
        ...common,
        ...summary,
        stayId: r.stayId,
        user: r.user,
        owner: r.owner,
        start: r.start,
        end: r.end,
        commissionRate: r.commission,
        automatic: !!(gateway?.automatic&&db.prepare('SELECT 1 FROM payout_opt_in WHERE booking=?').get(r.id)&&!all.some(m=>m.kind==='payout')),
        refund: r.cancelled ? { side: r.side, rule: r.rule, reason: r.cause, at: r.cancelledAt, plan: refundPlan(all, summary.excess) } : null,
        moves: all,
      };
    return {
      ...common,
      moves: all
        .filter((m) => m.kind === 'charge')
        .map(({ id, method, state, cents, mode, created, part, link, kind, pix, settled, back, returned }) => ({
          pix,
          settled,
          back,
          returned,
          id,
          method,
          state,
          cents,
          mode,
          created,
          part,
          kind,
          link: state === 'pending' && !r.cancelled ? link : null,
        })),
    };
  }
  function save(m, next, actor, detail) {
    const before = find(m.id);
    check(before.updated === m.updated, 'O lançamento mudou. Atualize os dados.');
    const state = next.state,
      now = new Date().toISOString();
    if (before.state === 'refunded' && state !== 'refunded') return;
    if (before.state === 'paid' && ['pending', 'confirmed', 'void'].includes(state)) return;
    if (before.state === 'refunding' && ['paid', 'confirmed'].includes(state)) return;
    if (before.state === 'void' && state === 'pending') return;
    if (m.state === state && m.remote === next.remote && m.link === next.link && m.fee === next.fee)
      return;
    const settled = m.settled || (state === 'paid' ? next.creditDay || todayISO() : null);
    const returned = m.returned || (state === 'refunded' && settled ? todayISO() : null);
    const fee = m.settled ? m.fee : (next.fee ?? m.fee);
    db.prepare(
      'UPDATE movements SET state=?,remote=?,link=?,fee=?,updated=?,settled=?,returned=?,reason=? WHERE id=?',
    ).run(
      state,
      next.remote ?? m.remote,
      next.link ?? m.link,
      fee,
      now,
      settled,
      returned,
      detail || m.reason,
      m.id,
    );
    if (state !== before.state) log(actor, states[state], m, detail);
  }
  function giveBack(m, cents, actor, reason) {
    const done = db
      .prepare("UPDATE movements SET back=back+?,returned=?,reason=?,updated=? WHERE id=? AND updated=? AND state IN ('paid','confirmed') AND back+?<cents")
      .run(cents, todayISO(), reason, new Date().toISOString(), m.id, m.updated, cents).changes;
    check(done, 'O lançamento mudou. Atualize os dados.');
    log(actor, 'Devolução parcial', m, (cents / 100).toFixed(2) + ' · ' + reason);
  }
  // Money already in, and what the guest says was paid but nobody confirmed yet.
  function standing(id) {
    const list = rows(id),
      { received, confirmed } = summarize(contract(id), list, todayISO());
    return {
      paid: received + confirmed,
      waiting: list.reduce((n, m) => n + (m.mode === 'internal' && m.kind === 'charge' && m.state === 'pending' && pix.order(m.id)?.reported ? m.cents : 0), 0),
    };
  }
  const paidOut = (id) => rows(id).some((m) => m.kind === 'payout' && m.state !== 'void');
  function insert(r, kind, mode, method, part, cents, b, user) {
    const id = randomUUID(),
      time = new Date().toISOString();
    const manual = mode === 'manual' || b.action === 'manual' || b.action === 'recordPayout';
    const state = manual ? 'paid' : ['demo','internal'].includes(mode) ? 'pending' : 'creating';
    let reference = null,
      fee = 0,
      day = null;
    if (manual) {
      admin(user);
      reference = String(b.reference || '').trim();
      check(
        reference.length >= 3 &&
          reference.length <= 120 &&
          !db.prepare('SELECT 1 FROM movements WHERE upper(reference)=upper(?)').get(reference),
        'Informe um comprovante válido e ainda não utilizado.',
      );
      day = b.date;
      check(validDate(day) && day <= todayISO(), 'Informe uma data válida até hoje.');
      fee = b.fee ?? 0;
      check(Number.isSafeInteger(fee) && fee >= 0 && fee < cents, 'Confira a taxa.');
    }
    db.prepare(
      'INSERT INTO movements(id,booking,kind,mode,method,part,cents,state,created,updated,reference,fee,settled) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    ).run(id, r.id, kind, mode, method, part, cents, state, time, time, reference, fee, day);
    const m = find(id);
    log(user.id, kind === 'charge' ? 'Cobrança registrada' : 'Repasse registrado', m, method);
    return m;
  }
  function start(b, user) {
    const r = contract(b.booking);
    authorize(r, user);
    const list = rows(r.id),
      s = summarize(r, list, todayISO()),
      env = environment(r, list);
    const manual = ['manual', 'recordPayout'].includes(b.action);
    const payout = ['payout', 'recordPayout'].includes(b.action);
    if (manual || payout) admin(user);
    else check(r.user === user.id, 'A cobrança online deve ser aberta pelo hóspede da reserva.', 403);
    check(!manual || env !== 'sandbox', 'Não misture sandbox e registros manuais.');
    const mode = manual ? (r.demo ? 'demo' : 'manual') : env;
    if(!manual&&mode==='internal')check(!payout&&pix.ways().includes(b.method),'Escolha uma forma de pagamento disponível.');
    else if (!manual && mode !== 'demo') requireProvider({ mode });
    check((!r.cancelled || (payout && s.ready)) && !s.review, 'Reserva cancelada ou com pendência de conferência.');
    if (payout) {
      if(gateway?.automatic&&db.prepare('SELECT 1 FROM payout_opt_in WHERE booking=?').get(r.id)){
        check(list.some(m=>m.kind==='payout')&&user.master,'Reserva vinculada ao repasse automático.');
      }
      check(
        s.ready && b.cents === s.share && b.owner === r.owner,
        'Repasse indisponível ou valor alterado.',
      );
      if (!manual && mode !== 'demo') {
        check(
          gateway.transfers && b.confirm === r.id.slice(0, 8),
          'Habilite transferências e confirme a reserva.',
        );
        check(
          ['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'].includes(b.type) &&
            typeof b.key === 'string' &&
            b.key.trim().length >= 5 &&
            b.key.length <= 120,
          'Confira a chave Pix.',
        );
      }
      return insert(r, 'payout', mode, manual ? 'BANK' : 'PIX', 'payout', s.share, b, user);
    }
    check(
      s.due > 0 && !list.some((m) => ['pending', 'creating', 'refunding', 'review'].includes(m.state)),
      'Já existe uma cobrança ativa ou não há saldo em aberto.',
    );
    const cents = manual ? b.cents : b.part === 'deposit' ? s.deposit : s.due;
    check(
      Number.isSafeInteger(cents) && cents > 0 && cents <= s.due && b.cents === cents,
      'O saldo mudou. Confira o valor antes de pagar.',
    );
    check(
      Object.hasOwn(methods, b.method) && (manual || mode === 'internal' || ['PIX', 'CREDIT_CARD'].includes(b.method)),
      'Forma de pagamento inválida.',
    );
    if (!manual && !['demo','internal'].includes(mode))
      check(
        typeof b.document === 'string' && /^(\d{11}|\d{14})$/.test(b.document),
        'Informe CPF ou CNPJ do pagador.',
      );
    return insert(
      r,
      'charge',
      mode,
      b.method,
      cents === s.deposit && cents < s.due ? 'deposit' : cents === s.total ? 'total' : 'balance',
      cents,
      b,
      user,
    );
  }
  async function sync(m, actor, remote) {
    requireProvider(m);
    const resource = { ...m, remote: m.remote || remote || null };
    let next;
    try {
      next = gateway.state(resource, await gateway.read(resource));
    } catch {
      fail(
        'Não foi possível validar o lançamento no provedor. Confira a referência antes de repetir.',
        502,
      );
    }
    if(m.state==='paid'&&next.state==='paid'&&m.fee!==next.fee)next.state='review';
    transaction(() => save(m, next, actor));
    return next;
  }
  async function create(b, user, ip) {
    // Only guests of real bookings pay through the bank link; samples and manual records do not.
    const r = b.action === 'charge' && b.method === 'PIX' && bank.active() && contract(b.booking);
    const who = r && r.user === user.id && !r.demo ? bank.payer(b, user, ip) : null;
    const m = transaction(() => {
      const move=start(b,user);
      if(move.mode==='internal'){if(who)bank.reserve(move);else if(move.method==='CREDIT_CARD')card.reserve(move);else pix.issue(move);}
      auto.enroll(move);
      return move;
    });
    if (who && m.mode === 'internal') return bank.issue(m, who).catch((e) => fallback(m, e));
    if (m.mode === 'internal' && m.method === 'CREDIT_CARD') {
      const stay = db.prepare('SELECT l.data,b.start,b.end FROM bookings b JOIN listings l ON l.id=b.stayId WHERE b.id=?').get(m.booking);
      const day = (d) => d.split('-').reverse().join('/');
      return card.issue(m, { title: JSON.parse(stay.data).name + ' · ' + day(stay.start) + ' - ' + day(stay.end), user }).catch(() => {
        card.drop(m);
        fail('O pagamento com cartão está fora do ar neste momento. Tente de novo ou escolha outra forma.', 502);
      });
    }
    return dispatch(m,user,b);
  }
  // Nobody saw a code yet, so it is safe to use the platform's own Pix key or to give up.
  function fallback(m, e) {
    transaction(() => {
      if (e.kind !== 'refused' && pix.receiver()) {
        db.prepare('DELETE FROM pix_orders WHERE movement=?').run(m.id);
        pix.issue(m);
      } else bank.quiet(find(m.id), 'Código Pix não gerado');
    });
    if (find(m.id).state === 'void')
      fail(
        e.kind === 'refused'
          ? 'O PicPay não aceitou os dados. Confira o documento e tente de novo.'
          : 'O Pix está fora do ar neste momento. Tente de novo em alguns minutos.',
        502,
      );
  }
  async function dispatch(m,user,b){
    if (m.state !== 'creating') return;
    let next;
    try {
      next = gateway.state(m, await gateway.create(m, user, b));
    } catch (e) {
      transaction(() => save(m, { state: e.refused ? 'void' : 'review' }, user.id));
      fail(
        e.refused
          ? 'O provedor não aceitou os dados. Confira o cadastro e o valor.'
          : 'Retorno inconclusivo. Confira com o provedor antes de repetir.',
        502,
      );
    }
    transaction(() => save(m, next, user.id));
  }
  async function change(b, user) {
    const m = find(b.id),
      r = m && contract(m.booking);
    authorize(r, user);
    const payout = m.kind === 'payout';
    if (payout || b.action === 'refund' || b.remote) admin(user);
    if (b.action === 'sync' && m.mode === 'internal') {
      if (m.method === 'CREDIT_CARD') return card.look(m.id, 4000).catch(() => fail('A página do cartão não respondeu. Tente de novo em alguns minutos.', 502));
      check(pix.order(m.id)?.provider && bank.active());
      return bank.look(m.id, 4000).catch(() => fail('O PicPay não respondeu. Tente de novo em alguns minutos.', 502));
    }
    if (b.action === 'sync') return sync(m, user.id, b.remote);
    if (b.action === 'pix') {
      check((m.method === 'PIX' || m.mode === 'internal') && !payout && !r.cancelled && m.state === 'pending');
      if(m.mode==='internal')return m.method==='CREDIT_CARD'?card.link(m.id):pix.qr(m);
      if(m.mode==='demo')return pix.sample();
      requireProvider(m);
      const { encodedImage, payload, expirationDate } = await gateway.pix(m);
      return { encodedImage, payload, expirationDate };
    }
    if (m.mode === 'internal' && m.method === 'CREDIT_CARD' && b.action === 'void' && m.state === 'pending') return card.close(m);
    if(m.mode==='internal'&&b.action!=='refund')return transaction(()=>pix.reconcile(b,user,find(m.id),contract(m.booking)));
    if (b.action === 'simulate') {
      check(
        m.mode === 'demo' && m.state === 'pending' && !r.cancelled,
        'Somente simulações em aberto podem ser confirmadas.',
      );
      return transaction(() => save(m, { state: 'paid' }, user.id));
    }
    const refund = b.action === 'refund';
    check(
      !payout &&
        (refund
          ? ['confirmed', 'paid'].includes(m.state)
          : b.action === 'void' && m.state === 'pending'),
    );
    if (refund) {
      const all = rows(r.id);
      check(!all.some((x) => x.kind === 'payout' && x.state !== 'void'), 'Existe repasse vinculado. Confira com o proprietário.');
      const own = ['manual', 'demo', 'internal'].includes(m.mode),
        left = m.cents - m.back;
      // A cancelled booking returns what its rule says; any other refund undoes the whole payment.
      check(
        Number.isSafeInteger(b.cents) && b.cents > 0 && (r.cancelled ? b.cents <= left && b.cents <= summarize(r, all, todayISO()).excess : b.cents === left),
        r.cancelled ? 'O valor passa do que falta devolver.' : 'Sem cancelamento, a devolução é do valor inteiro.',
      );
      check(typeof b.reason === 'string' && b.reason.trim().length >= 4 && b.reason.length < 300, 'Informe o motivo ou o comprovante.');
      check(own || b.cents === m.cents, 'Faça a devolução parcial no provedor e confira o lançamento.');
      check(!m.returnRef, 'Desfaça a conciliação da devolução anterior antes de registrar outra.');
      if (own && b.cents < left) return transaction(() => giveBack(m, b.cents, user.id, b.reason.trim()));
    }
    const reason = refund ? b.reason.trim() : '';
    if (['manual','demo','internal'].includes(m.mode))
      return transaction(() => save(m, { state: refund ? 'refunded' : 'void' }, user.id, reason));
    requireProvider(m);
    transaction(() => save(m, { state: refund ? 'refunding' : 'review' }, user.id, reason));
    const locked = find(m.id);
    try {
      if (refund) {
        await gateway.refund(m);
        await sync(locked, user.id);
      } else {
        const result = await gateway.remove(m);
        check(result.deleted === true);
        transaction(() => save(locked, { state: 'void' }, user.id));
      }
    } catch (e) {
      if (e.refused)
        transaction(() => {
          db.prepare('UPDATE movements SET state=?,updated=? WHERE id=? AND updated=?').run(
            m.state,
            new Date().toISOString(),
            m.id,
            locked.updated,
          );
          log(user.id, 'Solicitação recusada', m);
        });
      fail('Confira a situação no provedor antes de prosseguir.', 502);
    }
  }
  function match(b, user) {
    admin(user);
    check(
      Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 500,
      'Selecione até 500 linhas.',
    );
    for (const line of b.lines) {
      const m = find(line.id),
        entry = m && entries([m]).find((e) => e.side === line.side);
      const ref = String(line.ref || '').trim();
      check(
        entry &&
          !entry.reference &&
          entry.signed === line.cents &&
          ref.length >= 2 &&
          ref.length <= 120 &&
          validDate(line.date) &&
          line.date <= todayISO(),
        'Valor, data ou lançamento inválido. Confira o extrato.',
      );
      check(
        !db.prepare('SELECT 1 FROM statement_lines WHERE ref=?').get(ref),
        'Referência de extrato já conciliada.',
      );
      db.prepare('INSERT INTO statement_lines VALUES(?,?,?,?,?)').run(
        ref,
        m.id,
        entry.side,
        line.date,
        line.cents,
      );
      db.prepare(
        'UPDATE movements SET ' +
          (entry.side === 'returned' ? 'returnRef' : 'bankRef') +
          '=? WHERE id=?',
      ).run(ref, m.id);
      log(user.id, 'Conciliação', m, ref);
    }
  }
  // Each line stands alone: one refusal does not undo the credits already recognized.
  function statement(b, user) {
    admin(user);
    check(Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 500, 'Selecione até 500 linhas.');
    const failed = [];
    for (const line of b.lines) {
      const ref = String(line?.ref || '').trim();
      try {
        transaction(() => {
          check(ref.length >= 2 && ref.length <= 120, 'Linha sem referência.');
          if (line.type === 'entry') return match({ lines: [line] }, user);
          if (line.type === 'payout')
            return start({ action: 'recordPayout', booking: line.id, cents: -line.cents, owner: line.owner, method: 'BANK', reference: ref, date: line.date, fee: 0 }, user);
          const m = find(line.id),
            r = m && contract(m.booking);
          check(line.type === 'charge' && m?.mode === 'internal' && !r.cancelled, 'Cobrança indisponível.');
          pix.reviewer(user, r);
          check(
            line.cents === m.cents || (m.method === 'BANK' && Number.isSafeInteger(line.cents) && line.cents > 0 && line.cents <= m.cents * 2),
            'O valor do extrato deve corresponder à cobrança.',
          );
          pix.credit(m, user, { ref, date: line.date, cents: line.cents }, 'Conferido pelo extrato importado · ' + pix.order(m.id).txid);
          match({ lines: [{ id: m.id, side: 'settled', ref, date: line.date, cents: line.cents }] }, user);
        });
      } catch (e) {
        if (!e.status) throw e;
        failed.push({ ref, error: e.message });
      }
    }
    return { done: b.lines.length - failed.length, failed };
  }
  // Pix code to pay the host from the platform's bank app. Nothing is sent from here.
  async function payoutQr(b, user) {
    admin(user);
    const r = contract(b.booking);
    check(r && !r.demo, 'Reserva não encontrada.', 404);
    const s = summarize(r, rows(r.id), todayISO());
    check(s.ready && !s.review, 'Repasse indisponível ou valor alterado.');
    const to = auto.destination(r.owner);
    check(to, 'O anfitrião ainda não tem uma chave Pix aprovada.');
    return { ...(await pix.payoutQr(r, s.share, to)), cents: s.share, to };
  }
  // Closes charges nobody paid, so a cancelled booking does not wait for a check.
  function closeOpen(booking, actor, detail, tell = false) {
    for (const m of rows(booking))
      if (m.mode === 'internal' && m.kind === 'charge' && m.state === 'pending' && !pix.order(m.id)?.reported) {
        save(m, { state: 'void' }, actor, detail);
        if (!tell) db.prepare('DELETE FROM payment_notices WHERE movement=?').run(m.id);
      }
  }
  function expire(now = Date.now()) {
    const { hold: h, since } = ticking();
    if (!h) return;
    const list = db
      .prepare(
        `SELECT id FROM bookings b WHERE user IS NOT NULL AND cancelled=0 AND arrival IS NULL AND created>=? AND created<?
         AND NOT EXISTS (SELECT 1 FROM movements m LEFT JOIN pix_orders o ON o.movement=m.id WHERE m.booking=b.id AND m.state<>'void'
           AND NOT (m.mode='internal' AND m.state='pending' AND o.reported IS NULL AND m.created<?))`,
      )
      .all(since, now - h * 3600000, new Date(now - 3600000).toISOString());
    for (const { id } of list)
      transaction(() => {
        closeOpen(id, null, 'Prazo para pagamento encerrado', true);
        db.prepare('UPDATE bookings SET cancelled=1 WHERE id=?').run(id);
        record(db, null, 'Reserva expirada sem pagamento', 'Reserva ' + id.slice(0, 8));
      });
  }
  function unmatch(b, user) {
    admin(user);
    const m = find(b.id),
      entry = m && entries([m]).find((e) => e.side === b.side);
    check(entry?.reference && entry.reference === b.ref, 'Conciliação inexistente.');
    db.prepare('DELETE FROM statement_lines WHERE ref=?').run(b.ref);
    db.prepare(
      'UPDATE movements SET ' +
        (entry.side === 'returned' ? 'returnRef' : 'bankRef') +
        '=NULL WHERE id=?',
    ).run(m.id);
    log(user.id, 'Conciliação desfeita', m, b.ref);
  }
  function policy(b, user) {
    admin(user);
    check(
      [b.deposit, b.commission].every((n) => Number.isInteger(n) && n >= 0 && n <= 10000) &&
        Number.isSafeInteger(b.stay) &&
        db.prepare('SELECT id FROM listings WHERE id=?').get(b.stay),
      'Confira imóvel e percentuais.',
    );
    db.prepare('INSERT OR REPLACE INTO policies VALUES(?,?,?)').run(b.stay, b.deposit, b.commission);
    record(
      db,
      user.id,
      'Condições financeiras',
      'Imóvel #' + b.stay,
      'Sinal ' + b.deposit / 100 + '% · Comissão ' + b.commission / 100 + '%',
    );
  }
  const auto=payouts({db,gateway,secret:payoutSecret,check,transaction,contract,rows,sync,insert,dispatch});
  return {
    mode,
    payHosts:auto.run,
    standing,
    paidOut,
    closeOpen,
    expire,
    async webhook(req, res) {
      check(gateway && gateway.authentic(req.get(gateway.tokenHeader)), 'Token inválido.', 403);
      const obj = req.body.payment || req.body.transfer;
      check(typeof obj?.id === 'string', 'Evento inválido.', 400);
      const m =
        db.prepare('SELECT * FROM movements WHERE mode=? AND remote=?').get(gateway.mode, obj.id) ||
        find(obj.externalReference);
      if (m && m.mode === gateway.mode && (!m.remote || m.remote === obj.id)) {
        if (req.body.event === 'PAYMENT_DELETED' && m.remote === obj.id && m.state === 'pending') {
          transaction(() => save(m, { state: 'review' }, null));
        }
        await sync(find(m.id), null, obj.id);
      }
      res.json({ ok: true });
    },
    watchBank: bank.watch,
    watchCard: card.watch,
    async view(req, res) {
      const u = req.account,
        all = req.query.admin === '1';
      if (all) admin(u);
      if (req.query.watch === '1') await Promise.all([bank.peek(u.id), card.peek(u.id)]);
      const list = db
        .prepare(
          'SELECT id FROM bookings WHERE user IS NOT NULL AND (user=? OR ?=1) ORDER BY rowid DESC',
        )
        .all(u.id, +all);
      const accounts = list.map(({ id }) => account(contract(id), all));
      const owned = db
        .prepare('SELECT booking FROM contracts WHERE owner=?')
        .all(u.id)
        .map(({ booking }) => {
          const r = contract(booking),
            a = account(r, true);
          return {
            id: r.id,
            stayId: r.stayId,
            start: r.start,
            end: r.end,
            total: a.total,
            mode: a.mode,
            share: a.share,
            commission: a.commission,
            subsidy: a.subsidy,
            fees: a.fees,
            received: a.received,
            paidOut: a.paidOut,
            kept: r.cancelled && !a.excess ? a.received : 0,
            returning: r.cancelled ? a.excess : 0,
            payoutState:a.moves.find(m=>m.kind==='payout')?.state,
            enrolled:!!db.prepare('SELECT 1 FROM payout_opt_in WHERE booking=?').get(r.id),
            ready: a.ready,
            cancelled: r.cancelled,
            demo: r.demo,
            review: a.review,
          };
        });
      res.json({
        accounts,
        owned,
        payouts:auto.view(u,all),
        mode:mode(),
        ways:gateway?undefined:pix.ways(),
        instant:bank.active(),
        bank:all&&u.master&&!gateway?bank.view():undefined,
        card:all&&u.master&&!gateway?card.view():undefined,
        receiver:all&&u.master&&!gateway?pix.receiver()||null:undefined,
        wire:all&&u.master&&!gateway?pix.wire()||null:undefined,
        hold:all&&u.master&&!gateway?hold().hold:undefined,
        payable:all?db.prepare('SELECT owner FROM payout_profiles WHERE approvedBy IS NOT NULL').all().map(x=>x.owner):undefined,
        transfers: !!gateway?.transfers,
        defaultCommission: all&&u.master?db.prepare('SELECT commission FROM platform_terms WHERE id=1').get()?.commission??null:undefined,
        policies: all ? db.prepare('SELECT t.*, p.stay IS NOT NULL AS custom FROM current_terms t LEFT JOIN policies p ON p.stay=t.id').all() : undefined,
      });
    },
    async act(req, res) {
      const b = req.body,
        user = req.account;
      let result;
      // Whoever controls the receiving account controls the money: ask for the second factor again.
      if(b.action==='configurePix'&&!gateway)transaction(()=>{reauth(req);pix.setup(b,user)});
      else if(b.action==='configureWire'&&!gateway)transaction(()=>{reauth(req);pix.setupWire(b,user)});
      else if(b.action==='configureBank'&&!gateway){transaction(()=>reauth(req));await bank.setup(b,user);}
      else if(b.action==='configureCard'&&!gateway){transaction(()=>reauth(req));await card.setup(b,user);}
      else if(b.action==='configureHold'&&!gateway)transaction(()=>pix.setupHold(b,user));
      else if(b.action==='statement')result=statement(b,user);
      else if(b.action==='payoutQr')result=await payoutQr(b,user);
      else if(['destination','verifyDestination'].includes(b.action))transaction(()=>auto.edit(user,b));
      else if (b.action==='defaultCommission')transaction(()=>{
        check(user.master&&user.admin,'Apenas o administrador master pode alterar a comissão padrão.',403);
        check(Number.isInteger(b.commission)&&b.commission>=0&&b.commission<10000,'Confira o percentual.');
        db.prepare('INSERT OR REPLACE INTO platform_terms VALUES(1,?)').run(b.commission);
        record(db,user.id,'Comissão padrão','Novas reservas',b.commission/100+'%');
      });
      else if (b.action === 'policy') transaction(() => policy(b, user));
      else if (b.action === 'match') transaction(() => match(b, user));
      else if (b.action === 'unmatch') transaction(() => unmatch(b, user));
      else if (['charge', 'manual', 'payout', 'recordPayout'].includes(b.action)) await create(b, user, req.ip);
      else result = await change(b, user);
      res.json({ ok: true, ...result });
    },
  };
}
