import {installNotices,migrateNotices} from './payment-notices.js';
import { googleLogin } from './google.js';
import { installExchange } from './exchange.js';
import { automation, migrateAutomation, migrateDirect } from './automation.js';
import { externalRanges } from './availability.js';
import { migrateCalendar } from './calendar-sync.js';
import { finance, migrateFinance } from './finance.js';

import { accountAccess, allowed, installAdmin, migrate, record, tokenHash } from './admin.js';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { digest, hashPassword, matchesPassword, validOrigin } from './security.js';
import { migrateMfa, mfaKey, payoutKey, bankKey, cardKey, consumeMfaFactor } from './mfa-storage.js';
import { migrateAccountTokens, issueAccountToken, consumeAccountToken } from './account-tokens.js';
import { createChannels, migrateChannels } from './channels.js';
import { campaigns as createCampaigns, migrateCampaigns } from './campaigns.js';
import { installContactLinks } from './contact-links.js';
import { installAccount } from './account.js';
import { installContact, migrateContact } from './contact.js';
import { migrateSite, siteRules } from './site-rules.js';
import { cancellations, migrateCancellations } from './cancellations.js';
import { coupons as createCoupons, migrateCoupons } from './coupons.js';
import { migrateReviews, reviews as createReviews } from './reviews.js';
import { sitePages } from './pages.js';
import { care as createCare, migrateCare } from './care.js';
import { growth as createGrowth, migrateGrowth } from './growth.js';
import { migrateSafety, safety as createSafety } from './safety.js';
import { migratePush, pushes as createPushes } from './push.js';
import { houseHours, houseOf, policies } from './src/policies.js';
import { countries, countryOf, todayAt } from './src/places.js';
import tzlookup from '@photostructure/tz-lookup';
import sharp from 'sharp';
import { stays } from './src/data.js';
import { withSamplePhotos } from './sample-photos.js';
import { geocoder } from './geo.js';
import { available, amenities, addDays, minStay, quote, todayISO, validDate } from './src/rules.js';

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const amount = (v) =>
  Number.isFinite(v) && v >= 0 && v <= 100000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
function checkDates(start, end, today) {
  if (!validDate(start) || !validDate(end) || start < today || end <= start || end > addDays(today, 730))
    fail('Escolha datas válidas nos próximos dois anos.');
}
const clean = (s, max = 100) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const asStay = (r) => r && { ...JSON.parse(r.data), id: r.id };
function validateListing(b) {
  const listing = {
    name: clean(b.name),
    city: clean(b.city),
    area: clean(b.area),
    description: clean(b.description, 2500),
  };
  if (Object.values(listing).some((x) => x.length < 2))
    fail('Preencha nome, cidade, bairro e descrição.');
  for (const k of ['guests', 'beds', 'rooms', 'baths']) {
    if (!integer(b[k], 1, k === 'guests' ? 16 : 40))
      fail('Confira a capacidade e a quantidade de cômodos.');
    listing[k] = b[k];
  }
  if (!amount(b.price) || !b.price || !amount(b.cleaning))
    fail('Confira o valor da diária e da limpeza.');
  if (
    !Number.isFinite(b.lat) ||
    !Number.isFinite(b.lng) ||
    Math.abs(b.lat) > 85 ||
    Math.abs(b.lng) > 180
  )
    fail('Marque o imóvel no mapa.');
  if (!countries.includes(b.country)) fail('Escolha o país do imóvel.');
  if (!Array.isArray(b.features) || !b.features.every((x) => amenities.includes(x)))
    fail('Confira as comodidades.');
  const { weekend = 0, weekly = 0, monthly = 0, minNights = 1, extra = null } = b;
  if (!amount(weekend)) fail('Confira o preço de fim de semana.');
  if (!integer(weekly, 0, 60) || !integer(monthly, 0, 60) || (monthly && monthly < weekly)) fail('Os descontos vão de 0 a 60%, e o de 28 noites não pode ser menor que o de 7.');
  if (!integer(minNights, 1, 60)) fail('O mínimo de noites vai de 1 a 60.');
  if (extra && (!integer(extra.after, 1, listing.guests) || !amount(extra.fee))) fail('Confira o valor por hóspede extra.');
  const cancellation = b.cancellation ?? 'flexible';
  if (!Object.hasOwn(policies, cancellation)) fail('Escolha uma política de cancelamento.');
  return {
    ...listing,
    cancellation,
    house: validateHouse(b.house ?? {}),
    lat: b.lat,
    lng: b.lng,
    country: b.country,
    timezone: tzlookup(b.lat, b.lng),
    price: b.price,
    cleaning: b.cleaning,
    weekend,
    weekly,
    monthly,
    minNights,
    extra: extra?.fee ? { after: extra.after, fee: extra.fee } : null,
    features: b.features,
    rates: {},
    rating: 0,
    reviews: 0,
  };
}
function validateHouse(b) {
  const house = houseOf({});
  for (const [key, options] of Object.entries(houseHours)) {
    const value = b[key] ?? house[key];
    if (!options.includes(value) && !(value === '' && ['until', 'quiet'].includes(key))) fail('Confira os horários do imóvel.');
    house[key] = value;
  }
  if (house.until && house.until <= house.checkin) fail('O horário final da entrada deve ser depois do inicial.');
  for (const key of ['children', 'smoking', 'parties']) house[key] = typeof b[key] === 'boolean' ? b[key] : house[key];
  house.note = clean(b.note, 600);
  return house;
}
async function photo(buffer) {
  if (typeof buffer !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(buffer))
    fail('Selecione fotos JPG, PNG ou WebP.');
  try {
    return await sharp(Buffer.from(buffer.split(',')[1], 'base64'), { limitInputPixels: 32000000 })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
  } catch {
    fail('Não foi possível processar a foto selecionada.');
  }
}
export function createApi(file, gateway = null, options = {}) {
  const db = new DatabaseSync(file);
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000;' +
      'CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,salt TEXT NOT NULL,hash BLOB NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user INTEGER REFERENCES users,expires INTEGER NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS listings(id INTEGER PRIMARY KEY,owner INTEGER REFERENCES users,data TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY,content BLOB NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY,stayId INTEGER NOT NULL REFERENCES listings,user INTEGER REFERENCES users,start TEXT NOT NULL,end TEXT NOT NULL,guests INTEGER,total REAL,cancelled INTEGER DEFAULT 0,CHECK(start<end));' +
      'CREATE INDEX IF NOT EXISTS stayDates ON bookings(stayId,start,end) WHERE cancelled=0;',
  );
  const exchange = installExchange(db, options.exchange);
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  const env = options.env || process.env;
  const limits = {
    nights: Math.min(730, Math.max(1, Number(env.NOSTAY_MAX_NIGHTS) || 90)),
    open: Math.max(1, Number(env.NOSTAY_MAX_OPEN_BOOKINGS) || 3),
    hold: Math.max(0, Number(env.NOSTAY_HOLD_HOURS) || 0),
  };
  const verifiedEmail = (user) =>
    !!db.prepare('SELECT 1 FROM verified_emails WHERE user=? AND email=?').get(user.id, user.email);
  // When account e-mail works, publishing and booking need a confirmed address.
  const requireVerified = (user) => {
    if (channels.accountReady() && !user.admin && !verifiedEmail(user))
      fail('Confirme seu e-mail em Minha conta antes de continuar.', 403);
  };
  const clock = options.clock || Date.now;
  const dayAt = (stay) => todayAt(stay, clock());
  const getStay = (id) => asStay(db.prepare('SELECT * FROM listings WHERE id=?').get(id));
  const ranges = () => {
    // One day back, because the last night may not be over yet where the place is.
    const from = addDays(todayISO(new Date(clock())), -1);
    const local = db.prepare('SELECT stayId,start,end FROM bookings WHERE cancelled=0 AND end>?').all(from);
    return local.concat(
      externalRanges(db, local)
        .filter((r) => r.end > from)
        .map(({ stayId, start, end, external }) => ({ stayId, start, end, external })),
    );
  };
  transaction(() => {
    migrate(db);
    migrateAccountTokens(db);
    migrateMfa(db);
    db.exec(`
      CREATE TABLE IF NOT EXISTS favorites(user INTEGER REFERENCES users(id),stay INTEGER REFERENCES listings(id),PRIMARY KEY(user,stay));
      CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY,stay INTEGER REFERENCES listings(id),guest INTEGER REFERENCES users(id),host INTEGER REFERENCES users(id),UNIQUE(stay,guest,host));
      CREATE INDEX IF NOT EXISTS threads_guest ON threads(guest);
      CREATE INDEX IF NOT EXISTS threads_host ON threads(host);
      CREATE TABLE IF NOT EXISTS chat_messages(id INTEGER PRIMARY KEY,thread TEXT REFERENCES threads(id),sender INTEGER REFERENCES users(id),body TEXT,ts INTEGER,seen INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS chat_order ON chat_messages(thread,id);
    `);
    migrateFinance(db);
    migrateNotices(db);
    migrateAutomation(db);
    migrateCalendar(db);
    migrateContact(db);
    migrateDirect(db);
    migrateChannels(db);
    migrateCampaigns(db);
    migrateSite(db);
    migrateCancellations(db);
    migrateCoupons(db);
    migrateReviews(db);
    migratePush(db);
    migrateSafety(db);
    migrateCare(db);
    migrateGrowth(db);
    for (const s of stays) {
      if (getStay(s.id)) continue;
      const features = amenities.filter((x, i) => i < 4 || i === 8 || (i + s.id) % 3 === 0);
      const rates = {
        [addDays(todayISO(), 3)]: Math.round(s.price * 0.9),
        [addDays(todayISO(), 4)]: Math.round(s.price * 0.9),
      };
      db.prepare('INSERT INTO listings(id,data) VALUES(?,?)').run(
        s.id,
        JSON.stringify({ ...s, features, photos: [s.image], rates, cleaning: 0, demo: true }),
      );
      for (const [n, len] of [
        [5 + (s.id % 5) * 2, 2],
        [19 + (s.id % 4) * 3, 3],
      ])
        db.prepare('INSERT INTO bookings(id,stayId,start,end) VALUES(?,?,?,?)').run(
          randomUUID(),
          s.id,
          addDays(todayISO(), n),
          addDays(todayISO(), n + len),
        );
    }
  });
  const api = express.Router();
  api.get('/calendar/:token.ics', (req, res) => automations.serve(req, res));
  const channels = createChannels({
    db, transaction, fail, env, clock: options.clock, fetcher: options.send, makeSmtp: options.makeSmtp,
    reauth: (req) => requireMfa(req, req.account.id, Date.now()),
  });
  const pushes = createPushes({ db, fail, json: express.json({ limit: '8kb' }), env, base: channels.base, clock: options.clock, fetcher: options.push });
  installContactLinks({ api, channels, keep: (m) => inbox.fromWhatsApp(m) });
  const billing = finance({
    db,
    transaction,
    fail,
    gateway,
    holdHours: limits.hold,
    payoutSecret: payoutKey(env),
    bankSecret: bankKey(env),
    bankOptions: options.picpay,
    cardSecret: cardKey(env),
    cardOptions: options.card,
    base: channels.base,
    reauth: (req) => requireMfa(req, req.account.id, Date.now()),
  });
  const site = siteRules({ db, transaction, fail, json: express.json({ limit: '300kb' }), clean, clock: options.clock });
  const coupons = createCoupons({ db, transaction, fail, json: express.json({ limit: '8kb' }), amount, integer, clock: options.clock });
  const reviews = createReviews({ db, transaction, fail, json: express.json({ limit: '16kb' }), clock: options.clock });
  const trust = createSafety({ db, transaction, fail, clean, env, clock: options.clock });
  const growth = createGrowth({ db, transaction, fail, clean, json: express.json({ limit: '8kb' }), channels, clock: options.clock });
  const care = createCare({ db, transaction, fail, json: express.json({ limit: '4kb' }), copies: options.copies ?? env.NOSTAY_COPIES, reauth: (req) => requireMfa(req, req.account.id, Date.now()), clock: options.clock });
  const ending = cancellations({ db, fail, billing, withdrawal: site.withdrawal, clock: options.clock });
  if(gateway?.webhook)api.post(gateway.webhook, express.json({ limit: '1mb' }), billing.webhook);
  api.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    if (
      req.method !== 'GET' &&
      (!req.is('application/json') ||
        req.get('X-Nostay') !== '1' ||
        !validOrigin(req.headers.origin, req.headers.host))
    )
      return res.status(403).json({ error: 'Origem inválida.' });
    req.token = digest(req.headers.cookie?.match(/(?:^|;\s*)nostay=([a-f0-9]{64})(?:;|$)/)?.[1] || '');
    req.account = db
      .prepare(
        'SELECT id,name,email,lang,admin,master,grants,marketMode FROM users JOIN sessions ON sessions.user=users.id WHERE disabled=0 AND token=? AND expires>?',
      )
      .get(req.token, Date.now());
    req.account = accountAccess(req.account);
    // Messages follow the language the person last used on the site.
    const lang = req.get('X-Vemora-Lang');
    if (req.account && ['pt', 'en', 'es'].includes(lang) && lang !== req.account.lang) {
      db.prepare('UPDATE users SET lang=? WHERE id=?').run(lang, req.account.id);
      req.account.lang = lang;
    }
    next();
  });
  api.get('/photos/:id', (req, res) => {
    const p = db.prepare('SELECT content FROM photos WHERE id=?').get(req.params.id);
    if (!p) fail('Foto não encontrada.', 404);
    res.removeHeader('X-Robots-Tag');
    res.type('webp').set('Cache-Control', 'public, max-age=86400').send(Buffer.from(p.content));
  });
  // Listings that anyone may open, for search engines and link previews.
  const pages = sitePages({
    db, base: channels.base, fail, reviews,
    stays: () => db.prepare('SELECT * FROM listings ORDER BY id').all().map((row) => ({ ...withSamplePhotos(asStay(row)), paused: !!row.paused })).filter((s) => !s.review),
  });
  pages.open(api);
  api.get('/state', (req, res) => {
    const user = req.account;
    const mine = user
      ? db.prepare('SELECT b.*,q.policy,q.house,q.zone,q.price FROM bookings b LEFT JOIN booking_rules q ON q.booking=b.id WHERE b.user=? ORDER BY b.rowid DESC').all(user.id)
          .map((r) => ({ ...r, house: houseOf(JSON.parse(r.house || '{}')), price: r.price && coupons.open(JSON.parse(r.price)) }))
      : [];
    const scores = Object.fromEntries(
      db
        .prepare(
          'SELECT b.stayId AS stay,count(*) AS n,round(avg(f.score),2) AS avg FROM feedback f JOIN bookings b ON b.id=f.booking GROUP BY b.stayId',
        )
        .all()
        .map((r) => [r.stay, r]),
    );
    const known = trust.allVerified();
    const list = db
      .prepare('SELECT * FROM listings ORDER BY id')
      .all()
      .filter((row) => !JSON.parse(row.data).review || row.owner === user?.id || allowed(user, 'imoveis'))
      .map((row) => {
        const stay = withSamplePhotos(asStay(row));
        const real = scores[row.id];
        // Demo listings keep illustrative scores; real listings show only guest reviews.
        if (!stay.demo) Object.assign(stay, { rating: real?.avg || 0, reviews: real?.n || 0 });
        return { ...stay, verified: known.has(row.owner), canChat: !!row.owner, paused: !!row.paused, mine: row.owner === user?.id };
      });
    const blocks = user
      ? db
          .prepare(
            'SELECT b.id,b.stayId,b.start,b.end FROM bookings b JOIN listings l ON l.id=b.stayId WHERE l.owner=? AND b.user IS NULL AND b.cancelled=0 AND b.end>? ORDER BY b.start',
          )
          .all(user.id, addDays(todayISO(), -1))
      : [];
    res.json({
      payments: billing.mode(),
      exchange: exchange.current(),
      user: user ? { ...user, verified: verifiedEmail(user), founder: growth.founder(user.id) } : null,
      rules: { maxNights: limits.nights, maxOpen: limits.open, verify: channels.accountReady(), mfa: !!mfaKey(env), withdrawal: site.withdrawal() },
      terms: site.version(),
      site: growth.site(),
      list,
      ranges: ranges(),
      mine,
      blocks,
      likes:user?db.prepare('SELECT stay FROM favorites WHERE user=? ORDER BY rowid DESC').all(user.id).map(r=>r.stay):[],
      unread:user?db.prepare(`SELECT count(CASE WHEN guest=? THEN 1 END) guest,count(CASE WHEN host=? THEN 1 END) host
        FROM threads t JOIN chat_messages m ON t.id=m.thread WHERE (guest=? OR host=?) AND sender<>? AND seen=0`).get(...Array(5).fill(user.id)):{},
    });
  });
  const json = express.json({ limit: '16kb' });
  const authLimit = rateLimit({
    windowMs: 600000,
    limit: 30,
    message: { error: 'Muitas tentativas. Aguarde alguns minutos.' },
  });
  const accountLimit = rateLimit({
    windowMs: 900000,
    limit: 8,
    skipSuccessfulRequests: true,
    skip: (req) => req.path !== '/login',
    keyGenerator: (req) => 'login:' + clean(req.body?.email, 254).toLowerCase(),
    message: { error: 'Muitas tentativas para esta conta. Aguarde 15 minutos ou recupere a senha.' },
  });
  api.post(['/register', '/login', '/accept'], authLimit, json, accountLimit, async (req, res) => {
    const email = clean(req.body.email, 254).toLowerCase(),
      name = clean(req.body.name, 70),
      password = req.body.password;
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== 'string' ||
      password.length < 10 ||
      password.length > 128
    )
      fail('Use um e-mail válido e uma senha de 10 a 128 caracteres.');
    const existing = db
      .prepare('SELECT id,salt,hash,disabled,pending FROM users WHERE email=?')
      .get(email);
    const salt = (req.path !== '/accept' && existing?.salt) || randomBytes(16).toString('hex');
    const hash = await hashPassword(password, salt);
    let id = existing?.id;
    if (req.path === '/accept') {
      transaction(() => {
        if (
          !existing?.pending ||
          existing.disabled ||
          !db
            .prepare('DELETE FROM invites WHERE user=? AND digest=? AND expires>?')
            .run(id, tokenHash(clean(req.body.code)), Date.now()).changes
        )
          fail('Convite inválido ou expirado.', 403);
        db.prepare('UPDATE users SET pending=0,salt=?,hash=? WHERE id=?').run(salt, hash, id);
        record(db, id, 'Convite aceito', 'Conta #' + id);
      });
    } else if (req.path === '/register') {
      if (name.length < 2) fail('Informe seu nome.');
      if (
        !db
          .prepare('INSERT OR IGNORE INTO users(name,email,salt,hash) VALUES(?,?,?,?)')
          .run(name, email, salt, hash).changes
      )
        fail('Este e-mail já está cadastrado.', 409);
      id = db.prepare('SELECT id FROM users WHERE email=?').get(email).id;
    } else if (
      !existing ||
      existing.pending ||
      existing.disabled ||
      !matchesPassword(hash, existing.hash)
    )
      fail('E-mail ou senha incorretos.', 401);
    if (req.path === '/register') site.welcome(id, req.body.terms);
    session(req, res, id);
    res.json({ ok: true });
  });
  const mfaStep = (message) =>
    Object.assign(new Error(message), { status: 401, extra: { mfaRequired: true } });
  // Every sign-in path (password, invite, Google) passes the same second factor.
  function requireMfa(req, id, now) {
    if (!db.prepare('SELECT 1 FROM user_mfa WHERE user=? AND enabled=1').get(id)) return;
    const key = mfaKey(env);
    if (!key) fail('A verificação em duas etapas está temporariamente indisponível.', 503);
    const code = String(req.body?.mfaCode || '')
      .trim()
      .toLowerCase()
      .replace(/\s/g, '');
    if (!code) throw mfaStep('Digite o código de 6 dígitos do seu aplicativo autenticador.');
    if (!consumeMfaFactor(db, key, id, code, now))
      throw mfaStep('Código inválido ou já usado. Digite o código mais recente.');
  }
  function session(req, res, id) {
    const token = randomBytes(32).toString('hex'),
      ttl = 7 * 86400000;
    const open = () => {
      const now = Date.now();
      requireMfa(req, id, now);
      db.prepare('DELETE FROM sessions WHERE token=? OR expires<=?').run(req.token, now);
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, now + ttl);
    };
    if (db.isTransaction) open();
    else transaction(open);
    res
      .cookie('nostay', token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: req.secure || process.env.SECURE_COOKIE === '1',
        maxAge: ttl,
        path: '/',
      });
  }
  googleLogin({
    api, db, transaction, json, authLimit, fail, session,
    clientId: options.googleClientId, keys: options.googleKeys, welcome: (...a) => site.welcome(...a),
    async checkPassword(user, password) {
      if (typeof password !== 'string' || password.length > 128) return false;
      return matchesPassword(await hashPassword(password, user.salt), user.hash);
    },
  });
  api.post('/password/forgot', authLimit, json, async (req, res) => {
    if (!channels.accountReady()) return res.status(503).json({ error: 'Recuperação de senha temporariamente indisponível.' });
    const email = clean(req.body?.email, 254).toLowerCase();
    const user = db.prepare('SELECT id,email,lang FROM users WHERE email=? AND disabled=0 AND pending=0').get(email);
    // Same answer and timing whether the account exists or not.
    if (user) {
      const token = transaction(() => issueAccountToken(db, user.id, 'reset'));
      channels.sendAccount(user, 'reset', token).catch(() => console.error('Falha no envio de recuperação de conta.'));
    }
    res.json({ ok: true });
  });
  api.post('/password/reset', authLimit, json, async (req, res) => {
    const { token, password } = req.body || {};
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
        typeof password !== 'string' || password.length < 10 || password.length > 128)
      fail('Confira o código e a senha.');
    const salt = randomBytes(16).toString('hex');
    const hash = await hashPassword(password, salt);
    transaction(() => {
      const id = consumeAccountToken(db, token, 'reset');
      if (id === null || !db.prepare('UPDATE users SET salt=?,hash=? WHERE id=? AND disabled=0 AND pending=0').run(salt, hash, id).changes)
        fail('Código inválido ou expirado.', 400);
      db.prepare('DELETE FROM sessions WHERE user=?').run(id);
      pushes.forget(id);
    });
    res.clearCookie('nostay', { path: '/' }).json({ ok: true });
  });
  api.post('/email/confirm', authLimit, json, (req, res) => {
    transaction(() => {
      const id = consumeAccountToken(db, req.body?.token, 'verify');
      const user = id === null ? null : db.prepare('SELECT email FROM users WHERE id=? AND disabled=0 AND pending=0').get(id);
      if (!user) fail('Código inválido ou expirado.');
      db.prepare('INSERT INTO verified_emails(user,email,verified_at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at').run(id,user.email,Date.now());
    });
    res.json({ ok: true });
  });
  api.post('/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token=?').run(req.token);
    res.clearCookie('nostay', { path: '/' }).json({ ok: true });
  });
  const inbox = installContact({ api, db, transaction, fail, clean });
  site.open(api);
  reviews.open(api);
  growth.open(api);
  trust.open(api, express.json({ limit: '16kb' }));
  // The price with a coupon is always worked out here, because its limits are not public.
  api.get('/coupons/check', rateLimit({ windowMs: 600000, limit: 60, message: { error: 'Muitas tentativas. Aguarde alguns minutos.' } }), (req, res) => {
    const q = req.query,
      row = db.prepare('SELECT * FROM listings WHERE id=? AND paused=0').get(Number(q.stay) || 0),
      guests = Number(q.guests);
    const stay = asStay(row);
    if (!stay || !integer(guests, 1, stay.guests) || !validDate(q.start) || !validDate(q.end)) fail('Escolha as datas e os hóspedes antes de usar o cupom.');
    res.json({ price: coupons.open(coupons.price(stay, row.owner, { start: q.start, end: q.end, guests, code: clean(q.code, 30) || '-', user: req.account?.id })) });
  });
  api.use((req, res, next) =>
    req.account ? next() : res.status(401).json({ error: 'Entre na sua conta para continuar.' }),
  );
  installAccount({ api, db, transaction, fail, json, limit: authLimit, clean, env, trust, growth });
  api.post('/sessions/revoke-all', authLimit, json, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE user=?').run(req.account.id);
    pushes.forget(req.account.id);
    res.clearCookie('nostay', { path: '/' }).json({ ok: true });
  });
  api.get('/account/security', (req, res) => {
    const verified = db.prepare('SELECT verified_at FROM verified_emails WHERE user=? AND email=?').get(req.account.id, req.account.email);
    const sessions = db.prepare('SELECT token,expires FROM sessions WHERE user=? AND expires>? ORDER BY expires DESC').all(req.account.id, Date.now());
    res.json({ email: req.account.email, verified: !!verified, verifiedAt: verified?.verified_at ?? null,
      mailAvailable: channels.accountReady(!!req.account.admin), sessions: sessions.map(s => ({ current: s.token === req.token, expires: s.expires })) });
  });
  api.post('/sessions/revoke-others', authLimit, json, (req, res) => {
    const result = db.prepare('DELETE FROM sessions WHERE user=? AND token<>?').run(req.account.id, req.token);
    // Other devices stop receiving too; this one registers again by itself.
    pushes.forget(req.account.id);
    res.json({ ok: true, revoked: Number(result.changes) });
  });
  api.post('/email/request', authLimit, json, async (req, res) => {
    if (!channels.accountReady(!!req.account.admin)) return res.status(503).json({ error: 'Confirmação de e-mail temporariamente indisponível.' });
    const token = transaction(() => issueAccountToken(db, req.account.id, 'verify'));
    try { await channels.sendAccount(req.account, 'verify', token); }
    catch { return res.status(503).json({ error: 'Não foi possível enviar a confirmação.' }); }
    res.json({ ok: true });
  });
  pushes.manage(api);
  installNotices(api,db,json);
  api.use('/finance', (req, res, next) => {
    if (!allowed(req.account,'financeiro')) req.account = { ...req.account, admin:0 };
    next();
  });
  api.post('/favorites', json, (req,res)=>{
    const {stayId,saved}=req.body||{};
    if(!Number.isSafeInteger(stayId)||typeof saved!=='boolean'||!db.prepare('SELECT id FROM listings WHERE id=?').get(stayId)) fail('Imóvel inválido.');
    db.prepare(saved?'INSERT OR IGNORE INTO favorites(user,stay) VALUES(?,?)':'DELETE FROM favorites WHERE user=? AND stay=?').run(req.account.id,stayId);
    res.json({ok:true});
  });
  function thread(id,uid){
    const row=typeof id==='string'&&db.prepare('SELECT * FROM threads WHERE id=? AND (guest=? OR host=?)').get(id,uid,uid);
    if(!row) fail('Conversa indisponível.',404);
    return row;
  }
  api.get('/chats',(req,res)=>{
    const host=req.query.side==='host', uid=req.account.id;
    const rows=db.prepare(`SELECT t.id,t.stay,u.name,substr(m.body,1,80) preview,m.ts,
      (SELECT count(*) FROM chat_messages WHERE thread=t.id AND seen=0 AND sender<>?) unread
      FROM threads t JOIN users u ON u.id=${host?'t.guest':'t.host'}
      JOIN chat_messages m ON m.id=(SELECT max(id) FROM chat_messages WHERE thread=t.id)
      WHERE ${host?'t.host':'t.guest'}=? ORDER BY m.id DESC`).all(uid,uid);
    res.json({rows});
  });
  api.get('/chats/:id',(req,res)=>{
    const uid=req.account.id,{id}=thread(req.params.id,uid);
    const before=Number(req.query.before)||Number.MAX_SAFE_INTEGER;
    const rows=db.prepare('SELECT id,body,ts,sender=? mine,seen FROM chat_messages WHERE thread=? AND id<? ORDER BY id DESC LIMIT 100').all(uid,id,before);
    res.json({rows:rows.reverse()});
  });
  api.post('/chats/read',json,(req,res)=>{
    const uid=req.account.id,{id}=thread(req.body?.id,uid);
    if(!Number.isSafeInteger(req.body.last)) fail('Mensagem inválida.');
    db.prepare('UPDATE chat_messages SET seen=1 WHERE thread=? AND sender<>? AND id<=?').run(id,uid,req.body.last);
    res.json({ok:true});
  });
  api.post('/chats',rateLimit({windowMs:60000,limit:30,keyGenerator:req=>String(req.account.id),message:{error:'Aguarde um momento para enviar novamente.'}}),json,(req,res)=>{
    const uid=req.account.id,{id,stayId,body}=req.body||{};
    if(typeof body!=='string'||!body.trim()||body.length>2000) fail('Escreva uma mensagem de até 2.000 caracteres.');
    let t;
    if(id) t=thread(id,uid);
    else {
      const s=Number.isSafeInteger(stayId)&&db.prepare('SELECT owner,paused FROM listings WHERE id=?').get(stayId);
      if(!s?.owner||s.owner===uid||(s.paused&&!db.prepare('SELECT 1 FROM bookings WHERE user=? AND stayId=?').get(uid,stayId))) fail('Anfitrião indisponível.',404);
      t=db.prepare('SELECT * FROM threads WHERE guest=? AND stay=? AND host=?').get(uid,stayId,s.owner)
        ||{id:randomUUID(),stay:stayId,guest:uid,host:s.owner};
    }
    if(!db.prepare('SELECT 1 FROM listings l JOIN users u ON u.id=? WHERE l.id=? AND l.owner=? AND u.disabled=0').get(uid===t.host?t.guest:t.host,t.stay,t.host)) fail('Contato indisponível.',404);
    db.prepare('INSERT OR IGNORE INTO threads(id,stay,guest,host) VALUES(?,?,?,?)').run(t.id,t.stay,t.guest,t.host);
    db.prepare('INSERT INTO chat_messages(thread,sender,body,ts) VALUES(?,?,?,?)').run(t.id,uid,body.trim(),Date.now());
    res.json({id:t.id});
  });
  api.post('/market-mode', json, (req, res) => {
    const mode = req.body?.mode;
    if (!['traveler','host'].includes(mode)) fail('Escolha viajante ou anfitrião.');
    db.prepare('UPDATE users SET marketMode=? WHERE id=? AND disabled=0').run(mode,req.account.id);
    res.json({ok:true});
  });
  api.get('/finance', billing.view);
  api.post(
    '/finance',
    rateLimit({ limit: 100, windowMs: 600000, message: { error: 'Aguarde e tente novamente.' } }),
    express.json({ limit: '256kb' }),
    billing.act,
  );
  installAdmin({ api, db, transaction, fail, clean, json, asStay, checkDates, integer, amount, inbox, ending, dayAt, coupons, trust, growth });
  site.manage(api);
  reviews.manage(api);
  growth.manage(api);
  care.manage(api);
  trust.manage(api, express.json({ limit: '8kb' }), express.json({ limit: '18mb' }));
  coupons.desk(api, '/admin/coupons', (u) => allowed(u, 'financeiro') || fail('Módulo sem acesso.', 403), () => null);
  coupons.desk(api, '/host/coupons', (u) => db.prepare('SELECT 1 FROM listings WHERE owner=?').get(u.id) || fail('Cadastre um imóvel antes de criar cupons.', 403), (u) => u.id);
  api.use('/admin/automation', (req,res,next) => {
    if (!allowed(req.account,'automacoes')) fail('Módulo sem acesso.',403);
    next();
  });
  const campaigns = createCampaigns({ db, transaction, fail, channels, coupons, clock: options.clock || Date.now });
  const automations = automation({ api, db, transaction, fail, ...options, channels, campaigns, reviews, pushes });
  const findPlace = geocoder({ agent: 'VemoraHost/1.0 (' + (env.NOSTAY_PUBLIC_URL || 'local') + ')', ...options.geo });
  api.get('/places', rateLimit({ limit: 40, windowMs: 600000 }), async (req, res) => {
    const query = clean(req.query.q, 150);
    if (query.length < 3) fail('Escreva a cidade, o bairro ou a rua.');
    const language = ['pt', 'en', 'es'].includes(req.query.lang) ? req.query.lang : 'pt';
    try {
      res.json({ rows: await findPlace(query, language) });
    } catch {
      fail('A busca de endereço está indisponível. Marque o ponto no mapa.', 503);
    }
  });
  api.get('/places/zone', (req, res) => {
    const [lat, lng] = [req.query.lat, req.query.lng].map((x) => (/^-?\d+(\.\d+)?$/.test(x) ? Number(x) : NaN));
    if (!(Math.abs(lat) <= 85 && Math.abs(lng) <= 180)) fail('Marque o imóvel no mapa.');
    res.json({ timezone: tzlookup(lat, lng) });
  });
  const photoLimit = [5, 20];
  const saveListing = [rateLimit({ limit: 30, windowMs: 600000 }), express.json({ limit: '18mb' })];
  // Photos arrive as uploads or, when editing, as addresses the listing already has.
  async function readPhotos(list, min, current = []) {
    if (!Array.isArray(list) || !integer(list.length, min, photoLimit[1]))
      fail(`Escolha de ${min} a ${photoLimit[1]} fotos.`);
    const fresh = [],
      paths = [];
    for (const src of list) {
      if (current.includes(src)) {
        if (!paths.includes(src)) paths.push(src);
        continue;
      }
      const id = randomUUID();
      fresh.push([id, await photo(src)]);
      paths.push('/api/photos/' + id);
    }
    return { fresh, paths };
  }
  const storePhotos = (fresh) => {
    for (const [key, data] of fresh) db.prepare('INSERT INTO photos VALUES(?,?)').run(key, data);
  };
  api.post('/listings', saveListing, async (req, res) => {
    requireVerified(req.account);
    const listing = validateListing(req.body);
    site.check(req.body.terms);
    const reviewer = allowed(req.account, 'imoveis');
    if (!reviewer) listing.review = true;
    const { fresh, paths } = await readPhotos(req.body.photos, photoLimit[0]);
    listing.photos = paths;
    listing.image = paths[0];
    if (gateway?.mode === 'sandbox') listing.demo = true;
    const id = transaction(() => {
      storePhotos(fresh);
      db.prepare("UPDATE users SET marketMode='host',host=1 WHERE id=?").run(req.account.id);
      record(db, req.account.id, 'Imóvel cadastrado', listing.name);
      const created = db
        .prepare('INSERT INTO listings(owner,data,paused) VALUES(?,?,?)')
        .run(req.account.id, JSON.stringify(listing), reviewer ? 0 : 1).lastInsertRowid;
      site.agree(req.account.id, req.body.terms, 'listing', created);
      if (!reviewer) growth.join(req.account.id);
      return created;
    });
    res.status(201).json({ id, review: !reviewer });
  });
  api.post('/listings/:id', saveListing, async (req, res) => {
    const id = Number(req.params.id);
    const reviewer = allowed(req.account, 'imoveis');
    const read = () => {
      const row = Number.isSafeInteger(id) && db.prepare('SELECT * FROM listings WHERE id=?').get(id);
      if (!row || (row.owner !== req.account.id && !reviewer)) fail('Imóvel não encontrado.', 404);
      return row;
    };
    const before = withSamplePhotos(asStay(read()));
    const { rates, rating, reviews, ...fields } = validateListing(req.body);
    const { fresh, paths } = await readPhotos(
      req.body.photos,
      Math.min(photoLimit[0], before.photos.length),
      before.photos,
    );
    const review = transaction(() => {
      // Read again: rates or the approval may have changed while the photos were processed.
      const row = read(),
        stay = asStay(row);
      const booked = db
        .prepare('SELECT max(guests) AS n FROM bookings WHERE stayId=? AND cancelled=0 AND end>?')
        .get(id, dayAt(stay)).n;
      if (booked > fields.guests) fail('Há uma reserva com mais hóspedes que o novo limite.', 409);
      const moved =
        fields.city !== stay.city ||
        fields.country !== countryOf(stay) ||
        Math.abs(fields.lat - stay.lat) > 0.02 ||
        Math.abs(fields.lng - stay.lng) > 0.02;
      const data = { ...stay, ...fields, photos: paths, image: paths[0] };
      delete data.id;
      // A new address is a different place for the guest, so the team checks it again.
      const again = moved && !reviewer && !stay.review;
      if (again) data.review = true;
      storePhotos(fresh);
      db.prepare('UPDATE listings SET data=?,paused=? WHERE id=?').run(
        JSON.stringify(data),
        again ? 1 : row.paused,
        id,
      );
      for (const old of stay.photos)
        if (!paths.includes(old) && old.startsWith('/api/photos/'))
          db.prepare('DELETE FROM photos WHERE id=?').run(old.slice(12));
      const changes = [
        moved && 'Localização',
        JSON.stringify(paths) !== JSON.stringify(before.photos) && 'Fotos',
        fields.price !== stay.price && 'Diária',
        ['weekend', 'weekly', 'monthly', 'minNights', 'extra'].some((k) => JSON.stringify(fields[k] || null) !== JSON.stringify(stay[k] || null)) && 'Condições de preço',
        (fields.name !== stay.name || fields.description !== stay.description) && 'Textos',
        fields.cancellation !== (stay.cancellation || 'flexible') && 'Política de cancelamento',
        JSON.stringify(houseOf(fields.house)) !== JSON.stringify(houseOf(stay.house)) && 'Regras da casa',
      ].filter(Boolean);
      record(db, req.account.id, 'Anúncio editado', fields.name + ' #' + id, changes.join(', '));
      return !!data.review;
    });
    res.json({ id, review });
  });
  api.post('/listings/:id/calendar', json, (req, res) => {
    const { mode, start, end, price, blockId } = req.body;
    const id = Number(req.params.id);
    transaction(() => {
      const stay = asStay(
        db
          .prepare('SELECT * FROM listings WHERE id=? AND (owner=? OR ?=1)')
          .get(id, req.account.id, +allowed(req.account,'imoveis')),
      );
      if (!stay) fail('Imóvel não encontrado.', 404);
      if (!['block', 'release', 'rate', 'reset'].includes(mode)) fail('Ação desconhecida.');
      record(
        db,
        req.account.id,
        {
          release: 'Bloqueio removido',
          block: 'Noites bloqueadas',
          rate: 'Tarifa especial',
          reset: 'Tarifa restaurada',
        }[mode],
        stay.name,
        mode === 'release' ? '' : start + ' a ' + end,
      );
      if (mode === 'release') {
        if (
          typeof blockId !== 'string' ||
          !db
            .prepare(
              'UPDATE bookings SET cancelled=1 WHERE stayId=? AND id=? AND user IS NULL AND cancelled=0',
            )
            .run(id, blockId).changes
        )
          fail('Bloqueio não encontrado.', 404);
        return;
      }
      checkDates(start, end, dayAt(stay));
      if (mode === 'block') {
        if (!available(id, start, end, ranges(), dayAt(stay))) fail('Já há noites ocupadas neste período.', 409);
        db.prepare('INSERT INTO bookings(id,stayId,start,end) VALUES(?,?,?,?)').run(
          randomUUID(),
          id,
          start,
          end,
        );
        return;
      }
      if (mode !== 'reset' && (mode !== 'rate' || !amount(price) || !price)) fail('Confira a diária.');
      for (let d = start; d < end; d = addDays(d, 1)) {
        if (mode === 'reset') delete stay.rates[d];
        else stay.rates[d] = price;
      }
      db.prepare('UPDATE listings SET data=? WHERE id=?').run(JSON.stringify(stay), id);
    });
    res.json({ ok: true });
  });
  api.post('/bookings', json, (req, res) => {
    const { stayId, start, end, guests, total, coupon } = req.body;
    const id = randomUUID();
    transaction(() => {
      const row = integer(stayId, 1, Number.MAX_SAFE_INTEGER) && db.prepare('SELECT * FROM listings WHERE id=? AND paused=0').get(stayId),
        stay = row && asStay(row);
      if (!stay || !integer(guests, 1, stay.guests)) fail('Confira o imóvel e o número de hóspedes.');
      if (row.owner === req.account.id) fail('Este imóvel é seu. Para ocupar as datas, use Bloquear no calendário.', 409);
      checkDates(start, end, dayAt(stay));
      requireVerified(req.account);
      const price = coupons.price(stay, row.owner, { start, end, guests, code: coupon, user: req.account.id });
      if (price.nights < minStay(stay)) fail('Este imóvel aceita estadias a partir de ' + minStay(stay) + ' noites.');
      if (price.nights > limits.nights)
        fail('Reservas pelo site vão até ' + limits.nights + ' noites. Fale com a equipe para estadias mais longas.');
      const open = db
        .prepare(
          `SELECT count(*) AS n FROM bookings b WHERE b.user=? AND b.cancelled=0 AND b.arrival IS NULL AND b.end>?
           AND NOT EXISTS (SELECT 1 FROM movements m WHERE m.booking=b.id AND m.kind='charge' AND m.state IN ('paid','confirmed'))`,
        )
        .get(req.account.id, dayAt(stay)).n;
      if (open >= limits.open)
        fail(
          'Você já tem ' + open + ' reservas aguardando pagamento. Pague ou cancele uma delas antes de reservar outra.',
          429,
        );
      if (!available(stayId, start, end, ranges(), dayAt(stay)))
        fail('Estas datas acabaram de ficar indisponíveis. Escolha outro período.', 409);
      if (price.total !== total) fail('O preço mudou. Revise o novo valor.', 409);
      db.prepare(
        'INSERT INTO bookings(id,stayId,user,start,end,guests,total,created) VALUES(?,?,?,?,?,?,?,?)',
      ).run(id, stayId, req.account.id, start, end, guests, price.total, Date.now());
      ending.keepPrice(id, price);
      if (price.coupon) coupons.use(id, req.account.id, coupon);
      site.agree(req.account.id, req.body.terms, 'booking', id);
      record(db, req.account.id, 'Reserva pelo site', stay.name + ' · ' + id.slice(0, 8));
    });
    res.status(201).json({ id });
  });
  const ownTrip = (req, code) => {
    if (!db.prepare('SELECT 1 FROM bookings WHERE id=? AND user=?').get(req.params.id, req.account.id))
      fail('Esta reserva não pode ser cancelada.', code);
    return req.params.id;
  };
  api.get('/bookings/:id/cancellation', (req, res) => res.json(ending.outcome(ownTrip(req, 404))));
  api.post('/bookings/:id/cancel', json, (req, res) => {
    transaction(() => {
      const id = ownTrip(req, 409);
      const money = ending.cancel(id, 'guest', req.account.id, { refund: req.body.refund });
      record(db, req.account.id, 'Cancelamento pelo hóspede', id.slice(0, 8), money);
    });
    res.json({ ok: true });
  });
  api.use((req, res) => res.status(404).json({ error: 'Recurso não encontrado.' }));
  api.use((err, req, res, next) => {
    const code = err.status || 500;
    res.status(code).json({
      error:
        code === 413
          ? 'Envie até 12 MB em fotos.'
          : code === 500
            ? 'Falha no servidor. Tente novamente.'
            : err.type
              ? 'Dados inválidos.'
              : err.message,
      ...(code < 500 && err.extra ? err.extra : {}),
    });
  });
  return {
    api,
    pages,
    growth,
    channels,
    report: care.report,
    payHosts: billing.payHosts,
    watchBank: billing.watchBank,
    watchCard: billing.watchCard,
    updateExchange: exchange.refresh,
    run: async () => {
      try {
        billing.expire();
        trust.expire();
        await automations.run();
        await growth.run();
      } finally {
        // The copy of the data does not depend on the rest working.
        await care.run();
      }
    },
    close: () => db.close(),
  };
}
