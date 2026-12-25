// Public reviews: what guests write after a stay, the host's answer and what the team hides.
// The note "only for the team" (feedback.comment) never leaves the panel.
import { allowed, record } from './admin.js';
import { hideReasons } from './src/reasons.js';

const longest = 1000,
  pageSize = 10;

export function migrateReviews(db) {
  const has = new Set(db.prepare('PRAGMA table_info(feedback)').all().map((c) => c.name));
  for (const [name, type] of [['review', "TEXT NOT NULL DEFAULT ''"], ['reply', "TEXT NOT NULL DEFAULT ''"], ['replied', 'INTEGER'], ['hidden', "TEXT NOT NULL DEFAULT ''"]])
    if (!has.has(name)) db.exec(`ALTER TABLE feedback ADD COLUMN ${name} ${type}`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS review_arrived AFTER INSERT ON feedback BEGIN
     INSERT INTO message_events(kind,ref) VALUES('review_new',NEW.booking); END;
    CREATE TRIGGER IF NOT EXISTS review_answered AFTER UPDATE OF reply ON feedback WHEN OLD.replied IS NULL AND NEW.reply<>'' BEGIN
     INSERT INTO message_events(kind,ref) VALUES('review_reply',NEW.booking); END;`);
}

const links = /https?:|www\.|[\w.+-]+@[\w-]+\.\w|(^|[\s(])@[\w.]{3,}|\b[\w-]{2,}\.(com|net|org|br|io|me|app|site|link|online)\b/i;
// Phone numbers, e-mails, profiles and links do not go to a public page.
export function hasContact(text) {
  const rest = text.replace(/\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b/g, ' ');
  return links.test(rest) || (rest.match(/\+?\d[\d\s().-]{5,}\d/g) || []).some((x) => x.replace(/\D/g, '').length >= 8);
}
const firstName = (name) => String(name).trim().split(/\s+/)[0];
const hiddenLabel = (row) => (row.hidden ? hideReasons[row.hidden] || 'Regras do site' : '');

export function reviews({ db, transaction, fail, json, clock = Date.now }) {
  const joined = `FROM feedback f JOIN bookings b ON b.id=f.booking JOIN listings l ON l.id=b.stayId JOIN users u ON u.id=b.user`;
  function publicText(value) {
    const text = String(value || '').trim();
    if (text.length > longest) fail('O texto tem até 1.000 letras.');
    if (hasContact(text)) fail('Não inclua telefone, e-mail, perfil ou link. Esses dados não aparecem no anúncio.');
    return text;
  }
  // One page of texts plus the numbers of the listing. Only stays that ended have a row here.
  function page(stay, before = Number.MAX_SAFE_INTEGER, size = pageSize) {
    const scores = db.prepare('SELECT f.score,count(*) AS n FROM feedback f JOIN bookings b ON b.id=f.booking WHERE b.stayId=? GROUP BY f.score').all(stay),
      total = scores.reduce((sum, r) => sum + r.n, 0);
    const shown = "b.stayId=? AND f.review<>'' AND f.hidden=''";
    const rows = db
      .prepare(`SELECT f.rowid AS id,f.score,f.review AS text,f.reply,f.created,b.end,u.name ${joined} WHERE ${shown} AND f.rowid<? ORDER BY f.rowid DESC LIMIT ?`)
      .all(stay, before, size + 1);
    return {
      total,
      average: total ? Math.round((scores.reduce((sum, r) => sum + r.n * r.score, 0) / total) * 100) / 100 : 0,
      spread: [5, 4, 3, 2, 1].map((score) => scores.find((r) => r.score === score)?.n || 0),
      texts: db.prepare(`SELECT count(*) AS n ${joined} WHERE ${shown}`).get(stay).n,
      more: rows.length > size,
      list: rows.slice(0, size).map((r) => ({ id: r.id, name: firstName(r.name), score: r.score, text: r.text, reply: r.reply, month: r.end.slice(0, 7), day: new Date(r.created).toISOString().slice(0, 10) })),
    };
  }
  const visible = (id) => {
    const row = Number.isSafeInteger(id) && db.prepare('SELECT data FROM listings WHERE id=?').get(id),
      stay = row && JSON.parse(row.data);
    return stay && !stay.demo && !stay.review;
  };
  function open(api) {
    api.get('/listings/:id/reviews', (req, res) => {
      const id = Number(req.params.id);
      if (!visible(id)) fail('Imóvel não encontrado.', 404);
      res.json(page(id, Number(req.query.before) || undefined));
    });
  }
  const owned = (booking, user) => {
    const row = typeof booking === 'string' && db.prepare(`SELECT f.*,l.owner ${joined} WHERE f.booking=?`).get(booking);
    if (!row || (user && row.owner !== user)) fail('Avaliação não encontrada.', 404);
    return row;
  };
  function manage(api) {
    api.get('/host/reviews', (req, res) => {
      const list = db
        .prepare(`SELECT f.booking,f.score,f.review AS text,f.reply,f.hidden,f.created,b.stayId,b.end,u.name,json_extract(l.data,'$.name') AS stay ${joined} WHERE l.owner=? ORDER BY f.rowid DESC LIMIT 300`)
        .all(req.account.id)
        .map((r) => ({ ...r, name: firstName(r.name), hidden: hiddenLabel(r) }));
      res.json({ list });
    });
    api.post('/host/reviews', json, (req, res) => {
      const { action, booking } = req.body || {};
      if (action !== 'reply') fail('Ação inválida.');
      const text = publicText(req.body.text);
      transaction(() => {
        const row = owned(booking, req.account.id);
        if (row.hidden || !row.review) fail('Esta avaliação não tem texto no anúncio.', 409);
        db.prepare('UPDATE feedback SET reply=?,replied=coalesce(replied,?) WHERE booking=?').run(text, text ? clock() : null, booking);
      });
      res.json({ ok: true });
    });
    api.post('/admin/reviews', json, (req, res) => {
      const { action, booking, reason } = req.body || {};
      if (!allowed(req.account, 'automacoes') && !allowed(req.account, 'imoveis')) fail('Módulo sem acesso.', 403);
      if (action !== 'show' && (action !== 'hide' || !Object.hasOwn(hideReasons, reason))) fail('Escolha o motivo para ocultar.');
      transaction(() => {
        owned(booking);
        db.prepare('UPDATE feedback SET hidden=? WHERE booking=?').run(action === 'hide' ? reason : '', booking);
        record(db, req.account.id, action === 'hide' ? 'Avaliação ocultada' : 'Avaliação reexibida', booking.slice(0, 8), action === 'hide' ? hideReasons[reason] : '');
      });
      res.json({ ok: true });
    });
  }
  return {
    open,
    manage,
    page,
    publicText,
    // The guest takes the text back; the score stays, because it belongs to the average.
    unpublish(booking) {
      db.prepare("UPDATE feedback SET review='',reply='' WHERE booking=?").run(booking);
    },
    // What the guest sees about their own review.
    mine: (row) => row && { score: row.score, review: row.review, reply: row.reply, hidden: hiddenLabel(row) },
  };
}
