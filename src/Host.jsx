import React, {useEffect, useState, useRef} from 'react';
import Chat from './Chat';
import {Destination} from './Destination';
import {MessageCircle,House, LayoutDashboard, TicketPercent, CalendarDays, CalendarCheck, Wallet, Plus, ArrowRight, ChevronLeft, ChevronRight, RefreshCw, Pencil, ExternalLink, Images, Pause, Play, Clock3, LogIn, CircleCheck, Star, BellRing} from 'lucide-react';
import {request, useSite, Modal} from './Store';
import {cash, useFinance} from './Payments';
import {money} from './data';
import {addDays, nightsBetween, rate} from './rules';
import {br, status} from './reports';
import {placeName, todayAt} from './places';
import CouponDesk from './CouponDesk';
import { HostReviews } from './Reviews';
import { IdentityCard } from './Identity';
import { FounderBadge } from './Founders';
import { pushSupported } from './app';
import './host.css';

const tabs = [
  ['inicio','Visão geral',LayoutDashboard], ['imoveis','Imóveis',House],
  ['reservas','Reservas',CalendarCheck], ['calendario','Calendário e diárias',CalendarDays],
  ['ganhos','Ganhos',Wallet], ['avaliacoes','Avaliações',Star], ['cupons','Cupons',TicketPercent], ['mensagens','Mensagens',MessageCircle],
];
const label = r => status({...r,user:true});
const sum = (rows,key) => rows.reduce((acc,r)=>acc+r[key],0);
const valid = a => !a.demo && !['sandbox','demo'].includes(a.mode);
const settled = a => !a.review && (!a.cancelled || a.share > 0);
const monthName = date => new Date(date+'T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
const field = (form,key) => form.elements.namedItem(key).value;
const stateOf = s => s.review?['wait','Em análise']:s.paused?['off','Pausado']:['on','Publicado'];
const saved = {analise:'Anúncio enviado. A equipe vai conferir e publicar assim que aprovar.',edicao:'Alterações salvas.',novo:'Anúncio publicado.'};
const filters = [['','Todas'],['ativas','Atuais e futuras'],['anteriores','Encerradas'],['canceladas','Canceladas']];
// What the host can do to improve a listing.
const advice = s => [
  s.photos.length<5&&'Adicione mais fotos',
  (s.description||'').length<120&&'Conte mais na descrição',
  s.features.length<4&&'Revise as comodidades',
].filter(Boolean);

export default function Host({path,navigate}) {
  const {user,list,refresh,ranges,blocks,unread}=useSite();
  const own=list.filter(s=>s.mine);
  const query=new URLSearchParams(path.split('?')[1]);
  const tab=tabs.find(([k])=>k===query.get('aba'))?.[0] || 'inicio';
  const chosen=own.find(s=>s.id===Number(query.get('imovel')));
  const stay=chosen || (tab==='calendario'?own[0]:null);
  const go=(key,id=stay?.id)=>navigate('/anfitriao?aba='+key+(id?'&imovel='+id:''));
  const [bookings,setRows]=useState(null),[filter,setFilter]=useState(''),[month,setMonth]=useState('');
  const [ask,setAsk]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,say]=useState('');
  const [readError,setReadError]=useState(false);
  const seq=useRef(0);
  const {data:finance,error:financeError,load:reloadMoney}=useFinance(false);
  async function load(){
    const n=++seq.current;
    try {
      const {rows}=await request('host/bookings');
      if(n===seq.current){setRows(rows);setReadError(false);}
    } catch {if(n===seq.current){setReadError(true);setRows(null);}}
  }
  useEffect(()=>{
    load();
    const timer=setInterval(()=>{if(!document.hidden)load();},60000);
    window.addEventListener('focus',load);
    return ()=>{clearInterval(timer);window.removeEventListener('focus',load);seq.current++;};
  },[]);
  useEffect(()=>{setFilter('');setError('');setAsk(null);},[path]);
  useEffect(()=>{
    const key=query.get('salvo');
    if(!saved[key])return;
    say(saved[key]);
    navigate('/anfitriao?aba=imoveis',true);
  },[path]);
  useEffect(()=>{if(notice){const t=setTimeout(()=>say(''),7000);return()=>clearTimeout(t);}},[notice]);
  const menu=useRef();
  // On phones the menu scrolls sideways: keep the current tab in sight.
  useEffect(()=>{
    const el=menu.current?.querySelector('[aria-current]');
    if(el)menu.current.scrollLeft=el.offsetLeft-menu.current.offsetLeft-20;
  },[tab]);
  async function update(){await Promise.all([load(),refresh(),reloadMoney()]);}
  async function send(route,body,msg){
    if(busy)return;
    setBusy(true);setError('');say('');
    try {
      await request(route,body);await update();setAsk(null);say(msg);return true;
    } catch(e){setError(e.message);return false;}
    finally{setBusy(false);}
  }
  const dayOf=r=>todayAt({timezone:r.zone});
  const name=id=>list.find(s=>s.id===id)?.name || 'Imóvel #'+id;
  const matches=r=>!stay || r.stayId===stay.id;
  const rows=(bookings||[]).filter(matches);
  const upcoming=rows.filter(r=>!r.cancelled&&!r.departure&&(r.arrival||r.end>dayOf(r)));
  const owned=(finance?.owned||[]).filter(matches);
  const accounts=owned.filter(a=>valid(a)&&(!month||a.start.startsWith(month))).sort((a,b)=>b.start.localeCompare(a.start));
  const ready=accounts.filter(a=>settled(a)&&a.ready);
  const filtered=filter==='ativas'?upcoming:filter==='canceladas'?rows.filter(r=>r.cancelled):
    filter==='anteriores'?rows.filter(r=>!r.cancelled&&!upcoming.includes(r)):rows;
  const newListing=()=>navigate('/anunciar/novo');
  const edit=id=>navigate('/anunciar/editar/'+id);
  const pause=s=>send('host/listings',{id:s.id,name:s.source?.name||s.name,description:s.description,price:s.price,cleaning:s.cleaning,guests:s.guests,paused:!s.paused},
    s.paused?'Anúncio de volta às buscas.':'Anúncio pausado. Reservas já feitas continuam valendo.');
  const doIt={arrival:'Registrar entrada',departure:'Registrar saída',cancel:'Cancelar reserva'};
  const reservations=items=>readError?<p role="alert">Não foi possível consultar reservas. <button onClick={load}>Tentar novamente</button></p>:
    !bookings?<p>Consultando reservas…</p>:!items.length?<div className="vh-none"><CalendarCheck size={26} strokeWidth={1.5} aria-hidden="true"/><b>Nenhuma reserva por aqui</b><span>Quando alguém reservar, os dados do hóspede e as datas aparecem nesta lista.</span></div>:
    items.map(r=><article className="vh-row" key={r.id}>
      <div><b>{r.guest}</b><small>{name(r.stayId)} · {r.guests} pessoa(s)</small></div>
      <div>{br(r.start)} a {br(r.end)}<small>{nightsBetween(r.start,r.end)} noite(s) · {money(r.total)}</small></div>
      <div><span className="vh-tag">{label(r)}</span><small>#{r.id.slice(0,8)}</small></div>
      <div className="vh-tools">
        {!r.cancelled&&!r.departure&&<>
          {!r.arrival&&r.start<=dayOf(r)&&dayOf(r)<r.end&&<button disabled={busy} onClick={()=>setAsk({r,mode:'arrival'})}>Registrar entrada</button>}
          {!!r.arrival&&<button disabled={busy} onClick={()=>setAsk({r,mode:'departure'})}>Registrar saída</button>}
          {!r.arrival&&r.start>=dayOf(r)&&
            <button disabled={busy} className="vh-cancel" onClick={()=>setAsk({r,mode:'cancel'})}>Cancelar reserva</button>}
        </>}
      </div>
    </article>);
  const properties=items=><div className="vh-props">{items.map(s=>{
    const [kind,text]=stateOf(s),tips=advice(s);
    return <article key={s.id}>
      <button className="vh-photo" onClick={()=>edit(s.id)} aria-label={'Editar '+s.name}><img src={s.image} alt="" loading="lazy"/>
        <span><Images size={14} aria-hidden="true"/> {s.photos.length}</span></button>
      <div>
        <span className={'vh-tag '+kind}>{text}</span>
        <h3>{s.name}</h3>
        <small>{placeName(s)} · {s.guests} {s.guests>1?'hóspedes':'hóspede'}</small>
        <p><b>{money(s.price)}</b> / noite</p>
        {s.review?<p className="vh-hint"><Clock3 size={15} aria-hidden="true"/> A equipe está conferindo. Você ainda pode editar.</p>:
          tips.length>0&&<p className="vh-hint">{tips.join(' · ')}</p>}
        <div className="vh-tools">
          <button className="vh-dark" onClick={()=>edit(s.id)}><Pencil size={15}/>Editar anúncio</button>
          <button onClick={()=>go('calendario',s.id)}><CalendarDays size={15}/>Calendário</button>
          <button className="vh-icon" onClick={()=>navigate('/imovel/'+s.id)} aria-label="Ver como o viajante vê" title="Ver como o viajante vê"><ExternalLink size={16}/></button>
          {!s.review&&<button className="vh-icon" disabled={busy} onClick={()=>pause(s)} aria-label={s.paused?'Voltar a receber reservas':'Pausar novas reservas'} title={s.paused?'Voltar a receber reservas':'Pausar novas reservas'}>{s.paused?<Play size={16}/>:<Pause size={16}/>}</button>}
        </div>
      </div>
    </article>;})}</div>;
  const earningsTab=tab==='ganhos';
  const showFinancial=earningsTab||tab==='inicio';
  const todo=[
    ...rows.filter(r=>!r.cancelled&&!r.arrival&&r.start<=dayOf(r)&&dayOf(r)<r.end).map(r=>[LogIn,'Registre a entrada de '+r.guest,name(r.stayId),()=>setAsk({r,mode:'arrival'})]),
    ...rows.filter(r=>!r.cancelled&&r.arrival&&!r.departure&&r.end<=dayOf(r)).map(r=>[CircleCheck,'Registre a saída de '+r.guest,name(r.stayId),()=>setAsk({r,mode:'departure'})]),
    ...(unread?.host?[[MessageCircle,'Responda às mensagens dos viajantes',unread.host+' sem leitura',()=>go('mensagens',null)]]:[]),
    ...(own.length&&pushSupported()&&Notification.permission==='default'?[[BellRing,'Ligue as notificações','Reservas e mensagens avisam na hora neste aparelho.',()=>navigate('/aplicativo')]]:[]),
    ...(stay?[stay]:own).filter(s=>!s.review&&advice(s).length).slice(0,3).map(s=>[Pencil,'Complete o anúncio '+s.name,advice(s).join(' · '),()=>edit(s.id)]),
  ];
  const [,title]=tabs.find(([k])=>k===tab);
  return <main className="vh vh-shell container">
    <aside>
      <small className="vh-kicker">Área do anfitrião</small>
      <nav ref={menu} aria-label="Painel do anfitrião">{tabs.map(([key,text,Icon])=>
        <button key={key} aria-current={tab===key?'page':undefined} onClick={()=>go(key)}><Icon size={18} strokeWidth={1.8}/>{text}{key==='mensagens'&&!!unread?.host&&<em>{unread.host}</em>}</button>)}</nav>
      <button className="vh-dark vh-new" onClick={newListing}><Plus size={17}/>Novo anúncio</button>
    </aside>
    <div className="vh-body">
    <div className="vh-line">
      <h1>{tab==='inicio'?'Olá, '+user.name.split(' ')[0]:title}</h1>
      <div className="vh-tools">
        {!['mensagens','cupons'].includes(tab)&&own.length>1&&<select aria-label="Filtrar imóvel" value={stay?.id||''} onChange={e=>go(tab,e.target.value)}>
          {tab!=='calendario'&&<option value="">Todos os imóveis</option>}
          {own.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select>}
        {earningsTab&&<><label className="vh-month">Mês de entrada <input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
          {month&&<button onClick={()=>setMonth('')}>Todo o período</button>}</>}
        <button className="vh-icon" onClick={update} aria-label="Atualizar painel" title="Atualizar painel"><RefreshCw size={16}/></button>
      </div>
    </div>
    {tab==='reservas'&&own.length>0&&<div className="vh-chips" role="group" aria-label="Filtrar reservas">{filters.map(([key,text])=>
      <button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{text}</button>)}</div>}
    {notice&&<p className="vh-success" role="status"><CircleCheck size={18} aria-hidden="true"/>{notice}</p>}
    {error&&!ask&&<p className="vh-error" role="alert">{error}</p>}
    {showFinancial&&financeError&&<p role="alert">Ganhos indisponíveis. <button onClick={reloadMoney}>Tentar novamente</button></p>}
    {showFinancial&&<div className="vh-stats">
      {(earningsTab?[
        ['Reservas brutas',cash(sum(accounts.filter(a=>!a.cancelled),'total'))],
        ['Líquido apurado',cash(sum(accounts.filter(settled),'share'))],
        ['Liberado para repasse',cash(sum(ready,'share'))],
        ['Já repassado',cash(sum(accounts,'paidOut'))]
      ]:[
        ['Imóveis publicados',(stay?[stay]:own).filter(s=>!s.paused).length],
        ['Reservas em aberto',bookings?upcoming.length:'—'],
        ['Entradas hoje',bookings?upcoming.filter(r=>r.start===dayOf(r)&&!r.arrival).length:'—'],
        ['Liberado para repasse',cash(sum(owned.filter(a=>valid(a)&&settled(a)&&a.ready),'share'))]
      ]).map(([title,value])=><div key={title}><small>{title}</small><strong>{!finance&&typeof value==='string'?'—':value}</strong></div>)}
    </div>}
    {tab==='mensagens'?<Chat host path={path} navigate={navigate}/>:!own.length&&!earningsTab?<section className="vh-empty">
      <House size={32} strokeWidth={1.5}/><h2>Publique seu primeiro imóvel</h2>
      <p>São sete etapas curtas: espaço, localização, fotos, comodidades, preço, regras e revisão. O rascunho fica salvo se você precisar parar.</p>
      <button className="vh-dark" onClick={newListing}>Criar anúncio <ArrowRight size={16}/></button>
    </section>:<>
      {['inicio','imoveis'].includes(tab)&&<IdentityCard say={say}/>}
      {['inicio','ganhos'].includes(tab)&&<FounderBadge founder={user.founder}/>}
      {tab==='inicio'&&<>
        {todo.length>0&&<section className="vh-todo"><h2>Para fazer agora</h2>{todo.map(([Icon,text,detail,run],i)=>
          <button key={i} onClick={run}><i><Icon size={18} strokeWidth={1.8}/></i><span><b>{text}</b><small>{detail}</small></span><ChevronRight size={18}/></button>)}</section>}
        <div className="vh-line"><h2>Estadias atuais e próximas</h2><button onClick={()=>go('reservas')}>Ver reservas <ArrowRight size={15}/></button></div>
        {reservations(upcoming.slice(0,4))}
        <div className="vh-line"><h2>Seus imóveis</h2><button onClick={()=>go('imoveis')}>Ver todos</button></div>
        {properties((stay?[stay]:own).slice(0,3))}
      </>}
      {tab==='imoveis'&&properties(stay?[stay]:own)}
      {tab==='reservas'&&reservations(filtered)}
      {tab==='avaliacoes'&&<HostReviews stay={stay} say={say}/>}
      {tab==='cupons'&&<CouponDesk own path="host/coupons" stays={own} say={say}/>}
      {tab==='calendario'&&stay&&<Calendar key={stay.id} {...{stay,send,busy,ranges,blocks}} today={todayAt(stay)}/>}
      {earningsTab&&<>
        {finance&&own.length>0&&<Destination data={finance.payouts} reload={reloadMoney}/>}
        <p className="vh-muted">O valor bruto inclui reservas ainda não pagas. O líquido considera pagamentos recebidos menos taxas e comissão, sem valores em revisão. Em reservas canceladas, conta só o que não volta para o viajante. Os repasses fazem parte desse total. Simulações ficam fora do extrato.</p>
        {!finance&&!financeError&&<p>Consultando extrato…</p>}
        {finance&&!accounts.length&&<p>Nenhum lançamento para esta seleção.</p>}
        {accounts.map(a=><article key={a.id} className="vh-row">
          <div><b>{name(a.stayId)}</b><small>{br(a.start)} a {br(a.end)} · #{a.id.slice(0,8)}</small></div>
          <div>Recebido {cash(a.received)}<small>Taxas {cash(a.fees)} · Comissão {cash(a.commission)}</small>{a.subsidy>0&&<small>Cupom pago pela Vemora {cash(a.subsidy)}</small>}</div>
          <div><b>{settled(a)?'Líquido '+cash(a.share):'—'}</b><small>Repassado {cash(a.paidOut)}</small></div>
          <span className="vh-tag">{a.review?'Em revisão':a.returning?'Cancelada, devolução em andamento':a.cancelled&&!a.share?'Cancelada':a.paidOut?'Repassado':a.payoutState==='void'?'Repasse não concluído':a.payoutState?'Processando':a.ready&&a.enrolled&&finance.payouts.enabled?(finance.payouts.profile?.approved?'Aguardando repasse':'Validar chave Pix'):a.ready?'Liberado':'Em apuração'}</span>
        </article>)}
      </>}
    </>}
    </div>
    {ask&&<Modal title={doIt[ask.mode]} kind="vh" close={()=>{if(!busy){setAsk(null);setError('');}}}>
      <form onSubmit={e=>{
        e.preventDefault();
        send('host/bookings',{id:ask.r.id,mode:ask.mode,reason:ask.mode==='cancel'?field(e.currentTarget,'reason'):undefined},'Reserva atualizada.');
      }}>
        <p><b>{ask.r.guest}</b> · {name(ask.r.stayId)}<br/>{br(ask.r.start)} a {br(ask.r.end)}</p>
        {ask.mode==='cancel'&&<label>Motivo do cancelamento<textarea name="reason" required minLength={3} maxLength={300} rows={3}/></label>}
        {ask.mode==='cancel'&&<small>{ask.r.hasPayment?'O viajante recebe de volta tudo o que pagou, e esta reserva deixa de gerar ganhos. As noites voltam a ficar livres no calendário.':'As noites voltam a ficar livres no calendário.'}</small>}
        {error&&<p role="alert">{error}</p>}
        <div className="vh-tools">
          <button type="button" disabled={busy} onClick={()=>{setAsk(null);setError('');}}>Voltar</button>
          <button className={ask.mode==='cancel'?'vh-danger':'vh-dark'} disabled={busy}>{doIt[ask.mode]}</button>
        </div>
      </form>
    </Modal>}
  </main>;
}

function Calendar({stay,send,busy,today,ranges,blocks}){
  const [month,setMonth]=useState(today.slice(0,7)+'-01');
  const [start,setStart]=useState(today),[end,setEnd]=useState(addDays(today,1));
  const [mode,setMode]=useState('rate');
  const [picking,setPicking]=useState(false);
  // First click starts the period, the second one closes it.
  function choose(d){
    if(picking&&d>start){setEnd(addDays(d,1));setPicking(false);}
    else {setStart(d);setEnd(addDays(d,1));setPicking(true);}
  }
  const next=addDays(month,32).slice(0,7)+'-01';
  const last=addDays(today,730);
  const periods=ranges.filter(r=>r.stayId===stay.id);
  const locked=blocks.filter(b=>b.stayId===stay.id);
  const call=body=>send('listings/'+stay.id+'/calendar',body,'Calendário atualizado.');
  const days=Array.from({length:nightsBetween(month,next)},(_,i)=>addDays(month,i));
  return <div className="vh-calendar">
    <section>
      <div className="vh-line">
        <button disabled={month<=today.slice(0,7)+'-01'} aria-label="Mês anterior" onClick={()=>setMonth(addDays(month,-1).slice(0,7)+'-01')}><ChevronLeft size={17}/></button>
        <b>{monthName(month)}</b>
        <button disabled={next>=last} aria-label="Próximo mês" onClick={()=>setMonth(next)}><ChevronRight size={17}/></button>
      </div>
      <div className="vh-days">
        {['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(d=><small key={d}>{d}</small>)}
        {days.map((d,i)=>{
          const r=periods.find(p=>p.start<=d&&p.end>d);
          const block=locked.find(p=>p.start<=d&&p.end>d);
          const kind=block?'Bloqueio':r?.external?'Externo':r?'Reserva':'';
          const value=money(rate(stay,d));
          return <button key={d} style={i?undefined:{gridColumnStart:new Date(d).getUTCDay()+1}}
            className={kind?'occupied':stay.rates[d]?'special':''} title={br(d)+' · '+(kind||value)}
            aria-pressed={start<=d&&d<end} disabled={d<today||d>=last}
            onClick={()=>choose(d)}>
            {Number(d.slice(-2))}<small>{kind||value.replace(/,00$/,'').replace(/^R\$\s*/,'')}</small>
          </button>;
        })}
      </div>
      <p className="vh-legend"><span className="special">Diária especial</span><span className="occupied">Ocupada ou bloqueada</span></p>
      <p className="vh-muted">Clique na primeira e na última noite para escolher o período. Os valores são por noite, em reais. Mínimo de noites e descontos ficam em Editar anúncio, na etapa Preço.</p>
    </section>
    <aside>
      <h3>Diária base · {money(stay.price)}</h3>
      <form onSubmit={e=>{e.preventDefault();call({mode,start,end,price:mode==='rate'?Number(field(e.currentTarget,'price')):undefined});}}>
        <div className="vh-modes" role="group" aria-label="O que fazer no período">
          {[['rate','Preço especial'],['reset','Preço normal'],['block','Bloquear']].map(([key,text])=>
            <button type="button" key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}>{text}</button>)}
        </div>
        <div className="vh-two"><label>Entrada<input type="date" required value={start} min={today} max={addDays(last,-1)} onChange={e=>{const d=e.target.value;setStart(d);if(d&&end<=d)setEnd(addDays(d,1));}}/></label>
        <label>Saída<input type="date" required value={end} min={start?addDays(start,1):today} max={last} onChange={e=>setEnd(e.target.value)}/></label></div>
        {mode==='rate'&&<label>Diária especial (R$)<input type="number" required name="price" min=".01" max="100000" step=".01"/></label>}
        <small>{nightsBetween(start,end)} noite(s). A data de saída não entra no período. Reservas existentes mantêm o preço.</small>
        <button className="vh-dark" disabled={busy||!nightsBetween(start,end)}>Aplicar ao período</button>
      </form>
      {locked.length>0&&<h3>Noites bloqueadas</h3>}
      {locked.map(b=><div key={b.id} className="vh-blocked"><p>{br(b.start)} a {br(b.end)}</p>
        <button disabled={busy} onClick={()=>call({mode:'release',blockId:b.id})}>Desbloquear</button></div>)}
    </aside>
  </div>;
}
