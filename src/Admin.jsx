import { turnOff } from './app';
import Logo from './Logo';
import { Automation } from './Automation';
import Today from './Today';
import { ClipboardList, Scale, TicketPercent, Workflow } from 'lucide-react';
import { SiteRules } from './SiteRules';
import { CashDesk } from './CashDesk';
import { Health, Outreach, Visits } from './Growth';
import { Footprints, HeartPulse, Megaphone } from 'lucide-react';
import { Banknote } from 'lucide-react';
import React, { createContext, useState, useEffect, useContext, useRef } from 'react';
import {
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Inbox,
  LayoutDashboard,
  CalendarRange,
  Building2,
  Users,
  BriefcaseBusiness,
  Wallet,
  ChartNoAxesCombined,
  History,
  CalendarCheck2,
  ArrowUpRight,
  RotateCw,
  LogOut,
  LockKeyhole,
  Menu,
  X,
  Plus,
  ChevronLeft,
  ChevronRight,
  Check,
} from 'lucide-react';
import { useSite, request, Modal } from './Store';
import { loginFor, Schedule } from './Account';
import { todayISO, addDays, nightsBetween, normalize } from './rules';
import { metrics, br } from './reports';
import { Overview, Calendar, Finance, Reports } from './Insights';
import { Coupons, Profiles, UserDirectory, People, Properties, Reservations, Activity, Editor, Contacts } from './Management';
import Safety from './Safety';
import './admin.css';

const pages = [
  ['inicio', 'Visão geral', LayoutDashboard, Overview],
  ['hoje', 'Operação de hoje', ClipboardList, Today],
  ['reservas', 'Reservas', CalendarCheck2, Reservations],
  ['ocupacao', 'Ocupação', CalendarRange, Calendar],
  ['imoveis', 'Imóveis', Building2, Properties],
  ['hospedes', 'Hóspedes', Users, People],
  ['proprietarios', 'Proprietários', BriefcaseBusiness, People],
  ['faturamento', 'Faturamento', Wallet, Finance],
  ['financeiro', 'Financeiro', Banknote, CashDesk],
  ['cupons', 'Cupons', TicketPercent, Coupons],
  ['relatorios', 'Relatórios', ChartNoAxesCombined, Reports],
  ['visitas', 'Visitas e procura', Footprints, Visits],
  ['automacoes', 'Automações', Workflow, Automation],
  ['usuarios', 'Usuários', ShieldCheck, UserDirectory],
  ['perfis', 'Perfis de acesso', KeyRound, Profiles],
  ['contatos', 'Contatos', Inbox, Contacts],
  ['seguranca', 'Segurança', ShieldAlert, Safety],
  ['regras', 'Termos e empresa', Scale, SiteRules],
  ['divulgacao', 'Divulgação', Megaphone, Outreach],
  ['saude', 'Saúde do sistema', HeartPulse, Health],
  ['atividade', 'Atividade', History, Activity],
];
export const moduleOptions = pages.filter(([k])=>!['perfis','contatos','regras','cupons','seguranca','visitas','divulgacao','saude'].includes(k)).map(([key,label]) => [key,label]);
const Context = createContext(null);
export const useAdmin = () => useContext(Context);
const date = new Date(todayISO() + 'T12:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
function month(shift = 0) {
  const at = (offset, day) =>
    iso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, day)));
  return [at(shift, 1), at(shift + 1, 0)];
}
function Gate({ user, refresh, navigate, path }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function activate(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await request('admin/activate', { code: e.currentTarget.code.value.trim() });
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="ops gate">
      <div className="gatebox">
        <a href="/" className="wordmark">
          <Logo height={28} />
        </a>
        <LockKeyhole size={30} />
        <h1>Área administrativa</h1>
        {user ? (
          <>
            <p>
              Olá, {user.name}. Esta conta ainda não tem acesso ao painel. Solicite a permissão a um
              administrador.
            </p>
            <details open>
              <summary>Configurar o primeiro administrador</summary>
              <form onSubmit={activate}>
                <p>
                  Use o código do arquivo local <b>ativar-admin.txt</b> para ativar a conta{' '}
                  <b>{user.email}</b>.
                </p>
                <label>
                  Código de uso único
                  <input name="code" type="password" autoComplete="off" required />
                </label>
                <button className="primary" disabled={busy}>
                  Ativar administração
                </button>
              </form>
            </details>
          </>
        ) : (
          <>
            <p>
              Entre com a sua conta para gerenciar imóveis, hóspedes e reservas. No primeiro acesso, crie
              sua conta e use o código local de ativação.
            </p>
            <button className="primary" onClick={() => navigate(loginFor(path))}>
              Entrar ou criar conta <ArrowUpRight size={17} />
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <a href="/">Voltar ao site</a>
      </div>
    </main>
  );
}
export default function Admin({ path, navigate }) {
  const site = useSite();
  if (site.user?.admin && !site.user.modules?.length)
    return <main className="container simple-page">Nenhum módulo liberado. Consulte o administrador master. <a href="/">Voltar ao site</a></main>;
  return site.user?.admin ? (
    <Dashboard key={site.user.id} path={path} site={site} navigate={navigate} />
  ) : (
    <Gate {...site} navigate={navigate} path={path} />
  );
}
function Dashboard({ site, path, navigate }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const [modal, open] = useState(null),
    [show, setShow] = useState(false),
    [notice, setNotice] = useState('');
  const [period, setPeriod] = useState(() => month()),
    [property, setProperty] = useState(''),
    [scope, setScope] = useState('');
  const [query, search] = useState(''),
    [stage, setStage] = useState('');
  const seq = useRef(0);
  const tab = new URLSearchParams(path.split('?')[1]).get('aba');
  const can = key => ['perfis','regras','divulgacao','saude'].includes(key) ? !!site.user.master
    : key === 'seguranca' ? site.user.modules.includes('imoveis')
    : key === 'visitas' ? site.user.modules.includes('relatorios')
    : key === 'cupons' ? site.user.modules.includes('financeiro')
    : key === 'contatos' ? ['usuarios','hospedes','proprietarios'].some(k => site.user.modules.includes(k))
    : site.user.modules.includes(key);
  const visible = pages.filter(([k]) => can(k));
  const waiting = site.list.filter((s) => s.review).length;
  const [page, title, , Page] = visible.find(([k]) => k === tab) || visible[0];
  const timed = ['inicio', 'reservas', 'ocupacao', 'faturamento', 'financeiro', 'relatorios'].includes(
    page,
  );
  async function load() {
    const id = ++seq.current;
    setLoading(true);
    try {
      const res = await request('admin?module=' + page);
      if (id === seq.current) {
        setData(res);
        setScope((s) => s || (res.listings.some((s) => !s.demo) ? 'reais' : 'exemplos'));
        setError('');
      }
    } catch (e) {
      if (id === seq.current) {
        setError(e.message);
        setData(null);
        open(null);
        await site.refresh();
      }
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }
  async function refresh() {
    await Promise.all([site.refresh(), load()]);
  }
  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 60000);
    return () => { clearInterval(t); seq.current++; };
  }, [page]);
  useEffect(() => {
    search('');
    setStage('');
    setShow(false);
    open(null);
    document.title = title + ' · Vemora Host';
  }, [page]);
  useEffect(() => {
    const saved = new URLSearchParams(path.split('?')[1]).get('salvo');
    if (!saved) return;
    setNotice(saved === 'novo' ? 'Anúncio publicado' : 'Anúncio salvo');
    navigate('/admin?aba=' + page, true);
  }, [path]);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => setNotice(''), 4000);
      return () => clearTimeout(id);
    }
  }, [notice]);
  const go = (k) => {
    if (!can(k)) return setNotice('Módulo sem acesso');
    setShow(false);
    navigate('/admin?aba=' + k);
  };
  if (!data)
    return (
      <div className="ops gate">
        <div className="gatebox">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button onClick={refresh}>Tentar de novo</button>
              <a href="/">Voltar ao site</a>
            </>
          ) : (
            'Carregando painel…'
          )}
        </div>
      </div>
    );
  const { people, listings, bookings } = data;
  const byId = (items) => Object.fromEntries(items.map((x) => [x.id, x]));
  const users = byId(people),
    stays = byId(listings);
  const pool = listings.filter((s) => scope === 'todos' || !!s.demo === (scope === 'exemplos'));
  const selected = pool.filter((s) => !property || s.id === Number(property));
  const [start, last] = period;
  const valid =
    start.length === 10 &&
    last.length === 10 &&
    start >= '1900-01-01' &&
    last <= '9998-12-31' &&
    start <= last &&
    nightsBetween(start, last) < 366;
  const report = timed && valid ? metrics(selected, bookings, start, last) : null;
  const match = (...values) => normalize(values.join(' ')).includes(normalize(query));
  const actions = {
    usuarios: ['Convidar usuário', () => open({ type: 'invite' })],
    hospedes: ['Novo hóspede', () => open({ type: 'invite' })],
    proprietarios: ['Novo proprietário', () => open({ type: 'invite' })],
    reservas: ['Nova reserva', () => open({ type: 'booking' })],
    imoveis: ['Cadastrar imóvel', () => navigate('/anunciar/novo?de=admin')],
  };
  const context = {
    page,
    data,
    users,
    stays,
    period,
    selected,
    report,
    site,
    query,
    search,
    stage,
    setStage,
    match,
    go,
    can,
    open: item => {
      const needs = { booking:'reservas',cancel:'reservas',settle:'financeiro',listing:'imoveis',schedule:'imoveis' };
      if (item && ((needs[item.type] && !can(needs[item.type])) ||
          (item.type === 'detail' && !can('hoje') && !can('reservas'))))
        return setNotice('Módulo sem acesso');
      open(item);
    },
    refresh,
    setNotice,
    scope,
    property,
    setPeriod,
    setScope,
    setProperty,
  };
  function step(by) {
    const m =
      (+start.slice(0, 4) - date.getUTCFullYear()) * 12 + (+start.slice(5, 7) - 1 - date.getUTCMonth());
    const [a, b] = month(m);
    const days = nightsBetween(start, last) + 1;
    setPeriod(a === start && b === last ? month(m + by) : period.map((d) => addDays(d, days * by)));
  }
  return (
    <Context.Provider value={context}>
      <div className={'ops workspace ' + (show ? 'show-side' : '')}>
        {show && (
          <button className="sideback" aria-label="Fechar navegação" onClick={() => setShow(false)} />
        )}
        <aside className="rail">
          <div className="brandline">
            <a className="wordmark" href="/">
              <Logo height={28} />
            </a>
            <button className="compact" onClick={() => setShow(false)} aria-label="Fechar menu">
              <X />
            </button>
          </div>
          <nav>
            {visible.map(([k, label, Icon], i) => (
              <React.Fragment key={k}>
                {k === 'usuarios' && <div className="group-name">Administração</div>}
                {['inicio', 'faturamento'].includes(k) && <div className="group-name">{i ? 'Análise' : 'Operação'}</div>}
                <button aria-current={page === k ? 'page' : undefined} onClick={() => go(k)}>
                  <Icon size={18} />
                  {label}
                  {k === 'imoveis' && waiting > 0 && <span className="count" title="Anúncios aguardando aprovação">{waiting}</span>}
                </button>
              </React.Fragment>
            ))}
          </nav>
          <div className="rail-end">
            <a href="/">
              Abrir site <ArrowUpRight size={17} />
            </a>
            <div>
              <span className="avatar">{site.user.name[0]}</span>
              <span>
                <b>{site.user.name}</b>
                <small>{site.user.master ? 'Administrador master' : 'Administrador'}</small>
              </span>
              <button
                aria-label="Sair da conta"
                onClick={async () => {
                  try {
                    await turnOff().catch(() => {});
                    await request('logout', {});
                    await site.refresh();
                    navigate('/');
                  } catch {
                    setNotice('Não foi possível sair. Tente de novo.');
                  }
                }}
              >
                <LogOut size={17} />
              </button>
            </div>
          </div>
        </aside>
        <main className="desk">
          <header className="heading">
            <button className="compact" onClick={() => setShow(true)} aria-label="Abrir menu">
              <Menu />
            </button>
            <h1>{page === 'hoje' ? <>Operação <i>de hoje</i></> : title}</h1>
            <button className="reload" aria-label="Atualizar dados" disabled={loading} onClick={refresh}>
              <RotateCw size={16} />
            </button>
            {actions[page] && (
              <button className="primary" onClick={actions[page][1]}>
                <Plus size={16} />
                {actions[page][0]}
              </button>
            )}
          </header>
          {(timed || page === 'hoje') && (
            <>
              <section className="rangebar">
                {page === 'hoje' ? (
                  <strong className="today-date">
                    {new Date(todayISO() + 'T12:00:00').toLocaleDateString('pt-BR', {
                      weekday: 'long', day: 'numeric', month: 'long',
                    })}
                  </strong>
                ) : <>
                <div className="interval">
                  <button disabled={!valid} onClick={() => step(-1)} aria-label="Período anterior">
                    <ChevronLeft size={16} />
                  </button>
                  {period.map((d, i) => (
                    <React.Fragment key={i}>
                      {!!i && <span>até</span>}
                      <input
                        aria-label={i ? 'Fim' : 'Início'}
                        type="date"
                        min="1900-01-01"
                        max="9998-12-31"
                        value={d}
                        onChange={(e) => setPeriod(period.map((v, j) => (i === j ? e.target.value : v)))}
                      />
                    </React.Fragment>
                  ))}
                  <button disabled={!valid} onClick={() => step(1)} aria-label="Próximo período">
                    <ChevronRight size={16} />
                  </button>
                </div>
                <button onClick={() => setPeriod(month())}>Este mês</button>
                </>}
                <select
                  aria-label="Origem"
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value);
                    setProperty('');
                  }}
                >
                  <option value="reais">Cadastrados</option>
                  <option value="exemplos">Exemplos</option>
                  <option value="todos">Todos os anúncios</option>
                </select>
                <select
                  aria-label="Imóvel"
                  value={property}
                  onChange={(e) => setProperty(e.target.value)}
                >
                  <option value="">Todos os imóveis</option>
                  {pool.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </section>
              {scope !== 'reais' && page !== 'hoje' && (
                <p className="hint">
                  {scope === 'exemplos' ? 'Somente imóveis de exemplo.' : 'Inclui imóveis de exemplo.'}{' '}
                  Os exemplos servem para simulação.
                </p>
              )}
              {timed && <div className="print-only">
                {br(start)} a {br(last)} · {scope} ·{' '}
                {property ? stays[property]?.name : 'Todos os imóveis'}
              </div>}
            </>
          )}
          {timed && !valid ? <p role="alert">Escolha um intervalo válido de até 366 dias.</p> : <Page />}
        </main>
        {modal &&
          (modal.type === 'schedule' ? (
            <Modal title="Calendário e tarifas" close={() => open(null)} kind="ops editor">
              <Schedule
                selectedDay={modal.date}
                stay={stays[modal.id]}
                adminData={data}
                onRefresh={refresh}
              />
            </Modal>
          ) : (
            <Editor key={modal.type + modal.id} {...modal} />
          ))}
        {notice && (
          <div className="toast" role="status">
            <Check size={16} />
            {notice}
          </div>
        )}
      </div>
    </Context.Provider>
  );
}
