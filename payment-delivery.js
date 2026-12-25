import {accountAccess,allowed} from './admin.js';
import {money} from './src/data.js';
import {methods} from './src/billing.js';

export const roles={guest:'Viajante',host:'Anfitrião',admin:'Financeiro'};
export const routes={guest:'/viajante?aba=pagamentos',host:'/anfitriao?aba=ganhos',admin:'/admin?aba=financeiro'};
const types={
  reported:['Pagamento informado','O viajante informou um pagamento de {valor}. Confira o crédito no extrato antes de dar baixa.'],
  confirmed:['Pagamento aprovado','O pagamento de {valor} foi aprovado e aguarda liquidação.'],
  paid:['Pagamento recebido','O crédito de {valor} foi registrado. O repasse ao anfitrião é uma etapa separada.'],
  refunding:['Estorno em andamento','O estorno de {valor} está em processamento.'],
  refunded:['Estorno registrado','O estorno de {valor} foi registrado.'],
  review:['Pagamento em revisão','O lançamento de {valor} precisa de conferência. Aguarde a análise antes de pagar novamente.'],
  void:['Cobrança cancelada','A cobrança de {valor} foi cancelada. Não utilize o código dessa cobrança.'],
};
export const targets={payment:'guest',refund:'guest'};
export const additional={};
for(const [status,[title,text]] of Object.entries(types)){
  for(const role of Object.keys(roles)){
    if(status==='reported'&&role!=='admin')continue;
    if(role==='guest'&&['paid','refunded'].includes(status))continue;
    const key='notice_'+status+'_'+role;
    targets[key]=role;
    additional[key]=[title,'Reserva {codigo} · {imovel} · {metodo}. '+text,0];
  }
}
export function installDelivery(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS pending_deliveries(notice INTEGER PRIMARY KEY REFERENCES payment_notices ON DELETE CASCADE);
    CREATE TRIGGER IF NOT EXISTS schedule_delivery AFTER INSERT ON payment_notices
    BEGIN INSERT OR IGNORE INTO pending_deliveries VALUES(NEW.id); END;
  `);
}
const current=(db,id)=>db.prepare('SELECT id,name,email,admin,master,grants FROM users WHERE id=? AND disabled=0 AND pending=0').get(id);
function roleFor(person,r){
  if(!person)return null;
  if(person.id===r.user)return 'guest';
  if(person.id===r.owner)return 'host';
  if(allowed(accountAccess(person),'financeiro'))return 'admin';
}
export function planDelivery(db,enqueue,now){
  const events=db.prepare(`SELECT n.id,n.status,n.movement,b.id booking,b.user,c.owner,l.data
    FROM pending_deliveries d JOIN payment_notices n ON n.id=d.notice
    JOIN movements m ON m.id=n.movement JOIN bookings b ON b.id=m.booking
    JOIN contracts c ON c.booking=b.id JOIN listings l ON l.id=b.stayId WHERE c.demo=0`).all();
  const admins=events.length?db.prepare('SELECT id FROM users WHERE admin=1 AND disabled=0').all().map(a=>a.id):[];
  for(const r of events){
    for(const id of new Set([r.user,r.owner,...admins])){
      if(!id)continue;
      const role=roleFor(current(db,id),r);
      const key='notice_'+r.status+'_'+role;
      if(additional[key])enqueue({id:r.booking,user:id,data:r.data},key,now,r.id+':'+id);
    }
  }
  db.exec('DELETE FROM pending_deliveries');
}
export function renderDelivery(db,job,r,rule){
  const role=targets[job.kind];
  const tx=db.prepare(`SELECT m.*,n.status,n.id notice,c.owner FROM payment_notices n
    JOIN movements m ON m.id=n.movement JOIN contracts c ON c.booking=m.booking
    WHERE n.id=? AND m.booking=? AND c.demo=0`).get(Number(job.source.split(':')[0]),job.booking);
  if(!tx||job.kind!=='notice_'+tx.status+'_'+role)return {skip:'Evento financeiro substituído'};
  const u=current(db,job.recipient);
  if(!r||roleFor(u,{user:r.user,owner:tx.owner})!==role)return {skip:'Destinatário sem vínculo ou permissão'};
  if(r.cancelled&&['paid','confirmed'].includes(tx.status))return {skip:'Reserva cancelada'};
  if(!rule.enabled||!rule[job.channel])return {skip:'Regra pausada'};
  const opt=db.prepare('SELECT * FROM guest_options WHERE user=?').get(u.id);
  const values={nome:u.name,codigo:r.id.slice(0,8),imovel:JSON.parse(r.data).name,valor:money(tx.cents/100),metodo:methods[tx.method]};
  const content={title:additional[job.kind][0],text:rule.body.replace(/\{(\w+)\}/g,(_,k)=>values[k]??''),path:routes[role]};
  if(!opt?.[job.channel]||(job.channel==='whatsapp'&&!opt.phone))return {skip:'Canal sem autorização',content};
  return {content,to:{email:u.email,phone:opt.phone},detail:{event:job.kind},demo:!!JSON.parse(r.data).demo};
}
