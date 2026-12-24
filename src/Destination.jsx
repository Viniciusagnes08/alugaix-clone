import React,{useState} from 'react';
import {request} from './Store';

export function Destination({data,reload}){
  const [busy,wait]=useState(false),[message,say]=useState('');
  if(!data)return null;
  const p=data.profile;
  async function register(e){
    e.preventDefault();
    const form=e.currentTarget;
    wait(true);say('');
    try{
      await request('finance',{action:'destination',...Object.fromEntries(new FormData(form))});
      form.reset();await reload();say('Chave enviada para análise.');
    }catch(err){say(err.message)}finally{wait(false)}
  }
  return <section className="vh-line">
    <div>
      <h3>Recebimento por Pix</h3>
      <small>{data.enabled?'O repasse ocorre após a saída e a liquidação integral da reserva, descontadas as taxas e a comissão.':'O repasse é feito pelo banco e registrado pela equipe após a conferência.'}</small>
      {p&&<strong>{p.type} · ••••{p.suffix} · {p.approved?'Aprovada':'Aguardando validação'}</strong>}
    </div>
    {data.available&&<details>
      <summary>{p?'Trocar chave Pix':'Cadastrar chave Pix'}</summary>
      <p>Use uma chave de sua titularidade. Alterações suspendem os repasses até nova aprovação.</p>
      <form className="vh-tools" onSubmit={register}>
        <select name="type" aria-label="Tipo de chave">
          <option>CPF</option><option>CNPJ</option><option value="EMAIL">E-mail</option>
          <option value="PHONE">Celular com +55</option><option value="EVP">Aleatória</option>
        </select>
        <input name="key" aria-label="Chave Pix" placeholder="Chave sem espaços" maxLength={100} required autoComplete="off"/>
        <button className="vh-dark" disabled={busy}>Enviar para análise</button>
      </form>
      <p role="status">{message}</p>
    </details>}
  </section>
}
export function VerifyDestinations({data,save}){
  if(!data)return null;
  return <section className="box">
    <h2>{data.enabled?'Repasses automáticos':'Repasses manuais'}</h2>
    {!data.enabled&&<p>Confira o beneficiário e o valor líquido. Faça o Pix no banco e só depois registre a transferência com a referência do comprovante.</p>}
    {data.destinations?.length===0&&<p>Nenhuma chave cadastrada.</p>}
    {data.destinations?.map(p=><form key={p.version+String(p.approved)} className="controls" onSubmit={e=>{
      e.preventDefault();
      save({action:'verifyDestination',version:p.version,approve:!p.approved,checked:e.currentTarget.elements.checkedOwner?.checked});
    }}>
      <strong>#{p.owner} · {p.name}</strong><span>{p.type} · {p.key}</span>
      {!p.approved&&<label><input name="checkedOwner" type="checkbox" required/> Conferi a identidade e a titularidade da chave no banco</label>}
      <button>{p.approved?'Suspender repasses':'Aprovar chave'}</button>
    </form>)}
  </section>
}
