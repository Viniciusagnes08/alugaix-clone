import React,{useEffect,useState,useRef} from 'react';
import {CircleCheck,Clock3,X} from 'lucide-react';
import {money} from './data';
import {methods} from './billing';
import './payment-notices.css';

function title(item){
  const method=methods[item.method]||'Pagamento';
  if(item.status==='refunded')return 'Devolução registrada';
  if(item.cancelled)return item.role==='admin'?'Reserva cancelada · conferir pagamento':'Reserva cancelada';
  if(item.status==='reported')return 'Pagamento informado · confira o extrato';
  if(item.status==='confirmed')return 'Pagamento aprovado';
  if(item.status==='paid')return method+(item.mode==='manual'?' · recebimento registrado':' · pagamento recebido');
  return {void:'Cobrança cancelada',refunding:'Devolução em andamento',review:'Pagamento em revisão'}[item.status];
}

export default function PaymentNotices({user,request}){
  const [items,setItems]=useState([]),[error,warn]=useState(false);
  const seq=useRef(0),last=useRef('');
  async function check(id){
    const n=++seq.current;
    try{
      const data=await request(id?'payment-notices/read':'payment-notices',id?{id}:undefined);
      if(n!==seq.current)return;
      if(data.user!==user.id){setItems([]);return}
      warn(false);
      const signature=data.items.map(i=>i.id+'-'+i.cancelled).join();
      if(signature!==last.current){
        last.current=signature;
        setItems(data.items);
        window.dispatchEvent(new Event('vemora:finance'));
      }
    }catch{if(n===seq.current){if(id)warn(true);else{last.current='';setItems([])}}}
  }
  useEffect(()=>{
    const poll=()=>{if(!document.hidden)check()};
    poll();
    const timer=setInterval(poll,6000);
    window.addEventListener('focus',poll);
    document.addEventListener('visibilitychange',poll);
    return ()=>{
      clearInterval(timer);seq.current++;
      window.removeEventListener('focus',poll);
      document.removeEventListener('visibilitychange',poll);
    };
  },[]);
  if(!items.length)return null;
  const item=items[0],success=item.status==='refunded'||(!item.cancelled&&['paid','confirmed'].includes(item.status));
  const url=item.role==='admin'?'/admin?aba=financeiro':item.role==='host'?'/anfitriao?aba=ganhos':'/viajante?aba=pagamentos';
  return <aside className="payment-notice" data-success={success} role="status" aria-live="polite">
    {success?<CircleCheck size={23}/>:<Clock3 size={23}/>}
    <div><strong>{title(item)}</strong>
      <p>{money(item.cents/100)}{item.part==='deposit'?' de sinal':''} · {item.stay} · #{item.booking}</p>
      <small>{new Date(item.recorded.replace(' ','T')+'Z').toLocaleString('pt-BR',{dateStyle: 'medium',timeStyle:'short'})}</small>
      <div><a href={url}>{item.role==='admin'?'Ver financeiro':item.role==='host'?'Ver ganhos':'Ver pagamentos'}</a>
      {items.length>1&&<button onClick={()=>check(item.id)}>Próximo aviso →</button>}</div>
      {error&&<small>Não foi possível marcar como lido.</small>}
    </div>
    <button aria-label="Marcar aviso como lido" onClick={()=>check(item.id)}><X size={18}/></button>
  </aside>
}
