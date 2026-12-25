import {accountAccess,allowed} from './admin.js';
import {catalog} from './message-texts.js';

// Payment notices for the traveler, the host and the team, sent by e-mail and WhatsApp.
export const isNotice=kind=>kind.startsWith('notice_');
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
      const key='notice_'+r.status+'_'+roleFor(current(db,id),r);
      if(catalog[key])enqueue({id:r.booking,user:id,data:r.data},key,now,r.id+':'+id);
    }
  }
  db.exec('DELETE FROM pending_deliveries');
}
// The payment behind a notice, or why the notice no longer applies.
export function noticeOf(db,job,r){
  const role=catalog[job.kind].audience;
  const tx=db.prepare(`SELECT m.*,n.status,n.id notice,c.owner FROM payment_notices n
    JOIN movements m ON m.id=n.movement JOIN contracts c ON c.booking=m.booking
    WHERE n.id=? AND m.booking=? AND c.demo=0`).get(Number(job.source.split(':')[0]),job.booking);
  if(!tx||job.kind!=='notice_'+tx.status+'_'+role)return {skip:'Evento financeiro substituído'};
  if(!r||roleFor(current(db,job.recipient),{user:r.user,owner:tx.owner})!==role)return {skip:'Destinatário sem vínculo ou permissão'};
  if(r.cancelled&&['paid','confirmed'].includes(tx.status))return {skip:'Reserva cancelada'};
  return {tx};
}
