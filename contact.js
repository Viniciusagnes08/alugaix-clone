import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { record } from './admin.js';

export const topics = {
  hospedagem: 'Dúvida sobre hospedagem',
  reserva: 'Ajuda com uma reserva',
  proprietario: 'Quero anunciar ou ter gestão',
  privacidade: 'Privacidade e dados pessoais',
  outro: 'Outro assunto',
};
const labels = { ...topics, whatsapp: 'Resposta pelo WhatsApp' };

export function migrateContact(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS contact_messages(
 id TEXT PRIMARY KEY,created INTEGER NOT NULL,user INTEGER REFERENCES users,name TEXT NOT NULL,email TEXT NOT NULL,
 phone TEXT NOT NULL DEFAULT '',topic TEXT NOT NULL,body TEXT NOT NULL,handled INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS contact_created ON contact_messages(created);`);
}

// Public contact form. Messages stay in the database and appear in the admin panel.
export function installContact({ api, db, transaction, fail, clean }) {
  const limit = rateLimit({
    windowMs: 3600000,
    limit: 6,
    message: { error: 'Você já enviou várias mensagens. Tente novamente mais tarde.' },
  });
  api.post('/contact', limit, express.json({ limit: '16kb' }), (req, res) => {
    const b = req.body || {};
    if (b.website) return res.json({ ok: true });
    const name = clean(b.name, 70),
      email = clean(b.email, 254).toLowerCase(),
      phone = String(b.phone || '')
        .replace(/[^\d+]/g, '')
        .slice(0, 20),
      body = clean(b.body, 3000);
    if (name.length < 2) fail('Informe seu nome.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Informe um e-mail válido para a resposta.');
    if (!Object.hasOwn(topics, b.topic)) fail('Escolha o assunto.');
    if (body.length < 10) fail('Conte um pouco mais na mensagem (mínimo de 10 caracteres).');
    if (b.consent !== true) fail('Autorize o uso dos dados para receber a resposta.');
    transaction(() => {
      db.prepare(
        'INSERT INTO contact_messages(id,created,user,name,email,phone,topic,body) VALUES(?,?,?,?,?,?,?,?)',
      ).run(randomUUID(), Date.now(), req.account?.id ?? null, name, email, phone, b.topic, body);
    });
    res.status(201).json({ ok: true });
  });
  return {
    list: () =>
      db
        .prepare('SELECT * FROM contact_messages ORDER BY handled, created DESC LIMIT 300')
        .all()
        .map((m) => ({ ...m, topicLabel: labels[m.topic] })),
    // Replies to our WhatsApp number arrive only here: no phone shows them.
    fromWhatsApp({ id, user, name, phone, body }) {
      const { n } = db.prepare("SELECT count(*) n FROM contact_messages WHERE topic='whatsapp' AND phone=? AND created>?").get(phone, Date.now() - 86400000);
      if (n >= 30) return;
      const person = user && db.prepare('SELECT name,email FROM users WHERE id=?').get(user);
      db.prepare('INSERT OR IGNORE INTO contact_messages(id,created,user,name,email,phone,topic,body) VALUES(?,?,?,?,?,?,?,?)').run(
        'wa-' + String(id).slice(0, 120), Date.now(), user, person?.name || clean(name, 70) || 'WhatsApp', person?.email || '', phone, 'whatsapp', String(body).trim().slice(0, 3000));
    },
    mark(b, actor) {
      if (typeof b.id !== 'string' || typeof b.handled !== 'boolean') fail('Mensagem inválida.');
      if (!db.prepare('UPDATE contact_messages SET handled=? WHERE id=?').run(+b.handled, b.id).changes)
        fail('Mensagem não encontrada.', 404);
      record(db, actor, b.handled ? 'Contato respondido' : 'Contato reaberto', b.id.slice(0, 8));
    },
  };
}
