// News and offers, sent only to people who asked for them and at most twice a week per channel.
import { randomUUID } from 'node:crypto';
import { record } from './admin.js';
import { fill, languages, samples } from './message-texts.js';
import { buildTemplate } from './whatsapp.js';

const week = 7 * 86400000;
export const segments = { all: 'Todos que autorizaram', guests: 'Já reservaram', fresh: 'Ainda não reservaram', hosts: 'Anfitriões' };
const filters = {
  all: '1',
  guests: 'EXISTS(SELECT 1 FROM bookings b WHERE b.user=u.id AND b.cancelled=0)',
  fresh: 'NOT EXISTS(SELECT 1 FROM bookings b WHERE b.user=u.id AND b.cancelled=0)',
  hosts: 'EXISTS(SELECT 1 FROM listings l WHERE l.owner=u.id)',
};
const footer = { pt: 'Responda PARAR para não receber ofertas.', en: 'Reply STOP to stop receiving offers.', es: 'Responde PARAR para no recibir ofertas.' };

export function migrateCampaigns(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS campaigns(id TEXT PRIMARY KEY,name TEXT NOT NULL,channel TEXT NOT NULL,segment TEXT NOT NULL,data TEXT NOT NULL,
    state TEXT NOT NULL,due INTEGER,note TEXT NOT NULL DEFAULT '',actor INTEGER REFERENCES users,created INTEGER NOT NULL,updated INTEGER NOT NULL);`);
}

export function campaigns({ db, transaction, fail, channels, coupons, clock }) {
  const check = (ok, message, code = 400) => ok || fail(message, code);
  const find = (id) => {
    const c = typeof id === 'string' && db.prepare('SELECT * FROM campaigns WHERE id=?').get(id);
    return c && { ...c, data: JSON.parse(c.data) };
  };
  function people(channel, segment, team = false) {
    return db
      .prepare(
        `SELECT u.id FROM users u JOIN guest_options o ON o.user=u.id WHERE u.disabled=0 AND u.pending=0 AND ${filters[segment]} ${team ? 'AND u.admin=1' : ''}
         AND ${channel === 'email' ? "o.offers_email=1 AND o.email=1 AND (u.admin=1 OR EXISTS(SELECT 1 FROM verified_emails v WHERE v.user=u.id AND v.email=u.email))" : "o.offers_whatsapp=1 AND o.whatsapp=1 AND o.phone<>''"}
         ORDER BY u.id`,
      )
      .all()
      .map((u) => u.id);
  }
  const key = (id) => 'campaign:' + id;
  // The coupon travels in the link, so the site applies it by itself.
  const target = ({ path, coupon }) => {
    if (!coupon || !path.startsWith('/')) return path;
    const [page, hash] = path.split('#');
    return page + (page.includes('?') ? '&' : '?') + 'cupom=' + coupon + (hash ? '#' + hash : '');
  };
  const expired = (c) => c.data.coupon && !coupons.valid(c.data.coupon);
  const link = (path) => (/^https:/.test(path) ? path : channels.base + path);
  const versions = (c) => languages.filter((l) => c.data[l]?.text);
  const build = (c, lang) =>
    buildTemplate({ kind: 'oferta', lang, title: c.data[lang].title, text: c.data[lang].text, samples: { ...samples[lang], cupom: c.data.coupon || '' }, button: c.data[lang].button, url: c.data.path ? link(target(c.data)) : '', footer: footer[lang], category: 'MARKETING' });
  function approval(c) {
    return Object.fromEntries(
      versions(c).map((lang) => {
        const row = db.prepare('SELECT status,reason FROM wa_templates WHERE name=? AND lang=?').get(build(c, lang).name, lang);
        return [lang, { status: row?.status || 'NONE', reason: row?.reason || '' }];
      }),
    );
  }
  function text(b, channel) {
    const data = { path: String(b.path || '').trim().slice(0, 500), coupon: String(b.coupon || '').trim().toUpperCase() };
    check(!data.coupon || coupons.valid(data.coupon), 'Escolha um cupom ativo da Vemora.');
    check(!data.path || /^\/(?!\/)[^\s]*$/.test(data.path) || /^https:\/\/[^\s/@]+\.[^\s@]+$/.test(data.path), 'O link do botão é uma página do site, como /buscar, ou um endereço https.');
    for (const lang of languages) {
      const v = b.texts?.[lang] || {},
        title = String(v.title || '').trim(),
        body = String(v.text || '').trim().replace(/\r/g, ''),
        button = String(v.button || '').trim();
      if (lang !== 'pt' && !title && !body) continue;
      check(title.length >= 3 && title.length <= 80, 'O título tem de 3 a 80 letras em cada idioma preenchido.');
      check(body.length >= 20 && body.length <= 900, 'A mensagem tem de 20 a 900 letras em cada idioma preenchido.');
      check(!/[{}]/.test(title) && !/[{}]/.test(body.replaceAll('{nome}', '').replaceAll('{cupom}', data.coupon ? '' : '{')), 'Os campos disponíveis são {nome} e, com um cupom escolhido, {cupom}.');
      check(!data.path || (button.length >= 2 && button.length <= 25), 'O texto do botão tem de 2 a 25 letras.');
      if (channel === 'whatsapp')
        check(!/^\{(nome|cupom)\}|\{(nome|cupom)\}$/.test(body) && !/\n{3,}/.test(body), 'No WhatsApp, a mensagem não pode começar nem terminar com um campo.');
      data[lang] = { title, text: body, button: data.path ? button : '' };
    }
    return data;
  }
  const message = (c, person) => {
    const lang = c.data[person.lang]?.text ? person.lang : 'pt',
      v = c.data[lang],
      values = { nome: String(person.name || '').trim().split(/\s+/)[0], ...(c.data.coupon ? { cupom: c.data.coupon } : {}) };
    return { kind: key(c.id), lang, title: v.title, text: fill(v.text, values), values, path: target(c.data), button: v.button, offer: true };
  };
  async function act(b, user) {
    const c = b.id ? find(b.id) : null;
    check(!b.id || c, 'Campanha não encontrada.', 404);
    const set = (state, extra = {}) =>
      db.prepare('UPDATE campaigns SET state=?,due=?,note=?,updated=? WHERE id=?').run(state, extra.due ?? null, extra.note || '', clock(), c.id);
    if (b.action === 'campaignSave') {
      check(!c || c.state === 'draft', 'Só um rascunho pode ser alterado.');
      const name = String(b.name || '').trim(),
        channel = c ? c.channel : b.channel;
      check(name.length >= 3 && name.length <= 80, 'Dê um nome à campanha.');
      check(['email', 'whatsapp'].includes(channel) && Object.hasOwn(segments, b.segment), 'Escolha o canal e o público.');
      const data = JSON.stringify(text(b, channel)),
        id = c?.id || randomUUID();
      db.prepare(`INSERT INTO campaigns(id,name,channel,segment,data,state,actor,created,updated) VALUES(?,?,?,?,?,'draft',?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,segment=excluded.segment,data=excluded.data,note='',updated=excluded.updated`)
        .run(id, name, channel, b.segment, data, user.id, clock(), clock());
      return { id };
    }
    check(c, 'Campanha não encontrada.', 404);
    if (b.action === 'campaignRemove') {
      check(c.state === 'draft', 'Só um rascunho pode ser excluído.');
      db.prepare('DELETE FROM campaigns WHERE id=?').run(c.id);
      return {};
    }
    if (b.action === 'campaignCancel') {
      check(['scheduled', 'sending'].includes(c.state), 'Esta campanha não está em andamento.');
      transaction(() => {
        const started = c.state === 'sending';
        if (started)
          db.prepare("UPDATE direct_jobs SET state='skipped',info='Campanha interrompida',updated=? WHERE kind='campaign' AND source=? AND state IN ('waiting','retry')").run(clock(), c.id);
        set(started ? 'cancelled' : 'draft');
        record(db, user.id, started ? 'Campanha interrompida' : 'Agendamento cancelado', c.name);
      });
      return {};
    }
    check(c.state === 'draft', 'Esta campanha já foi enviada.');
    if (b.action === 'campaignTest') {
      check(channels.mode() !== 'off' || channels.ready(c.channel), 'Conecte o canal antes de testar.');
      const me = db.prepare('SELECT u.id,u.name,u.email,u.lang,o.phone FROM users u LEFT JOIN guest_options o ON o.user=u.id WHERE u.id=?').get(user.id);
      check(channels.ready(c.channel), 'Conecte o canal antes de testar.');
      check(c.channel === 'email' || me.phone, 'Salve seu WhatsApp em Minha conta → Avisos antes de testar.');
      const lang = languages.includes(b.lang) && c.data[b.lang]?.text ? b.lang : 'pt';
      const r = await channels.push(c.channel, message(c, { ...me, lang }), me);
      check(r.state === 'accepted', 'O teste não saiu. ' + r.info, 502);
      return { to: c.channel === 'email' ? me.email : me.phone };
    }
    check(user.master, 'Só o administrador master envia campanhas.', 403);
    if (b.action === 'campaignSubmit') {
      check(c.channel === 'whatsapp' && channels.ready('whatsapp'), 'Conecte o WhatsApp antes de enviar o modelo.');
      const now = approval(c);
      for (const lang of versions(c)) {
        if (!['NONE', 'ERROR'].includes(now[lang].status)) continue;
        try {
          await channels.createTemplate(key(c.id), lang, build(c, lang));
        } catch (e) {
          check(false, e.status ? 'A Meta recusou o modelo: ' + e.message : 'A Meta não respondeu. Tente de novo em alguns minutos.', 502);
        }
      }
      record(db, user.id, 'Campanha enviada para aprovação', c.name);
      return {};
    }
    check(b.action === 'campaignSend', 'Ação inválida.');
    check(channels.mode() !== 'off', 'O envio está em simulação. Ligue em Canais antes de disparar.');
    check(channels.ready(c.channel), 'Conecte o canal antes de disparar.');
    check(!expired(c), 'O cupom desta campanha não vale mais. Escolha outro antes de disparar.', 409);
    if (c.channel === 'whatsapp')
      check(approval(c).pt.status === 'APPROVED', 'A Meta ainda não aprovou o modelo desta campanha.');
    const total = people(c.channel, c.segment, channels.mode() === 'test').length;
    check(total, 'Ninguém deste público autorizou receber ofertas por este canal.');
    check(b.total === total, 'O público mudou. Confira o total e tente de novo.', 409);
    const due = b.when ? Date.parse(b.when) : clock();
    check(Number.isFinite(due) && due >= clock() - 120000 && due <= clock() + 180 * 86400000, 'Escolha uma data futura, em até 6 meses.');
    transaction(() => {
      set('scheduled', { due });
      record(db, user.id, 'Campanha programada', c.name, total + ' pessoas');
    });
    return { total };
  }
  // Turns scheduled campaigns into individual messages and closes the finished ones.
  function plan() {
    const now = clock();
    for (const { id } of db.prepare("SELECT id FROM campaigns WHERE state='scheduled' AND due<=?").all(now)) {
      const c = find(id),
        mode = channels.mode();
      if (mode === 'off' || !channels.ready(c.channel)) {
        db.prepare('UPDATE campaigns SET note=? WHERE id=?').run('Aguardando o canal ser ligado.', id);
        continue;
      }
      if (expired(c)) {
        db.prepare("UPDATE campaigns SET state='draft',due=NULL,note='Não saiu: o cupom deixou de valer.',updated=? WHERE id=?").run(now, id);
        continue;
      }
      const add = db.prepare("INSERT OR IGNORE INTO direct_jobs(id,kind,source,recipient,channel,data,created,due,state,updated) VALUES(?,'campaign',?,?,?,'{}',?,?,'waiting',?)");
      for (const user of people(c.channel, c.segment, mode === 'test')) add.run(randomUUID(), id, user, c.channel, now, now, now);
      db.prepare("UPDATE campaigns SET state='sending',note='',updated=? WHERE id=?").run(now, id);
    }
    db.prepare(`UPDATE campaigns SET state='sent',updated=? WHERE state='sending' AND NOT EXISTS
      (SELECT 1 FROM direct_jobs WHERE kind='campaign' AND source=campaigns.id AND state IN ('waiting','retry','sending'))`).run(now);
  }
  function render(job, person) {
    const c = find(job.source);
    if (!c || c.state !== 'sending') return { skip: 'Campanha interrompida' };
    if (!person['offers_' + job.channel]) return { skip: 'Não autoriza ofertas neste canal' };
    const { n } = db
      .prepare("SELECT count(*) n FROM direct_jobs WHERE kind='campaign' AND recipient=? AND channel=? AND state IN ('accepted','check') AND updated>?")
      .get(person.id, job.channel, clock() - week);
    if (n >= 2) return { skip: 'Já recebeu duas ofertas nesta semana' };
    return { message: message(c, person) };
  }
  function view() {
    const audience = Object.fromEntries(
      ['email', 'whatsapp'].map((ch) => [ch, Object.fromEntries(Object.keys(segments).map((s) => [s, people(ch, s, channels.mode() === 'test').length]))]),
    );
    const list = db.prepare('SELECT * FROM campaigns ORDER BY created DESC LIMIT 200').all().map((row) => {
      const c = { ...row, data: JSON.parse(row.data) };
      const result = { total: 0, accepted: 0, delivered: 0, read: 0, failed: 0, skipped: 0, waiting: 0 };
      if (['sending', 'sent', 'cancelled'].includes(c.state))
        for (const j of db.prepare("SELECT state,receipt,count(*) n FROM direct_jobs WHERE kind='campaign' AND source=? GROUP BY state,receipt").all(c.id)) {
          result.total += j.n;
          const group = { waiting: 'waiting', retry: 'waiting', sending: 'waiting', accepted: 'accepted', check: 'accepted', failed: 'failed', skipped: 'skipped', preview: 'skipped' }[j.state];
          result[group] += j.n;
          if (['delivered', 'read'].includes(j.receipt)) result.delivered += j.n;
          if (j.receipt === 'read') result.read += j.n;
        }
      const { data, ...rest } = c;
      return { ...rest, texts: Object.fromEntries(versions(c).map((l) => [l, data[l]])), path: data.path, coupon: data.coupon || '', link: target(data), result, approval: c.channel === 'whatsapp' ? approval(c) : null };
    });
    return { list, audience, segments, coupons: coupons.codes() };
  }
  return { act, plan, render, view };
}
