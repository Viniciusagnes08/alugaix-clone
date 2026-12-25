import {randomUUID,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {record} from './admin.js';
import {todayISO} from './src/rules.js';
import {summarize} from './src/billing.js';

export function migratePayouts(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS payout_profiles(
      owner INTEGER PRIMARY KEY REFERENCES users, version TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL, encrypted TEXT NOT NULL, suffix TEXT NOT NULL,
      approvedBy INTEGER REFERENCES users, updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS automatic_payouts(
      booking TEXT PRIMARY KEY REFERENCES bookings, movement TEXT UNIQUE NOT NULL REFERENCES movements,
      version TEXT NOT NULL, approvedBy INTEGER NOT NULL REFERENCES users
    );
    CREATE TABLE IF NOT EXISTS payout_opt_in(booking TEXT PRIMARY KEY REFERENCES bookings, mode TEXT NOT NULL);
  `);
}
const formats={
  CPF:/^\d{11}$/,CNPJ:/^\d{14}$/,EMAIL:/^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  EVP:/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,PHONE:/^\+55\d{10,11}$/
};
export function payouts({db,gateway,secret:own,check,transaction,contract,rows,sync,insert,dispatch}){
  const secret=gateway?.payoutKey||own;
  const available=secret?.length===32;
  const enabled=!!(available&&gateway?.transfers&&gateway.automatic);
  function encode(key,version){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);
    cipher.setAAD(Buffer.from(version));
    return Buffer.concat([iv,cipher.update(key,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
  }
  function decode(row){
    const bytes=Buffer.from(row.encrypted,'base64');
    const decipher=createDecipheriv('aes-256-gcm',secret,bytes.subarray(0,12));
    decipher.setAAD(Buffer.from(row.version));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString('utf8');
  }
  // A changed server key makes old records unreadable; the host then registers the Pix key again.
  function readable(row){
    try{return decode(row)}catch{return ''}
  }
  function destination(owner){
    const row=available&&db.prepare('SELECT p.*,u.name FROM payout_profiles p JOIN users u ON u.id=p.owner WHERE p.owner=? AND p.approvedBy IS NOT NULL AND u.disabled=0').get(owner);
    const key=row&&readable(row);
    return key?{key,type:row.type,name:row.name}:null;
  }
  function edit(user,b){
    const uid=user.id,now=new Date().toISOString();
    if(b.action==='destination'){
      check(available,'O cadastro de chaves ainda não foi habilitado.');
      check(db.prepare('SELECT 1 FROM listings WHERE owner=?').get(uid),'Cadastre seu imóvel antes de configurar o repasse.',403);
      const key=typeof b.key==='string'?b.key.trim():'',version=randomUUID();
      check(Object.hasOwn(formats,b.type)&&key.length<=100&&formats[b.type].test(key),'Confira o tipo e o formato da chave Pix.');
      db.prepare('INSERT OR REPLACE INTO payout_profiles VALUES(?,?,?,?,?,NULL,?)')
        .run(uid,version,b.type,encode(key,version),key.slice(-4),now);
      record(db,uid,'Chave Pix enviada para análise','Anfitrião #'+uid);
    }else{
      check(user.master&&user.admin,'Somente o administrador master pode validar chaves.',403);
      const row=db.prepare('SELECT * FROM payout_profiles WHERE version=?').get(String(b.version));
      check(row&&typeof b.approve==='boolean','Chave desatualizada. Recarregue os dados.');
      if(b.approve)check(available&&readable(row)&&b.checked===true,'Confirme a titularidade da chave.');
      db.prepare('UPDATE payout_profiles SET approvedBy=?,updated=? WHERE version=?').run(b.approve?uid:null,now,row.version);
      record(db,uid,b.approve?'Chave Pix aprovada':'Chave Pix suspensa','Anfitrião #'+row.owner,row.version);
    }
  }
  function view(user,admin){
    const profile=db.prepare('SELECT type,suffix,approvedBy IS NOT NULL AS approved FROM payout_profiles WHERE owner=?').get(user.id);
    const destinations=admin&&user.master&&available?
      db.prepare('SELECT p.*,u.name FROM payout_profiles p JOIN users u ON u.id=p.owner ORDER BY p.updated DESC').all()
        .map(row=>({name:row.name,owner:row.owner,type:row.type,version:row.version,approved:!!row.approvedBy,
          key:row.approvedBy?'••••'+row.suffix:readable(row)||'Ilegível. Peça um novo cadastro.'})):undefined;
    return {profile,destinations,available,enabled};
  }
  function eligible(id){
    const r=contract(id);
    if(!r||!r.owner||r.owner===r.user||r.cancelled||r.end>todayISO()||(!r.departure&&r.end===todayISO()))return;
    if(!!r.demo!==(gateway.mode==='sandbox'))return;
    const p=db.prepare('SELECT p.* FROM payout_profiles p JOIN users u ON u.id=p.owner JOIN listings l ON l.owner=u.id WHERE l.id=? AND p.owner=? AND p.approvedBy IS NOT NULL AND u.disabled=0').get(r.stayId,r.owner);
    if(!p)return;
    const list=rows(id);
    if(list.some(m=>m.kind==='payout'||(m.state!=='void'&&(m.state!=='paid'||m.mode!==gateway.mode||!m.remote))))return;
    const s=summarize(r,list,todayISO());
    if(s.ready&&!s.review)return {r,p,s,charges:list.filter(m=>m.state==='paid')};
  }
  let running=false,cursor=0;
  async function run(){
    if(!enabled||running)return;
    running=true;
    try{
      const batch=db.prepare("SELECT o.rowid AS n,o.booking FROM payout_opt_in o JOIN bookings b ON b.id=o.booking WHERE o.rowid>? AND o.mode=? AND b.end<=? AND b.cancelled=0 AND NOT EXISTS(SELECT 1 FROM movements m WHERE m.booking=o.booking AND m.kind='payout') ORDER BY o.rowid LIMIT 50").all(cursor,gateway.mode,todayISO());
      for(const {booking,n} of batch){
        cursor=n;
        try{
          const candidate=eligible(booking);
          if(!candidate)continue;
          let verified=true;
          for(const m of candidate.charges){
            const status=await sync(m,null);
            if(status.state!=='paid'||status.fee!==m.fee)verified=false;
          }
          if(!verified)continue;
          const job=transaction(()=>{
            const ready=eligible(booking);
            if(!ready||ready.p.version!==candidate.p.version||ready.s.share!==candidate.s.share)return;
            const {r,p,s}=ready;
            const form={type:p.type,key:decode(p)};
            const move=insert(r,'payout',gateway.mode,'PIX','payout',s.share,{}, {id:null});
            db.prepare('INSERT INTO automatic_payouts VALUES(?,?,?,?)').run(booking,move.id,p.version,p.approvedBy);
            return {move,form};
          });
          if(job)await dispatch(job.move,{id:null},job.form);
        }catch{console.error('Repasse pendente de conferência',booking.slice(0,8))}
      }
      if(batch.length<50)cursor=0;
    }finally{running=false}
  }
  function enroll(m){
    if(enabled&&m.mode===gateway.mode&&m.kind==='charge')
      db.prepare('INSERT OR IGNORE INTO payout_opt_in VALUES(?,?)').run(m.booking,m.mode);
  }
  return {run,edit,view,enroll,destination};
}
