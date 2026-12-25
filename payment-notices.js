import {allowed} from './admin.js';

// One current event per charge. Historical imports never generate new success alerts.
export function migrateNotices(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_notices(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      movement TEXT UNIQUE NOT NULL REFERENCES movements(id) ON DELETE CASCADE,
      status TEXT NOT NULL, recorded TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS notice_reads(
      user INTEGER REFERENCES users(id) ON DELETE CASCADE,
      notice INTEGER REFERENCES payment_notices(id) ON DELETE CASCADE,
      PRIMARY KEY(user,notice)
    );
    CREATE TRIGGER IF NOT EXISTS notify_pix_report AFTER UPDATE OF reported ON pix_orders
    WHEN OLD.reported IS NULL AND NEW.reported IS NOT NULL
    BEGIN
      INSERT OR REPLACE INTO payment_notices(movement,status) VALUES(NEW.movement,'reported');
    END;
    CREATE TRIGGER IF NOT EXISTS notify_manual_credit AFTER INSERT ON movements
    WHEN NEW.kind='charge' AND NEW.mode='manual' AND NEW.state='paid'
    BEGIN
      INSERT INTO payment_notices(movement,status) VALUES(NEW.id,NEW.state);
    END;
    CREATE TRIGGER IF NOT EXISTS notify_payment_state AFTER UPDATE OF state ON movements
    WHEN NEW.kind='charge' AND NEW.mode IN ('internal','live','manual') AND NEW.state<>OLD.state
    BEGIN
      DELETE FROM payment_notices WHERE movement=NEW.id;
      INSERT INTO payment_notices(movement,status)
        SELECT NEW.id,NEW.state WHERE NEW.state IN ('confirmed','paid','refunded','review','refunding','void');
    END;
  `);
}

export function installNotices(api,db,json){
  const query=db.prepare(`SELECT n.id,n.status,n.recorded,m.method,m.mode,CASE WHEN n.status='refunded' AND m.back>0 THEN m.back ELSE m.cents END cents,m.part,
    substr(m.booking,1,8) booking,b.cancelled,json_extract(l.data,'$.name') stay,
    CASE WHEN b.user=? THEN 'guest' WHEN c.owner=? THEN 'host' ELSE 'admin' END role
    FROM payment_notices n JOIN movements m ON m.id=n.movement
    JOIN bookings b ON b.id=m.booking JOIN contracts c ON c.booking=b.id
    JOIN listings l ON l.id=b.stayId
    WHERE c.demo=0 AND (?=1 OR (n.status<>'reported' AND (b.user=? OR c.owner=?)))
    AND NOT EXISTS(SELECT 1 FROM notice_reads WHERE user=? AND notice=n.id)
    ORDER BY n.id DESC LIMIT 6`);
  function list(u){
    return query.all(u.id,u.id,+allowed(u,'financeiro'),u.id,u.id,u.id);
  }
  api.get('/payment-notices',(req,res)=>res.json({user:req.account.id,items:list(req.account)}));
  api.post('/payment-notices/read',json,(req,res)=>{
    const u=req.account,id=req.body?.id;
    if(list(u).some(item=>item.id===id))
      db.prepare('INSERT OR IGNORE INTO notice_reads VALUES(?,?)').run(u.id,id);
    res.json({user:u.id,items:list(u)});
  });
}
