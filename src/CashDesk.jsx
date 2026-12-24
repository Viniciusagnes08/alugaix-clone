import React, { useState } from 'react';
import {VerifyDestinations} from './Destination';
import { useAdmin } from './Admin';
import { Export } from './Insights';
import { useFinance, cash, cents, Payment } from './Payments';
import { entries, environments, methods, label, previewStatement } from './billing';
import { br } from './reports';
import { todayISO } from './rules';
import { request, Modal } from './Store';
import { Search, ArrowRight, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
const decimal = (c) => (c / 100).toFixed(2).replace('.', ',');
const categories = ['Cobranças', 'Repasses', 'Conciliação', 'Condições'];
function Reconcile({ lines, save }) {
  const [preview, setPreview] = useState([]),
    [problem, error] = useState(''),
    [picked, pick] = useState(null);
  const [state, filter] = useState('pending');
  async function read(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setPreview([]);
    error('');
    try {
      if (file.size > 500000) throw Error('Use um arquivo de até 500 KB.');
      setPreview(previewStatement(await file.text(), lines));
    } catch (e) {
      error(e.message);
    }
  }
  const valid = preview.filter((r) => r.ok);
  const visible = lines.filter((l) => state === 'all' || (state === 'done') === !!l.reference);
  return (
    <>
      <section className="box">
        <header>
          <h2>Conferir extrato</h2>
          <Export name="modelo-extrato" rows={[['data', 'referencia', 'valor', 'id']]} />
        </header>
        <p className="method">
          Use CSV com ponto e vírgula, até 500 linhas. Informe a data AAAA-MM-DD, a referência única do
          banco, o valor líquido com sinal e o ID do lançamento ou do provedor. Estornos e repasses
          entram negativos. Confira o período e o imóvel selecionados.
        </p>
        <input type="file" accept=".csv,text/csv" aria-label="Importar extrato" onChange={read} />
        {problem && <p role="alert">{problem}</p>}
        {preview.length > 0 && (
          <>
            <p>
              {valid.length} correspondências · {preview.length - valid.length} linhas divergentes ou
              repetidas
            </p>
            <div className="scroll">
              <table>
                <tbody>
                  {preview.map((v, i) => (
                    <tr key={i}>
                      <td>{v.date}</td>
                      <td>{v.ref}</td>
                      <td>{Number.isFinite(v.cents) ? cash(v.cents) : 'Inválido'}</td>
                      <td>{v.ok ? 'Confere' : 'Revisar'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="controls">
              <button onClick={() => setPreview([])}>Descartar</button>
              <button
                className="primary"
                disabled={!valid.length}
                onClick={async () => {
                  if (await save({ action: 'match', lines: valid })) setPreview([]);
                }}
              >
                Conciliar {valid.length} linhas
              </button>
            </div>
          </>
        )}
      </section>
      <section className="box">
        <header>
          <h2>Movimentações</h2>
          <div className="controls">
            <select
              value={state}
              onChange={(e) => filter(e.target.value)}
              aria-label="Situação do extrato"
            >
              <option value="pending">Pendentes</option>
              <option value="done">Conciliadas</option>
              <option value="all">Todas</option>
            </select>
            <Export
              name="movimentacoes"
              rows={[
                ['Data', 'ID', 'Referência externa', 'Movimento', 'Valor líquido', 'Conciliação'],
                ...visible.map((m) => [
                  m.date,
                  m.id,
                  m.remote || m.referenceId,
                  m.description,
                  decimal(m.signed),
                  m.reference || 'Pendente',
                ]),
              ]}
            />
          </div>
        </header>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {['Data', 'ID e referência', 'Movimento', 'Valor líquido', 'Extrato'].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id + m.side}>
                  <td>{br(m.date)}</td>
                  <td>
                    {m.id}
                    <small>{m.remote || m.referenceId}</small>
                  </td>
                  <td>{m.description}</td>
                  <td>{cash(m.signed)}</td>
                  <td>
                    {m.reference}
                    <button onClick={() => pick(m)}>{m.reference ? 'Desfazer' : 'Conciliar'}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length && <p className="method">Nenhuma movimentação nesta seleção.</p>}
      </section>
      {picked && (
        <Modal
          kind="ops editbox"
          title={picked.reference ? 'Desfazer conciliação' : 'Conferir lançamento'}
          close={() => pick(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              const body = picked.reference
                ? { action: 'unmatch', id: picked.id, side: picked.side, ref: picked.reference }
                : {
                    action: 'match',
                    lines: [
                      {
                        id: picked.id,
                        side: picked.side,
                        date: f.date,
                        cents: cents(f.amount),
                        ref: f.ref,
                      },
                    ],
                  };
              if (await save(body)) pick(null);
              else error('Confira o valor com sinal, a data e a referência no extrato.');
            }}
          >
            <p>
              {picked.description} · {cash(picked.signed)} · {picked.reference}
            </p>
            {!picked.reference && (
              <>
                <label>
                  Referência do banco
                  <input name="ref" required minLength="2" />
                </label>
                <label>
                  Data no banco
                  <input type="date" required name="date" defaultValue={picked.date} max={todayISO()} />
                </label>
                <label>
                  Valor do extrato (R$)
                  <input name="amount" type="number" required step=".01" />
                </label>
              </>
            )}
            {problem && <p role="alert">{problem}</p>}
            <button className="primary">Confirmar</button>
          </form>
        </Modal>
      )}
    </>
  );
}
function Policies({ items, save }) {
  const { stays } = useAdmin();
  return (
    <section className="box">
      <header>
        <h2>Condições por imóvel</h2>
      </header>
      <p className="method">
        Os percentuais passam a valer para novas reservas. O sinal é opcional. O repasse usa o total
        liquidado menos taxas e comissão sobre esse líquido. Ao salvar um imóvel, a condição própria substitui a padrão. O proprietário é
        definido no momento da reserva.
      </p>
      {items.map((p) => (
        <form
          className="policy"
          key={p.id + '-' + p.deposit + '-' + p.commission}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save({
              action: 'policy',
              stay: p.id,
              deposit: cents(f.get('deposit')),
              commission: cents(f.get('commission')),
            });
          }}
        >
          <b>{stays[p.id].name} · {p.custom?'Própria':'Padrão'}</b>
          <label>
            Sinal (%)
            <input
              name="deposit"
              type="number"
              min="0"
              max="100"
              required
              step=".01"
              defaultValue={p.deposit / 100}
            />
          </label>
          <label>
            Comissão (%)
            <input
              name="commission"
              type="number"
              min="0"
              max="100"
              required
              step=".01"
              defaultValue={p.commission / 100}
            />
          </label>
          <button>Salvar</button>
        </form>
      ))}
    </section>
  );
}
export function CashDesk() {
  const {
    data: site,
    users,
    stays,
    property,
    scope,
    setScope,
    setProperty,
    period,
    query,
    search,
    match,
    setNotice,
  } = useAdmin();
  const { data, error, load } = useFinance(true, site);
  const [tab, setTab] = useState('Cobranças'),
    [id, select] = useState(''),
    [warning, warn] = useState(''),
    [filter, setFilter] = useState('');
  const [start, last] = period;
  async function save(body) {
    warn('');
    try {
      await request('finance', body);
      await load();
      setNotice('Alteração salva');
      return true;
    } catch (e) {
      warn(e.message);
      return false;
    }
  }
  if (!data)
    return (
      <p>
        {error || 'Carregando pagamentos…'}
        {error && <button onClick={load}>Recarregar</button>}
      </p>
    );
  const include = (stay) =>
    !!stay &&
    (!property || stay.id === Number(property)) &&
    (scope === 'todos' || !!stay.demo === (scope === 'exemplos'));
  const pool = data.accounts.filter((a) => include(stays[a.stayId]));
  const selected = data.accounts.find((a) => a.id === id);
  const periodRows = pool.filter((a) => a.start >= start && a.start <= last);
  const lines = pool
    .flatMap((a) =>
      a.moves.flatMap((m) =>
        entries([m]).map((e) => ({
          ...e,
          description: (e.side === 'returned' ? 'Estorno' : label(m)) + ' · ' + methods[m.method],
          referenceId: m.reference,
          remote: m.remote,
        })),
      ),
    )
    .filter((e) => e.date >= start && e.date <= last);
  const payout = tab === 'Repasses';
  const stat = (a) =>
    payout
      ? a.review
        ? 'Revisar'
        : a.paidOut
          ? 'Repassado'
          : a.ready
            ? 'Liberado'
            : !a.owner
              ? 'Sem vínculo'
              : a.moves.some((m) => m.kind === 'payout' && m.state === 'pending')
                ? 'Processando'
                : 'Aguardando'
      : a.status;
  const matches = periodRows.filter(
    (a) =>
      match(
        a.id,
        users[a.user]?.name,
        stays[a.stayId]?.name,
        users[a.owner]?.name,
        ...a.moves.flatMap((m) => [m.id, m.remote, m.reference,m.pix?.txid]),
      ) &&
      (!filter || stat(a) === filter),
  );
  const total = (key) => periodRows.reduce((n, a) => n + a[key], 0);
  const ready = periodRows.reduce((n, a) => n + (a.ready ? a.share : 0), 0);
  const cards = payout
    ? [
        ['A repassar', ready],
        ['Repassado', total('paidOut')],
        ['Comissão apurada', total('commission')],
        ['Taxas de cobrança', total('fees')],
      ]
    : [
        ['Liquidado', total('received')],
        ['A liquidar', total('confirmed')],
        ['A receber', total('due')],
        ['Estornado', total('refunded')],
      ];
  function show(a) {
    select(a.id);
  }
  return (
    <div className="desk-pay">
      <section className="paynav">
        {categories.map((t) => (
          <button
            key={t}
            aria-current={tab === t ? 'page' : undefined}
            onClick={() => {
              setTab(t);
              search('');
              warn('');
              setFilter('');
            }}
          >
            {t}
          </button>
        ))}
        <span>
          {scope === 'exemplos' && data.mode !== 'sandbox'
            ? 'Simulação local'
            : scope === 'reais' && data.mode === 'sandbox'
              ? environments.offline
              : environments[data.mode]}
        </span>
      </section>
      {tab==='Condições'&&data.receiver!==undefined&&<section className="box">
        <h2>Pix do Vemora Host · {data.receiver?'Ativo':'Não configurado'}</h2>
        <p>Use a chave da conta que receberá as reservas. O código Pix mostra essa chave ao pagador. Prefira uma chave aleatória.</p>
        <form className="controls" key={data.receiver?.pixKey||'new'} onSubmit={e=>{
          e.preventDefault();
          const f=new FormData(e.currentTarget);
          save({action:'configurePix',...Object.fromEntries(f),checked:f.has('checked')});
        }}>
          <label>Chave Pix <input name="pixKey" required maxLength={77} placeholder="Aleatória, CNPJ ou e-mail" defaultValue={data.receiver?.pixKey}/></label>
          <label>Nome do recebedor <input name="name" required maxLength={25} defaultValue={data.receiver?.name}/></label>
          <label>Cidade <input name="city" required maxLength={15} defaultValue={data.receiver?.city}/></label>
          <label><input name="checked" type="checkbox" required/> Conferi os dados e a titularidade da chave</label>
          <button>Salvar e ativar Pix</button>
          {data.receiver&&<button type="button" onClick={()=>save({action:'configurePix',disable:true})}>Desativar</button>}
        </form>
        {warning&&<p role="alert">{warning}</p>}
      </section>}
      {tab==='Cobranças'&&data.accounts.some(a=>a.moves.some(m=>m.state==='pending'&&m.pix?.reported))&&
        <section className="box"><h2>Pix aguardando conferência</h2>
          {data.accounts.flatMap(a=>a.moves.filter(m=>m.state==='pending'&&m.pix?.reported).map(m=>
            <button key={m.id} className="primary" onClick={()=>{setScope('reais');setProperty('');show(a)}}>
              {users[a.user]?.name} · {cash(m.cents)} · {m.pix.txid} →</button>))}
        </section>}
      {tab==='Condições'&&data.defaultCommission!==undefined&&<section className="box">
        <h2>Comissão padrão do Vemora Host</h2>
        <p>Aplica-se apenas a novas reservas dos imóveis sem condição própria. A base é o pagamento liquidado, descontadas as taxas do provedor.</p>
        <form key={String(data.defaultCommission)} className="controls" onSubmit={e=>{
          e.preventDefault();
          save({action:'defaultCommission',commission:cents(new FormData(e.currentTarget).get('rate'))});
        }}>
          <label>Comissão (%) <input type="number" required name="rate" min="0" max="99.99" step=".01"
            defaultValue={data.defaultCommission===null?'':data.defaultCommission/100} placeholder="Sem padrão"/></label>
          <button>Salvar comissão padrão</button>
        </form>
      </section>}
      {tab==='Repasses'&&<VerifyDestinations data={data.payouts} save={save}/>}
      {scope === 'todos' ? (
        <section className="box">
          <h2>Escolha a origem dos lançamentos</h2>
          <p>Simulações e valores da operação têm saldos separados.</p>
          <div className="controls">
            {['reais', 'exemplos'].map((s) => (
              <button
                key={s}
                onClick={() => {
                  setScope(s);
                  setProperty('');
                }}
              >
                {s === 'reais' ? 'Cadastrados' : 'Exemplos'}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <>
          {warning && <p role="alert">{warning}</p>}
          {tab === 'Condições' ? (
            <Policies items={data.policies.filter((p) => include(stays[p.id]))} save={save} />
          ) : tab === 'Conciliação' ? (
            <Reconcile key={scope + property + start + last} lines={lines} save={save} />
          ) : (
            <>
              <div className="kpis">
                {cards.map(([k, v], i) => (
                  <section key={k} className="box">
                    <span>
                      {i === 0 ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                      {k}
                    </span>
                    <strong>{cash(v)}</strong>
                  </section>
                ))}
              </div>
              <section className="box">
                <header>
                  <label className="find">
                    <Search size={16} />
                    <input
                      type="search"
                      placeholder="Pessoa, imóvel ou referência"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                  </label>
                  <div className="controls">
                    <select
                      aria-label="Situação financeira"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="">Todas as situações</option>
                      {[...new Set(periodRows.map(stat))].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                    <Export
                      name={
                        (payout ? 'repasses' : 'pagamentos') + '-' + scope + '-' + start + '-' + last
                      }
                      rows={[
                        [
                          'Reserva',
                          'Imóvel',
                          'Entrada',
                          'Hóspede',
                          'Proprietário',
                          'Situação',
                          'Contratado',
                          'Liquidado',
                          'A liquidar',
                          'Em aberto',
                          'Estornado',
                          'Taxas',
                          'Comissão',
                          'Liberado',
                          'Repassado',
                        ],
                        ...matches.map((a) => [
                          a.id,
                          stays[a.stayId].name,
                          a.start,
                          users[a.user].name,
                          users[a.owner]?.name,
                          stat(a),
                          ...[
                            a.total,
                            a.received,
                            a.confirmed,
                            a.due,
                            a.refunded,
                            a.fees,
                            a.commission,
                            a.ready ? a.share : 0,
                            a.paidOut,
                          ].map(decimal),
                        ]),
                      ]}
                    />
                  </div>
                </header>
                <div className="scroll records">
                  <table>
                    <thead>
                      <tr>
                        <th>{payout ? 'Proprietário' : 'Hóspede'}</th>
                        <th>Imóvel</th>
                        <th>Situação</th>
                        <th>{payout ? 'Repassado' : 'Liquidado'}</th>
                        <th>{payout ? 'Liberado' : 'Em aberto'}</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matches.map((a) => (
                        <tr key={a.id}>
                          <td data-label={payout ? 'Proprietário' : 'Hóspede'}>
                            <b>{payout ? users[a.owner]?.name || 'Sem vínculo' : users[a.user].name}</b>
                            <small>#{a.id.slice(0, 8)}</small>
                          </td>
                          <td data-label="Imóvel">
                            {stays[a.stayId].name}
                            <small>{br(a.start)}</small>
                          </td>
                          <td data-label="Situação">
                            <span className={'badge ' + (a.review || a.cancelled ? 'off' : '')}>
                              {stat(a)}
                            </span>
                          </td>
                          <td data-label={payout ? 'Repassado' : 'Liquidado'}>
                            {cash(payout ? a.paidOut : a.received)}
                          </td>
                          <td data-label={payout ? 'Liberado' : 'Em aberto'}>
                            {cash(payout ? (a.ready ? a.share : 0) : a.due)}
                          </td>
                          <td data-label="Ações">
                            <button onClick={() => show(a)}>
                              Gerenciar <ArrowRight size={15} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!matches.length && (
                  <div className="quiet">
                    <b>Nenhuma reserva nesta seleção</b>Confira o período de entrada e os filtros.
                  </div>
                )}
              </section>
              <p className="method">
                Reservas por data de entrada. Os totais abrangem todo o período e a busca refina a tabela
                e o CSV. A conciliação usa a data de liquidação ou devolução.{' '}
                {payout
                  ? 'O repasse fica disponível após o checkout e a liquidação integral, com proprietário vinculado e sem divergências.'
                  : 'O saldo em aberto exclui cancelamentos e valores confirmados.'}
              </p>
            </>
          )}
        </>
      )}
      {selected && (
        <Payment
          a={selected}
          title={users[selected.user].name + ' · ' + stays[selected.stayId].name}
          close={() => select('')}
          load={load}
          admin
          owner={users[selected.owner]}
          transfers={data.transfers}
        />
      )}
    </div>
  );
}
