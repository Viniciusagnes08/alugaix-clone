import { GuestCenter, TripExtras, useMessages } from './GuestCenter';
import {LayoutDashboard,CalendarCheck,Compass,Wallet,Heart,MessageCircle,Search} from 'lucide-react';
import Chat from './Chat';
import './host.css';
import { cash, GuestBill, useFinance } from './Payments';
import React, { useState } from 'react';
import { useSite, Modal } from './Store';
import { readRequests, removeRequest, nightsBetween } from './booking';
import { money } from './data';
import { Approx } from './Currency';
import { br } from './reports';
import { placeName, todayAt } from './places';
import CancelTrip from './CancelTrip';
import { arrival, leaving, policyNames } from './HouseRules';
const full = (s) => br(s);
const tabs=[
  ['inicio','Visão geral',LayoutDashboard],['reservas','Reservas',CalendarCheck],['viagens','Viagens',Compass],
  ['pagamentos','Pagamentos',Wallet],['favoritos','Favoritos',Heart],['mensagens','Mensagens',MessageCircle]
];
export default function Trips({ path, navigate, upcoming = false, Card }) {
  const { user, mine, refresh, list, likes, localLikes, unread, toggle } = useSite();
  const [sim, setSim] = useState(readRequests),
    [selected, setSelected] = useState(null);
  const { data: finance, error: financeError, load } = useFinance(false, mine);
  const messages = useMessages(false, user ? mine : null);
  const created = new URLSearchParams(path.split('?')[1]).get('nova');
  const section=path.split('?')[0];
  const requested=new URLSearchParams(path.split('?')[1]).get('aba');
  const tab=!user||created?'reservas':section==='/favoritos'?'favoritos':upcoming||section==='/viagens'?'viagens':
    tabs.find(([k])=>k===requested)?.[0]||'inicio';
  const [filter,choose]=useState(created&&sim.some(r=>r.id===created)?'local':'');
  const go=k=>navigate('/viajante?aba='+k);
  const dayOf=r=>r.zone?todayAt({timezone:r.zone}):todayAt(list.find(s=>s.id===r.stayId));
  const active=r=>!r.cancelled&&!r.departure&&r.end>=dayOf(r);
  const next=mine.filter(active).sort((a,b)=>a.start.localeCompare(b.start));
  const past=mine.filter(r=>!r.cancelled&&!active(r)).sort((a,b)=>b.end.localeCompare(a.end));
  const local=sim.map(r=>({...r,local:true}));
  const rows=!user?local:tab==='inicio'?next.slice(0,1):tab==='viagens'?(filter==='past'?past:next):
    tab==='reservas'?({active:next,past,cancelled:mine.filter(r=>r.cancelled),local}[filter]||mine):[];
  const accounts=(finance?.accounts||[]).filter(a=>mine.some(r=>r.id===a.id));
  const example=a=>['demo','sandbox'].includes(a.mode)||list.find(s=>s.id===mine.find(r=>r.id===a.id)?.stayId)?.demo;
  const sum=k=>finance?cash(accounts.filter(a=>!example(a)).reduce((n,a)=>n+a[k],0)):'—';
  const summary=tab==='inicio'?[['Viagens atuais e próximas',next.length],['Saldo a pagar',sum('due')],['Imóveis favoritos',likes.length],['Mensagens não lidas',unread?.guest||0]]:
    [['Pagamentos feitos',sum('received')],['Em compensação',sum('confirmed')],['Saldo a pagar',sum('due')],['Devolvido',sum('refunded')]];
  function forget() {
    removeRequest(selected.id);
    setSim(readRequests());
    setSelected(null);
    navigate('/viajante?aba=reservas');
  }
  async function cancelled() {
    await Promise.all([refresh(), load()]);
    setSelected(null);
    navigate('/viajante?aba=reservas');
  }
  return (
    <main className="container vt trips-page">
      {user?<div className="vh">
        <div className="vh-line">
          <div><small className="vh-kicker">ÁREA DO VIAJANTE</small><h1>Painel do <i>viajante</i></h1></div>
          <button className="vh-dark" onClick={()=>navigate('/buscar')}><Search size={16}/>Buscar estadias</button>
        </div>
        <nav aria-label="Painel do viajante">{tabs.map(([key,label,Icon])=>
          <button key={key} aria-current={tab===key?'page':undefined} onClick={()=>go(key)}><Icon size={17}/>{label}
            {key==='mensagens'&&!!unread?.guest&&' ('+unread.guest+')'}</button>)}</nav>
        <div className="vh-line">
          <h2>{tab==='inicio'?'Olá, '+user.name.split(' ')[0]:tabs.find(([k])=>k===tab)[1]}</h2>
          {tab==='reservas'&&<select aria-label="Filtrar reservas" value={filter} onChange={e=>choose(e.target.value)}>
            <option value="">Todas as reservas</option><option value="active">Atuais e futuras</option>
            <option value="past">Concluídas</option><option value="cancelled">Canceladas</option>
            {!!sim.length&&<option value="local">Simulações deste navegador</option>}</select>}
          {tab==='viagens'&&<div className="vh-tools">
            <button className={!filter?'vh-dark':''} onClick={()=>choose('')}>Atuais e próximas</button>
            <button className={filter?'vh-dark':''} onClick={()=>choose('past')}>Anteriores</button></div>}
        </div>
        {['inicio','pagamentos'].includes(tab)&&<div className="vh-stats">{summary.map(([label,value])=>
          <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>}
        {tab==='mensagens'&&<Chat path={path} navigate={navigate}/>}
        {tab==='pagamentos'&&<p className="vh-muted">Os totais excluem simulações e imóveis de exemplo.</p>}
      </div>:<h1>Minhas viagens</h1>}
      {user&&['inicio','viagens'].includes(tab)&&<GuestCenter messages={messages} list={list} mine={mine} />}
      {tab==='inicio'&&next.length>0&&<div className="vh-line"><h2>{next[0].start<=dayOf(next[0])?'Sua estadia':'Próxima viagem'}</h2>
        <button className="plain" onClick={()=>go('viagens')}>Ver viagens →</button></div>}
      {tab==='favoritos'&&list.some(s=>localLikes.includes(s.id)&&!likes.includes(s.id))&&
        <details className="vh"><summary>Favoritos salvos somente neste navegador</summary>
          {list.filter(s=>localLikes.includes(s.id)&&!likes.includes(s.id)).map(s=>
            <div key={s.id} className="vh-line">{s.name}<button onClick={()=>toggle(s.id)}>Salvar na minha conta</button></div>)}
        </details>}
      {tab==='favoritos'&&<div className="cards-grid">{list.filter(s=>likes.includes(s.id)).map(stay=>
        <Card key={stay.id} stay={stay} navigate={navigate}/>)}</div>}
      {tab==='pagamentos'&&accounts.map(a=>{
        const r=mine.find(r=>r.id===a.id),stay=list.find(s=>s.id===r.stayId);
        return stay&&<article key={a.id} className="vt-bill">
          <div><strong>{stay.name}{example(a)?' · Simulação':''}</strong><p>{full(r.start)} a {full(r.end)} · {cash(a.total)}</p></div>
          <GuestBill account={a} stay={stay} load={load} navigate={navigate}/>
        </article>
      })}
      {!user && <a href="/entrar?voltar=/viagens">Entre para ver suas reservas</a>}
      {created && rows.some((r) => r.id === created && !r.cancelled) && (
        <p className="trip-success" role="status">
          {sim.some((r) => r.id === created)
            ? 'Simulação salva neste navegador.'
            : 'Reserva confirmada na Vemora Host. Nenhuma cobrança realizada.'}
        </p>
      )}
      {financeError && <button onClick={load}>Recarregar pagamentos</button>}
      <div className="trips-list">
        {rows.map((r) => {
          const stay = list.find((s) => s.id === r.stayId);
          if (!stay) return null;
          const nights = nightsBetween(r.start, r.end);
          return (
            <article id={'trip-' + r.id} key={r.id} className="trip-card">
              <img src={stay.image} alt="" />
              <div>
                <span className="eyebrow">
                  {r.local
                    ? 'Simulação neste navegador'
                    : r.cancelled
                      ? 'Cancelada'
                      : r.departure || r.end < dayOf(r)
                        ? 'Concluída'
                        : finance?.accounts.find((a) => a.id === r.id)?.deadline?'Aguardando pagamento':r.start<=dayOf(r)?'Em viagem':'Confirmada'}
                  {stay.demo ? ' · Imóvel de exemplo' : ''}
                </span>
                <h2>{stay.name}</h2>
                <p>
                  {full(r.start)} a {full(r.end)} · {nights} noite{nights > 1 ? 's' : ''} · {r.guests}{' '}
                  hóspede{r.guests > 1 ? 's' : ''}
                </p>
                {(upcoming||tab==='viagens'||tab==='inicio') && (
                  <p>
                    {r.house && (
                      <>
                        {arrival(r.house)} · {leaving(r.house)}
                        <br />
                      </>
                    )}
                    {placeName(stay)}
                  </p>
                )}
                {r.policy && !r.cancelled && r.start >= dayOf(r) && <p>Cancelamento: {policyNames[r.policy]}</p>}
                <strong>{money(r.total ?? stay.price * nights)}</strong> <Approx value={r.total ?? stay.price * nights} />
                {!r.local && (
                  <GuestBill
                    checkout={created===r.id}
                    navigate={navigate}
                    account={finance?.accounts.find((a) => a.id === r.id)}
                    stay={stay}
                    load={load}
                  />
                )}
                {!r.local && <TripExtras booking={r.id} messages={messages} house={r.house} />}
                <div className="trip-actions">
                  {user&&!r.local&&stay.canChat&&!stay.mine&&<button onClick={()=>navigate('/viajante?aba=mensagens&imovel='+stay.id)}>Falar com o anfitrião</button>}
                  <button
                    onClick={() =>
                      navigate(
                        '/imovel/' +
                          stay.id +
                          (r.cancelled || r.start < dayOf(r)
                            ? ''
                            : '?entrada=' + r.start + '&saida=' + r.end + '&hospedes=' + r.guests),
                      )
                    }
                  >
                    Ver imóvel
                  </button>
                  {(r.local || (!r.cancelled && !r.arrival && r.start >= dayOf(r))) && (
                    <button
                      onClick={() => setSelected(r)}
                    >
                      {r.local ? 'Excluir simulação' : 'Cancelar reserva'}
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {!rows.length && tab!=='mensagens' && (tab!=='favoritos'||!likes.length) && (tab!=='pagamentos'||(finance&&!accounts.length)) && (
        <div className="empty-state">
          <h2>{tab==='favoritos'?'Salve seus imóveis favoritos pelo coração':tab==='pagamentos'?'Nenhum pagamento para acompanhar':filter?'Nenhuma reserva neste filtro':'Planeje a próxima viagem'}</h2>
          <a className="black-button" href="/buscar">
            Buscar estadias
          </a>
        </div>
      )}
      {selected && !selected.local && (
        <CancelTrip trip={selected} stay={list.find((s) => s.id === selected.stayId)} close={() => setSelected(null)} done={cancelled} />
      )}
      {selected?.local && (
        <Modal title="Excluir esta simulação?" close={() => setSelected(null)}>
          <p>
            {full(selected.start)} a {full(selected.end)}. A simulação será removida deste navegador.
          </p>
          <div className="sheet-actions">
            <button className="plain" onClick={() => setSelected(null)}>
              Manter
            </button>
            <button className="black-button" onClick={forget}>
              Confirmar exclusão
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
