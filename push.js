// Notifications on the person's own device (Web Push). No account with any company is needed:
// the browser gives an address at its maker's service, and the message travels encrypted to it (RFC 8291 and 8292).
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { record } from './admin.js';
import { openText, pushKey, sealText } from './mfa-storage.js';

const hosts = /^(fcm\.googleapis\.com|([\w-]+\.)+push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/;
const most = 10;
const bytes = (text) => (typeof text === 'string' && /^[\w-]+=*$/.test(text) ? Buffer.from(text, 'base64url') : Buffer.alloc(0));

export function migratePush(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS push_keys(id INTEGER PRIMARY KEY CHECK(id=1),public TEXT NOT NULL,private TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS push_devices(endpoint TEXT PRIMARY KEY,user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS push_person ON push_devices(user);`);
}

export function encrypt(text, { p256dh, auth }, { salt = randomBytes(16), secret } = {}) {
  const pair = createECDH('prime256v1');
  if (secret) pair.setPrivateKey(secret);
  else pair.generateKeys();
  const receiver = bytes(p256dh),
    sender = pair.getPublicKey();
  const ikm = Buffer.from(hkdfSync('sha256', pair.computeSecret(receiver), bytes(auth), Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]), 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16)),
    nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([sender.length]), sender, cipher.update(text, 'utf8'), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
}

export function pushes({ db, fail, json, env, base, clock = Date.now, fetcher = fetch }) {
  const key = pushKey(env),
    available = !!key && !!base && !['preview', 'offline'].includes(env.NOSTAY_SEND);
  function keys() {
    let row = db.prepare('SELECT * FROM push_keys').get();
    if (!row) {
      const pair = createECDH('prime256v1');
      pair.generateKeys();
      // Fixed width: a private key may start with zeros.
      const secret = Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32);
      db.prepare('INSERT OR IGNORE INTO push_keys(id,public,private) VALUES(1,?,?)').run(pair.getPublicKey('base64url'), sealText(key, secret.toString('base64url')));
      row = db.prepare('SELECT * FROM push_keys').get();
    }
    return row;
  }
  const on = () => available && !!keys().enabled;
  const devices = (user) => db.prepare('SELECT * FROM push_devices WHERE user=?').all(user);
  const count = (user) => devices(user).length;
  function permit(origin) {
    const row = keys(),
      point = bytes(row.public);
    const signer = createPrivateKey({
      key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url'), d: openText(key, row.private) },
      format: 'jwk',
    });
    const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const text = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: base });
    return `vapid t=${text}.${sign('sha256', Buffer.from(text), { key: signer, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${row.public}`;
  }
  // Sends to every device that was on when the event happened (event times come in whole seconds).
  async function send(user, { title, text, path = '/', kind = 'aviso' }, born = Infinity) {
    if (!on()) return { state: 'hold', info: 'Notificações do app desligadas' };
    const list = devices(user).filter((d) => d.created <= born + 60000);
    if (!list.length) return { state: 'skipped', info: 'Nenhum aparelho com notificações' };
    const cut = text.length > 220 ? text.slice(0, 219).replace(/\s+\S*$/, '') + '…' : text;
    const body = JSON.stringify({ title, body: cut, url: path, tag: kind });
    let good = 0,
      later = 0;
    for (const d of list) {
      try {
        const r = await fetcher(d.endpoint, {
          method: 'POST',
          headers: { TTL: '86400', Urgency: 'normal', 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', Authorization: permit(new URL(d.endpoint).origin) },
          body: encrypt(body, d),
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
        if (r.status >= 200 && r.status < 300) good++;
        else if ([404, 410].includes(r.status)) db.prepare('DELETE FROM push_devices WHERE endpoint=?').run(d.endpoint);
        else if (r.status === 429 || r.status >= 500) later++;
      } catch {
        later++;
      }
    }
    if (good) return { state: 'accepted', info: good === 1 ? 'Enviada para 1 aparelho' : `Enviada para ${good} aparelhos` };
    if (later) return { state: 'retry', info: 'O serviço de notificações não respondeu' };
    return { state: 'skipped', info: 'O aparelho não recebe mais notificações' };
  }
  function read(subscription) {
    const { endpoint, keys: k } = subscription || {};
    let url;
    try {
      url = new URL(endpoint);
    } catch {}
    const point = bytes(k?.p256dh);
    if (!url || endpoint.length > 1000 || url.protocol !== 'https:' || url.port || url.username || !hosts.test(url.hostname) || point.length !== 65 || point[0] !== 4 || bytes(k?.auth).length !== 16)
      fail('Este navegador não é compatível com as notificações.');
    return { endpoint: url.href, p256dh: k.p256dh, auth: k.auth };
  }
  const limit = rateLimit({ windowMs: 600000, limit: 60, keyGenerator: (req) => 'push:' + req.account.id, message: { error: 'Muitas tentativas. Aguarde alguns minutos.' } });
  function manage(api) {
    const state = (user) => ({ on: on(), key: on() ? keys().public : '', devices: count(user) });
    api.get('/push', (req, res) => res.json(state(req.account.id)));
    api.post('/push', limit, json, async (req, res) => {
      const user = req.account.id,
        b = req.body || {};
      if (b.action === 'add') {
        if (!on()) fail('As notificações do app estão desligadas no momento.', 409);
        const d = read(b.subscription);
        db.prepare('INSERT INTO push_devices VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET created=CASE WHEN user=excluded.user THEN created ELSE excluded.created END,user=excluded.user,p256dh=excluded.p256dh,auth=excluded.auth').run(
          d.endpoint, user, d.p256dh, d.auth, clock());
        db.prepare('DELETE FROM push_devices WHERE user=? AND endpoint NOT IN (SELECT endpoint FROM push_devices WHERE user=? ORDER BY created DESC,rowid DESC LIMIT ?)').run(user, user, most);
      } else if (b.action === 'remove') db.prepare('DELETE FROM push_devices WHERE endpoint=? AND user=?').run(String(b.endpoint || ''), user);
      else if (b.action === 'test') {
        const texts = {
          pt: ['Notificações ligadas', 'Os avisos das suas reservas e mensagens chegam assim.'],
          en: ['Notifications are on', 'Updates about your bookings and messages will arrive like this.'],
          es: ['Notificaciones activadas', 'Los avisos de tus reservas y mensajes llegan así.'],
        };
        const [title, text] = texts[req.account.lang] || texts.pt;
        const { state: result } = await send(user, { title, text, path: '/', kind: 'teste' });
        if (result !== 'accepted') fail('A notificação não chegou a este aparelho. Ligue de novo.', 409);
      } else fail('Ação inválida.');
      res.json(state(user));
    });
  }
  return {
    on,
    send,
    manage,
    count,
    forget: (user) => db.prepare('DELETE FROM push_devices WHERE user=?').run(user),
    view: () => ({ available, on: on(), devices: db.prepare('SELECT count(*) AS n FROM push_devices').get().n, people: db.prepare('SELECT count(DISTINCT user) AS n FROM push_devices').get().n }),
    act(b, user) {
      if (!user.master) fail('Somente o administrador master configura os canais.', 403);
      if (typeof b.on !== 'boolean') fail('Ação inválida.');
      if (!available) fail('O servidor ainda não permite notificações. Confira NOSTAY_MFA_KEY, NOSTAY_PUBLIC_URL e NOSTAY_SEND.', 409);
      keys();
      db.prepare('UPDATE push_keys SET enabled=?').run(+b.on);
      record(db, user.id, b.on ? 'Notificações do app ligadas' : 'Notificações do app desligadas', 'Canais');
    },
  };
}
