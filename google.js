import { createRemoteJWKSet, jwtVerify } from 'jose';
import { randomBytes } from 'node:crypto';

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export function googleLogin({ api, db, transaction, json, authLimit, fail, session, checkPassword, welcome = () => {},
  clientId = process.env.GOOGLE_CLIENT_ID, keys = googleKeys }) {
  if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    api.get('/google', (_, res) => res.json({ enabled: false }));
    return;
  }
  db.exec('CREATE TABLE IF NOT EXISTS google_accounts(subject TEXT PRIMARY KEY, user INTEGER UNIQUE NOT NULL REFERENCES users(id))');
  const challenges = new Map();
  const duration = 600000;
  api.get('/google', (req, res) => {
    const nonce = randomBytes(32).toString('hex');
    const key = randomBytes(32).toString('hex');
    for (const [k, v] of challenges) {
      if (v.until > Date.now() && challenges.size < 10000) break;
      challenges.delete(k);
    }
    challenges.set(key, { nonce, until: Date.now() + duration });
    res.cookie('google_login', key, {
      secure: req.secure || process.env.SECURE_COOKIE === '1',
      sameSite: 'strict', httpOnly: true, maxAge: duration, path: '/api/google',
    }).json({ enabled: true, clientId, nonce });
  });
  api.post('/google', authLimit, json, async (req, res) => {
    const key = req.headers.cookie?.match(/(?:^|;\s*)google_login=([a-f0-9]{64})(?:;|$)/)?.[1];
    const challenge = challenges.get(key);
    const expired = () => fail('A sessão do Google expirou. Atualize a página e tente novamente.', 401);
    if (!challenge || challenge.until <= Date.now()) expired();
    let claims;
    try {
      const { payload } = await jwtVerify(req.body.credential, keys, {
        algorithms: ['RS256'], issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: clientId, requiredClaims: ['exp', 'iat', 'sub'], maxTokenAge: '10m',
      });
      claims = payload;
    } catch {
      fail('Não foi possível confirmar sua identidade com o Google.', 401);
    }
    const { sub, email_verified, nonce, azp } = claims;
    const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
    if (!sub || typeof sub !== 'string' || sub.length > 255 || nonce !== challenge.nonce ||
        (azp !== undefined && azp !== clientId) || email_verified !== true ||
        email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      fail('Use uma conta Google com e-mail verificado.', 401);

    const linked = db.prepare('SELECT user FROM google_accounts WHERE subject=?').get(sub);
    const existing = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    const denied = () => fail('Conta indisponível para este login. Verifique seu acesso ou convite.', 403);
    if (existing?.disabled || existing?.pending || (existing?.admin && !linked)) denied();
    if (linked && linked.user !== existing?.id) denied();
    if (!linked && existing) {
      if (db.prepare('SELECT 1 FROM google_accounts WHERE user=?').get(existing.id)) denied();
      if (!req.body.password) return res.status(409).json({ link: true });
      if (!(await checkPassword(existing, req.body.password))) fail('Senha incorreta.', 401);
    }
    transaction(() => {
      if (!challenges.has(key) || challenge.until <= Date.now()) expired();
      const current = db.prepare('SELECT * FROM users WHERE email=?').get(email);
      if (current?.id !== existing?.id || current?.disabled || current?.pending || (current?.admin && !linked) ||
          current?.salt !== existing?.salt) denied();
      const name = String(claims.name || email.split('@')[0]).trim().slice(0, 70) || 'Hóspede';
      const id = current?.id ?? db.prepare('INSERT INTO users(name,email,salt,hash) VALUES(?,?,?,?)')
        .run(name, email, randomBytes(16).toString('hex'), randomBytes(64)).lastInsertRowid;
      if (!current) welcome(id, req.body.terms);
      if (!linked) db.prepare('INSERT INTO google_accounts(subject,user) VALUES(?,?)').run(sub, id);
      // Google already confirmed this address.
      db.prepare('INSERT INTO verified_emails(user,email,verified_at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at').run(id, email, Date.now());
      // The second factor is checked before the one-time Google challenge is spent.
      session(req, res, id);
      challenges.delete(key);
    });
    res.json({ ok: true });
  });
}
