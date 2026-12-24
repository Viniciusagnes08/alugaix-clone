import React, {useEffect, useState, useRef} from 'react';
import Chat from './Chat';
import {Destination} from './Destination';
import {MessageCircle,House, LayoutDashboard, CalendarDays, CalendarCheck, Wallet, Plus, ArrowRight, ChevronLeft, ChevronRight, RefreshCw} from 'lucide-react';
import {request, useSite, Modal} from './Store';
import {cash, useFinance} from './Payments';
import {money} from './data';
import {todayISO, addDays, nightsBetween, rate} from './rules';
import {br, status} from './reports';
import './host.css';

const tabs = [
  ['inicio','Visão geral',LayoutDashboard], ['imoveis','Imóveis',House],
  ['reservas','Reservas',CalendarCheck], ['calendario','Calendário e diárias',CalendarDays],
  ['ganhos','Ganhos',Wallet], ['mensagens','Mensagens',MessageCircle],
];
const label = r => status({...r,user:true});
const sum = (rows,key) => rows.reduce((acc,r)=>acc+r[key],0);
const valid = a => !a.demo && !['sandbox','demo'].includes(a.mode);
const settled = a => !a.cancelled && !a.review;
const monthName = date => new Date(date+'T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
const field = (form,key) => form.elements.namedItem(key).value;

export default function Host({path,navigate}) {
  const {user,list,refresh,ranges,blocks,unread}=useSite();
  const own=list.filter(s=>s.mine);
  const query=new URLSearchParams(path.split('?')[1]);
  const tab=tabs.find(([k])=>k===query.get('aba'))?.[0] || 'inicio';
  const chosen=own.find(s=>s.id===Number(query.get('imovel')));
  const stay=chosen || (tab==='calendario'?own[0]:null);
  const go=(key,id=stay?.id)=>navigate('/anfitriao?aba='+key+(id?'&imovel='+id:''));
  const [bookings,setRows]=useState(null),[filter,setFilter]=useState(''),[month,setMonth]=useState('');
  const [edit,setEdit]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,say]=useState('');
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
  useEffect(()=>{setFilter('');setError('');setEdit(null);},[path]);
  useEffect(()=>{if(notice){const t=setTimeout(()=>say(''),4500);return()=>clearTimeout(t);}},[notice]);
  async function update(){await Promise.all([load(),refresh(),reloadMoney()]);}
  async function send(route,body,msg){
    if(busy)return;
    setBusy(true);setError('');say('');
    try {
      await request(route,body);await update();setEdit(null);say(msg);return true;
    } catch(e){setError(e.message);return false;}
    finally{setBusy(false);}
  }
  const today=todayISO();
  const name=id=>list.find(s=>s.id===id)?.name || 'Imóvel #'+id;
  const matches=r=>!stay || r.stayId===stay.id;
  const rows=(bookings||[]).filter(matches);
  const upcoming=rows.filter(r=>!r.cancelled&&!r.departure&&(r.arrival||r.end>today));
  const owned=(finance?.owned||[]).filter(matches);
  const accounts=owned.filter(a=>valid(a)&&(!month||a.start.startsWith(month))).sort((a,b)=>b.start.localeCompare(a.start));
  const ready=accounts.filter(a=>settled(a)&&a.ready);
  const filtered=filter==='ativas'?upcoming:filter==='canceladas'?rows.filter(r=>r.cancelled):
    filter==='anteriores'?rows.filter(r=>!r.cancelled&&!upcoming.includes(r)):rows;
  const newListing=()=>navigate('/anunciar/novo');
  function action(r,mode){
    const reason=mode==='cancel'?window.prompt('Informe o motivo do cancelamento para '+r.guest):undefined;
    if(mode==='cancel'&&reason===null)return;
    const what={arrival:'Registrar entrada',departure:'Registrar saída',cancel:'Cancelar reserva'}[mode];
    if(window.confirm(what+' · '+r.guest+' · '+name(r.stayId)+' · '+br(r.start)+' a '+br(r.end)+'?'))
      send('host/bookings',{id:r.id,mode,reason},'Reserva atualizada.');
  }
  const reservations=items=>readError?<p role="alert">Não foi possível consultar reservas. <button onClick={load}>Tentar novamente</button></p>:
    !bookings?<p>Consultando reservas…</p>:!items.length?<p className="vh-muted">Nenhuma reserva neste período.</p>:
    items.map(r=><article className="vh-row" key={r.id}>
      <div><b>{r.guest}</b><small>{name(r.stayId)} · {r.guests} pessoa(s)</small></div>
      <div>{br(r.start)} a {br(r.end)}<small>{nightsBetween(r.start,r.end)} noite(s) · {money(r.total)}</small></div>
      <div><span className="vh-tag">{label(r)}</span><small>#{r.id.slice(0,8)}</small></div>
      <div className="vh-tools">
        {!r.cancelled&&!r.departure&&<>
          {!r.arrival&&r.start<=today&&today<r.end&&<button disabled={busy} onClick={()=>action(r,'arrival')}>Registrar entrada</button>}
          {!!r.arrival&&<button disabled={busy} onClick={()=>action(r,'departure')}>Registrar saída</button>}
          {!r.arrival&&r.start>=today&&(r.hasPayment?<small>Cancelamento com pagamento requer revisão da equipe.</small>:
            <button disabled={busy} className="vh-cancel" onClick={()=>action(r,'cancel')}>Cancelar reserva</button>)}
        </>}
      </div>
    </article>);
  const properties=items=><div className="vh-props">{items.map(s=>
    <article key={s.id}>
      <img src={s.image} alt=""/>
      <div><span className="vh-tag">{s.paused?'Pausado':'Publicado'}</span>
        <h3><a href={'/imovel/'+s.id}>{s.name}</a></h3>
        <small>{s.city} · {s.guests} hóspedes</small>
        <p><b>{money(s.price)}</b> / noite</p>
        <div className="vh-tools">
          <button onClick={()=>{setError('');setEdit(s);}}>Editar anúncio</button>
          <button onClick={()=>go('calendario',s.id)}>Calendário</button>
        </div>
      </div>
    </article>)}</div>;
  const earningsTab=tab==='ganhos';
  const showFinancial=earningsTab||tab==='inicio';
  return <main className="vh container">
    <div className="vh-line">
      <div><small className="vh-kicker">ÁREA DO ANFITRIÃO</small><h1>Painel do <i>anfitrião</i></h1></div>
      <div className="vh-tools">
        <button onClick={update} aria-label="Atualizar painel"><RefreshCw size={16}/></button>
        <button className="vh-dark" onClick={newListing}><Plus size={17}/>Novo anúncio</button>
      </div>
    </div>
    <nav aria-label="Painel do anfitrião">{tabs.map(([key,title,Icon])=>
      <button key={key} aria-current={tab===key?'page':undefined} onClick={()=>go(key)}><Icon size={17}/>{title}{key==='mensagens'&&!!unread?.host&&' ('+unread.host+')'}</button>)}</nav>
    <div className="vh-line">
      <h2>{tab==='inicio'?'Olá, '+user.name.split(' ')[0]:tabs.find(([k])=>k===tab)[1]}</h2>
      <div className="vh-tools">
        {tab!=='mensagens'&&own.length>0&&<select aria-label="Filtrar imóvel" value={stay?.id||''} onChange={e=>go(tab,e.target.value)}>
          {tab!=='calendario'&&<option value="">Todos os imóveis</option>}
          {own.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select>}
        {tab==='reservas'&&<select aria-label="Filtrar reservas" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="">Todas as reservas</option><option value="ativas">Atuais e futuras</option><option value="anteriores">Encerradas</option><option value="canceladas">Canceladas</option>
        </select>}
        {earningsTab&&<><label>Mês de entrada <input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
          {month&&<button onClick={()=>setMonth('')}>Todo o período</button>}</>}
      </div>
    </div>
    {notice&&<p className="vh-success" role="status">{notice}</p>}
    {error&&!edit&&<p role="alert">{error}</p>}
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
        ['Entradas hoje',bookings?upcoming.filter(r=>r.start===today&&!r.arrival).length:'—'],
        ['Liberado para repasse',cash(sum(owned.filter(a=>valid(a)&&settled(a)&&a.ready),'share'))]
      ]).map(([title,value])=><div key={title}><small>{title}</small><strong>{!finance&&typeof value==='string'?'—':value}</strong></div>)}
    </div>}
    {tab==='mensagens'?<Chat host path={path} navigate={navigate}/>:!own.length&&!earningsTab?<section className="vh-empty">
      <House size={32}/><h2>Publique seu primeiro imóvel</h2>
      <p>Adicione fotos, defina a diária e indique onde fica seu espaço. Depois da publicação, gerencie as datas e reservas aqui.</p>
      <button className="vh-dark" onClick={newListing}>Criar anúncio <ArrowRight size={16}/></button>
    </section>:<>
      {tab==='inicio'&&<>
        <div className="vh-line"><h2>Estadias atuais e próximas</h2><button onClick={()=>go('reservas')}>Ver reservas <ArrowRight size={15}/></button></div>
        {reservations(upcoming.slice(0,4))}
        <div className="vh-line"><h2>Seus imóveis</h2><button onClick={()=>go('imoveis')}>Ver todos</button></div>
        {properties((stay?[stay]:own).slice(0,3))}
      </>}
      {tab==='imoveis'&&properties(stay?[stay]:own)}
      {tab==='reservas'&&reservations(filtered)}
      {tab==='calendario'&&stay&&<Calendar key={stay.id} {...{stay,send,busy,today,ranges,blocks}}/>}
      {earningsTab&&<>
        {finance&&own.length>0&&<Destination data={finance.payouts} reload={reloadMoney}/>}
        <p className="vh-muted">O valor bruto inclui reservas ainda não pagas. O líquido considera pagamentos recebidos menos taxas e comissão, sem cancelamentos ou valores em revisão. Os repasses fazem parte desse total. Simulações ficam fora do extrato.</p>
        {!finance&&!financeError&&<p>Consultando extrato…</p>}
        {finance&&!accounts.length&&<p>Nenhum lançamento para esta seleção.</p>}
        {accounts.map(a=><article key={a.id} className="vh-row">
          <div><b>{name(a.stayId)}</b><small>{br(a.start)} a {br(a.end)} · #{a.id.slice(0,8)}</small></div>
          <div>Recebido {cash(a.received)}<small>Taxas {cash(a.fees)} · Comissão {cash(a.commission)}</small></div>
          <div><b>{settled(a)?'Líquido '+cash(a.share):'—'}</b><small>Repassado {cash(a.paidOut)}</small></div>
          <span className="vh-tag">{a.review?'Em revisão':a.cancelled?'Cancelada':a.paidOut?'Repassado':a.payoutState==='void'?'Repasse não concluído':a.payoutState?'Processando':a.ready&&a.enrolled&&finance.payouts.enabled?(finance.payouts.profile?.approved?'Aguardando repasse':'Validar chave Pix'):a.ready?'Liberado':'Em apuração'}</span>
        </article>)}
      </>}
    </>}
    {edit&&<Modal title="Editar anúncio" kind="vh" close={()=>{if(!busy){setEdit(null);setError('');}}}>
      <form onSubmit={async e=>{
        e.preventDefault();
        const f=e.currentTarget;
        const body={id:edit.id,name:field(f,'name'),description:field(f,'description'),paused:f.elements.paused.checked};
        for(const key of ['price','cleaning','guests'])body[key]=Number(field(f,key));
        await send('host/listings',body,'Anúncio atualizado.');
      }}>
        <label>Título<input name="name" required minLength={2} maxLength={100} defaultValue={edit.name}/></label>
        <label>Descrição<textarea name="description" required minLength={2} maxLength={2500} rows={4} defaultValue={edit.description}/></label>
        <label>Hóspedes<input type="number" required min="1" max="16" name="guests" defaultValue={edit.guests}/></label>
        <label>Diária base (R$)<input type="number" name="price" min=".01" max="100000" step=".01" required defaultValue={edit.price}/></label>
        <label>Limpeza (R$)<input type="number" name="cleaning" min="0" max="100000" step=".01" required defaultValue={edit.cleaning}/></label>
        <label><span><input type="checkbox" name="paused" defaultChecked={edit.paused}/> Pausar novas reservas</span></label>
        <small>Reservas já feitas mantêm os valores originais.</small>
        {error&&<p role="alert">{error}</p>}
        <button className="vh-dark" disabled={busy}>Salvar alterações</button>
      </form>
    </Modal>}
  </main>;
}

function Calendar({stay,send,busy,today,ranges,blocks}){
  const [month,setMonth]=useState(today.slice(0,7)+'-01');
  const [start,setStart]=useState(today),[end,setEnd]=useState(addDays(today,1));
  const [mode,setMode]=useState('rate');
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
            onClick={()=>{setStart(d);setEnd(addDays(d,1));}}>
            {Number(d.slice(-2))}<small>{kind||value.replace(/,00$/,'').replace(/^R\$\s*/,'')}</small>
          </button>;
        })}
      </div>
      <p className="vh-muted">Valores por noite em reais. Diárias especiais aparecem em verde. Selecione uma data e ajuste o período ao lado.</p>
    </section>
    <aside>
      <h3>Diária base · {money(stay.price)}</h3>
      <form onSubmit={e=>{e.preventDefault();call({mode,start,end,price:mode==='rate'?Number(field(e.currentTarget,'price')):undefined});}}>
        <label>Ação<select value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="rate">Definir diária especial</option>
          <option value="reset">Restaurar diária base</option>
          <option value="block">Bloquear noites</option>
        </select></label>
        <label>Entrada<input type="date" required value={start} min={today} max={addDays(last,-1)} onChange={e=>{const d=e.target.value;setStart(d);if(d&&end<=d)setEnd(addDays(d,1));}}/></label>
        <label>Saída<input type="date" required value={end} min={start?addDays(start,1):today} max={last} onChange={e=>setEnd(e.target.value)}/></label>
        {mode==='rate'&&<label>Diária especial (R$)<input type="number" required name="price" min=".01" max="100000" step=".01"/></label>}
        <small>{nightsBetween(start,end)} noite(s). A data de saída não entra no período. Reservas existentes mantêm o preço.</small>
        <button className="vh-dark" disabled={busy||!nightsBetween(start,end)}>Aplicar ao período</button>
      </form>
      {locked.map(b=><div key={b.id}><p>{br(b.start)} a {br(b.end)}</p>
        <button disabled={busy} onClick={()=>call({mode:'release',blockId:b.id})}>Desbloquear noites</button></div>)}
    </aside>
  </div>;
}
