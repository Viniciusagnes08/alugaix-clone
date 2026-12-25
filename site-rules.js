// Terms of use, company data and withdrawal period: one row per version, so what each person
// accepted can always be read again exactly as it was.
import { record } from './admin.js';
import { baseRevision, baseTexts, fillTerms } from './terms-text.js';

const languages = ['pt', 'en', 'es'];
export function migrateSite(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS site_terms(version INTEGER PRIMARY KEY,published INTEGER NOT NULL,author INTEGER REFERENCES users,base INTEGER,texts TEXT NOT NULL,data TEXT NOT NULL,note TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS terms_accepted(user INTEGER NOT NULL REFERENCES users,version INTEGER NOT NULL REFERENCES site_terms,context TEXT NOT NULL,ref TEXT NOT NULL DEFAULT '',at INTEGER NOT NULL,PRIMARY KEY(user,version,context,ref));`);
  const last = db.prepare('SELECT * FROM site_terms ORDER BY version DESC LIMIT 1').get();
  // "base" is empty when the master wrote the text; only the standard text follows the releases.
  if (!last || (last.base && last.base < baseRevision))
    db.prepare('INSERT INTO site_terms(published,base,texts,data,note) VALUES(?,?,?,?,?)').run(
      Date.now(), baseRevision, JSON.stringify(baseTexts), last?.data || JSON.stringify({ company: null, withdrawal: 7 }), 'Texto padrão',
    );
}

export function siteRules({ db, transaction, fail, json, clean, clock = Date.now }) {
  const now = () => {
    const row = db.prepare('SELECT * FROM site_terms ORDER BY version DESC LIMIT 1').get();
    return { ...row, texts: JSON.parse(row.texts), data: JSON.parse(row.data) };
  };
  const version = () => db.prepare('SELECT max(version) AS v FROM site_terms').get().v;
  function publish(user, part, note) {
    const last = now();
    const texts = part.texts || last.texts,
      data = { ...last.data, ...part.data };
    if (JSON.stringify([texts, data]) === JSON.stringify([last.texts, last.data])) return last.version;
    const base = part.texts ? part.base ?? null : last.base;
    const id = db.prepare('INSERT INTO site_terms(published,author,base,texts,data,note) VALUES(?,?,?,?,?,?)').run(
      clock(), user.id, base, JSON.stringify(texts), JSON.stringify(data), note,
    ).lastInsertRowid;
    record(db, user.id, 'Termos de uso atualizados', 'Versão ' + id, note);
    return id;
  }
  // Whoever books or publishes agrees with the version on the screen, not with one they never saw.
  function check(seen) {
    if (seen !== version()) fail('Os termos de uso mudaram. Atualize a página e confira a versão atual antes de confirmar.', 409);
    return seen;
  }
  function agree(user, seen, context, ref = '') {
    const current = check(seen);
    db.prepare('INSERT OR IGNORE INTO terms_accepted(user,version,context,ref,at) VALUES(?,?,?,?,?)').run(user, current, context, String(ref), clock());
  }
  // Creating an account records the acceptance shown on that screen, without blocking the sign-up.
  const welcome = (user, seen) => {
    if (seen === version()) agree(user, seen, 'account');
  };
  function open(api) {
    api.get('/terms', (req, res) => {
      const lang = languages.includes(req.query.lang) ? req.query.lang : 'pt',
        { version, published, texts, data } = now();
      res.json({ version, published, text: fillTerms(texts[lang], lang, data) });
    });
  }
  function manage(api) {
    api.get('/admin/site', (req, res) => {
      if (!req.account.master) fail('Somente o master pode ver esta página.', 403);
      const { version, published, texts, data, base } = now();
      res.json({
        version, published, texts, standard: !!base, ...data,
        accepted: db.prepare('SELECT count(DISTINCT user) AS n FROM terms_accepted WHERE version=?').get(version).n,
        history: db.prepare('SELECT t.version,t.published,t.note,u.name FROM site_terms t LEFT JOIN users u ON u.id=t.author ORDER BY t.version DESC LIMIT 20').all(),
      });
    });
    api.post('/admin/site', json, (req, res) => {
      const b = req.body,
        u = req.account;
      if (!u.master) fail('Somente o master pode alterar os termos.', 403);
      transaction(() => {
        if (b.action === 'company') {
          const company = { name: clean(b.name, 120), document: clean(b.document, 40), address: clean(b.address, 200), email: clean(b.email, 254) };
          if (Object.values(company).some((x) => x.length < 3) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(company.email))
            fail('Preencha razão social, documento, endereço e um e-mail válido.');
          return publish(u, { data: { company } }, 'Dados da empresa');
        }
        if (b.action === 'withdrawal') {
          if (!Number.isInteger(b.days) || b.days < 0 || b.days > 30) fail('Informe de 0 a 30 dias.');
          return publish(u, { data: { withdrawal: b.days } }, b.days ? 'Arrependimento em até ' + b.days + ' dias' : 'Sem prazo de arrependimento');
        }
        if (b.action === 'standard') return publish(u, { texts: baseTexts, base: baseRevision }, 'Texto padrão');
        if (b.action === 'terms') {
          const texts = Object.fromEntries(languages.map((l) => [l, typeof b[l] === 'string' ? b[l].replace(/\r\n/g, '\n').trim() : '']));
          if (languages.some((l) => texts[l].length < 200 || texts[l].length > 60000)) fail('Preencha o texto nos três idiomas, com pelo menos 200 letras cada.');
          return publish(u, { texts }, 'Texto alterado no painel');
        }
        fail('Ação inválida.');
      });
      res.json({ ok: true });
    });
  }
  return { version, withdrawal: () => now().data.withdrawal, check, agree, welcome, open, manage };
}
