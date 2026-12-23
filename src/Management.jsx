import { useFinance, cash } from './Payments';
import React, { useState } from 'react';
import { CalendarDays, Search, Pencil, ChevronRight } from 'lucide-react';
import { useAdmin } from './Admin';
import { request, Modal } from './Store';
import { money } from './data';
import { todayISO, addDays, quote } from './rules';
import { br, status } from './reports';

function Grid({
  columns,
  rows,
  options = [],
  placeholder = 'Buscar',
  empty = 'Nenhum registro encontrado.',
}) {
  const { query, search, stage, setStage } = useAdmin();
  return (
    <section className="box">
      <header>
        <label className="find">
          <Search size={16} />
          <input
            type="search"
            aria-label={placeholder}
            placeholder={placeholder}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="controls">
          {options.length > 0 && (
            <select aria-label="Situação" value={stage} onChange={(e) => setStage(e.target.value)}>
              <option value="">Todas as situações</option>
              {options.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          )}
          <span className="muted">
            {rows.length} {rows.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>
      </header>
      <div className="scroll records">
        <table>
          <thead>
            <tr>
              {columns.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) =>
              React.cloneElement(
                row,
                {},
                React.Children.map(row.props.children, (cell, i) =>
                  React.cloneElement(cell, { 'data-label': columns[i] }),
                ),
              ),
            )}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <div className="quiet">
          <b>{empty}</b>
          {(query || stage) && (
            <button
              onClick={() => {
                search('');
                setStage('');
              }}
            >
              Limpar busca
            </button>
          )}
        </div>
      )}
    </section>
  );
}
const Badge = ({ off, children }) => <span className={'badge ' + (off ? 'off' : '')}>{children}</span>;
export function Reservations() {
  const {
    report: { entries },
    users,
    stays,
    open,
    match,
    stage,
  } = useAdmin();
  const rows = entries.filter(
    (r) =>
      match(r.id, users[r.user].name, users[r.user].email, stays[r.stayId].name) &&
      (!stage || status(r) === stage),
  );
  return (
    <>
      <Grid
        placeholder="Nome, imóvel ou código"
        options={[
          'Confirmada',
          'Entrada pendente',
          'Hospedado',
          'Saída pendente',
          'Saída registrada',
          'Encerrada',
          'Cancelada',
        ]}
        columns={['Hóspede', 'Imóvel', 'Entrada / saída', 'Pessoas', 'Situação', 'Total', 'Ações']}
        rows={rows.map((r) => (
          <tr key={r.id}>
            <td>
              <b>{users[r.user].name}</b>
              <small>#{r.id.slice(0, 8)}</small>
            </td>
            <td>{stays[r.stayId].name}</td>
            <td>
              {br(r.start)}
              <small>{br(r.end)}</small>
            </td>
            <td>{r.guests}</td>
            <td>
              <Badge off={r.cancelled}>{status(r)}</Badge>
            </td>
            <td>{money(r.total)}</td>
            <td>
              <button onClick={() => open({ type: 'detail', id: r.id })}>
                Ver reserva
                <ChevronRight size={14} />
              </button>
            </td>
          </tr>
        ))}
      />
      <p className="method">
        Inclui todas as reservas com noites no período. Para administrar outro mês, use as setas ao lado
        das datas.
      </p>
    </>
  );
}
export function Properties() {
  const { data, users, match, stage, open } = useAdmin();
  return (
    <Grid
      placeholder="Imóvel, cidade ou proprietário"
      options={['Publicado', 'Pausado']}
      columns={['Imóvel', 'Proprietário', 'Capacidade', 'Diária', 'Situação', 'Ações']}
      rows={data.listings
        .filter(
          (s) =>
            match(s.name, s.city, users[s.owner]?.name) &&
            (!stage || stage === (s.paused ? 'Pausado' : 'Publicado')),
        )
        .map((s) => (
          <tr key={s.id}>
            <td>
              <a className="rowname" href={'/imovel/' + s.id}>
                <img src={s.image} alt="" />
                <span>
                  {s.name}
                  <small>
                    {s.city}
                    {s.demo ? ' · Exemplo' : ''}
                  </small>
                </span>
              </a>
            </td>
            <td>{users[s.owner]?.name || 'Sem vínculo'}</td>
            <td>{s.guests}</td>
            <td>{money(s.price)}</td>
            <td>
              <Badge off={s.paused}>{s.paused ? 'Pausado' : 'Publicado'}</Badge>
            </td>
            <td>
              <div className="controls">
                <button onClick={() => open({ type: 'listing', id: s.id })}>
                  <Pencil size={14} />
                  Editar
                </button>
                <button onClick={() => open({ type: 'schedule', id: s.id })}>
                  <CalendarDays size={14} />
                  Calendário
                </button>
              </div>
            </td>
          </tr>
        ))}
    />
  );
}
export function People() {
  const { page, data, match, stage, open } = useAdmin();
  const owners = page === 'proprietarios';
  const rows = data.people.filter(
    (p) =>
      match(p.name, p.email, p.phone) &&
      (!stage || stage === (p.disabled ? 'Suspensa' : p.pending ? 'Convite pendente' : 'Ativa')) &&
      (!owners || p.host || data.listings.some((s) => s.owner === p.id)),
  );
  return (
    <>
      <Grid
        placeholder="Nome, e-mail ou telefone"
        options={['Ativa', 'Convite pendente', 'Suspensa']}
        columns={['Nome', 'Contato', 'Imóveis', 'Reservas válidas', 'Conta', 'Ações']}
        empty={owners ? 'Vincule um imóvel a uma conta na seção Imóveis.' : 'Nenhuma conta encontrada.'}
        rows={rows.map((p) => {
          const properties = data.listings.filter((s) => s.owner === p.id);
          const bookings = data.bookings.filter(
            (r) =>
              !r.cancelled &&
              r.user &&
              (owners ? properties.some((s) => s.id === r.stayId) : r.user === p.id),
          );
          return (
            <tr key={p.id}>
              <td>
                <b>{p.name}</b>
                <small>
                  {p.admin ? 'Administrador' : p.host || properties.length ? 'Proprietário' : 'Hóspede'}
                </small>
              </td>
              <td>
                {p.email}
                <small>{p.phone}</small>
              </td>
              <td>{properties.length}</td>
              <td>{bookings.length}</td>
              <td>
                <Badge off={p.disabled}>
                  {p.disabled ? 'Suspensa' : p.pending ? 'Convite pendente' : 'Ativa'}
                </Badge>
              </td>
              <td>
                <button onClick={() => open({ type: 'person', id: p.id })}>
                  Gerenciar
                  <ChevronRight size={14} />
                </button>
              </td>
            </tr>
          );
        })}
      />
      <p className="method">
        {owners
          ? 'Proprietários são identificados no cadastro ou pelo vínculo com um imóvel. As reservas aqui correspondem aos imóveis sob sua responsabilidade.'
          : 'Todas as contas podem reservar. O histórico abaixo de cada cadastro inclui estadias anteriores e futuras.'}
      </p>
    </>
  );
}
export function Activity() {
  const { data, users, match } = useAdmin();
  return (
    <>
      <Grid
        columns={['Data e hora', 'Responsável', 'Ação', 'Referência', 'Detalhes']}
        placeholder="Ação, pessoa ou referência"
        rows={data.log
          .filter((r) => match(users[r.actor]?.name, r.target, r.action, r.reason))
          .map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</td>
              <td>{users[r.actor]?.name}</td>
              <td>{r.action}</td>
              <td>{r.target}</td>
              <td>{r.reason || '—'}</td>
            </tr>
          ))}
      />
      <p className="method">
        Últimas 300 movimentações registradas desde a ativação do painel. Horário de Brasília.
      </p>
    </>
  );
}
function Person({ p }) {
  const { site, data, open, stays } = useAdmin();
  const own = site.user.id === p.id;
  return (
    <>
      <p>{p.email}</p>
      {p.pending && !p.disabled && (
        <button type="button" onClick={() => open({ type: 'invite', id: p.id })}>
          Renovar convite
        </button>
      )}
      <label className="check">
        <input name="host" type="checkbox" defaultChecked={!!p.host} />
        Cadastrar como proprietário
      </label>
      <label>
        Nome
        <input name="name" defaultValue={p.name} required minLength="2" maxLength="70" />
      </label>
      <label>
        Telefone
        <input name="phone" type="tel" maxLength="30" defaultValue={p.phone} />
      </label>
      <label>
        Notas internas
        <textarea name="notes" rows="2" maxLength="1000" defaultValue={p.notes} />
      </label>
      {own ? (
        <p>Esta é sua conta. Seu próprio acesso administrativo fica protegido.</p>
      ) : (
        <>
          <label className="check">
            <input name="admin" disabled={!!p.pending} type="checkbox" defaultChecked={!!p.admin} />
            Acesso administrativo completo
          </label>
          <label className="check">
            <input name="disabled" type="checkbox" defaultChecked={!!p.disabled} />
            Suspender acesso à conta
          </label>
          <p>Alterar permissões encerra as sessões desta pessoa. Imóveis e reservas são preservados.</p>
        </>
      )}
      <details>
        <summary>Imóveis e histórico de reservas</summary>
        <p>
          {data.listings
            .filter((s) => s.owner === p.id)
            .map((s) => s.name)
            .join(' · ') || 'Sem imóveis vinculados'}
        </p>
        {data.bookings
          .filter((r) => r.user === p.id)
          .map((r) => (
            <button type="button" key={r.id} onClick={() => open({ type: 'detail', id: r.id })}>
              {br(r.start)} · {stays[r.stayId].name} · {status(r)}
            </button>
          ))}
      </details>
    </>
  );
}
function Listing({ stay }) {
  const { data } = useAdmin();
  return (
    <>
      <label>
        Nome do imóvel
        <input name="name" defaultValue={stay.name} required minLength="2" maxLength="100" />
      </label>
      <label>
        Proprietário
        <select name="owner" defaultValue={stay.owner || ''}>
          {!stay.owner && <option value="">Sem vínculo</option>}
          {data.people
            .filter((p) => !p.disabled || p.id === stay.owner)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.email}
              </option>
            ))}
        </select>
      </label>
      <p>A conta vinculada poderá alterar tarifas e bloquear o calendário.</p>
      <label>
        Descrição
        <textarea name="description" defaultValue={stay.description} rows="2" maxLength="2500" />
      </label>
      <div className="controls">
        {[
          ['price', 'Diária (R$)'],
          ['cleaning', 'Limpeza (R$)'],
          ['guests', 'Hóspedes'],
        ].map(([key, label], i) => (
          <label key={key}>
            {label}
            <input
              name={key}
              required
              type="number"
              min={[0.01, 0, 1][i]}
              max={i === 2 ? 16 : 100000}
              step={i === 2 ? 1 : 0.01}
              defaultValue={stay[key]}
            />
          </label>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" name="paused" defaultChecked={!!stay.paused} />
        Pausar novas reservas
      </label>
      <p>A pausa oculta o imóvel das buscas e mantém as reservas existentes.</p>
    </>
  );
}
function Booking({ r, setDraft }) {
  const { data, stays } = useAdmin();
  const [form, set] = useState(r);
  const stay = stays[form.stayId],
    price = stay && quote(stay, form.start, form.end);
  const change = (k) => (e) => {
    const v = e.target.value;
    const next = { ...form, [k]: ['start', 'end'].includes(k) ? v : Number(v) };
    set(next);
    setDraft(next);
  };
  return (
    <>
      <label>
        Hóspede
        <select name="user" required value={form.user || ''} onChange={change('user')}>
          <option value="">Selecione a conta</option>
          {data.people
            .filter((p) => !p.disabled)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.email}
              </option>
            ))}
        </select>
      </label>
      <label>
        Imóvel
        <select name="stayId" required value={form.stayId || ''} onChange={change('stayId')}>
          <option value="">Selecione um imóvel</option>
          {data.listings
            .filter((s) => !s.paused)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.demo ? ' · Exemplo' : ''}
              </option>
            ))}
        </select>
      </label>
      <div className="controls">
        {['start', 'end'].map((key, i) => (
          <label key={key}>
            {i ? 'Saída' : 'Entrada'}
            <input
              name={key}
              required
              type="date"
              value={form[key] || ''}
              min={i && form.start ? addDays(form.start, 1) : todayISO()}
              max={addDays(todayISO(), 730)}
              onChange={change(key)}
            />
          </label>
        ))}
      </div>
      <label>
        Hóspedes
        <input
          type="number"
          required
          min="1"
          max={stay?.guests || 16}
          name="guests"
          value={form.guests || ''}
          onChange={change('guests')}
        />
      </label>
      {price && (
        <b>
          {price.nights} {price.nights === 1 ? 'noite' : 'noites'} · {money(price.total)}
        </b>
      )}
      <p>
        {r.id ? 'Alterações recalculam o total pelas tarifas atuais. ' : ''}A confirmação reserva as
        noites sem processar uma cobrança.
      </p>
    </>
  );
}
function Detail({ r, send, busy }) {
  const { users, stays, open, go, setPeriod, setScope, setProperty } = useAdmin();
  const { data: billing } = useFinance(true);
  const balance = billing?.accounts.find((a) => a.id === r.id);
  const today = todayISO();
  return (
    <>
      <h2>{stays[r.stayId].name}</h2>
      <p>
        {users[r.user].name} · {users[r.user].email}
        <br />
        {users[r.user].phone}
      </p>
      <p>
        {br(r.start)} a {br(r.end)} · {r.guests} {r.guests === 1 ? 'pessoa' : 'pessoas'}
      </p>
      <b>
        {money(r.total)} · {status(r)}
      </b>
      <p>Código {r.id}</p>
      {balance && (
        <button
          type="button"
          onClick={() => {
            setScope(stays[r.stayId].demo ? 'exemplos' : 'reais');
            setProperty(String(r.stayId));
            setPeriod([r.start, r.start]);
            go('financeiro');
          }}
        >
          {balance.status} · {cash(balance.received)} liquidados · Ver financeiro
        </button>
      )}
      {[
        ['arrival', 'Entrada'],
        ['departure', 'Saída'],
      ].map(
        ([k, label]) =>
          r[k] && (
            <p key={k}>
              {label} registrada em{' '}
              {new Date(r[k]).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
            </p>
          ),
      )}
      {!r.cancelled && !r.departure && (
        <div className="controls">
          {!r.arrival && r.start >= today && (
            <>
              <button type="button" onClick={() => open({ type: 'booking', id: r.id })}>
                Editar reserva
              </button>
              <button
                className="danger"
                type="button"
                onClick={() => open({ type: 'cancel', id: r.id })}
              >
                Cancelar reserva
              </button>
            </>
          )}
          {(r.arrival || (r.start <= today && r.end > today)) && (
            <button
              type="button"
              disabled={busy}
              className="primary"
              onClick={() =>
                send('admin/bookings', { mode: r.arrival ? 'departure' : 'arrival', id: r.id })
              }
            >
              Registrar {r.arrival ? 'check-out' : 'check-in'}
            </button>
          )}
        </div>
      )}
      {r.arrival && !r.departure && (
        <p>A saída antecipada mantém as noites contratadas e o valor original.</p>
      )}
    </>
  );
}
export function Editor({ type, id }) {
  const {
    page,
    open,
    users,
    stays,
    data,
    refresh,
    setNotice,
    site,
    property,
    setPeriod,
    setScope,
    setProperty,
    go,
  } = useAdmin();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const r = data.bookings.find((r) => r.id === id);
  const [draft, setDraft] = useState(
    () => (type === 'booking' && r) || { guests: 1, stayId: Number(property) },
  );
  const close = () => {
    if (!busy) open(null);
  };
  const [invite, setInvite] = useState(null);
  const title = {
    invite: id ? 'Renovar convite' : page === 'proprietarios' ? 'Novo proprietário' : 'Novo hóspede',
    booking: id ? 'Editar reserva' : 'Nova reserva',
    detail: 'Detalhes da reserva',
    cancel: 'Cancelar reserva',
    person: 'Gerenciar conta',
    listing: 'Editar imóvel',
  }[type];
  async function send(route, payload) {
    setBusy(true);
    setError('');
    try {
      const result = await request(route, payload);
      await refresh();
      if (result.code) {
        setInvite(result.code);
        return;
      }
      open(null);
      setNotice('Alteração salva');
      if (type === 'booking') {
        setProperty('');
        setScope(stays[payload.stayId].demo ? 'exemplos' : 'reais');
        setPeriod([payload.start, addDays(payload.start, 29)]);
        go('reservas');
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e) {
    e.preventDefault();
    if (busy) return;
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (type === 'invite') return send('admin/invite', { ...f, id, host: page === 'proprietarios' });
    if (type === 'person')
      return send('admin/people', {
        ...f,
        id,
        disabled: !!f.disabled,
        admin: site.user.id === id || !!f.admin,
      });
    if (type === 'listing')
      return send('admin/listings', {
        ...f,
        id,
        paused: !!f.paused,
        price: +f.price,
        cleaning: +f.cleaning,
        guests: +f.guests,
        owner: +f.owner || null,
      });
    if (type === 'cancel') return send('admin/bookings', { id, mode: 'cancel', reason: f.reason });
    if (type === 'booking')
      return send('admin/bookings', {
        ...draft,
        id,
        mode: id ? 'edit' : 'create',
        total: quote(stays[draft.stayId], draft.start, draft.end)?.total,
      });
  }
  if (invite)
    return (
      <Modal kind="ops editbox" title="Convite criado" close={close}>
        <p>
          Envie este código em particular à pessoa cadastrada. Em Entrar, ela deve escolher “Tenho um
          convite” e definir a própria senha.
        </p>
        <input
          aria-label="Código de convite"
          readOnly
          value={invite}
          onFocus={(e) => e.target.select()}
        />
        <p>O código vale por 7 dias e só aparece agora. É possível renová-lo no cadastro.</p>
        <button onClick={close}>Concluir</button>
      </Modal>
    );
  return (
    <Modal kind="ops editbox" title={title} close={close}>
      <form onSubmit={submit}>
        {type === 'invite' &&
          (id ? (
            <p>O código anterior de {users[id].name} será invalidado.</p>
          ) : (
            <>
              <label>
                Nome
                <input name="name" required minLength="2" maxLength="70" />
              </label>
              <label>
                E-mail
                <input name="email" type="email" required maxLength="254" />
              </label>
              <label>
                Telefone
                <input name="phone" type="tel" maxLength="30" />
              </label>
              <p>
                O cadastro poderá receber reservas desde já. Você receberá um código para compartilhar
                com a pessoa.
              </p>
            </>
          ))}
        {type === 'detail' && <Detail r={r} send={send} busy={busy} />}
        {type === 'booking' && <Booking r={draft} setDraft={setDraft} />}
        {type === 'person' && <Person p={users[id]} />}
        {type === 'listing' && <Listing stay={stays[id]} />}
        {type === 'cancel' && (
          <>
            <p>
              {users[r.user].name} · {stays[r.stayId].name} · {br(r.start)} a {br(r.end)}. As noites
              serão liberadas.
            </p>
            <label>
              Motivo do cancelamento
              <textarea name="reason" minLength="3" required maxLength="300" />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {type !== 'detail' && (
          <div className="controls">
            <button type="button" onClick={close}>
              Voltar
            </button>
            <button className={type === 'cancel' ? 'danger' : 'primary'} disabled={busy}>
              {busy
                ? 'Salvando…'
                : type === 'invite'
                  ? 'Gerar convite'
                  : type === 'cancel'
                    ? 'Confirmar cancelamento'
                    : type === 'booking' && !id
                      ? 'Confirmar reserva'
                      : 'Salvar alterações'}
            </button>
          </div>
        )}
      </form>
    </Modal>
  );
}
