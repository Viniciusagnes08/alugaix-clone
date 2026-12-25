import React,{useEffect,useRef,useState} from 'react';
import {Send} from 'lucide-react';
import {useSite, request} from './Store';
import './traveler.css';

const date=ts=>new Date(ts).toLocaleString('pt-BR',{dateStyle: 'medium',timeStyle:'short'});
export default function Chat({host=false,path,navigate}){
  const {list,refresh}=useSite();
  const query=new URLSearchParams(path.split('?')[1]);
  const target=query.get('conversa');
  const stay=!host&&list.find(s=>s.canChat&&!s.mine&&s.id===Number(query.get('imovel')));
  const base=(host?'/anfitriao':'/viajante')+'?aba=mensagens&conversa=';
  const [threads,setThreads]=useState(null),[error,setError]=useState('');
  const [tick,reload]=useState(0);
  const current=threads?.find(t=>target?t.id===target:t.stay===stay?.id);
  const name=id=>list.find(s=>s.id===id)?.name;
  useEffect(()=>{
    let live=true;
    async function poll(){
      try {
        const data=await request('chats?side='+(host?'host':'guest'));
        if(live){setThreads(data.rows);setError('')}
      }catch(e){if(live)setError(e.message)}
    }
    poll();
    const timer=setInterval(()=>{if(!document.hidden)poll()},7000);
    return ()=>{live=false;clearInterval(timer)};
  },[host,path,tick]);
  return <section className="vt-chat">
    <div>{error&&<p role="alert">{error}</p>}
      {threads?.map(t=><button key={t.id} aria-pressed={current===t} onClick={()=>navigate(base+t.id)}>
        <strong>{t.name}{!!t.unread&&' · '+t.unread+' nova(s)'}</strong>
        <small>{name(t.stay)}</small><span>{t.preview}</span>
      </button>)}
      {!threads?.length&&<p>{threads?'Nenhuma conversa ainda.':'Carregando conversas…'}</p>}
    </div>
    {threads&&(current||(!target&&stay))?<Dialog key={current?.id||stay.id} contact={current}
      title={current?current.name+' · '+name(current.stay):'Anfitrião · '+stay.name} stayId={stay?.id}
      onRead={()=>{refresh();reload(v=>v+1)}}
      onSent={id=>{reload(v=>v+1);if(!current)navigate(base+id)}}/>:
      <div className="vh-empty"><h3>{target?'Abra uma conversa disponível':'Suas mensagens'}</h3>
        <p>{host?'Selecione uma conversa para responder ao viajante.':'Selecione uma conversa ou fale com o anfitrião na página do imóvel.'}</p>
        {!host&&<button className="vh-dark" onClick={()=>navigate('/buscar')}>Explorar imóveis</button>}
      </div>}
  </section>
}
function Dialog({contact,title,stayId,onRead,onSent}){
  const [rows,setRows]=useState([]),[older,setOlder]=useState([]),[draft,write]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[more,setMore]=useState(false);
  const box=useRef(),alive=useRef(false),id=contact?.id;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
  useEffect(()=>{
    let live=true;
    if(id&&!document.hidden)request('chats/'+id).then(async data=>{
      if(!live)return;
      setRows(data.rows);
      if(data.rows.some(r=>!r.mine&&!r.seen)||contact.unread){
        await request('chats/read',{id,last:data.rows.at(-1).id});
        if(live)onRead();
      }
    }).catch(e=>{if(live)setError(e.message)});
    return()=>{live=false};
  },[contact]);
  const last=rows.at(-1)?.id;
  useEffect(()=>{box.current.scrollTop=box.current.scrollHeight},[last]);
  async function previous(){
    try{
      const data=await request('chats/'+id+'?before='+(older[0]||rows[0]).id);
      setOlder([...data.rows,...older]);setMore(data.rows.length===100);
    }catch(e){setError(e.message)}
  }
  async function send(e){
    e.preventDefault();
    if(busy||!draft.trim())return;
    setBusy(true);setError('');
    try{
      const result=await request('chats',{id,stayId,body:draft});
      if(alive.current){write('');onSent(result.id)}
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  return <div><h3>{title}</h3>
    <div className="vt-history" ref={box} role="log">
      {(older.length?more:rows.length===100)&&<button onClick={previous}>Ver anteriores</button>}
      {[...older.filter(r=>r.id<rows[0]?.id),...rows].map(r=><p key={r.id} data-mine={!!r.mine}>
        {r.body}<small>{r.mine?'Você':contact.name} · {date(r.ts)}</small></p>)}
    </div>
    {error&&<p role="alert">{error}</p>}
    <form onSubmit={send}><textarea aria-label="Mensagem" placeholder="Escreva uma mensagem…" maxLength={2000} value={draft}
      disabled={busy} onChange={e=>write(e.target.value)}/>
      <button className="vh-dark" disabled={busy||!draft.trim()}><Send size={16}/>Enviar</button></form>
  </div>
}
