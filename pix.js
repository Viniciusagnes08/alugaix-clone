import QRCode from 'qrcode';
import {record} from './admin.js';
import {todayISO,validDate} from './src/rules.js';

export function migratePix(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS pix_receiver(
      id INTEGER PRIMARY KEY CHECK(id=1), pixKey TEXT NOT NULL, name TEXT NOT NULL, city TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pix_orders(
      movement TEXT PRIMARY KEY REFERENCES movements, txid TEXT UNIQUE NOT NULL,
      payload TEXT NOT NULL, receiver TEXT NOT NULL, reported TEXT);
  `);
}

function field(id,value){
  if(!value||value.length>99||/[^\x20-\x7e]/.test(value))throw Error('Campo Pix inválido');
  return id+String(value.length).padStart(2,'0')+value;
}
export function crc16(text){
  let crc=0xffff;
  for(const byte of Buffer.from(text)){
    crc^=byte<<8;
    for(let i=0;i<8;i++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4,'0');
}
export function brCode({pixKey,name,city},cents,txid){
  const code='000201'+field('26',field('00','br.gov.bcb.pix')+field('01',pixKey))+
    '520400005303986'+field('54',(cents/100).toFixed(2))+'5802BR'+field('59',name)+field('60',city)+
    field('62',field('05',txid))+'6304';
  return code+crc16(code);
}
const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
export function internalPix({db,check,log,save}){
  const receiver=()=>db.prepare('SELECT pixKey,name,city FROM pix_receiver WHERE id=1').get();
  const order=id=>db.prepare('SELECT txid,receiver,reported FROM pix_orders WHERE movement=?').get(id);
  function setup(b,u){
    check(u.admin&&u.master,'Somente o administrador master pode configurar o Pix.',403);
    check(!db.prepare("SELECT 1 FROM movements WHERE mode='internal' AND state='pending'").get(),'Concilie as cobranças Pix em aberto antes de trocar a chave.');
    if(b.disable===true){
      db.exec('DELETE FROM pix_receiver');
      record(db,u.id,'Pix desativado','Vemora Host');
      return;
    }
    const key=String(b.pixKey||'').trim().toLowerCase(), name=clean(b.name),city=clean(b.city);
    check(b.checked===true&&key.length<=77&&(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key)||
      /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(key)||/^\d{14}$/.test(key)),'Use uma chave aleatória, CNPJ ou e-mail e confirme a titularidade.');
    check(/^[A-Z0-9 .&'-]{2,25}$/.test(name)&&/^[A-Z .'-]{2,15}$/.test(city),'Revise o nome e a cidade do recebedor.');
    db.prepare('INSERT OR REPLACE INTO pix_receiver VALUES(1,?,?,?)').run(key,name,city);
    record(db,u.id,'Recebedor Pix configurado','Vemora Host',name);
  }
  function issue(m){
    const config=receiver(),txid='VH'+m.id.replaceAll('-','').slice(0,23).toUpperCase();
    check(config&&m.cents<=999999999999,'Confira a configuração do Pix e o valor.');
    db.prepare('INSERT INTO pix_orders(movement,txid,payload,receiver) VALUES(?,?,?,?)')
      .run(m.id,txid,brCode(config,m.cents,txid),config.name);
  }
  async function qr(m){
    const {payload}=db.prepare('SELECT payload FROM pix_orders WHERE movement=?').get(m.id);
    return {payload,encodedImage:(await QRCode.toBuffer(payload,{width:360,margin:4})).toString('base64')};
  }
  function reconcile(b,u,m,r){
    check(m.kind==='charge'&&m.state==='pending','Cobrança já processada.');
    const info=order(m.id);
    if(b.action==='reportPix'){
      check(u.id===r.user&&!r.cancelled,'Pagamento indisponível.',403);
      if(!info.reported){
        db.prepare('UPDATE pix_orders SET reported=? WHERE movement=?').run(new Date().toISOString(),m.id);
        log(u.id,'Viajante informou pagamento Pix',m,info.txid);
      }
      return;
    }
    check(u.admin&&u.id!==r.user&&u.id!==r.owner,'A conferência exige um administrador financeiro sem vínculo com a reserva.',403);
    if(b.action==='void'){
      check(b.checked===true,'Confira o extrato antes de encerrar.');
      return save(m,{state:'void'},u.id,'Pix encerrado sem crédito identificado');
    }
    check(b.action==='confirmPix'&&b.checked===true&&b.cents===m.cents,'O valor do extrato deve corresponder à cobrança.');
    const ref=String(b.reference||'').trim().toUpperCase();
    check(/^E[A-Z0-9]{31}$/.test(ref)&&!db.prepare('SELECT 1 FROM movements WHERE upper(reference)=?').get(ref),'Informe um EndToEndId de Pix válido e ainda não utilizado.');
    check(validDate(b.date)&&b.date>=todayISO(new Date(m.created))&&b.date<=todayISO(),'Confira a data do crédito.');
    check(Number.isSafeInteger(b.fee)&&b.fee>=0&&b.fee<m.cents,'Confira a taxa bancária.');
    db.prepare('UPDATE movements SET reference=? WHERE id=?').run(ref,m.id);
    save(m,{state:'paid',creditDay:b.date,fee:b.fee},u.id,'Pix conferido no extrato · '+info.txid);
  }
  return {receiver,order,setup,issue,qr,reconcile};
}
