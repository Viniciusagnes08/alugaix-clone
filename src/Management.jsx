import { useFinance, cash } from './Payments';
import React, { useEffect, useState } from 'react';
import { CalendarDays, Search, Pencil, ChevronRight } from 'lucide-react';
import { moduleOptions, useAdmin } from './Admin';
import { request, Modal } from './Store';
import { money } from './data';
import { todayISO, addDays } from './rules';
import { br, status } from './reports';
import { houseOf } from './policies';
import CouponDesk from './CouponDesk';
import { conditions } from './PriceLines';
import { placeName, todayAt } from './places';
import { arrival, leaving, policyNames, policyOf } from './HouseRules';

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
      options={['Em análise', 'Publicado', 'Pausado']}
      columns={['Imóvel', 'Proprietário', 'Capacidade', 'Diária', 'Situação', 'Ações']}
      rows={data.listings
        .filter(
          (s) =>
            match(s.name, s.city, users[s.owner]?.name) &&
            (!stage || stage === (s.review ? 'Em análise' : s.paused ? 'Pausado' : 'Publicado')),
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
              <Badge off={s.paused}>{s.review ? 'Em análise' : s.paused ? 'Pausado' : 'Publicado'}</Badge>
            </td>
            <td>
              <div className="controls">
                <button className={s.review ? 'primary' : ''} onClick={() => open({ type: 'listing', id: s.id })}>
                  <Pencil size={14} />
                  {s.review ? 'Revisar' : 'Editar'}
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
function ModulePicker({selected,setSelected}) {
  return <fieldset className="module-picker">
            <legend>Módulos permitidos · {selected.length} de {moduleOptions.length}</legend>
            <p>Selecione pelo menos um módulo. A gestão de permissões permanece exclusiva do master.</p>
            <div className="controls">
              <button type="button" onClick={() => setSelected(moduleOptions.map(([k])=>k))}>Selecionar todos</button>
              <button type="button" onClick={() => setSelected([])}>Limpar</button>
            </div>
            <div className="module-list">
              {moduleOptions.map(([key,label]) => <label key={key} className="check">
                <input type="checkbox" name="modules" value={key} checked={selected.includes(key)}
                  onChange={e => setSelected(e.target.checked ? [...selected,key] : selected.filter(k=>k!==key))} />
                {label}
              </label>)}
            </div>
            <p>Visão geral, Faturamento e Relatórios incluem valores de reservas. Financeiro permite operar pagamentos e repasses.</p>
          </fieldset>;
}

const moduleNames = keys => moduleOptions.filter(([k])=>keys.includes(k)).map(([,label])=>label).join(' · ');

export function Profiles() {
  const { data, open, refresh, setNotice, site } = useAdmin();
  const [draft,edit] = useState(null);
  const [error,warn] = useState('');
  const [busy,setBusy] = useState(false);
  if (!site.user.master) return null;
  const members = id => data.people.filter(p=>p.profileId===id);
  const start = item => { warn(''); edit(item); };
  async function save(remove = false) {
    if (busy) return;
    const n = draft.id ? members(draft.id).length : 0;
    if (remove && !window.confirm('Excluir o perfil “' + draft.name + '”?')) return;
    if (!remove && !draft.modules.length) return warn('Selecione pelo menos um módulo.');
    const previous = data.profiles.find(x=>x.id===draft.id);
    if (n && moduleNames(previous?.modules || []) !== moduleNames(draft.modules) &&
        !window.confirm('Aplicar a nova seleção a ' + n + ' conta(s)? As sessões vinculadas serão encerradas.')) return;
    setBusy(true);
    warn('');
    try {
      await request('admin/profiles',{...draft,remove});
      await refresh();
      edit(null);
      setNotice(remove ? 'Perfil excluído' : 'Perfil salvo');
    } catch(e) { warn(e.message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="profiles-top">
      <p>Defina os módulos uma vez e vincule o perfil a várias contas. Só o master pode alterar permissões.</p>
      <button className="primary" onClick={()=>start({name:'',modules:[]})}>Criar perfil</button>
    </div>
    {!data.profiles.length && <section className="box quiet">
      <b>Crie o primeiro perfil da equipe</b>
      <p>Por exemplo, crie “Recepção” com Operação de hoje, Reservas e Hóspedes.</p>
    </section>}
    <div className="profile-grid">
      {data.profiles.map(profile=>{
        const linked = members(profile.id);
        return <section className="box profile-item" key={profile.id}>
          <header><h2>{profile.name}</h2><button onClick={()=>start(profile)}>Editar</button></header>
          <div className="profile-body">
            <b>{profile.modules.length} de {moduleOptions.length} módulos</b>
            <div className="profile-tags">{moduleOptions.filter(([k])=>profile.modules.includes(k)).map(([k,label])=>
              <span key={k}>{label}</span>)}</div>
            <details>
              <summary>{linked.length} {linked.length===1?'usuário vinculado':'usuários vinculados'}</summary>
              {linked.map(p=><button key={p.id} onClick={()=>open({type:'person',id:p.id})}>{p.name} · {p.email}</button>)}
            </details>
            <form onSubmit={e=>{
              e.preventDefault();
              open({type:'person',id:Number(e.currentTarget.elements.person.value),preset:profile.id});
              e.currentTarget.reset();
            }}>
              <select name="person" aria-label={'Vincular a '+profile.name} defaultValue="" required>
                <option value="" disabled>Selecionar usuário</option>
                {data.people.filter(p=>!p.master && !p.pending && !p.disabled && p.profileId!==profile.id).map(p=>
                  <option key={p.id} value={p.id}>{p.name} · {p.email}</option>)}
              </select>
              <button>Vincular</button>
            </form>
          </div>
        </section>;
      })}
    </div>
    {draft && <Modal kind="ops editbox" title={draft.id?'Editar perfil':'Criar perfil'} close={()=>{if(!busy)edit(null)}}>
      <form onSubmit={e=>{e.preventDefault();save();}}>
        <label>Nome do perfil
          <input required minLength={2} maxLength={60} placeholder="Ex. Recepção" value={draft.name}
            onChange={e=>edit({...draft,name:e.target.value})}/>
        </label>
        <ModulePicker selected={draft.modules} setSelected={modules=>edit({...draft,modules})}/>
        {draft.id && members(draft.id).length>0 && <p>Para excluir, desvincule as contas deste perfil primeiro.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="controls">
          {draft.id && <button type="button" className="danger" disabled={busy || !!members(draft.id).length}
            onClick={()=>save(true)}>Excluir perfil</button>}
          <button type="button" disabled={busy} onClick={()=>edit(null)}>Cancelar</button>
          <button className="primary" disabled={busy}>Salvar perfil</button>
        </div>
      </form>
    </Modal>}
  </>;
}

export function UserDirectory() {
  const { data, site, match, stage, setStage, open, search, go } = useAdmin();
  const [role, setRole] = useState('');
  const all = data.people;
  const statusOf = p => p.disabled ? 'Suspensa' : p.pending ? 'Convite pendente' : 'Ativa';
  const groups = [
    ['Todos', all],
    ['Administradores', all.filter(p => p.admin)],
    ['Usuários comuns', all.filter(p => !p.admin)],
  ];
  const people = (groups.find(([key]) => key === role) || groups[0])[1];
  const rows = people.filter(p => match(p.name, p.email, p.phone) && (!stage || statusOf(p) === stage));
  return <>
    <div className="access-tabs" role="group" aria-label="Filtrar por acesso">
      {!!site.user.master && <button onClick={()=>go('perfis')}>Perfis de acesso</button>}
      {groups.map(([label, accounts]) => (
        <button key={label} aria-pressed={(role || 'Todos') === label}
          onClick={() => { setRole(label); search(''); setStage(''); }}>
          {label} <b>{accounts.length}</b>
        </button>
      ))}
    </div>
    <Grid placeholder="Nome, e-mail ou telefone"
      options={['Ativa', 'Convite pendente', 'Suspensa']}
      columns={['Usuário', 'E-mail', 'Acesso', 'Situação', 'Ações']}
      empty="Nenhuma conta encontrada para estes filtros."
      rows={rows.map(p => (
        <tr key={p.id}>
          <td><b>{p.name}{site.user.id === p.id ? ' (você)' : ''}</b><small>{p.phone}</small></td>
          <td style={{ overflowWrap: 'anywhere' }}>{p.email}</td>
          <td>{p.master ? 'Administrador master' : p.admin ? 'Administrador' : 'Comum'}
            {p.admin && site.user.master ? <small>{!p.master && (data.profiles.find(x=>x.id===p.profileId)?.name || 'Individual') + ' · '}{p.master ? 'Todos os módulos' : p.modules.length + (p.modules.length === 1 ? ' módulo' : ' módulos')}</small> : null}</td>
          <td><Badge off={p.disabled}>{statusOf(p)}</Badge></td>
          <td>{p.admin && !site.user.master ? 'Protegido' : <button aria-label={'Gerenciar ' + p.email} onClick={() => open({ type: 'person', id: p.id })}>
            Gerenciar <ChevronRight size={14} />
          </button>}</td>
        </tr>
      ))} />
    <p className="method">Somente o administrador master pode conceder acesso ao painel e escolher os módulos de cada administrador. Alterações de acesso ficam registradas em Atividade.</p>
  </>;
}

export function People() {
  const { page, data, match, stage, open, site } = useAdmin();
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
                  {p.master ? 'Administrador master' : p.admin ? 'Administrador' : p.host || properties.length ? 'Proprietário' : 'Hóspede'}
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
                {p.admin && !site.user.master ? 'Protegido' : <button onClick={() => open({ type: 'person', id: p.id })}>
                  Gerenciar
                  <ChevronRight size={14} />
                </button>}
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
function Person({ p, preset }) {
  const { site, data, open, stays } = useAdmin();
  const own = site.user.id === p.id;
  const [selected,setSelected] = useState(p.modules || []);
  const master = !!site.user.master;
  const [suspended, setSuspended] = useState(!!p.disabled);
  const [admin, setAdmin] = useState(!!p.admin || !!preset);
  const [profileId,pick] = useState(preset || p.profileId || '');
  const profile = data.profiles?.find(x=>x.id===Number(profileId));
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
        <p>Administrador master · Você tem acesso a todos os módulos. Seu acesso está protegido.</p>
      ) : (
        <>
          {master && <label className="check">
            <input name="admin" disabled={!!p.pending || suspended} type="checkbox"
              checked={admin} onChange={e => setAdmin(e.target.checked)} />
            Administrador do painel
          </label>}
          {master && admin && <>
            <label>Perfil de acesso
              <select name="profileId" value={profileId} onChange={e=>pick(e.target.value)}>
                <option value="">Permissões individuais</option>
                {data.profiles.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
                {profileId && !profile && <option value={profileId}>Perfil indisponível</option>}
              </select>
            </label>
            {profileId ? <p>{profile ? moduleNames(profile.modules) : 'Escolha um perfil válido.'}</p> :
              <ModulePicker selected={selected} setSelected={setSelected}/>}
          </>}
          {site.user.modules.includes('usuarios') ? <label className="check">
            <input name="disabled" type="checkbox" checked={suspended}
              onChange={e => { setSuspended(e.target.checked); if (e.target.checked) setAdmin(false); }} />
            Suspender acesso à conta
          </label> : suspended && <input type="hidden" name="disabled" value="1" />}
          {!!p.pending && <p>A pessoa precisa aceitar o convite antes de receber acesso administrativo.</p>}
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
      {stay.review && (
        <p className="review-hint">
          <b>Anúncio aguardando aprovação.</b> Confira fotos, endereço, textos e preço antes de publicar.
        </p>
      )}
      <div className="review-photos">
        {stay.photos.map((src, i) => (
          <img key={src} src={src} alt={'Foto ' + (i + 1)} loading="lazy" />
        ))}
      </div>
      <p>
        {placeName(stay)} · {stay.rooms} quarto(s) · {stay.beds} cama(s) · {stay.baths} banheiro(s)
        <br />
        {stay.features.join(' · ') || 'Sem comodidades'}
        <br />
        <a
          target="_blank"
          rel="noreferrer"
          href={`https://www.openstreetmap.org/?mlat=${stay.lat}&mlon=${stay.lng}#map=16/${stay.lat}/${stay.lng}`}
        >
          Ver localização no mapa
        </a>
      </p>
      <p>
        {arrival(houseOf(stay.house))} · {leaving(houseOf(stay.house))} · Cancelamento {policyNames[policyOf(stay)]}
        {conditions(stay).length > 0 && (
          <>
            <br />
            {conditions(stay).join(' · ')}
          </>
        )}
        {stay.weekend > 0 && ' · Sexta e sábado ' + money(stay.weekend)}
        {stay.house?.note && (
          <>
            <br />
            {stay.house.note}
          </>
        )}
      </p>
      <a className="button-link full-edit" href={'/anunciar/editar/' + stay.id + '?de=admin'}>
        <Pencil size={15} /> Editar fotos, endereço e comodidades
      </a>
      <label>
        Nome do imóvel
        <input name="name" defaultValue={stay.name} required minLength="2" maxLength="100" />
      </label>
      <label>
        Descrição
        <textarea name="description" defaultValue={stay.description} rows="5" maxLength="2500" />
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
      <p>A conta vinculada poderá editar o anúncio, alterar tarifas e bloquear o calendário.</p>
      {!stay.review && (
        <>
          <label className="check">
            <input type="checkbox" name="paused" defaultChecked={!!stay.paused} />
            Pausar novas reservas
          </label>
          <p>A pausa oculta o imóvel das buscas e mantém as reservas existentes.</p>
        </>
      )}
    </>
  );
}
function Booking({ r, setDraft }) {
  const { data, stays } = useAdmin();
  const [form, set] = useState(r),
    [price, setPrice] = useState(null);
  const stay = stays[form.stayId];
  // The server works out the price, because a booking may carry a coupon with limits of its own.
  const query = stay && form.end > form.start ? new URLSearchParams({ stay: form.stayId, start: form.start, end: form.end, guests: form.guests || 1, booking: r.id || '' }).toString() : '';
  useEffect(() => {
    let live = true;
    const put = (value) => {
      setPrice(value);
      setDraft((d) => ({ ...d, total: value?.total }));
    };
    if (!query) return put(null);
    request('admin/price?' + query)
      .then((x) => live && put(x.price))
      .catch(() => live && put(null));
    return () => {
      live = false;
    };
  }, [query]);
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
              min={i && form.start ? addDays(form.start, 1) : todayAt(stay)}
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
          {price.coupon && ' · com o cupom ' + price.coupon.code}
          {price.nights < (stay.minNights || 1) && ' · abaixo do mínimo de ' + stay.minNights + ' noites do anúncio'}
        </b>
      )}
      <p>
        {r.id ? 'Alterações recalculam o total pelas tarifas atuais. ' : ''}A confirmação reserva as
        noites sem processar uma cobrança.
      </p>
    </>
  );
}
// How much goes back when the team cancels: everything, what the policy says, or an agreed amount.
function RefundChoice({ id, preset }) {
  const [look, setLook] = useState(preset || null),
    [choice, setChoice] = useState(preset ? 'other' : 'all'),
    [problem, setProblem] = useState('');
  useEffect(() => {
    if (!preset) request('admin/bookings/' + id + '/cancellation').then(setLook).catch((e) => setProblem(e.message));
  }, []);
  if (problem) return <p role="alert">{problem}</p>;
  if (!look) return <p>Consultando pagamentos…</p>;
  if (!look.paid) return <p>{look.waiting ? 'Há um pagamento informado de ' + cash(look.waiting) + ' em conferência. Se ele cair, a devolução entra na fila do Financeiro.' : 'Nada foi pago, então não há o que devolver.'}</p>;
  const options = [
    ['all', 'Devolver tudo', look.paid],
    ...(look.byRule === look.paid ? [] : [['rule', 'Pela política ' + policyNames[look.policy], look.byRule]]),
    ['other', 'Outro valor'],
  ];
  return (
    <fieldset className="refund-choice">
      <legend>Quanto devolver dos {cash(look.paid)} pagos</legend>
      {!preset &&
        options.map(([key, text, value]) => (
          <label className="check" key={key}>
            <input type="radio" name="choice" checked={choice === key} onChange={() => setChoice(key)} />
            {text}
            {value !== undefined && ' · ' + cash(value)}
          </label>
        ))}
      {choice === 'other' ? (
        <label>
          Valor a devolver (R$)
          <input name="refund" type="number" required min="0" step=".01" max={look.paid / 100} defaultValue={(preset ? preset.refund : look.byRule) / 100} />
        </label>
      ) : (
        <input type="hidden" name="refund" value={(choice === 'all' ? look.paid : look.byRule) / 100} />
      )}
      <small>O que ficar com a reserva é repassado ao anfitrião, descontada a comissão. A devolução aparece em Financeiro para você fazer pelo banco.</small>
    </fieldset>
  );
}
function Detail({ r, send, busy }) {
  const { users, stays, open, go, can, setPeriod, setScope, setProperty } = useAdmin();
  const { data: billing } = useFinance(true);
  const balance = billing?.accounts.find((a) => a.id === r.id);
  const today = todayAt({ timezone: r.zone }),
    rules = houseOf(r.house);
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
        {r.total != null && money(r.total) + ' · '}{status(r)}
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
      <p>
        {arrival(rules)} · {leaving(rules)} · Cancelamento {policyNames[r.policy] || policyNames.flexible}
      </p>
      {[
        ['arrival', 'Entrada'],
        ['departure', 'Saída'],
      ].map(
        ([k, label]) =>
          r[k] && (
            <p key={k}>
              {label} registrada em{' '}
              {new Date(r[k]).toLocaleString('pt-BR', { timeZone: r.zone || 'America/Sao_Paulo' })}
            </p>
          ),
      )}
      {!r.cancelled && !r.departure && (
        <div className="controls">
          {can('reservas') && !r.arrival && r.start >= today && (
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
export function Editor({ type, id, preset }) {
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
  const [original] = useState(() => type === 'person' ? users[id] : null);
  const title = {
    invite: id ? 'Renovar convite' : page === 'usuarios' ? 'Convidar usuário' : page === 'proprietarios' ? 'Novo proprietário' : 'Novo hóspede',
    booking: id ? 'Editar reserva' : 'Nova reserva',
    detail: 'Detalhes da reserva',
    cancel: 'Cancelar reserva',
    settle: 'Mudar valor da devolução',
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
    if (type === 'person') {
      const admin = site.user.id === id || !!f.admin;
      const disabled = !!f.disabled;
      const profileId = admin && !original.master && f.profileId ? Number(f.profileId) : null;
      const profile = data.profiles?.find(x=>x.id===profileId);
      if (profileId && !profile) return setError('Escolha um perfil válido.');
      const modules = admin && !original.master && !profileId ? new FormData(e.currentTarget).getAll('modules') : undefined;
      if (modules && !modules.length) return setError('Selecione pelo menos um módulo.');
      const changes = [];
      if (profileId !== (original.profileId ?? null))
        changes.push(profile ? 'Vincular ao perfil ' + profile.name + ' — ' + moduleNames(profile.modules)
          : admin ? 'Trocar para permissões individuais' : 'Desvincular perfil');
      if (modules && JSON.stringify(modules) !== JSON.stringify(original.modules))
        changes.push('Módulos permitidos: ' + moduleOptions.filter(([k]) => modules.includes(k)).map(([,label]) => label).join(', '));
      if (admin !== !!original.admin) changes.push(admin
        ? 'Conceder acesso administrativo aos módulos selecionados'
        : 'Remover acesso administrativo');
      if (disabled !== !!original.disabled) changes.push(disabled ? 'Suspender a conta' : 'Reativar a conta');
      if (changes.length && !window.confirm(original.email + '\n\n' + changes.join('\n') +
          '\n\nAs sessões desta pessoa serão encerradas. Confirmar?')) return;
      return send('admin/people', { ...f, host: !!f.host, id, disabled, admin, modules, profileId, profileVersion:profile?.version, original });
    }
    if (type === 'listing')
      return send('admin/listings', {
        ...f,
        id,
        // Under review, only the approval button publishes; saving keeps it hidden.
        paused: stays[id].review ? e.nativeEvent.submitter?.value !== 'approve' : !!f.paused,
        price: +f.price,
        cleaning: +f.cleaning,
        guests: +f.guests,
        owner: +f.owner || null,
      });
    if (type === 'cancel' || type === 'settle')
      return send('admin/bookings', { id, mode: type, reason: f.reason, refund: f.refund === undefined ? undefined : Math.round(f.refund * 100) });
    if (type === 'booking')
      return send('admin/bookings', {
        ...draft,
        id,
        mode: id ? 'edit' : 'create',
        total: draft.total,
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
        {type === 'person' && <Person p={original} preset={preset} />}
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
            <RefundChoice id={r.id} />
          </>
        )}
        {type === 'settle' && (
          <>
            <p>
              {users[r.user].name} · {stays[r.stayId].name} · {br(r.start)} a {br(r.end)}
            </p>
            <RefundChoice id={r.id} preset={preset} />
            <label>
              Motivo da mudança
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
            {type === 'listing' && stays[id].review && (
              <button className="primary" value="approve" disabled={busy}>
                Aprovar e publicar
              </button>
            )}
            <button
              className={type === 'cancel' ? 'danger' : type === 'listing' && stays[id].review ? '' : 'primary'}
              disabled={busy}
            >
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

export function Contacts() {
  const { data, match, stage, refresh, setNotice } = useAdmin();
  const [busy, setBusy] = useState('');
  const rows = (data.contacts || []).filter(
    (m) =>
      match(m.name, m.email, m.body, m.topicLabel) &&
      (!stage || stage === (m.handled ? 'Respondida' : 'Pendente')),
  );
  async function mark(m) {
    setBusy(m.id);
    try {
      await request('admin/contact', { id: m.id, handled: !m.handled });
      await refresh();
      setNotice(m.handled ? 'Mensagem reaberta' : 'Mensagem marcada como respondida');
    } finally {
      setBusy('');
    }
  }
  return (
    <>
      <Grid
        placeholder="Nome, e-mail ou mensagem"
        options={['Pendente', 'Respondida']}
        columns={['Recebida', 'Contato', 'Assunto', 'Mensagem', 'Situação', 'Ações']}
        empty="Nenhuma mensagem de contato."
        rows={rows.map((m) => (
          <tr key={m.id}>
            <td>{new Date(m.created).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</td>
            <td>
              <span className="rowname">
                <span>
                  {m.name}
                  <small>
                    {m.email && <a href={'mailto:' + m.email}>{m.email}</a>}
                    {m.email && m.phone ? ' · ' : ''}
                    {m.phone}
                  </small>
                </span>
              </span>
            </td>
            <td>{m.topicLabel}</td>
            <td className="wrap">{m.body}</td>
            <td>
              <Badge off={m.handled}>{m.handled ? 'Respondida' : 'Pendente'}</Badge>
            </td>
            <td>
              <div className="controls">
                <a
                  className="button-link"
                  href={m.topic === 'whatsapp' && m.phone ? 'https://wa.me/' + m.phone.replace(/\D/g, '') : 'mailto:' + m.email + '?subject=' + encodeURIComponent('Vemora Host: ' + m.topicLabel)}
                >
                  Responder
                </a>
                <button disabled={busy === m.id} onClick={() => mark(m)}>
                  {m.handled ? 'Reabrir' : 'Marcar respondida'}
                </button>
              </div>
            </td>
          </tr>
        ))}
      />
      <p className="method">
        Mensagens do formulário público de contato. Responda pelo e-mail informado e marque como respondida.
      </p>
    </>
  );
}

export function Coupons() {
  const { data, setNotice } = useAdmin();
  return <CouponDesk path="admin/coupons" stays={data.listings.filter((s) => !s.demo)} say={setNotice} />;
}
