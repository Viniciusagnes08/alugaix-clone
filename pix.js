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
    CREATE TABLE IF NOT EXISTS wire_receiver(
      id INTEGER PRIMARY KEY CHECK(id=1), holder TEXT NOT NULL, bank TEXT NOT NULL, swift TEXT NOT NULL,
      account TEXT NOT NULL, country TEXT NOT NULL, note TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pay_settings(id INTEGER PRIMARY KEY CHECK(id=1), hold INTEGER NOT NULL, since INTEGER NOT NULL);
  `);
  if(!db.prepare('PRAGMA table_info(pix_orders)').all().some(c=>c.name==='proof'))
    db.exec('ALTER TABLE pix_orders ADD COLUMN proof TEXT');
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
const wireFields=['holder','bank','swift','account','country','note'];
const tidy=(s,max)=>String(s||'').replace(/[\x00-\x1f\x7f]/g,' ').trim().replace(/\s+/g,' ').slice(0,max+1);
// The platform's own payment desk: Pix with its own key and bank transfers, checked against the statement.
export function internalPix({db,check,log,save,bank,card}){
  const receiver=()=>db.prepare('SELECT pixKey,name,city FROM pix_receiver WHERE id=1').get();
  const wire=()=>db.prepare('SELECT holder,bank,swift,account,country,note FROM wire_receiver WHERE id=1').get();
  const settings=()=>db.prepare('SELECT hold,since FROM pay_settings WHERE id=1').get()||{hold:0,since:0};
  const order=id=>db.prepare('SELECT txid,receiver,reported,proof,provider,expires FROM pix_orders WHERE movement=?').get(id);
  const ways=()=>[...(receiver()||bank.active()?['PIX']:[]),...(wire()?['BANK']:[]),...(card.active()?['CREDIT_CARD']:[])];
  const master=u=>check(u.admin&&u.master,'Somente o administrador master pode configurar o recebimento.',403);
  const idle=method=>check(!db.prepare("SELECT 1 FROM movements WHERE mode='internal' AND state='pending' AND method=?").get(method),
    'Há cobranças em aberto com estes dados. Confira ou encerre antes de trocar.');
  function setup(b,u){
    master(u);
    if(b.disable===true){
      idle('PIX');
      db.exec('DELETE FROM pix_receiver');
      record(db,u.id,'Pix desativado','Vemora Host');
      return;
    }
    const key=String(b.pixKey||'').trim().toLowerCase(), name=clean(b.name),city=clean(b.city);
    check(b.checked===true&&key.length<=77&&(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key)||
      /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(key)||/^\d{14}$/.test(key)),'Use uma chave aleatória, CNPJ ou e-mail e confirme a titularidade.');
    check(/^[A-Z0-9 .&'-]{2,25}$/.test(name)&&/^[A-Z .'-]{2,15}$/.test(city),'Revise o nome e a cidade do recebedor.');
    const old=receiver();
    if(old&&(old.pixKey!==key||old.name!==name||old.city!==city))idle('PIX');
    db.prepare('INSERT OR REPLACE INTO pix_receiver VALUES(1,?,?,?)').run(key,name,city);
    record(db,u.id,'Recebedor Pix configurado','Vemora Host',name);
  }
  function setupWire(b,u){
    master(u);idle('BANK');
    if(b.disable===true){
      db.exec('DELETE FROM wire_receiver');
      record(db,u.id,'Transferência internacional desativada','Vemora Host');
      return;
    }
    const [holder,bank,swift,account,country,note]=wireFields.map((k,i)=>tidy(b[k],[80,80,11,60,40,300][i]));
    check(b.checked===true&&holder.length>1&&holder.length<=80&&bank.length>1&&bank.length<=80&&country.length>1&&country.length<=40&&note.length<=300,
      'Preencha titular, banco e país e confirme a titularidade.');
    check(/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/i.test(swift),'O código SWIFT/BIC tem 8 ou 11 letras e números.');
    check(/^[A-Z0-9 .\/-]{4,60}$/i.test(account),'Confira o IBAN ou o número da conta.');
    db.prepare('INSERT OR REPLACE INTO wire_receiver VALUES(1,?,?,?,?,?,?)').run(holder,bank,swift.toUpperCase(),account.toUpperCase(),country,note);
    record(db,u.id,'Transferência internacional configurada','Vemora Host',holder);
  }
  function setupHold(b,u){
    master(u);
    check(Number.isInteger(b.hold)&&b.hold>=0&&b.hold<=168,'Informe um prazo de 0 a 168 horas.');
    // Only bookings made from now on get a deadline; older ones keep the rule they had.
    db.prepare('INSERT OR REPLACE INTO pay_settings VALUES(1,?,?)').run(b.hold,Date.now());
    record(db,u.id,'Prazo para pagamento','Novas reservas',b.hold?b.hold+' horas':'Sem prazo');
  }
  function issue(m){
    const code='VH'+m.id.replaceAll('-','').slice(0,23).toUpperCase();
    if(m.method==='BANK'){
      const to=wire();
      check(to,'A transferência bancária não está disponível.');
      db.prepare('INSERT INTO pix_orders(movement,txid,payload,receiver) VALUES(?,?,?,?)').run(m.id,code.slice(0,12),JSON.stringify(to),to.holder);
      return;
    }
    const config=receiver();
    check(config&&m.cents<=999999999999,'Confira a configuração do Pix e o valor.');
    db.prepare('INSERT INTO pix_orders(movement,txid,payload,receiver) VALUES(?,?,?,?)')
      .run(m.id,code,brCode(config,m.cents,code),config.name);
  }
  const image=async payload=>(await QRCode.toBuffer(payload,{width:480,margin:2})).toString('base64');
  async function qr(m){
    const {payload,txid}=db.prepare('SELECT payload,txid FROM pix_orders WHERE movement=?').get(m.id);
    if(m.method==='BANK')return {wire:JSON.parse(payload),txid};
    check(payload,'O código ainda está sendo gerado. Aguarde um instante.');
    return {payload,txid,encodedImage:await image(payload)};
  }
  // A code that no bank accepts, so sample listings can show the whole payment without any money.
  async function sample(){
    const payload='SIMULACAO VEMORA HOST - NAO PAGAR';
    return {payload,encodedImage:await image(payload)};
  }
  async function payoutQr(r,cents,to){
    const txid='VR'+r.id.replaceAll('-','').slice(0,23).toUpperCase();
    const name=clean(to.name).replace(/[^A-Z0-9 .&'-]/g,'').slice(0,25).trim()||'ANFITRIAO';
    const payload=brCode({pixKey:to.key,name,city:'BRASIL'},cents,txid);
    return {payload,txid,encodedImage:await image(payload)};
  }
  // The guest never confirms their own payment. The master runs the receiving account, so may confirm
  // bookings of listings they own; other administrators may not.
  const reviewer=(u,r)=>check(u.admin&&u.id!==r.user&&(u.id!==r.owner||u.master),
    'A conferência exige um administrador financeiro sem vínculo com a reserva.',403);
  function credit(m,u,{ref,date,fee=0,cents=m.cents},detail){
    check(m.kind==='charge'&&m.state==='pending','Cobrança já processada.');
    check(!db.prepare('SELECT 1 FROM movements WHERE upper(reference)=upper(?)').get(ref),'Este crédito já foi usado em outra cobrança.');
    check(validDate(date)&&date>=todayISO(new Date(m.created))&&date<=todayISO(),'Confira a data do crédito.');
    check(Number.isSafeInteger(fee)&&fee>=0&&fee<cents,'Confira a taxa bancária.');
    db.prepare('UPDATE movements SET reference=?,cents=? WHERE id=?').run(ref,cents,m.id);
    save({...m,cents},{state:'paid',creditDay:date,fee},u.id,detail);
  }
  function reconcile(b,u,m,r){
    const info=order(m.id);
    // PicPay told something that does not match the charge. After checking there, an administrator closes it.
    if(m.state==='review'&&(info?.provider||m.method==='CREDIT_CARD')&&b.action==='void'){
      reviewer(u,r);
      check(b.checked===true,'Confira o extrato antes de encerrar.');
      db.prepare('UPDATE pix_orders SET expires=0 WHERE movement=?').run(m.id);
      return save(m,{state:'void'},u.id,'Encerrada após conferência no provedor');
    }
    check(m.kind==='charge'&&m.state==='pending'&&info,'Cobrança já processada.');
    if(b.action==='reportPix'){
      check(u.id===r.user&&!r.cancelled,'Pagamento indisponível.',403);
      // Charges made at PicPay confirm themselves, so there is nothing to report.
      if(!info.reported&&!info.provider){
        const proof=tidy(b.proof,60).toUpperCase();
        check(proof.length<=60,'Confira o código da transação.');
        db.prepare('UPDATE pix_orders SET reported=?,proof=? WHERE movement=?').run(new Date().toISOString(),proof||null,m.id);
        log(u.id,'Viajante informou pagamento',m,info.txid);
      }
      return;
    }
    // Changing the way to pay closes the open charge, unless the guest already said it was paid.
    if(b.action==='void'&&u.id===r.user){
      check(!info.reported,'Pagamento já informado. Aguarde a conferência.');
      save(m,{state:'void'},u.id,'Encerrada pelo viajante');
      // Their own choice needs no notice.
      db.prepare('DELETE FROM payment_notices WHERE movement=?').run(m.id);
      return;
    }
    reviewer(u,r);
    if(b.action==='void'){
      check(b.checked===true,'Confira o extrato antes de encerrar.');
      return save(m,{state:'void'},u.id,'Encerrada sem crédito identificado');
    }
    check(b.action==='confirmPix'&&b.checked===true,'Confira o crédito no extrato.');
    const ref=String(b.reference||'').trim().toUpperCase();
    if(m.method==='BANK'){
      // Exchange and bank costs change what arrives, so the credited amount counts.
      check(ref.length>=3&&ref.length<=120&&Number.isSafeInteger(b.cents)&&b.cents>0&&b.cents<=m.cents*2,'Confira o valor creditado e a referência.');
      return credit(m,u,{ref,date:b.date,fee:b.fee,cents:b.cents},'Transferência conferida no extrato · '+info.txid);
    }
    check(b.cents===m.cents,'O valor do extrato deve corresponder à cobrança.');
    check(/^E[A-Z0-9]{31}$/.test(ref),'Informe um EndToEndId de Pix válido e ainda não utilizado.');
    credit(m,u,{ref,date:b.date,fee:b.fee},'Pix conferido no extrato · '+info.txid);
  }
  return {receiver,wire,settings,ways,order,setup,setupWire,setupHold,issue,qr,sample,payoutQr,reviewer,credit,reconcile};
}
