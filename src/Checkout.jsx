import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Check,
  CircleCheck,
  Clock3,
  Copy,
  CreditCard,
  Globe,
  Info,
  Printer,
  QrCode,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import { loginFor } from './Account';
import { WhatsAppInvite } from './ContactPreferences';
import { Approx, CurrencyNote } from './Currency';
import { lang } from './i18n';
import Logo from './Logo';
import { request, useSite } from './Store';
import { cash, useFinance } from './Payments';
import { nightsBetween } from './booking';
import { br } from './reports';
import { placeName } from './places';
import PriceLines from './PriceLines';
import { todayISO } from './rules';
import { arrival, policyNames } from './HouseRules';
import './checkout.css';

const moment = (stamp) =>
  new Date(stamp).toLocaleString('pt-BR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function CopyRow({ label, text }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 2200);
    } catch {}
  }
  return (
    <div className="co-copy">
      <span>{label}</span>
      <input readOnly value={text} aria-label={label} onFocus={(e) => e.target.select()} />
      <button type="button" onClick={copy}>
        {done ? <Check size={16} /> : <Copy size={16} />} {done ? 'Copiado' : 'Copiar'}
      </button>
    </div>
  );
}

const cardPage = (url) => typeof url === 'string' && url.startsWith('https://checkout.stripe.com/');
const cpfMask = (text) =>
  text.replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(?=\d)/, '$1.').replace(/(\d{3}\.\d{3})(?=\d)/, '$1.').replace(/(\.\d{3})(\d{1,2})$/, '$1-$2');

function Choice({ title, options, value, onChange }) {
  return (
    <div className="co-choice" role="radiogroup" aria-label={title}>
      {options.map(([key, Icon, title, detail]) => (
        <button type="button" role="radio" key={key} aria-checked={value === key} onClick={() => onChange(key)}>
          {Icon && <Icon size={24} strokeWidth={1.6} aria-hidden="true" />}
          <span>
            <b>{title}</b>
            <small>{detail}</small>
          </span>
          <i aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

export default function Checkout({ path, navigate }) {
  const { user, mine, list } = useSite();
  const id = path.split('?')[0].split('/')[2];
  const { data, error: unread, load } = useFinance(false, mine, true);
  const trip = user && mine.find((r) => r.id === id);
  const stay = trip && list.find((s) => s.id === trip.stayId);
  const account = data?.accounts.find((a) => a.id === id);
  // An outside provider keeps its own payment window.
  const outside = account && ['live', 'sandbox'].includes(account.mode);
  useEffect(() => {
    if (outside) navigate('/viagens?nova=' + id, true);
  }, [outside]);
  if (!user)
    return (
      <main className="container co-gate">
        <h1>Entre para pagar sua reserva</h1>
        <button className="accent-button" onClick={() => navigate(loginFor(path))}>
          Entrar
        </button>
      </main>
    );
  if (!trip || !stay)
    return (
      <main className="container co-gate">
        <h1>Reserva não encontrada</h1>
        <p>Ela pode pertencer a outra conta.</p>
        <button className="accent-button" onClick={() => navigate('/viajante?aba=reservas')}>
          Ver minhas reservas
        </button>
      </main>
    );
  if (!account || outside)
    return (
      <main className="container co-gate">
        {unread ? (
          <p role="alert">
            {unread}{' '}
            <button className="text-link" onClick={load}>
              Tentar novamente
            </button>
          </p>
        ) : (
          <p>Carregando pagamento…</p>
        )}
      </main>
    );
  return <Desk {...{ a: account, trip, stay, ways: data.ways || [], instant: data.instant, load, navigate, fresh: path.includes('nova=1') }} />;
}

function Desk({ a, trip, stay, ways, instant, load, navigate, fresh }) {
  const demo = a.mode === 'demo';
  const partial = a.depositDue > 0 && a.depositDue < a.due;
  const [part, setPart] = useState('total'),
    [method, setMethod] = useState(() => {
      if (demo) return 'PIX';
      // Travelers from abroad usually pay by card; in Brazil, Pix comes first.
      const order = lang === 'pt' ? ['PIX', 'CREDIT_CARD', 'BANK'] : ['CREDIT_CARD', 'PIX', 'BANK'];
      return order.find((x) => ways.includes(x)) || 'PIX';
    }),
    [code, setCode] = useState(null),
    [proof, setProof] = useState(''),
    [passport, setPassport] = useState(false),
    [document, setDocument] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const shown = useRef(''),
    leaving = useRef(false);
  const open = !a.cancelled && a.moves.find((m) => ['pending', 'creating', 'review'].includes(m.state));
  const waiting = open?.pix?.reported;
  // Charges made at the bank confirm themselves; the others need the traveler to say it was paid.
  const live = open?.pix?.provider;
  const asks = instant && !demo && method === 'PIX';
  const lapsed = !open && a.moves[0]?.state === 'void' && a.moves[0].pix?.provider && a.moves[0].pix.expires < Date.now();
  const paid = a.moves.filter((m) => ['paid', 'confirmed'].includes(m.state));
  const wire = open?.method === 'BANK',
    card = open?.method === 'CREDIT_CARD';
  const [returned] = useState(() => new URLSearchParams(window.location.search).get('cartao') === 'pago');
  const cents = part === 'deposit' && partial ? a.depositDue : a.due;
  useEffect(() => {
    if (!open || waiting || open.state === 'review' || shown.current === open.id) return;
    shown.current = open.id;
    setCode(null);
    request('finance', { action: 'pix', id: open.id })
      .then((x) => {
        setCode({ ...x, id: open.id });
        // Only right after choosing the card; coming back from Stripe must not send the person there again.
        if (leaving.current && cardPage(x.url)) window.location.assign(x.url);
        leaving.current = false;
      })
      .catch((e) => {
        shown.current = '';
        setError(e.message);
      });
  }, [open?.id, open?.state, waiting]);
  // Each new stage starts at the top of the page.
  const stage = [open?.id, !!waiting, !open && !a.due].join();
  const last = useRef(stage);
  useEffect(() => {
    if (last.current !== stage) window.scrollTo({ top: 0 });
    last.current = stage;
  }, [stage]);
  // The confirmation shows up by itself while the page is open.
  useEffect(() => {
    if (!waiting && !live) return;
    const timer = setInterval(() => !window.document.hidden && load(), live ? 5000 : 8000);
    return () => clearInterval(timer);
  }, [waiting, live, load]);
  async function send(body) {
    if (busy) return;
    setBusy(true);
    setError('');
    leaving.current = body.method === 'CREDIT_CARD';
    try {
      await request('finance', body);
    } catch (e) {
      leaving.current = false;
      setError(e.message);
    } finally {
      await load();
      setBusy(false);
    }
  }
  const nights = nightsBetween(trip.start, trip.end);
  const done = !a.due && !open && !a.cancelled;
  const closed = a.cancelled || a.status === 'Revisar';
  const methods = [
    ...(demo || ways.includes('PIX') ? [['PIX', QrCode, 'Pix', instant && !demo ? 'Para contas no Brasil. Confirma sozinho, em segundos.' : 'Para contas no Brasil. Cai na hora.']] : []),
    ...(!demo && ways.includes('CREDIT_CARD') ? [['CREDIT_CARD', CreditCard, 'Cartão de crédito', 'Nacional ou internacional. Aprovação na hora.']] : []),
    ...(!demo && ways.includes('BANK')
      ? [['BANK', Globe, 'Transferência internacional', 'Por SWIFT, de qualquer país. Leva de 1 a 5 dias úteis.']]
      : []),
  ];
  const stages = [
    ['Reserva feita', true],
    ['Pagamento informado', !!waiting || done],
    ['Conferido no banco', done],
  ];
  const title = done
    ? 'Tudo pago. Boa viagem!'
    : closed
      ? a.cancelled
        ? 'Esta reserva foi cancelada'
        : 'Pagamento em revisão'
      : a.mode === 'offline'
        ? 'Reserva feita'
        : waiting
          ? 'Estamos conferindo seu pagamento'
          : open
            ? wire
              ? 'Faça a transferência'
              : card
                ? returned
                  ? 'Confirmando seu pagamento'
                  : 'Pague com cartão'
                : 'Pague com Pix'
            : paid.length
              ? 'Pague o restante'
              : 'Pague sua reserva';
  return (
    <main className="container co">
      <button className="back-link" onClick={() => navigate('/viajante?aba=reservas')}>
        <ArrowLeft size={16} aria-hidden="true" /> Minhas reservas
      </button>
      <div className="co-grid">
        <section className="co-main">
          {fresh && !paid.length && !open && !closed && (
            <p className="co-note ok" role="status">
              <CircleCheck size={18} aria-hidden="true" /> Suas datas estão guardadas.
            </p>
          )}
          <h1>{title}</h1>
          {demo && !done && !closed && (
            <p className="co-note">
              <Info size={18} aria-hidden="true" /> Simulação: este é um imóvel de exemplo. Nenhum dinheiro é cobrado.
            </p>
          )}
          {!!a.deadline && !waiting && !done && (
            <p className="co-deadline">
              <Clock3 size={17} aria-hidden="true" /> Pague até <b>{moment(a.deadline)}</b> para manter a reserva.
            </p>
          )}
          {a.mode === 'offline' && !done && !closed && (
            <p className="co-lead">
              O pagamento pelo site ainda não está ativo. Você não precisa pagar nada agora: a equipe avisa quando e como pagar.
            </p>
          )}
          {closed && (
            <p className="co-lead">
              {a.back?.due
                ? `Vamos devolver ${cash(a.back.due)}. Avisamos você quando a devolução for concluída.`
                : a.back?.done
                  ? `Devolvemos ${cash(a.back.done)}.`
                  : a.received > 0
                    ? 'A equipe vai conferir os valores e falar com você.'
                    : 'Não faça nenhum pagamento para esta reserva.'}
            </p>
          )}
          {done && (
            <p className="co-lead">
              {arrival(trip.house)}, no dia {br(trip.start)}.
            </p>
          )}

          {lapsed && !done && !closed && (
            <p className="co-note">
              <Clock3 size={18} aria-hidden="true" /> O prazo do pagamento anterior acabou. Comece de novo para pagar.
            </p>
          )}
          {!open && !done && !closed && a.mode !== 'offline' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send({
                  action: 'charge',
                  booking: a.id,
                  method,
                  part: part === 'deposit' && partial ? 'deposit' : 'total',
                  cents,
                  ...(asks ? { document, documentType: passport ? 'PASSPORT' : 'CPF' } : {}),
                });
              }}
            >
              {partial && (
                <>
                  <h2>Quanto pagar agora</h2>
                  <Choice
                    title="Quanto pagar agora"
                    value={part}
                    onChange={setPart}
                    options={[
                      ['total', null, cash(a.due), 'Valor total'],
                      ['deposit', null, cash(a.depositDue), `Sinal de ${a.deposit / 100}%. O restante fica para depois.`],
                    ]}
                  />
                </>
              )}
              <h2>Como você quer pagar</h2>
              <Choice title="Como você quer pagar" value={method} onChange={setMethod} options={methods} />
              {asks && (
                <div className="co-doc">
                  <label>
                    <span>{passport ? 'Número do passaporte' : 'Seu CPF'}</span>
                    <input
                      required
                      value={document}
                      inputMode={passport ? 'text' : 'numeric'}
                      placeholder={passport ? 'AB1234567' : '000.000.000-00'}
                      maxLength={passport ? 9 : 14}
                      minLength={passport ? 9 : 14}
                      onChange={(e) => setDocument(passport ? e.target.value.toUpperCase() : cpfMask(e.target.value))}
                    />
                  </label>
                  <p>
                    O banco pede o documento para gerar o Pix. Nós não guardamos.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setPassport(!passport);
                        setDocument('');
                      }}
                    >
                      {passport ? 'Usar CPF' : 'Não tenho CPF'}
                    </button>
                  </p>
                </div>
              )}
              <button className="co-go" disabled={busy || !methods.length}>
                {busy ? 'Preparando…' : `Continuar para pagar ${cash(cents)}`}
              </button>
            </form>
          )}

          {open && waiting && (
            <>
              <p className="co-lead">
                {wire
                  ? 'A transferência leva de 1 a 5 dias úteis para chegar. Assim que o banco creditar, confirmamos aqui.'
                  : 'A equipe confere o crédito no banco e confirma aqui. Não pague de novo.'}
              </p>
              <ol className="co-stages">
                {stages.map(([text, ok], i) => (
                  <li key={text} className={ok ? 'done' : stages.findIndex(([, x]) => !x) === i ? 'now' : ''}>
                    <i>{ok ? <Check size={15} /> : <Clock3 size={15} />}</i> {text}
                  </li>
                ))}
              </ol>
              <p className="co-small">
                Código do pagamento: <b>{open.pix.txid}</b>
              </p>
            </>
          )}

          {open && !waiting && !closed && (
            <>
              {!code && !error && <div className="co-loading">{card ? 'Preparando a página do cartão…' : 'Gerando seu código…'}</div>}
              {card && code && (
                <div className="co-card">
                  <strong>{cash(open.cents)}</strong>
                  {returned ? (
                    <p>A Stripe está confirmando com o seu banco. Isso leva alguns segundos e esta página atualiza sozinha.</p>
                  ) : (
                    <>
                      <p>O número do cartão é digitado na página segura da Stripe. Ele não passa por aqui.</p>
                      <button className="co-go" disabled={!cardPage(code.url)} onClick={() => window.location.assign(code.url)}>
                        Abrir página do cartão
                      </button>
                      <CurrencyNote />
                    </>
                  )}
                </div>
              )}
              {code && !wire && !card && (
                <div className="co-pix">
                  <img src={'data:image/png;base64,' + code.encodedImage} alt="QR Code do Pix" width="240" height="240" />
                  <div>
                    <strong>{cash(open.cents)}</strong>
                    {open.pix && (
                      <p>
                        Para <b>{open.pix.receiver}</b>. Confira este nome no aplicativo do banco antes de confirmar.
                      </p>
                    )}
                    <ol>
                      <li>Abra o aplicativo do seu banco e escolha Pix.</li>
                      <li>Aponte a câmera para o código ou cole o Pix Copia e Cola.</li>
                      <li>{live ? 'Pague. Esta página confirma sozinha.' : 'Pague e volte aqui para avisar.'}</li>
                    </ol>
                  </div>
                  <CopyRow label="Pix Copia e Cola" text={code.payload} />
                </div>
              )}
              {code?.wire && (
                <div className="co-wire">
                  <p>
                    Peça ao seu banco uma transferência internacional (SWIFT) com estes dados. Escolha pagar todas as taxas do
                    envio, para o valor chegar completo.
                  </p>
                  <CopyRow label="Valor em reais" text={cash(open.cents)} />
                  <CopyRow label="Titular" text={code.wire.holder} />
                  <CopyRow label="Banco" text={code.wire.bank + ', ' + code.wire.country} />
                  <CopyRow label="SWIFT/BIC" text={code.wire.swift} />
                  <CopyRow label="IBAN ou conta" text={code.wire.account} />
                  <CopyRow label="Mensagem da transferência" text={code.txid} />
                  {code.wire.note && <p>{code.wire.note}</p>}
                  <CurrencyNote />
                </div>
              )}
              {live && code && !card && (
                <p className="co-live" role="status">
                  <i aria-hidden="true" />
                  <span>
                    <b>Aguardando o pagamento</b>
                    O código vale até {new Date(open.pix.expires).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
                  </span>
                </p>
              )}
              {live ? null : demo ? (
                <button className="co-go" disabled={busy} onClick={() => send({ action: 'simulate', id: open.id })}>
                  Simular aprovação
                </button>
              ) : (
                open.pix && (
                  <div className="co-told">
                    <label>
                      <span>
                        Código da transação <small>opcional, acelera a conferência</small>
                      </span>
                      <input
                        value={proof}
                        maxLength={60}
                        placeholder={wire ? 'Número da ordem do seu banco' : 'Está no comprovante, começa com E'}
                        onChange={(e) => setProof(e.target.value)}
                      />
                    </label>
                    <button className="co-go" disabled={busy} onClick={() => send({ action: 'reportPix', id: open.id, proof })}>
                      {busy ? 'Enviando…' : 'Já paguei'}
                    </button>
                  </div>
                )
              )}
              {(demo || open.pix) && (
                <button
                  className="co-switch"
                  disabled={busy}
                  onClick={() => {
                    if (demo || window.confirm('Só troque se você ainda não pagou. Continuar?')) send({ action: 'void', id: open.id });
                  }}
                >
                  Trocar valor ou forma de pagamento
                </button>
              )}
            </>
          )}

          {error && (
            <p className="co-error" role="alert">
              {error}
            </p>
          )}
          {paid.length > 0 && (
            <ul className="co-paid">
              {paid.map((m) => (
                <li key={m.id}>
                  <CircleCheck size={20} aria-hidden="true" />
                  <span>
                    {m.state === 'confirmed' ? (
                      <>
                        <b>{cash(m.cents)}</b> aprovado em {br(todayISO(new Date(m.created)))}
                      </>
                    ) : (
                      <>
                        <b>{cash(m.cents)}</b> recebido em {br(m.settled || todayISO(new Date(m.created)))}
                      </>
                    )}
                    {m.back > 0 && <small>{cash(m.back)} devolvidos</small>}
                  </span>
                  <button onClick={() => navigate('/recibo/' + m.id)}>
                    <ReceiptText size={16} aria-hidden="true" /> Ver recibo
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside className="co-side">
          <div className="co-stay">
            <img src={stay.image} alt="" />
            <div>
              <b>{stay.name}</b>
              <span>{placeName(stay)}</span>
            </div>
          </div>
          <dl>
            <div>
              <dt>Entrada</dt>
              <dd>{br(trip.start)}</dd>
            </div>
            <div>
              <dt>Saída</dt>
              <dd>{br(trip.end)}</dd>
            </div>
            <div>
              <dt>Estadia</dt>
              <dd>{nights === 1 ? '1 noite' : `${nights} noites`}</dd>
            </div>
            {trip.policy && !closed && (
              <div>
                <dt>Cancelamento</dt>
                <dd>{policyNames[trip.policy]}</dd>
              </div>
            )}
            {trip.price?.nights && (
              <div className="co-lines">
                <PriceLines price={trip.price} />
              </div>
            )}
            <div className="line">
              <dt>Total</dt>
              <dd>
                {cash(a.total)} <Approx value={a.total / 100} />
              </dd>
            </div>
            {a.back?.done > 0 && a.received <= 0 && (
              <div>
                <dt>Devolvido</dt>
                <dd>{cash(a.back.done)}</dd>
              </div>
            )}
            {a.received > 0 && (
              <>
                <div>
                  <dt>{a.cancelled ? 'Pagamentos feitos' : 'Já pago'}</dt>
                  <dd>{cash(a.received + (a.back?.done || 0))}</dd>
                </div>
                {a.back?.done > 0 && (
                  <div>
                    <dt>Devolvido</dt>
                    <dd>{cash(a.back.done)}</dd>
                  </div>
                )}
                {a.due > 0 && (
                  <div>
                    <dt>Falta pagar</dt>
                    <dd>{cash(a.due)}</dd>
                  </div>
                )}
              </>
            )}
          </dl>
          {!demo && a.mode !== 'offline' && (
            <p className="co-safe">
              <ShieldCheck size={18} aria-hidden="true" /> O pagamento vai direto para a conta do Vemora Host. Nunca pague por
              fora, mesmo que alguém peça por mensagem.
            </p>
          )}
          {!demo && !closed && <WhatsAppInvite />}
        </aside>
      </div>
    </main>
  );
}

export function Receipt({ path, navigate }) {
  const { user, mine, list } = useSite();
  const { data } = useFinance(false, mine);
  const id = path.split('?')[0].split('/')[2];
  const a = data?.accounts.find((x) => x.moves.some((m) => m.id === id));
  const m = a?.moves.find((x) => x.id === id && ['paid', 'confirmed', 'refunded'].includes(x.state));
  const trip = a && mine.find((r) => r.id === a.id);
  const stay = trip && list.find((s) => s.id === trip.stayId);
  if (!user || !m || !stay)
    return (
      <main className="container co-gate">
        {user && !data ? (
          <p>Carregando recibo…</p>
        ) : (
          <>
            <h1>Recibo não encontrado</h1>
            <button className="accent-button" onClick={() => navigate(user ? '/viajante?aba=pagamentos' : loginFor(path))}>
              {user ? 'Ver meus pagamentos' : 'Entrar'}
            </button>
          </>
        )}
      </main>
    );
  const rows = [
    ['Recebemos de', user.name],
    ['Referente a', stay.name + ', ' + placeName(stay)],
    ['Período', br(trip.start) + ' a ' + br(trip.end)],
    ['Forma de pagamento', { PIX: 'Pix', BANK: 'Transferência', CREDIT_CARD: 'Cartão', CASH: 'Dinheiro' }[m.method]],
    ['Data do pagamento', br(m.settled || todayISO(new Date(m.created)))],
    ...(m.pix?.receiver ? [['Recebedor', m.pix.receiver]] : []),
    ['Código da reserva', a.id.slice(0, 8)],
    ['Código do pagamento', m.pix?.txid || m.id.slice(0, 13)],
  ];
  return (
    <main className="container co-receipt">
      <div className="co-receipt-tools">
        <button className="back-link" onClick={() => navigate('/pagar/' + a.id)}>
          <ArrowLeft size={16} aria-hidden="true" /> Voltar ao pagamento
        </button>
        <button className="ghost-button" onClick={() => window.print()}>
          <Printer size={17} aria-hidden="true" /> Imprimir ou salvar em PDF
        </button>
      </div>
      <article>
        <header>
          <Logo height={26} />
          <span>Recibo de pagamento</span>
        </header>
        {m.mode === 'demo' && (
          <p className="co-note">
            <Info size={18} aria-hidden="true" /> Simulação sem valor. Nenhum dinheiro foi recebido.
          </p>
        )}
        <strong>
          <Banknote size={26} strokeWidth={1.6} aria-hidden="true" /> {cash(m.cents)}
        </strong>
        {m.state === 'refunded' && <p className="co-error">Este valor foi devolvido.</p>}
        {m.state === 'paid' && m.back > 0 && (
          <p className="co-error">
            Deste valor, {cash(m.back)} foram devolvidos em {br(m.returned)}.
          </p>
        )}
        <dl>
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <footer>Este recibo comprova o pagamento ao Vemora Host e não substitui a nota fiscal.</footer>
      </article>
    </main>
  );
}
