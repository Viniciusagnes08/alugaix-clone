import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, request, useSite } from './Store';
import { CreditCard, QrCode, ArrowUpRight, CheckCircle2, ReceiptText, RotateCw } from 'lucide-react';
import { tr } from './i18n';
import { money } from './data';
import { states, label, methods, environments } from './billing';
import { br } from './reports';
import { todayISO } from './rules';
import './payments.css';
export const cash = (n) => money(n / 100);
export const cents = (v) => Math.round(Number(v) * 100);
// The guest reads the refund as something on its way; the team reads it as something to do.
const guestStatus = (s) => (s === 'A devolver' ? 'Devolução em andamento' : s === 'A liquidar' ? tr('Pago') : tr(s));
const providers = { picpay: 'PicPay', card: 'Stripe' };
const endings = { guest: 'Cancelada pelo viajante', host: 'Cancelada pelo anfitrião', team: 'Cancelada pela equipe' };
export function useFinance(admin = false, version, watch = false) {
  const { user } = useSite();
  const [data, set] = useState(null),
    [error, setError] = useState(''),
    seq = useRef(0);
  const load = useCallback(async () => {
    const id = ++seq.current;
    if (!user?.id || (admin && !user.modules?.includes('financeiro'))) return set(null);
    try {
      const next = await request('finance' + (admin ? '?admin=1' : watch ? '?watch=1' : ''));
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
  }, [user?.id, admin, watch, user?.modules?.includes('financeiro')]);
  useEffect(() => {
    load();
  }, [load, version]);
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    window.addEventListener('focus', load);
    window.addEventListener('vemora:finance',load);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', load);
      window.removeEventListener('vemora:finance',load);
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
              : a.cancelled && !a.share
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
            {a.review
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
export function GuestBill({ account: a, stay, load, checkout=false, navigate }) {
  const [show, setShow] = useState(false);
  const opened=useRef(false);
  useEffect(()=>{
    if(checkout&&!opened.current&&a?.due&&!a.cancelled&&['sandbox','live'].includes(a.mode)){
      opened.current=true;setShow(true);
    }
  },[checkout,a]);
  if (!a) return null;
  return (
    <div className="guest-pay">
      <button onClick={() => (navigate && !a.cancelled && ['internal', 'demo'].includes(a.mode) ? navigate('/pagar/' + a.id) : setShow(true))}>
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
        {guestStatus(a.status)}
        {!!a.due && !a.cancelled ? ' · ' + cash(a.due) : a.back?.due ? ' · ' + cash(a.back.due) : ''}
      </span>
      {!!a.deadline && (
        <span>
          Pague até {new Date(a.deadline).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </span>
      )}
      {show && <Payment key={a.id} checkout={checkout} a={a} title={stay.name} close={() => setShow(false)} load={load} />}
    </div>
  );
}
export function Payment({ a, close, load, title, admin = false, owner, transfers, checkout }) {
  const [deposit, choose] = useState(false),
    [method, select] = useState('PIX');
  const [stage, setStage] = useState(checkout&&!a.moves.length?'charge':''),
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
  const shown=useRef(null);
  const pixMove=!admin&&!a.cancelled&&a.moves.find(m=>m.method==='PIX'&&m.state==='pending'&&['live','sandbox','internal'].includes(m.mode)&&!m.pix?.reported);
  useEffect(()=>{
    if(!busy&&pixMove&&shown.current!==pixMove.id){
      shown.current=pixMove.id;
      run({action:'pix',id:pixMove.id});
    }
  },[pixMove?.id,busy]);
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
    if(stage==='confirmPix'||stage==='void')b.checked=f.checked==='on';
    if (stage === 'manual'||stage==='confirmPix') {
      b.cents = cents(f.amount);
      b.fee = cents(f.fee);
    }
    if (['payout', 'recordPayout'].includes(stage)) {
      b.cents = a.share;
      b.owner = a.owner;
    }
    if(stage==='confirmPix')b.reference=String(f.reference).trim();
    if (stage === 'refund') b.cents = a.cancelled ? cents(f.amount) : move.cents - (move.back || 0);
    if (stage === 'charge') {
      b.cents = amount;
      b.part = deposit && signal ? 'deposit' : 'total';
      b.method = method;
    }
    run(b);
  }
  const actions = {
    confirmPix:'Confirmar crédito no extrato',
    manual: 'Registrar recebimento',
    charge: test ? 'Criar cobrança de teste' : 'Gerar cobrança',
    payout: demo ? 'Simular repasse' : 'Enviar Pix ao proprietário',
    recordPayout: 'Registrar repasse externo',
    refund:
      ['manual','internal'].includes(move?.mode)
        ? 'Registrar devolução externa'
        : demo
          ? 'Simular estorno'
          : 'Solicitar estorno integral',
    void: 'Cancelar cobrança',
    sync: 'Consultar no provedor',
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
            #{a.id.slice(0, 8)} · {admin ? a.status : guestStatus(a.status)}
          </small>
        </div>
        {test && (
          <p className="alert-test">
            {demo
              ? 'Simulação local. Nenhum pagamento ou repasse real.'
              : 'Ambiente de testes. Use apenas dados de teste.'}
          </p>
        )}
        {!test&&!a.cancelled&&a.status!=='Revisar'&&a.received>0&&<p role="status" style={{color:'#105c4c',fontWeight:700}}>
          <CheckCircle2 size={18}/> {a.due||a.confirmed?'Recebimento parcial':'Pagamento recebido'} · {cash(a.received)}
        </p>}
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
        {!!a.refunded && <p>Devolvido · {cash(a.refunded)}</p>}
        {!!a.cancelled && (
          <p>
            {a.back?.due
              ? `Reserva cancelada. Falta devolver ${cash(a.back.due)}.`
              : 'Reserva cancelada. Não há valores pendentes de devolução.'}
          </p>
        )}
        {admin && a.refund?.side && <p>{endings[a.refund.side] + (a.refund.reason ? ': ' + a.refund.reason : '')}</p>}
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
            {!!a.excess && !a.cancelled && <strong>Conferir devolução de {cash(a.excess)}</strong>}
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
                {m.back > 0 && m.state === 'paid' && <small>Devolvido {cash(m.back)} em {br(m.returned)}</small>}
                {!admin && m.state === 'paid' && <small>Referência do pagamento · {m.id}</small>}
                {admin && (
                  <small className="ref">
                    ID {m.id}
                    {m.remote ? ' · ' + m.remote : ''}
                    {m.reference ? ' · ' + m.reference : ''}
                    {m.reason ? ' · ' + m.reason : ''}
                  </small>
                )}
                {m.pix&&<div>
                  {m.pix.receiver&&<small>Recebedor · {m.pix.receiver}</small>}
                  <small>Código do pagamento: {m.pix.txid}</small>
                  {admin&&m.pix.proof&&<small>Transação informada pelo viajante: {m.pix.proof}</small>}
                  {m.state==='pending'&&(m.pix.reported?
                    <p role="status">Pagamento informado. Aguardando conferência no extrato. Não pague novamente.</p>:
                    !admin&&!a.cancelled&&!m.pix.provider&&<p>Confira o recebedor e o valor no banco. Após pagar, avise a equipe abaixo.</p>)}
                  {admin&&m.pix.provider&&<small>{(m.state==='pending'?'Confirmação automática · ':'Cobrança · ')+providers[m.pix.provider]}</small>}
                  {admin&&m.pix.available&&m.state==='confirmed'&&<small>Dinheiro liberado em {new Date(m.pix.available).toLocaleDateString('pt-BR')}</small>}
                  {admin&&m.pix.provider&&m.state==='review'&&<p>O valor não foi confirmado. Confira no painel do provedor ({providers[m.pix.provider]}) e encerre a cobrança. Se o dinheiro entrou, registre como recebimento externo.</p>}
                  {m.state==='pending'&&admin&&m.pix.provider!=='card'&&<button className="paygo" onClick={()=>start('confirmPix',m)}>Conferir crédito</button>}
                </div>}
                {m.state === 'pending' && !a.cancelled && m.kind === 'charge' && m.mode !== 'demo' && !m.pix?.reported && (
                  <>
                    {m.method === 'PIX' && (
                      <button disabled={busy} onClick={() => run({ action: 'pix', id: m.id })}>
                        <QrCode size={16} />
                        Exibir QR Code e Pix Copia e Cola
                      </button>
                    )}
                    {m.link && (
                      <a href={m.link} rel="noopener noreferrer" target="_blank">
                        {m.method==='CREDIT_CARD'?'Pagar com cartão de crédito':'Abrir pagamento'} <ArrowUpRight size={15} />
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
                  {m.pix&&!admin&&!m.pix.reported&&!m.pix.provider&&m.state==='pending'&&!a.cancelled&&
                    <button disabled={busy} onClick={()=>run({action:'reportPix',id:m.id})}>Já fiz o Pix</button>}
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
                  {(['live', 'sandbox'].includes(m.mode) ? !['refunded', 'void'].includes(m.state) : admin && m.pix?.provider && m.state === 'pending') && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        admin && !m.remote && m.mode !== 'internal' ? start('sync', m) : run({ action: 'sync', id: m.id })
                      }
                    >
                      <RotateCw size={14} />
                      Consultar
                    </button>
                  )}
                  {m.kind === 'charge' && (m.state === 'pending' || (m.state === 'review' && m.pix?.provider)) && (!m.pix||admin) && (
                    <button onClick={() => start('void', m)}>Cancelar cobrança</button>
                  )}
                  {admin &&
                    m.kind === 'charge' &&
                    ['confirmed', 'paid'].includes(m.state) &&
                    !a.paidOut &&
                    (!a.cancelled || a.excess > 0) && <button onClick={() => start('refund', m)}>Registrar devolução</button>}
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
            {admin && a.ready && !a.automatic && (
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
                  {(a.mode==='internal'||demo?['PIX']:['PIX', 'CREDIT_CARD']).map((k) => (
                    <button key={k} type="button" aria-pressed={method === k} onClick={() => select(k)}>
                      {k === 'PIX' ? <QrCode size={18} /> : <CreditCard size={18} />}
                      {methods[k]}
                    </button>
                  ))}
                </div>
                {a.mode==='internal'&&<p>O Pix será confirmado pela equipe após a conferência do extrato bancário.</p>}
                {!demo && a.mode!=='internal' && (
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
                      Seu nome, e-mail e documento serão enviados ao provedor. Dados do cartão são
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
            {stage==='confirmPix'&&<>
              <p>Confira o crédito de {cash(move.cents)} e o código {move.pix.txid} diretamente no banco.{move.method==='BANK'?' Na transferência internacional, registre o valor que chegou.':''}</p>
              <label>Valor creditado antes das taxas (R$)<input type="number" name="amount" step=".01" required min=".01"/></label>
              <label>Taxa bancária (R$)<input type="number" name="fee" step=".01" required min="0" defaultValue="0"/></label>
              <label><input type="checkbox" name="checked" required/> Verifiquei o crédito no extrato</label>
            </>}
            {['manual', 'recordPayout','confirmPix'].includes(stage) && (
              <>
                <p>Registre somente uma movimentação já realizada fora do sistema.</p>
                <label>
                  Data
                  <input required type="date" name="date" defaultValue={todayISO()} max={todayISO()} />
                </label>
                <label>
                  {stage==='confirmPix'&&move.method==='PIX'?'Código da transação no banco (32 caracteres, começa com E)':'Referência do comprovante'}
                  <input name="reference" required minLength="3" maxLength="120" defaultValue={stage==='confirmPix'?move.pix.proof||'':''} />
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
            {stage==='void'&&move.pix&&<label><input type="checkbox" name="checked" required/> {move.pix.provider?'Conferi esta cobrança no painel do provedor.':'Conferi o extrato e não houve crédito. O código estático ainda pode ser pago pelo banco.'}</label>}
            {stage === 'void' && <p>Cancelar a cobrança de {cash(move.cents)} mantém a reserva.</p>}
            {stage === 'refund' && (
              <>
                {a.cancelled ? (
                  <>
                    <p>Devolva pelo aplicativo do banco, no próprio pagamento, e registre aqui. Falta devolver {cash(a.excess)}.</p>
                    <label>
                      Valor devolvido (R$)
                      <input
                        name="amount"
                        type="number"
                        required
                        step=".01"
                        min=".01"
                        max={Math.min(a.excess, move.cents - (move.back || 0)) / 100}
                        defaultValue={(a.refund?.plan.find((x) => x.id === move.id)?.cents || a.excess) / 100}
                      />
                    </label>
                  </>
                ) : (
                  <p>
                    {['manual','internal'].includes(move.mode)
                      ? 'Confirme a devolução já realizada de '
                      : 'Estornar integralmente '}
                    {cash(move.cents)}. A reserva mantém sua situação atual.
                  </p>
                )}
                <label>
                  Motivo ou referência do comprovante
                  <input name="reason" minLength="4" maxLength="295" required />
                </label>
              </>
            )}
            {stage === 'sync' && (
              <label>
                ID da operação no provedor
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
