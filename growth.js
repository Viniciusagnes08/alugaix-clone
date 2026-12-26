// Growth: social profile, founding hosts, visits counted without identifying anyone and people waiting for a city.
import { rateLimit } from 'express-rate-limit';
import { allowed, record } from './admin.js';
import { countries, countryOf } from './src/places.js';
import { addDays, todayISO } from './src/rules.js';

export const visitSteps = ['visit', 'search', 'stay', 'dates', 'reserve', 'host', 'start', 'listed'];
export const visitSources = ['direto', 'instagram', 'facebook', 'google', 'whatsapp', 'email', 'outro'];
const robots = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|headless|lighthouse/i;
const plain = (city) => city.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const day = 86400000;

export function migrateGrowth(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS site_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS visit_counts(day TEXT NOT NULL,step TEXT NOT NULL,source TEXT NOT NULL,stay INTEGER NOT NULL DEFAULT 0,n INTEGER NOT NULL,PRIMARY KEY(day,step,source,stay)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS city_waitlist(id INTEGER PRIMARY KEY,place TEXT NOT NULL,city TEXT NOT NULL,country TEXT NOT NULL,email TEXT NOT NULL,lang TEXT NOT NULL,created INTEGER NOT NULL,tries INTEGER NOT NULL DEFAULT 0,UNIQUE(place,country,email));`);
}

export function growth({ db, transaction, fail, json, clean, channels, clock = Date.now }) {
  const today = () => todayISO(new Date(clock()));
  const setting = (key) => JSON.parse(db.prepare('SELECT value FROM site_settings WHERE key=?').get(key)?.value || 'null');
  const keep = (key, value) => db.prepare('INSERT INTO site_settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
  const standard = () => db.prepare('SELECT commission FROM platform_terms WHERE id=1').get()?.commission || 0;
  const taken = () => db.prepare('SELECT count(*) AS n FROM founders').get().n;
  function offer() {
    const f = setting('founders'),
      left = f ? f.seats - taken() : 0;
    // An offer that no longer beats the standard commission is not an offer.
    return f?.on && left > 0 && f.commission < standard() ? { commission: f.commission / 100, standard: standard() / 100, months: f.months, left } : null;
  }
  const site = () => ({ instagram: setting('instagram') || '', founders: offer() });

  // The commission is locked when the first listing is sent; the months count from its publication.
  function join(user) {
    const f = offer();
    if (!f || db.prepare('SELECT 1 FROM founders WHERE user=?').get(user)) return;
    db.prepare('INSERT INTO founders(user,commission,months,joined) VALUES(?,?,?,?)').run(user, Math.round(f.commission * 100), f.months, clock());
    record(db, user, 'Anfitrião fundador', 'Conta #' + user, f.commission + '% por ' + f.months + ' meses');
  }
  function start(user) {
    const f = user && db.prepare('SELECT * FROM founders WHERE user=? AND until IS NULL').get(user);
    if (!f) return;
    const [y, m, d] = today().split('-').map(Number),
      last = new Date(Date.UTC(y, m - 1 + f.months + 1, 0)).getUTCDate();
    db.prepare('UPDATE founders SET until=? WHERE user=?').run(new Date(Date.UTC(y, m - 1 + f.months, Math.min(d, last))).toISOString().slice(0, 10), user);
  }
  const founder = (user) => {
    const f = db.prepare('SELECT commission,until FROM founders WHERE user=?').get(user);
    return f && (!f.until || f.until >= today()) ? { commission: f.commission / 100, until: f.until } : null;
  };

  const real = () => db.prepare('SELECT data FROM listings WHERE paused=0').all().map((r) => JSON.parse(r.data)).filter((s) => !s.demo && !s.review);
  function open(api) {
    const small = (limit, windowMs, text) => rateLimit({ limit, windowMs, message: { error: text } });
    // Only sums reach the database: no address, no device and no path of a single person.
    api.post('/visit', small(120, 600000, 'Muitas tentativas. Aguarde alguns minutos.'), json, (req, res) => {
      const { step, source, stay = 0 } = req.body || {};
      if (!visitSteps.includes(step)) fail('Dados inválidos.');
      if (stay && !(Number.isSafeInteger(stay) && db.prepare('SELECT 1 FROM listings WHERE id=?').get(stay))) fail('Dados inválidos.');
      if (!req.account?.admin && !robots.test(req.get('user-agent') || ''))
        db.prepare('INSERT INTO visit_counts VALUES(?,?,?,?,1) ON CONFLICT DO UPDATE SET n=n+1').run(today(), step, visitSources.includes(source) ? source : 'outro', step === 'stay' ? stay : 0);
      res.json({ ok: true });
    });
    api.post('/waitlist', small(10, 3600000, 'Muitas tentativas. Aguarde alguns minutos.'), json, (req, res) => {
      const b = req.body || {};
      if (b.website) return res.status(201).json({ ok: true });
      const city = clean(b.city, 80).replace(/\s+/g, ' '),
        email = clean(b.email, 254).toLowerCase();
      if (city.length < 2) fail('Informe a cidade.');
      if (!countries.includes(b.country)) fail('Escolha o país.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Informe um e-mail válido.');
      if (b.consent !== true) fail('Autorize o aviso por e-mail.');
      if (real().some((s) => plain(s.city) === plain(city) && countryOf(s) === b.country)) fail('Já temos estadias nesta cidade. Veja na busca.', 409);
      const { n } = db.prepare('SELECT count(*) AS n FROM city_waitlist WHERE email=?').get(email);
      if (n < 10)
        db.prepare('INSERT OR IGNORE INTO city_waitlist(place,city,country,email,lang,created) VALUES(?,?,?,?,?,?)').run(plain(city), city, b.country, email, ['en', 'es'].includes(b.lang) ? b.lang : 'pt', clock());
      res.status(201).json({ ok: true });
    });
  }
  const letters = {
    pt: (c) => [`Chegou a primeira estadia em ${c}`, `Você pediu para saber quando houvesse estadias em ${c}. Já tem anfitrião por lá.\nEste é o único aviso: seu e-mail já saiu da lista.`, 'Ver estadias'],
    en: (c) => [`The first stay in ${c} is here`, `You asked to know when there were stays in ${c}. There is a host there now.\nThis is the only message: your email has already left the list.`, 'See stays'],
    es: (c) => [`Llegó la primera estadía en ${c}`, `Pediste saber cuándo hubiera estadías en ${c}. Ya hay un anfitrión allí.\nEste es el único aviso: tu correo ya salió de la lista.`, 'Ver estadías'],
  };
  async function run() {
    db.prepare('DELETE FROM city_waitlist WHERE created<?').run(clock() - 365 * day);
    if (!db.prepare('SELECT 1 FROM city_waitlist').get()) return;
    const places = new Map(real().map((s) => [plain(s.city) + '|' + countryOf(s), s]));
    const ready = db.prepare('SELECT * FROM city_waitlist ORDER BY id').all().filter((w) => places.has(w.place + '|' + w.country));
    for (const w of ready.slice(0, 40)) {
      const stay = places.get(w.place + '|' + w.country),
        [title, text, button] = letters[w.lang](stay.city);
      const { state } = await channels.announce(w.email, { lang: w.lang, title, text, button, link: channels.base + '/buscar?' + new URLSearchParams({ cidade: stay.city, pais: w.country }) });
      if (state === 'hold') break;
      if (state === 'retry' && w.tries < 5) db.prepare('UPDATE city_waitlist SET tries=tries+1 WHERE id=?').run(w.id);
      else db.prepare('DELETE FROM city_waitlist WHERE id=?').run(w.id);
    }
  }

  function manage(api) {
    api.get('/admin/visits', (req, res) => {
      if (!allowed(req.account, 'relatorios')) fail('Módulo sem acesso.', 403);
      const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30,
        from = addDays(today(), 1 - days);
      const rows = db.prepare('SELECT * FROM visit_counts WHERE day>=?').all(from);
      const sum = (f) => rows.filter(f).reduce((n, r) => n + r.n, 0);
      const names = new Map(db.prepare("SELECT id,json_extract(data,'$.name') AS name FROM listings").all().map((l) => [l.id, l.name]));
      res.json({
        days,
        since: db.prepare('SELECT min(day) AS d FROM visit_counts').get().d,
        steps: Object.fromEntries(visitSteps.map((step) => [step, sum((r) => r.step === step)])),
        sources: visitSources
          .map((source) => ({ source, ...Object.fromEntries(['visit', 'stay', 'reserve', 'host', 'listed'].map((step) => [step, sum((r) => r.source === source && r.step === step)])) }))
          .filter((s) => s.visit || s.stay || s.host),
        stays: [...names].map(([id, name]) => ({ id, name, views: sum((r) => r.step === 'stay' && r.stay === id) })).filter((s) => s.views).sort((a, b) => b.views - a.views).slice(0, 15),
        cities: db.prepare('SELECT city,country,count(*) AS n FROM city_waitlist GROUP BY place,country ORDER BY n DESC,city LIMIT 50').all(),
      });
    });
    api.get('/admin/growth', (req, res) => {
      if (!req.account.master) fail('Somente o master pode ver esta página.', 403);
      const f = setting('founders');
      res.json({
        instagram: setting('instagram') || '',
        founders: f && { ...f, commission: f.commission / 100 },
        standard: standard() / 100,
        list: db.prepare('SELECT f.user,f.commission,f.months,f.joined,f.until,u.name FROM founders f JOIN users u ON u.id=f.user ORDER BY f.joined DESC').all().map((r) => ({ ...r, commission: r.commission / 100 })),
      });
    });
    api.post('/admin/growth', json, (req, res) => {
      const b = req.body || {};
      if (!req.account.master) fail('Somente o master pode alterar esta página.', 403);
      transaction(() => {
        if (b.action === 'instagram') {
          const name = String(b.handle || '').trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').replace(/^@/, '').toLowerCase();
          if (name && !/^[a-z0-9._]{1,30}$/.test(name)) fail('Informe só o nome do perfil, como vemorahost.');
          keep('instagram', name);
          return record(db, req.account.id, 'Instagram do site', name || 'Retirado');
        }
        if (b.action === 'founders') {
          const cents = Math.round(Number(b.commission) * 100);
          if (typeof b.on !== 'boolean' || !Number.isInteger(cents) || cents < 0 || cents >= standard()) fail('A comissão de fundador precisa ser menor que a padrão.');
          if (!Number.isInteger(b.months) || b.months < 1 || b.months > 36) fail('O prazo vai de 1 a 36 meses.');
          if (!Number.isInteger(b.seats) || b.seats < 1 || b.seats > 1000) fail('Informe de 1 a 1.000 vagas.');
          keep('founders', { on: b.on, commission: cents, months: b.months, seats: b.seats });
          return record(db, req.account.id, b.on ? 'Oferta de fundadores ligada' : 'Oferta de fundadores desligada', cents / 100 + '%', b.months + ' meses · ' + b.seats + ' vagas');
        }
        fail('Ação inválida.');
      });
      res.json({ ok: true });
    });
  }
  return {
    site, join, start, founder, open, manage, run,
    copy: (user, email) => ({ founder: founder(user), waitlist: db.prepare('SELECT city,country,created FROM city_waitlist WHERE email=?').all(email) }),
    forget(user, email) {
      db.prepare('DELETE FROM founders WHERE user=?').run(user);
      db.prepare('DELETE FROM city_waitlist WHERE email=?').run(email);
    },
  };
}
