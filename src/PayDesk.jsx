// Administration of the platform's own payments: setup, statement import and host payouts.
import React, { useState } from 'react';
import { Check, CircleAlert, CircleCheck, Copy, CreditCard, FileUp, Globe, QrCode, Timer, Zap } from 'lucide-react';
import { request, Modal } from './Store';
import { cash } from './Payments';
import { entries, label, methods } from './billing';
import { br } from './reports';
import { todayISO } from './rules';
import { matchStatement, readStatement } from './statement';

function CodeField({ show }) {
  return show ? (
    <label>
      Código do aplicativo autenticador
      <input name="mfaCode" inputMode="numeric" autoComplete="one-time-code" maxLength={40} required autoFocus />
    </label>
  ) : null;
}

export function PaySetup({ data, reload, say }) {
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState({}),
    [second, setSecond] = useState('');
  async function send(action, body) {
    if (busy) return;
    setBusy(true);
    setProblem({});
    try {
      await request('finance', { action, ...body });
      setSecond('');
      await reload();
      say(body.disable ? 'Forma de pagamento desligada' : 'Configuração salva');
    } catch (e) {
      if (e.data?.mfaRequired) setSecond(action);
      setProblem({ [action]: e.message });
    } finally {
      setBusy(false);
    }
  }
  const submit = (action, map = (x) => x) => (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const off = e.nativeEvent.submitter?.value === 'off';
    if (off && !window.confirm('Desligar esta forma de pagamento? Os viajantes deixam de vê-la.')) return;
    send(action, { ...map(Object.fromEntries(f)), checked: f.has('checked'), ...(off ? { disable: true } : {}) });
  };
  const { receiver, wire, hold, bank, card } = data;
  const active = receiver || wire || bank?.on || card?.on;
  const steps = [
    [bank?.on && !bank.problem, 'Pix com confirmação automática (PicPay)'],
    [!!receiver, bank?.on ? 'Chave Pix de reserva' : 'Chave Pix que recebe'],
    [hold > 0, 'Prazo para o viajante pagar'],
    [!!wire, 'Transferência para quem mora fora (opcional)'],
    [card?.on && !card.problem, 'Cartão de crédito internacional (opcional)'],
  ];
  return (
    <>
      <section className={'box pay-status ' + (active ? 'on' : '')}>
        <div>
          <h2>{active ? 'Recebendo pagamentos' : 'Pagamento desligado'}</h2>
          <p>
            {bank?.on
              ? 'O Pix cai na sua conta PicPay e é confirmado sozinho. As transferências você confere em Extrato.'
              : active
                ? 'O dinheiro cai direto na conta informada abaixo. Confira os créditos em Extrato.'
                : 'Ligue o PicPay ou informe sua chave Pix para começar a receber.'}
          </p>
        </div>
        <ul>
          {steps.map(([ok, text]) => (
            <li key={text} className={ok ? 'done' : ''}>
              {ok ? <CircleCheck size={17} /> : <CircleAlert size={17} />} {text}
            </li>
          ))}
        </ul>
      </section>
      {bank && (
        <section className="box">
          <h2>
            <Zap size={18} /> Pix com confirmação automática · PicPay
            {bank.on && <span className={'badge ' + (bank.problem ? 'off' : '')}>{bank.problem ? 'Com problema' : 'Ligado'}</span>}
          </h2>
          <p>
            Cada reserva ganha um código Pix da sua conta PicPay Empresas. Quando o dinheiro cai, a reserva é marcada como paga em
            segundos.
          </p>
          {bank.on && (
            <p className={bank.problem ? 'pay-warn' : 'method'}>
              {bank.problem === 'credentials'
                ? 'O PicPay recusou as credenciais. Gere um novo token e salve abaixo.'
                : bank.problem
                  ? 'O PicPay não está respondendo. Novas cobranças usam sua chave Pix de reserva, se houver.'
                  : bank.at
                    ? 'Última resposta do PicPay: ' + new Date(bank.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
                    : 'Aguardando a primeira cobrança.'}
            </p>
          )}
          {!bank.available ? (
            <p role="alert">O servidor precisa da variável NOSTAY_MFA_KEY para guardar as credenciais com segurança.</p>
          ) : (
            <>
              <ol className="pay-steps">
                <li>
                  Entre no{' '}
                  <a href="https://painel-empresas.picpay.com/login" target="_blank" rel="noreferrer">
                    Painel PicPay Empresas
                  </a>
                  .
                </li>
                <li>
                  Abra <b>Integrações</b> e, em <b>Checkout</b>, clique em <b>Gerar Token</b>.
                </li>
                <li>Copie os dois códigos para cá. O PicPay mostra o client_secret uma única vez.</li>
              </ol>
              <form
                key={'b' + bank.client + bank.on}
                className="pay-form"
                onSubmit={submit('configureBank', (f) => ({
                  clientId: f.clientId,
                  clientSecret: f.clientSecret,
                  mfaCode: f.mfaCode,
                  fee: Math.round(Number(f.fee) * 100),
                }))}
              >
                <label>
                  client_id
                  <input name="clientId" required maxLength={200} autoComplete="off" spellCheck="false" defaultValue={bank.client} />
                </label>
                <label>
                  client_secret
                  <input
                    name="clientSecret"
                    type="password"
                    required
                    maxLength={400}
                    autoComplete="new-password"
                    placeholder={bank.on ? 'Guardado. Preencha só para trocar.' : ''}
                  />
                </label>
                <label>
                  Tarifa do PicPay por Pix (%)
                  <input name="fee" type="number" min="0" max="10" step="0.01" required defaultValue={bank.fee / 100} />
                </label>
                <CodeField show={second === 'configureBank'} />
                {problem.configureBank && <p role="alert">{problem.configureBank}</p>}
                <div className="controls">
                  <button className="primary" disabled={busy}>
                    {busy ? 'Testando…' : bank.on ? 'Testar e salvar' : 'Testar e ligar'}
                  </button>
                  {bank.on && (
                    <button value="off" formNoValidate disabled={busy}>
                      Desligar
                    </button>
                  )}
                </div>
              </form>
              <p className="method">
                Confira a tarifa no seu painel do PicPay. Ela é descontada antes de calcular a comissão e o repasse do anfitrião.
              </p>
            </>
          )}
        </section>
      )}
      <section className="box">
        <h2>
          <QrCode size={18} /> {bank?.on ? 'Chave Pix de reserva' : 'Chave Pix'}
        </h2>
        <p>
          {bank?.on
            ? 'Entra em uso só se o PicPay sair do ar. Nesse caso, você confere o crédito pelo extrato.'
            : 'O código mostra esta chave e este nome a quem paga. Você confere os créditos pelo extrato. Prefira uma chave aleatória da conta da empresa.'}
        </p>
        <form key={'p' + (receiver?.pixKey || '')} className="pay-form" onSubmit={submit('configurePix')}>
          <label className="wide">
            Chave Pix
            <input name="pixKey" required maxLength={77} placeholder="Aleatória, CNPJ ou e-mail" autoComplete="off" defaultValue={receiver?.pixKey} />
          </label>
          <label>
            Nome do recebedor
            <input name="name" required maxLength={25} placeholder="Como está no banco" defaultValue={receiver?.name} />
          </label>
          <label>
            Cidade
            <input name="city" required maxLength={15} defaultValue={receiver?.city} />
          </label>
          <CodeField show={second === 'configurePix'} />
          <label className="check wide">
            <input name="checked" type="checkbox" required /> Conferi a chave e ela pertence à conta que vai receber
          </label>
          {problem.configurePix && <p role="alert">{problem.configurePix}</p>}
          <div className="controls">
            <button className="primary" disabled={busy}>
              {receiver ? 'Salvar Pix' : 'Ativar Pix'}
            </button>
            {receiver && (
              <button value="off" formNoValidate disabled={busy}>
                Desligar
              </button>
            )}
          </div>
        </form>
      </section>
      <section className="box">
        <h2>
          <Timer size={18} /> Prazo para pagar
        </h2>
        <p>Sem pagamento até o prazo, a reserva é cancelada e as noites voltam a ficar livres. Vale para reservas novas.</p>
        <form key={'h' + hold} className="pay-form" onSubmit={submit('configureHold', (f) => ({ hold: Number(f.hold) }))}>
          <label>
            Cancelar sem pagamento após
            <select name="hold" defaultValue={hold}>
              {[...new Set([0, 2, 6, 12, 24, 48, 72, hold])]
                .sort((a, b) => a - b)
                .map((h) => (
                  <option key={h} value={h}>
                    {h ? h + ' horas' : 'Nunca cancelar'}
                  </option>
                ))}
            </select>
          </label>
          {problem.configureHold && <p role="alert">{problem.configureHold}</p>}
          <div className="controls">
            <button disabled={busy}>Salvar prazo</button>
          </div>
        </form>
      </section>
      <section className="box">
        <h2>
          <Globe size={18} /> Transferência internacional
        </h2>
        <p>
          Para quem não tem conta no Brasil. Peça ao seu banco os dados para receber em SWIFT. O viajante vê estes dados depois de
          reservar, com um código para você reconhecer o crédito.
        </p>
        <form key={'w' + (wire?.account || '')} className="pay-form" onSubmit={submit('configureWire')}>
          {[
            ['holder', 'Titular da conta', 80],
            ['bank', 'Banco', 80],
            ['swift', 'Código SWIFT/BIC', 11],
            ['account', 'IBAN ou número da conta', 60],
            ['country', 'País do banco', 40],
          ].map(([key, text, max]) => (
            <label key={key}>
              {text}
              <input name={key} required maxLength={max} autoComplete="off" defaultValue={wire?.[key]} />
            </label>
          ))}
          <label className="wide">
            Observação para o viajante (opcional)
            <input name="note" maxLength={300} defaultValue={wire?.note} />
          </label>
          <CodeField show={second === 'configureWire'} />
          <label className="check wide">
            <input name="checked" type="checkbox" required /> Conferi os dados com o banco
          </label>
          {problem.configureWire && <p role="alert">{problem.configureWire}</p>}
          <div className="controls">
            <button disabled={busy}>{wire ? 'Salvar transferência' : 'Ativar transferência'}</button>
            {wire && (
              <button value="off" formNoValidate disabled={busy}>
                Desligar
              </button>
            )}
          </div>
        </form>
      </section>
      {card && (
        <section className="box">
          <h2>
            <CreditCard size={18} /> Cartão de crédito · Stripe
            <span className={'badge ' + (card.on && !card.problem ? '' : 'off')}>{card.on ? (card.problem ? 'Com problema' : 'Ligado') : 'Desligado'}</span>
          </h2>
          <p>
            Opcional, para viajantes de qualquer país pagarem na hora. Depende de uma conta na Stripe, que cobra uma tarifa por venda e
            libera o dinheiro depois de alguns dias. O cartão é digitado na página da Stripe e nunca passa por aqui. Se preferir não usar
            uma empresa externa, deixe desligado.
          </p>
          {card.on && (
            <p className={card.problem ? 'pay-warn' : 'method'}>
              {card.problem === 'credentials'
                ? 'A Stripe recusou a chave. Crie outra e salve abaixo.'
                : card.problem
                  ? 'A Stripe não está respondendo. Os viajantes ainda podem usar as outras formas.'
                  : 'Chave final ' + card.hint + (card.at ? '. Última resposta: ' + new Date(card.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '')}
            </p>
          )}
          {!card.available ? (
            <p role="alert">O servidor precisa das variáveis NOSTAY_MFA_KEY e NOSTAY_PUBLIC_URL para ligar o cartão.</p>
          ) : (
            <details className="pay-more" open={card.on || undefined}>
              <summary>{card.on ? 'Trocar a chave ou desligar' : 'Como ligar'}</summary>
              <ol className="pay-steps">
                <li>
                  Crie a conta da empresa em{' '}
                  <a href="https://dashboard.stripe.com/register" target="_blank" rel="noreferrer">
                    dashboard.stripe.com
                  </a>{' '}
                  e conclua a verificação.
                </li>
                <li>
                  Em <b>Desenvolvedores → Chaves de API</b>, crie uma <b>chave restrita</b> com escrita em Checkout Sessions e leitura em
                  PaymentIntents, Charges e Balance transactions.
                </li>
                <li>Cole a chave aqui. Ela fica cifrada e não volta para a tela.</li>
              </ol>
              <form key={'k' + card.hint + card.on} className="pay-form" onSubmit={submit('configureCard')}>
                <label className="wide">
                  Chave de produção
                  <input name="key" type="password" required maxLength={260} autoComplete="new-password" placeholder="rk_live_…" />
                </label>
                <CodeField show={second === 'configureCard'} />
                {problem.configureCard && <p role="alert">{problem.configureCard}</p>}
                <div className="controls">
                  <button className="primary" disabled={busy}>
                    {busy ? 'Testando…' : card.on ? 'Testar e trocar' : 'Testar e ligar'}
                  </button>
                  {card.on && (
                    <button value="off" formNoValidate disabled={busy}>
                      Desligar
                    </button>
                  )}
                </div>
              </form>
              <p className="method">Devoluções e contestações são feitas no painel da Stripe. Depois, registre a devolução em Cobranças.</p>
            </details>
          )}
        </section>
      )}
    </>
  );
}

const levels = {
  certa: ['Código confere', 'ok'],
  nome: ['Mesmo valor e nome', 'look'],
  valor: ['Mesmo valor', 'look'],
  encerrada: ['Cobrança encerrada', 'bad'],
};
const decode = (bytes) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};
function targetsFrom(accounts, users, stays) {
  const list = [],
    known = new Set();
  for (const a of accounts) {
    if (['demo', 'sandbox'].includes(a.mode)) continue;
    const guest = users[a.user]?.name || '',
      where = stays[a.stayId]?.name || '';
    for (const m of a.moves) {
      for (const ref of [m.reference, m.bankRef, m.returnRef]) if (ref) known.add(ref);
      const from = todayISO(new Date(m.created));
      if (m.mode === 'internal' && m.kind === 'charge' && m.method !== 'CREDIT_CARD' && ['pending', 'void'].includes(m.state)) {
        const closed = m.state === 'void' || a.cancelled;
        list.push({
          type: closed ? 'closed' : 'charge', id: m.id, booking: a.id, cents: m.cents, flex: m.method === 'BANK', from, who: guest,
          keys: [m.pix?.txid, m.pix?.proof].filter(Boolean),
          text: (closed ? 'Devolver ou registrar: ' : label(m) + ' · ') + guest + ' · ' + where,
        });
      }
      for (const e of entries([m]))
        if (!e.reference)
          list.push({
            type: 'entry', id: m.id, side: e.side, booking: a.id, cents: e.signed, from: e.date, who: m.kind === 'payout' ? users[a.owner]?.name : guest,
            keys: [m.reference, m.remote, m.pix?.txid].filter(Boolean),
            text: (e.side === 'returned' ? 'Devolução registrada' : label(m) + ' já registrado') + ' · ' + where,
          });
    }
    if (a.ready && !a.automatic)
      list.push({
        type: 'payout', id: a.id, booking: a.id, owner: a.owner, cents: -a.share, from: a.start, who: users[a.owner]?.name,
        keys: ['VR' + a.id.replaceAll('-', '').slice(0, 23).toUpperCase()],
        text: 'Repasse · ' + (users[a.owner]?.name || '') + ' · ' + where,
      });
  }
  return { list, known };
}

export function StatementImport({ accounts, users, stays, reload, show }) {
  const [rows, setRows] = useState(null),
    [picked, setPicked] = useState(new Set()),
    [problem, setProblem] = useState(''),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false);
  async function open(file) {
    if (!file) return;
    setProblem('');
    setResult(null);
    setRows(null);
    try {
      if (file.size > 5000000) throw Error('Use um arquivo de até 5 MB.');
      const { list, known } = targetsFrom(accounts, users, stays);
      const found = matchStatement(readStatement(decode(await file.arrayBuffer())), list, known);
      setRows(found);
      setPicked(new Set(found.filter((r) => r.level === 'certa')));
    } catch (e) {
      setProblem(e.message);
    }
  }
  const hits = (rows || []).filter((r) => r.target);
  const used = (rows || []).filter((r) => r.level === 'usada').length;
  async function confirm() {
    if (busy || !picked.size) return;
    setBusy(true);
    setProblem('');
    try {
      const lines = [...picked].map(({ line, target: t }) => ({
        type: t.type, id: t.id, side: t.side, owner: t.owner, ref: line.ref, date: line.date, cents: line.cents,
      }));
      setResult(await request('finance', { action: 'statement', lines }));
      setRows(null);
    } catch (e) {
      setProblem(e.message);
    } finally {
      await reload();
      setBusy(false);
    }
  }
  return (
    <section className="box">
      <h2>Importar extrato do banco</h2>
      <p>
        Baixe o extrato em OFX ou CSV no site do seu banco e solte aqui. O sistema encontra quem pagou e dá baixa. O arquivo é lido
        neste computador: só as linhas que você confirmar são enviadas.
      </p>
      <label
        className="pay-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          open(e.dataTransfer.files[0]);
        }}
      >
        <FileUp size={26} strokeWidth={1.6} />
        <b>Escolha o arquivo ou arraste para cá</b>
        <input
          type="file"
          accept=".ofx,.csv,.txt,text/csv"
          aria-label="Importar extrato"
          onChange={(e) => {
            open(e.target.files[0]);
            e.target.value = '';
          }}
        />
      </label>
      {problem && <p role="alert">{problem}</p>}
      {result && (
        <div className="pay-result" role="status">
          <b>{result.done === 1 ? '1 linha confirmada' : result.done + ' linhas confirmadas'}</b>
          {result.failed.map((f) => (
            <p key={f.ref}>
              Não confirmada: {f.error} <small>{f.ref}</small>
            </p>
          ))}
        </div>
      )}
      {rows && (
        <>
          <p className="pay-count">
            <b>{hits.length} de {rows.length}</b> movimentações combinam com o sistema{used ? ' · ' + used + ' já usadas antes' : ''}. As
            demais não têm relação com reservas.
          </p>
          <ul className="pay-lines">
            {hits.map((r, i) => {
              const [text, tone] = levels[r.level];
              const blocked = r.level === 'encerrada';
              return (
                <li key={i} className={tone}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={blocked}
                      checked={picked.has(r)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(r);
                        else next.delete(r);
                        setPicked(next);
                      }}
                    />
                    <span>
                      <b>
                        {cash(r.line.cents)} · {br(r.line.date)}
                      </b>
                      <small>No banco: {r.line.memo || r.line.ref}</small>
                    </span>
                  </label>
                  <span>
                    <b>{r.target.text}</b>
                    <small>#{r.target.booking.slice(0, 8)}</small>
                  </span>
                  <span className={'badge ' + (tone === 'ok' ? '' : 'off')}>{text}</span>
                  {blocked && <button onClick={() => show(r.target.booking)}>Abrir reserva</button>}
                </li>
              );
            })}
          </ul>
          {hits.some((r) => ['nome', 'valor'].includes(r.level)) && (
            <p className="method">Linhas sem código vêm desmarcadas. Confira o nome no extrato antes de marcar.</p>
          )}
          <div className="controls">
            <button onClick={() => setRows(null)}>Descartar</button>
            <button className="primary" disabled={!picked.size || busy} onClick={confirm}>
              {busy ? 'Confirmando…' : picked.size === 1 ? 'Confirmar 1 linha' : `Confirmar ${picked.size} linhas`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function PayoutQueue({ accounts, payable, users, stays, reload, say }) {
  const [open, setOpen] = useState(null),
    [code, setCode] = useState(null),
    [problem, setProblem] = useState(''),
    [busy, setBusy] = useState(false),
    [copied, setCopied] = useState(false);
  const ready = accounts.filter((a) => a.ready && !a.automatic && a.mode !== 'demo');
  async function start(a) {
    setOpen(a);
    setCode(null);
    setProblem('');
    try {
      setCode(await request('finance', { action: 'payoutQr', booking: a.id }));
    } catch (e) {
      setProblem(e.message);
    }
  }
  async function done(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setProblem('');
    try {
      await request('finance', {
        action: 'recordPayout', booking: open.id, owner: open.owner, cents: code.cents, method: 'BANK', fee: 0,
        date: f.get('date'), reference: String(f.get('reference')).trim(),
      });
      setOpen(null);
      await reload();
      say('Repasse registrado');
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="box">
      <h2>Repasses para fazer</h2>
      <p>O valor já desconta a comissão. Pague pelo aplicativo do banco e registre aqui.</p>
      {!ready.length && <p className="method">Nenhum repasse liberado. Eles aparecem depois da saída do hóspede, com a reserva toda paga.</p>}
      <ul className="pay-lines">
        {ready.map((a) => (
          <li key={a.id}>
            <span>
              <b>{users[a.owner]?.name || 'Sem vínculo'}</b>
              <small>
                {stays[a.stayId]?.name} · saída {br(a.end)}
              </small>
            </span>
            <span>
              <b>{cash(a.share)}</b>
              <small>Comissão {cash(a.commission)}</small>
            </span>
            {payable.includes(a.owner) ? (
              <button className="primary" onClick={() => start(a)}>
                Pagar por Pix
              </button>
            ) : (
              <span className="badge off">Falta aprovar a chave Pix</span>
            )}
          </li>
        ))}
      </ul>
      {open && (
        <Modal kind="ops editbox" title="Repasse por Pix" close={() => !busy && setOpen(null)}>
          {!code && !problem && <p>Gerando código…</p>}
          {code && (
            <form onSubmit={done} className="pay-out">
              <img src={'data:image/png;base64,' + code.encodedImage} alt="QR Code do repasse" />
              <strong>{cash(code.cents)}</strong>
              <p>
                {code.to.name}
                <br />
                Chave {code.to.key}
              </p>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(code.payload).catch(() => {});
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copiado' : 'Copiar Pix Copia e Cola'}
              </button>
              <p>Confira o nome no banco antes de pagar. Depois, registre o comprovante:</p>
              <label>
                Código da transação
                <input name="reference" required minLength={3} maxLength={120} placeholder="Começa com E" />
              </label>
              <label>
                Data
                <input type="date" name="date" required max={todayISO()} defaultValue={todayISO()} />
              </label>
              <button className="primary" disabled={busy}>
                Já transferi
              </button>
            </form>
          )}
          {problem && <p role="alert">{problem}</p>}
        </Modal>
      )}
    </section>
  );
}

export function ReportedQueue({ accounts, users, stays, show }) {
  const rows = accounts.flatMap((a) =>
    a.moves.filter((m) => m.state === 'pending' && m.pix?.reported).map((m) => ({ a, m })),
  );
  if (!rows.length) return null;
  return (
    <section className="box">
      <h2>Pagamentos para conferir · {rows.length}</h2>
      <p>Os viajantes disseram que pagaram. Importe o extrato em Extrato ou confira um por um.</p>
      <ul className="pay-lines">
        {rows
          .sort((x, y) => x.m.pix.reported.localeCompare(y.m.pix.reported))
          .map(({ a, m }) => (
            <li key={m.id} className="look">
              <span>
                <b>{users[a.user]?.name}</b>
                <small>{stays[a.stayId]?.name}</small>
              </span>
              <span>
                <b>
                  {cash(m.cents)} · {methods[m.method]}
                </b>
                <small>{m.pix.proof ? 'Transação ' + m.pix.proof : 'Código ' + m.pix.txid}</small>
              </span>
              <button className="primary" onClick={() => show(a.id)}>
                Conferir
              </button>
            </li>
          ))}
      </ul>
    </section>
  );
}

const causes = {
  guest: 'Cancelada pelo viajante', host: 'Cancelada pelo anfitrião', team: 'Cancelada pela equipe',
};
const ruling = {
  withdrawal: 'prazo de arrependimento', free: 'devolução total pela política', night: 'fica a primeira noite', half: '50% das noites',
  none: 'só a limpeza volta', full: 'devolução total', agreed: 'valor combinado', unpaid: 'pagamento chegou depois do cancelamento',
};
export function RefundQueue({ accounts, users, stays, reload, say, show, settle }) {
  const [busy, setBusy] = useState(''),
    [problem, setProblem] = useState({});
  const rows = accounts.filter((a) => a.cancelled && a.excess > 0 && a.mode !== 'sandbox');
  if (!rows.length) return null;
  async function done(e, a, step) {
    e.preventDefault();
    if (busy) return;
    setBusy(step.id);
    setProblem({});
    try {
      await request('finance', { action: 'refund', id: step.id, cents: step.cents, reason: String(new FormData(e.currentTarget).get('reason')).trim() });
      await reload();
      say('Devolução registrada');
    } catch (err) {
      setProblem({ [step.id]: err.message });
    } finally {
      setBusy('');
    }
  }
  return (
    <section className="box">
      <h2>Devoluções para fazer · {rows.length}</h2>
      <p>Abra o pagamento no aplicativo do banco, use a opção de devolver e registre aqui. O sistema só anota, não movimenta dinheiro.</p>
      <ul className="refund-list">
        {rows.map((a) => (
          <li key={a.id}>
            <header>
              <span>
                <b>
                  {users[a.user]?.name} · {cash(a.excess)}
                </b>
                <small>
                  {stays[a.stayId]?.name} · {br(a.start)} · {a.refund?.side ? causes[a.refund.side] + ', ' + (ruling[a.refund.rule] || '') : 'Cancelada por falta de pagamento'}
                </small>
              </span>
              <span className="controls">
                <button onClick={() => show(a.id)}>Ver reserva</button>
                {settle && a.refund?.side && <button onClick={() => settle(a)}>Mudar valor</button>}
              </span>
            </header>
            {(a.refund?.plan || []).map((step) => {
              const m = a.moves.find((x) => x.id === step.id);
              return (
                <form key={step.id} onSubmit={(e) => done(e, a, step)}>
                  <p>
                    Devolver <b>{cash(step.cents)}</b> do pagamento de {cash(m.cents)} ({methods[m.method]}
                    {m.settled ? ', ' + br(m.settled) : ''}){m.pix?.txid || m.reference ? ' · ' + (m.pix?.txid || m.reference) : ''}
                  </p>
                  <div className="controls">
                    <input name="reason" required minLength={4} maxLength={295} aria-label="Comprovante da devolução" placeholder="Código ou comprovante da devolução" />
                    <button className="primary" disabled={!!busy}>
                      {busy === step.id ? 'Salvando…' : 'Já devolvi'}
                    </button>
                  </div>
                  {problem[step.id] && <p role="alert">{problem[step.id]}</p>}
                </form>
              );
            })}
          </li>
        ))}
      </ul>
    </section>
  );
}
