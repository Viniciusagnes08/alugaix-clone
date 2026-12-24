import {migratePix,internalPix} from './pix.js';
import {migratePayouts,payouts} from './payouts.js';
import { randomUUID } from 'node:crypto';
import { record } from './admin.js';

import { summarize, entries, states, methods } from './src/billing.js';
import { todayISO, validDate } from './src/rules.js';

export function migrateFinance(db) {
  migratePayouts(db);
  migratePix(db);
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
 DROP VIEW IF EXISTS current_terms;
 CREATE VIEW current_terms AS SELECT l.id,l.owner,coalesce(p.deposit,3000) AS deposit,coalesce(p.commission,(SELECT commission FROM platform_terms WHERE id=1),0) AS commission,coalesce(json_extract(l.data,'$.demo'),0) AS demo FROM listings l LEFT JOIN policies p ON p.stay=l.id;
 INSERT OR IGNORE INTO contracts SELECT b.id,t.owner,t.deposit,t.commission,t.demo FROM bookings b JOIN current_terms t ON t.id=b.stayId WHERE b.user IS NOT NULL;
 INSERT OR IGNORE INTO platform_terms(id,commission) VALUES(1,1000);
 CREATE TRIGGER IF NOT EXISTS booking_terms AFTER INSERT ON bookings WHEN NEW.user IS NOT NULL BEGIN
 INSERT INTO contracts SELECT NEW.id,owner,deposit,commission,demo FROM current_terms WHERE id=NEW.stayId; END;
 CREATE TRIGGER IF NOT EXISTS move_terms AFTER UPDATE OF stayId ON bookings WHEN NEW.stayId<>OLD.stayId AND NEW.user IS NOT NULL BEGIN
 INSERT OR REPLACE INTO contracts SELECT NEW.id,owner,deposit,commission,demo FROM current_terms WHERE id=NEW.stayId; END;`);
}
export function finance({ db, transaction, fail, gateway }) {
  const find = (id) =>
    typeof id === 'string' && db.prepare('SELECT * FROM movements WHERE id=?').get(id);
  const rows = (id) => db.prepare('SELECT * FROM movements WHERE booking=? ORDER BY rowid DESC').all(id);
  const contract = (id) =>
    typeof id === 'string' &&
    db
      .prepare(
        'SELECT b.*,c.owner,c.deposit,c.commission,c.demo FROM bookings b JOIN contracts c ON c.booking=b.id WHERE b.id=?',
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
  const pix=internalPix({db,check,log,save});
  const mode=()=>gateway?.mode||(pix.receiver()?'internal':'offline');
  const environment = (r, list) => {
    const used = list.find((m) => m.state !== 'void')?.mode;
    if (used === 'sandbox' || used === 'demo') return used;
    if (r.demo) return gateway?.mode === 'sandbox' ? 'sandbox' : 'demo';
    return gateway?.mode==='sandbox'?'offline':mode();
  };
  function account(r, isAdmin) {
    const all = rows(r.id).map(m=>m.mode==='internal'?{...m,pix:pix.order(m.id)}:m),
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
        moves: all,
      };
    return {
      ...common,
      moves: all
        .filter((m) => m.kind === 'charge')
        .map(({ id, method, state, cents, mode, created, part, link, kind, pix }) => ({
          pix,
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
    if(!manual&&mode==='internal')check(!payout&&b.method==='PIX','Pagamento disponível apenas por Pix.');
    else if (!manual && mode !== 'demo') requireProvider({ mode });
    check(!r.cancelled && !s.review, 'Reserva cancelada ou com pendência de conferência.');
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
      Object.hasOwn(methods, b.method) && (manual || ['PIX', 'CREDIT_CARD'].includes(b.method)),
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
  async function create(b, user) {
    const m = transaction(() => {
      const move=start(b,user);
      if(move.mode==='internal')pix.issue(move);
      auto.enroll(move);
      return move;
    });
    return dispatch(m,user,b);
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
    if (b.action === 'sync') return sync(m, user.id, b.remote);
    if (b.action === 'pix') {
      check(m.method === 'PIX' && !payout && !r.cancelled && m.state === 'pending');
      if(m.mode==='internal')return pix.qr(m);
      requireProvider(m);
      const { encodedImage, payload, expirationDate } = await gateway.pix(m);
      return { encodedImage, payload, expirationDate };
    }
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
      check(
        !rows(r.id).some((x) => x.kind === 'payout' && x.state !== 'void'),
        'Existe repasse vinculado. Confira com o proprietário.',
      );
      check(
        typeof b.reason === 'string' &&
          b.reason.trim().length >= 4 &&
          b.reason.length < 300 &&
          b.cents === m.cents,
        'Confirme o valor e informe o motivo ou o comprovante.',
      );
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
  const auto=payouts({db,gateway,check,transaction,contract,rows,sync,insert,dispatch});
  return {
    mode,
    payHosts:auto.run,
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
    view(req, res) {
      const u = req.account,
        all = req.query.admin === '1';
      if (all) admin(u);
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
            fees: a.fees,
            received: a.received,
            paidOut: a.paidOut,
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
        receiver:all&&u.master&&!gateway?pix.receiver()||null:undefined,
        transfers: !!gateway?.transfers,
        defaultCommission: all&&u.master?db.prepare('SELECT commission FROM platform_terms WHERE id=1').get()?.commission??null:undefined,
        policies: all ? db.prepare('SELECT t.*, p.stay IS NOT NULL AS custom FROM current_terms t LEFT JOIN policies p ON p.stay=t.id').all() : undefined,
      });
    },
    async act(req, res) {
      const b = req.body,
        user = req.account;
      let result;
      if(b.action==='configurePix'&&!gateway)transaction(()=>pix.setup(b,user));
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
      else if (['charge', 'manual', 'payout', 'recordPayout'].includes(b.action)) await create(b, user);
      else result = await change(b, user);
      res.json({ ok: true, ...result });
    },
  };
}
