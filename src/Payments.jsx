import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, request, useSite } from './Store';
import { CreditCard, QrCode, ArrowUpRight, CheckCircle2, ReceiptText, RotateCw } from 'lucide-react';
import { money } from './data';
import { states, label, methods, environments } from './billing';
import { br } from './reports';
import { todayISO } from './rules';
import './payments.css';
export const cash = (n) => money(n / 100);
export const cents = (v) => Math.round(Number(v) * 100);
export function useFinance(admin = false, version) {
  const { user } = useSite();
  const [data, set] = useState(null),
    [error, setError] = useState(''),
    seq = useRef(0);
  const load = useCallback(async () => {
    const id = ++seq.current;
    if (!user?.id) return set(null);
    try {
      const next = await request('finance' + (admin ? '?admin=1' : ''));
      if (id === seq.current) {
        set({ ...next, uid: user.id });
        setError('');
      }
    } catch (e) {
      if (id === seq.current) {
        set(null);
        setError(e.message);
      }
    }
  }, [user?.id, admin]);
  useEffect(() => {
    load();
  }, [load, version]);
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', load);
    };
  }, [load]);
  return { data: data && user?.id === data.uid ? data : null, load, error };
}
export function OwnerStatement() {
  const { data, error, load } = useFinance();
  const { list } = useSite();
  if (error) return <button onClick={load}>Recarregar repasses</button>;
  if (!data?.owned.length) return null;
  return (
    <details className="owner-money">
      <summary>Extrato de repasses</summary>
      <p>
        Valores por reserva, descontadas as taxas e a comissão de gestão. Os exemplos são simulações.
      </p>
      {data.owned.map((a) => (
        <section key={a.id}>
          <b>
            {list.find((s) => s.id === a.stayId)?.name} {a.demo ? '· Exemplo' : ''}
          </b>
          <p>
            {br(a.start)} a {br(a.end)} ·{' '}
            {a.review
              ? 'Em revisão'
              : a.cancelled
                ? 'Cancelada'
                : a.paidOut
                  ? 'Repassado'
                  : a.ready
                    ? 'A repassar'
                    : 'Em apuração'}
          </p>
          <p>
            Recebido {cash(a.received)} · Taxas {cash(a.fees)} · Comissão {cash(a.commission)}
          </p>
          <strong>
            {a.cancelled
              ? 'Saldo em revisão'
              : a.paidOut
                ? 'Repassado ' + cash(a.paidOut)
                : 'Líquido apurado ' + cash(a.share)}
          </strong>
        </section>
      ))}
    </details>
  );
}
export function GuestBill({ account: a, stay, load }) {
  const [show, setShow] = useState(false);
  if (!a) return null;
  return (
    <div className="guest-pay">
      <button onClick={() => setShow(true)}>
        <ReceiptText size={17} />
        {a.cancelled
          ? 'Histórico financeiro'
          : !a.due || a.mode === 'offline'
            ? 'Pagamentos'
            : a.mode === 'demo'
              ? 'Simular pagamento'
              : 'Pagar reserva'}
        <ArrowUpRight size={15} />
      </button>
      <span>
        {a.status}
        {!!a.due && !a.cancelled ? ' · ' + cash(a.due) : ''}
      </span>
      {show && <Payment key={a.id} a={a} title={stay.name} close={() => setShow(false)} load={load} />}
    </div>
  );
}
export function Payment({ a, close, load, title, admin = false, owner, transfers }) {
  const [deposit, choose] = useState(false),
    [method, select] = useState('PIX');
  const [stage, setStage] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [pix, setPix] = useState(null),
    [notice, setNotice] = useState('');
  const [move, setMove] = useState(null);
  const demo = a.mode === 'demo',
    test = demo || a.mode === 'sandbox';
  const signal = a.depositDue > 0 && a.depositDue < a.due;
  const amount = deposit && signal ? a.depositDue : a.due;
  const pending = a.moves.some((m) => ['creating', 'pending', 'review', 'refunding'].includes(m.state));
  const payable = !!a.due && !pending && !a.cancelled && a.status !== 'Revisar';
  const start = (action, m = null) => {
    setMove(m);
    setStage(action);
    setError('');
    setNotice('');
    setPix(null);
  };
  async function run(b) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request('finance', b);
      if (b.action === 'pix') setPix({ ...result, id: b.id });
      else {
        start('');
        choose(false);
        setNotice(b.action === 'sync' ? 'Consulta concluída.' : 'Operação registrada.');
      }
    } catch (e) {
      setError(e.message);
    } finally {
      await load();
      setBusy(false);
    }
  }
  function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const b = { ...f, action: stage, booking: a.id, id: move?.id };
    if (stage === 'manual') {
      b.cents = cents(f.amount);
      b.fee = cents(f.fee);
    }
    if (['payout', 'recordPayout'].includes(stage)) {
      b.cents = a.share;
      b.owner = a.owner;
    }
    if (stage === 'refund') b.cents = move.cents;
    if (stage === 'charge') {
      b.cents = amount;
      b.part = deposit && signal ? 'deposit' : 'total';
      b.method = method;
    }
    run(b);
  }
  const actions = {
    manual: 'Registrar recebimento',
    charge: test ? 'Criar cobrança de teste' : 'Gerar cobrança',
    payout: demo ? 'Simular repasse' : 'Enviar Pix ao proprietário',
    recordPayout: 'Registrar repasse externo',
    refund:
      move?.mode === 'manual'
        ? 'Registrar devolução externa'
        : demo
          ? 'Simular estorno'
          : 'Solicitar estorno integral',
    void: 'Cancelar cobrança',
    sync: 'Consultar no Asaas',
  };
  return (
    <Modal
      title={admin ? 'Financeiro da reserva' : 'Pagamentos'}
      kind="pay-sheet"
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="pay">
        <div className="pay-title">
          <b>{title}</b>
          <small>
            #{a.id.slice(0, 8)} · {a.status}
          </small>
        </div>
        {test && (
          <p className="alert-test">
            {demo
              ? 'Simulação local. Nenhum pagamento ou repasse real.'
              : 'Ambiente de testes do Asaas. Use apenas dados de teste.'}
          </p>
        )}
        <div className="pay-bal">
          <span>
            Reserva<b>{cash(a.total)}</b>
          </span>
          <span>
            Liquidado<b>{cash(a.received)}</b>
          </span>
          <span>
            Em aberto<b>{cash(a.due)}</b>
          </span>
        </div>
        {!!a.confirmed && <p>Confirmado, aguardando liquidação · {cash(a.confirmed)}</p>}
        {!!a.refunded && <p>Estornado · {cash(a.refunded)}</p>}
        {!!a.cancelled && <p>Reserva cancelada. A devolução de valores é tratada pela administração.</p>}
        {admin && (
          <div className="sharebox">
            <b>{owner?.name || 'Sem proprietário vinculado na reserva'}</b>
            <p>
              Taxas {cash(a.fees)} · Comissão {a.commissionRate / 100}% ({cash(a.commission)})
            </p>
            <p>
              {a.paidOut
                ? 'Repassado ' + cash(a.paidOut)
                : a.ready
                  ? 'A repassar ' + cash(a.share)
                  : 'Repasse indisponível'}
            </p>
            {!!a.excess && <strong>Conferir devolução de {cash(a.excess)}</strong>}
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        {!stage && (
          <>
            {a.moves.map((m) => (
              <section className="payitem" key={m.id}>
                <div>
                  <b>
                    {label(m)} · {methods[m.method]}
                  </b>
                  <b>{cash(m.cents)}</b>
                </div>
                <small>
                  {environments[m.mode]} ·{' '}
                  {m.kind === 'payout' && m.state === 'pending' ? 'Em processamento' : states[m.state]} ·{' '}
                  {br(todayISO(new Date(m.created)))}
                </small>
                {!admin && m.state === 'paid' && <small>Referência do pagamento · {m.id}</small>}
                {admin && (
                  <small className="ref">
                    ID {m.id}
                    {m.remote ? ' · ' + m.remote : ''}
                    {m.reference ? ' · ' + m.reference : ''}
                    {m.reason ? ' · ' + m.reason : ''}
                  </small>
                )}
                {m.state === 'pending' && !a.cancelled && m.kind === 'charge' && m.mode !== 'demo' && (
                  <>
                    {m.method === 'PIX' && (
                      <button disabled={busy} onClick={() => run({ action: 'pix', id: m.id })}>
                        <QrCode size={16} />
                        Exibir QR Code e Pix Copia e Cola
                      </button>
                    )}
                    {m.link && (
                      <a href={m.link} rel="noopener noreferrer" target="_blank">
                        Abrir pagamento no Asaas <ArrowUpRight size={15} />
                      </a>
                    )}
                    {pix?.id === m.id && (
                      <div className="pixarea">
                        <img alt="QR Code Pix" src={'data:image/png;base64,' + pix.encodedImage} />
                        <input
                          aria-label="Pix Copia e Cola"
                          value={pix.payload}
                          readOnly
                          onFocus={(e) => e.target.select()}
                        />
                        <button
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(pix.payload);
                              setNotice('Pix copiado.');
                            } catch {
                              setError('Selecione o código e copie manualmente.');
                            }
                          }}
                        >
                          Copiar código
                        </button>
                      </div>
                    )}
                  </>
                )}
                <div className="payactions">
                  {m.mode === 'demo' && m.state === 'pending' && !a.cancelled && (
                    <button
                      className="paygo"
                      disabled={busy}
                      onClick={() => run({ action: 'simulate', id: m.id })}
                    >
                      <CheckCircle2 size={15} />
                      Simular aprovação
                    </button>
                  )}
                  {['live', 'sandbox'].includes(m.mode) && !['refunded', 'void'].includes(m.state) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        admin && !m.remote ? start('sync', m) : run({ action: 'sync', id: m.id })
                      }
                    >
                      <RotateCw size={14} />
                      Consultar
                    </button>
                  )}
                  {m.kind === 'charge' && m.state === 'pending' && (
                    <button onClick={() => start('void', m)}>Cancelar cobrança</button>
                  )}
                  {admin &&
                    m.kind === 'charge' &&
                    ['confirmed', 'paid'].includes(m.state) &&
                    !a.paidOut && <button onClick={() => start('refund', m)}>Estornar</button>}
                </div>
              </section>
            ))}
            {payable && !admin && a.mode !== 'offline' && (
              <button className="paygo" onClick={() => start('charge')}>
                {test ? 'Iniciar teste de pagamento' : 'Escolher pagamento'}
              </button>
            )}
            {payable && !admin && a.mode === 'offline' && (
              <p>Pagamento online indisponível. A equipe pode registrar um recebimento externo.</p>
            )}
            {admin && payable && a.mode !== 'sandbox' && (
              <button className="paygo" onClick={() => start('manual')}>
                Registrar recebimento externo
              </button>
            )}
            {admin && a.ready && (
              <div className="payactions">
                {(demo || (transfers && a.mode !== 'offline')) && (
                  <button className="paygo" onClick={() => start('payout')}>
                    {demo ? 'Simular repasse' : 'Repassar por Pix'}
                  </button>
                )}
                {a.mode !== 'sandbox' && (
                  <button onClick={() => start('recordPayout')}>Registrar repasse externo</button>
                )}
              </div>
            )}
          </>
        )}
        {stage && (
          <form onSubmit={submit}>
            <b>{actions[stage]}</b>
            {stage === 'charge' && (
              <>
                {signal && (
                  <div className="payoptions">
                    {[false, true].map((v) => (
                      <button
                        key={String(v)}
                        type="button"
                        aria-pressed={deposit === v}
                        onClick={() => choose(v)}
                      >
                        {v ? 'Sinal de ' + a.deposit / 100 + '%' : 'Total'} ·{' '}
                        {cash(v ? a.depositDue : a.due)}
                      </button>
                    ))}
                  </div>
                )}
                <div className="payoptions">
                  {['PIX', 'CREDIT_CARD'].map((k) => (
                    <button key={k} type="button" aria-pressed={method === k} onClick={() => select(k)}>
                      {k === 'PIX' ? <QrCode size={18} /> : <CreditCard size={18} />}
                      {methods[k]}
                    </button>
                  ))}
                </div>
                {!demo && (
                  <>
                    <label>
                      CPF ou CNPJ do pagador
                      <input
                        name="document"
                        inputMode="numeric"
                        pattern="[0-9]{11}|[0-9]{14}"
                        placeholder="Somente números"
                        required
                      />
                    </label>
                    <p>
                      Seu nome, e-mail e documento serão enviados ao Asaas. Dados do cartão são
                      informados somente na página do provedor.
                    </p>
                  </>
                )}
                <strong>Agora · {cash(amount)}</strong>
                {amount < a.due && <p>Saldo após aprovação · {cash(a.due - amount)}</p>}
              </>
            )}
            {stage === 'manual' && (
              <>
                <label>
                  Forma de pagamento
                  <select name="method">
                    {Object.entries(methods).map(([k, t]) => (
                      <option key={k} value={k}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Recebido (R$)
                  <input
                    required
                    type="number"
                    name="amount"
                    min=".01"
                    step=".01"
                    max={a.due / 100}
                    defaultValue={a.due / 100}
                  />
                </label>
                <label>
                  Taxa (R$)
                  <input required type="number" name="fee" min="0" step=".01" defaultValue={0} />
                </label>
              </>
            )}
            {['manual', 'recordPayout'].includes(stage) && (
              <>
                <p>Registre somente uma movimentação já realizada fora do sistema.</p>
                <label>
                  Data
                  <input required type="date" name="date" defaultValue={todayISO()} max={todayISO()} />
                </label>
                <label>
                  Referência do comprovante
                  <input name="reference" required minLength="3" maxLength="120" />
                </label>
              </>
            )}
            {['recordPayout', 'payout'].includes(stage) && (
              <strong>
                {owner?.name} · {cash(a.share)}
              </strong>
            )}
            {stage === 'payout' && !demo && (
              <>
                <label>
                  Tipo de chave
                  <select name="type">
                    {['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Chave Pix verificada do proprietário
                  <input required name="key" autoComplete="off" minLength="5" />
                </label>
                <label>
                  Para confirmar, digite {a.id.slice(0, 8)}
                  <input name="confirm" required autoComplete="off" />
                </label>
              </>
            )}
            {stage === 'void' && <p>Cancelar a cobrança de {cash(move.cents)} mantém a reserva.</p>}
            {stage === 'refund' && (
              <>
                <p>
                  {move.mode === 'manual'
                    ? 'Confirme a devolução já realizada de '
                    : 'Estornar integralmente '}
                  {cash(move.cents)}. A reserva mantém sua situação atual.
                </p>
                <label>
                  Motivo ou referência do comprovante
                  <input name="reason" minLength="4" maxLength="295" required />
                </label>
              </>
            )}
            {stage === 'sync' && (
              <label>
                ID da operação no Asaas
                <input name="remote" required={move.kind === 'payout'} />
              </label>
            )}
            <div className="payactions">
              <button type="button" onClick={() => start('')} disabled={busy}>
                Voltar
              </button>
              <button className="paygo" disabled={busy}>
                {busy ? 'Processando…' : actions[stage]}
              </button>
            </div>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
