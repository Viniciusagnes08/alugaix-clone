import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createApi } from '../api.js';
import { mailTransport } from '../mail-transport.js';
import { catalog, fieldsFor, languages, samples, textFor } from '../message-texts.js';
import { buildTemplate } from '../whatsapp.js';
import { todayISO, addDays } from '../src/rules.js';
import { appSecret, connect, connectMail, connectWhatsApp, mailToken, providers, waToken } from './fake-providers.js';

const day = (n) => addDays(todayISO(), n);
async function setup(t, options = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-ch-')),
    file = join(folder, 'test.sqlite');
  const time = { now: Date.now() - 60000 };
  const fake = providers();
  const store = createApi(file, null, {
    clock: () => time.now,
    env: { NOSTAY_PUBLIC_URL: 'https://stay.example.test', NOSTAY_MFA_KEY: 'ab'.repeat(32), ...options.env },
    send: fake.fetcher,
    makeSmtp: options.makeSmtp,
  });
  const db = new DatabaseSync(file),
    app = express();
  app.use('/api', store.api);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    store.close();
    db.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  // 1 master, 2 traveler, 3 host, 4 administrator without the master role
  const [admin, guest, host, helper] = [1, 2, 3, 4].map((id) => {
    const token = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    db.prepare("INSERT INTO users(id,email,name,salt,hash,admin,master,grants) VALUES(?,?,?,'test',randomblob(64),?,?,?)").run(
      id, id + '@example.test', ['', 'Vera Master', 'Bruno Melo', 'Ana Lima', 'Caio Apoio'][id], +[1, 4].includes(id), +(id === 1), id === 4 ? '["automacoes"]' : '[]');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 600000);
    if (id !== 4) db.prepare('INSERT INTO verified_emails(user,email,verified_at) VALUES(?,?,?)').run(id, id + '@example.test', Date.now());
    return async (body, expected = 200, route = [1, 4].includes(id) ? 'admin/automation' : 'guest-center', headers = {}) => {
      const r = await fetch(base + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Nostay': '1', cookie: 'nostay=' + token, ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json();
      assert.equal(r.status, expected, JSON.stringify(data));
      return data;
    };
  });
  db.prepare("UPDATE listings SET owner=3,data=json_set(data,'$.demo',0,'$.name','Casa da Ana') WHERE id=1").run();
  if (options.live) await connect(admin, fake);
  time.now += 65000;
  const book = (start = 40) => {
    const id = randomUUID();
    db.prepare('INSERT INTO bookings(id,stayId,user,start,end,guests,total) VALUES(?,1,2,?,?,1,431.01)').run(id, day(start), day(start + 2));
    return id;
  };
  const hook = (payload, secret = appSecret) => {
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '222222', changes: [].concat(payload) }] });
    return fetch(base + 'hooks/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', secret).update(body).digest('hex') },
      body,
    });
  };
  const jobs = async (channel, state) => (await admin()).list.filter((j) => j.channel === channel && (!state || j.state === state));
  return { admin, guest, host, helper, db, fake, time, book, hook, jobs, base, run: store.run };
}
const prefs = { action: 'preferences', email: true, whatsapp: true, phone: '+55 45 99999-9999' };

test('todo texto tem as três línguas com os mesmos campos e vira modelo aceito pela Meta', () => {
  const marks = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const [kind, c] of Object.entries(catalog))
    for (const lang of languages) {
      if (lang !== 'pt' && !c[lang]) {
        assert.equal(c.audience, 'admin', kind);
        continue;
      }
      const { title, body } = textFor(kind, null, lang);
      assert.equal(marks(body), marks(c.body), kind + lang);
      assert.ok(marks(body).split(',').filter(Boolean).every((f) => fieldsFor(kind).includes(f)), kind);
      const { name, body: made, payload } = buildTemplate({ kind, lang, title, text: body, samples: samples[lang], button: 'Abrir', url: 'https://a.test/b', category: 'UTILITY' });
      assert.match(name, /^[a-z0-9_]{5,60}$/);
      assert.ok(made.length <= 1024 && !/^\{\{|\}\}$/.test(made) && !/[^{]\{[^{]/.test(made), made);
      assert.equal(payload.components[0].example?.body_text_named_params.length ?? 0, new Set(marks(body).split(',').filter(Boolean)).size);
    }
});

test('só o master conecta, a credencial fica cifrada e nunca volta para a tela', async (t) => {
  const { admin, guest, helper, db, fake } = await setup(t);
  await guest(connectMail, 403, 'admin/automation');
  await helper(connectMail, 403);
  await admin({ ...connectMail, token: 'errado-errado-errado-errado' }, 400);
  await admin({ action: 'channelMode', mode: 'live' }, 400);
  fake.boxes = ['a@vemora.test', 'contato@vemora.test'];
  assert.deepEqual((await admin(connectMail)).choose, fake.boxes);
  assert.equal((await admin()).channels.email.on, false);
  await admin({ ...connectMail, address: 'contato@vemora.test' });
  await admin({ ...connectWhatsApp, appSecret: 'curta' }, 400);
  await admin(connectWhatsApp);
  assert.equal(fake.subscribed, 1);
  const seen = JSON.stringify(await admin());
  assert.match(seen, /contato@vemora\.test/);
  assert.match(seen, /3000-0000/);
  for (const secret of [mailToken, waToken, appSecret]) assert.ok(!seen.includes(secret));
  const stored = JSON.stringify(db.prepare('SELECT * FROM message_channels').all());
  assert.ok(![mailToken, waToken, appSecret, 'contato@vemora'].some((s) => stored.includes(s)));
  assert.ok(!JSON.stringify((await helper()).channels).includes('222222'));
  // Saving again without the secrets keeps them.
  await admin({ ...connectWhatsApp, token: '', appSecret: '' });
  await admin({ action: 'channelTest', channel: 'email' });
  assert.equal(fake.mail[0].to[0], '1@example.test');
  await admin({ action: 'channelTest', channel: 'whatsapp', phone: '+5545999999999' }, 400);
  await admin({ action: 'channelEmail', disable: true });
  assert.equal((await admin()).channels.email.on, false);
});

test('simulação, teste com a equipe e envio ativo respeitam quem pode receber', async (t) => {
  const { admin, guest, db, fake, time, book, run, jobs } = await setup(t);
  // Bookings are stamped by the database, so the panel acts a little before and the queue a little after.
  const before = () => (time.now = Date.now() - 20000),
    after = () => (time.now = Date.now() + 5000);
  await guest(prefs);
  book(10);
  await run();
  assert.equal((await jobs('email', 'preview')).length, 2);
  await admin(connectMail);
  before();
  await admin({ action: 'channelMode', mode: 'test' });
  book(20);
  db.prepare("INSERT INTO contact_messages(id,created,name,email,topic,body) VALUES('c1',?, 'Rita','r@x.test','outro','Olá, tudo bem?')").run(time.now);
  after();
  await admin(connectMail);
  await run();
  // Only the team receives; the traveler and the host stay in preview.
  assert.deepEqual([...new Set(fake.mail.map((m) => m.to[0]))], ['1@example.test']);
  assert.match(fake.mail[0].text, /Rita/);
  assert.ok((await jobs('email', 'preview')).some((j) => /Modo de teste/.test(j.info)));
  await admin({ action: 'channelMode', mode: 'live' });
  await run();
  assert.equal(fake.mail.length, 1);
  before();
  await admin({ action: 'channelEmail', disable: true });
  await admin(connectMail);
  await admin({ action: 'channelMode', mode: 'live' });
  book(30);
  after();
  await run();
  assert.deepEqual(fake.mail.slice(1).map((m) => m.to[0]).sort(), ['2@example.test', '3@example.test']);
});

test('trava do servidor vence o painel', async (t) => {
  const { admin, book, run, fake } = await setup(t, { env: { NOSTAY_SEND: 'preview' } });
  await admin(connectMail);
  await admin({ action: 'channelMode', mode: 'live' }, 400);
  await admin({ action: 'channelTest', channel: 'email' }, 400);
  book();
  await run();
  assert.equal(fake.mail.length, 0);
  assert.equal((await admin()).channels.locked, true);
});

test('cada pessoa recebe no idioma em que usa o site, e o modelo aprovado antigo segue valendo', async (t) => {
  const { admin, guest, fake, book, run, db } = await setup(t, { live: true });
  await guest(prefs, 200, 'guest-center', { 'X-Vemora-Lang': 'en' });
  book(10);
  await run();
  const mail = () => fake.mail.filter((m) => m.to[0] === '2@example.test').at(-1);
  assert.match(mail().subject, /^Booking confirmed/);
  assert.match(mail().html, /R\$431\.01/);
  assert.match(mail().html, /Choose what you receive/);
  assert.equal(fake.wa[0].template.language.code, 'en_US');
  const first = fake.wa[0].template.name;
  const rule = (await admin()).rules.find((r) => r.kind === 'confirmed');
  await admin({ ...rule, action: 'routine', body: rule.body, en: 'Your place at {imovel} is ready for {entrada}. Total: {total}.', es: '' });
  book(20);
  await run();
  assert.match(mail().text, /is ready for/);
  assert.equal(fake.wa[1].template.name, first);
  const { channels } = await admin();
  assert.deepEqual(channels.templates.find((x) => x.kind === 'confirmed').langs.en, { status: 'NONE', reason: '', older: true, own: true });
  // Changing only the Portuguese text must not pair it with an outdated translation.
  await admin({ ...rule, action: 'routine', body: 'Texto novo para {imovel}.', en: '', es: '' });
  book(30);
  await run();
  assert.match(mail().text, /Texto novo para/);
  assert.match(mail().subject, /^Reserva confirmada/);
  await admin({ ...rule, action: 'routine', body: 'Olá {senha}' }, 400);
  assert.equal(db.prepare('SELECT lang FROM users WHERE id=2').get().lang, 'en');
});

test('sem confirmar o e-mail ou sem autorizar o WhatsApp, nada sai', async (t) => {
  const { db, fake, book, run, jobs } = await setup(t, { live: true });
  db.exec('DELETE FROM verified_emails WHERE user=2');
  book();
  await run();
  assert.deepEqual(fake.mail.map((m) => m.to[0]), ['3@example.test']);
  assert.equal(fake.wa.length, 0);
  assert.ok((await jobs('email', 'skipped')).some((j) => /ainda não confirmado/.test(j.info)));
});

test('avisos da Meta: assinatura, entrega, leitura, falha, aprovação, resposta e PARAR', async (t) => {
  const { admin, guest, fake, hook, book, run, base, db, jobs } = await setup(t, { live: true });
  const { verify } = (await admin()).channels.whatsapp;
  const greet = (token) => fetch(base + 'hooks/whatsapp?hub.mode=subscribe&hub.challenge=4321&hub.verify_token=' + token);
  assert.equal(await (await greet(verify)).text(), '4321');
  assert.equal((await greet('x')).status, 403);
  await guest(prefs);
  book();
  await run();
  const id = fake.wa[0].id;
  const status = (s, extra) => ({ field: 'messages', value: { statuses: [{ id, status: s, recipient_user_id: 'BR.abc', ...extra }] } });
  assert.equal((await hook(status('read'), 'outra')).status, 403);
  assert.equal((await jobs('whatsapp', 'accepted'))[0].receipt, null);
  await hook([status('delivered'), status('sent')]);
  assert.equal((await jobs('whatsapp', 'accepted'))[0].receipt, 'delivered');
  await hook(status('read'));
  assert.equal((await jobs('whatsapp', 'accepted'))[0].receipt, 'read');
  const t0 = fake.templates[0];
  await hook({ field: 'message_template_status_update', value: { event: 'REJECTED', message_template_name: t0.name, message_template_language: t0.language, reason: 'INVALID_FORMAT' } });
  assert.equal(db.prepare('SELECT status,reason FROM wa_templates WHERE name=? AND lang=?').get(t0.name, 'pt').reason, 'INVALID_FORMAT');
  // A reply without the phone number still finds the person, by the identifier learned from the delivery.
  const said = (mid, body) => ({ field: 'messages', value: { contacts: [{ user_id: 'BR.abc', profile: { name: 'Bruno' } }], messages: [{ id: mid, from_user_id: 'BR.abc', type: 'text', text: { body } }] } });
  await hook([said('m1', 'Posso chegar às 20h?'), said('m1', 'Posso chegar às 20h?')]);
  const contacts = (await admin(null, 200, 'admin/data').catch(() => null))?.contacts || db.prepare('SELECT * FROM contact_messages').all();
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].user, 2);
  await hook(said('m2', ' Parar! '));
  assert.equal((await guest()).options.whatsapp, 0);
  assert.equal((await guest()).options.email, 1);
  book(50);
  await run();
  assert.equal(fake.wa.length, 1);
});

test('link do e-mail só muda a escolha com o botão, e link forjado não vale', async (t) => {
  const { guest, fake, book, run, base } = await setup(t, { live: true });
  await guest({ ...prefs, offersEmail: true });
  book();
  await run();
  const link = fake.mail.find((m) => m.to[0] === '2@example.test').html.match(/https:\/\/stay\.example\.test\/api\/(avisos\/[\w.-]+)/)[1];
  const page = await fetch(base + link);
  assert.match(await page.text(), /O que você quer receber/);
  assert.equal((await guest()).options.offers_email, 1);
  const press = (stop, path = link) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'stop=' + stop });
  assert.equal((await press('all', link.replace('avisos/2.', 'avisos/3.'))).status, 404);
  await press('offers');
  let { options } = await guest();
  assert.deepEqual([options.email, options.offers_email], [1, 0]);
  await press('all');
  ({ options } = await guest());
  assert.equal(options.email, 0);
});

test('campanha vai só para quem autorizou, no idioma certo, no máximo duas vezes por semana', async (t) => {
  const { admin, guest, host, helper, fake, run, time } = await setup(t, { live: true });
  await guest({ ...prefs, offersEmail: true, offersWhatsapp: true }, 200, 'guest-center', { 'X-Vemora-Lang': 'es' });
  await host({ ...prefs, phone: '+5545988887777' });
  const draft = {
    action: 'campaignSave', name: 'Verão', channel: 'email', segment: 'all', path: '/buscar',
    texts: { pt: { title: 'Verão no lago', text: 'Oi, {nome}. Veja as casas com vaga em janeiro.', button: 'Ver casas' }, es: { title: 'Verano en el lago', text: 'Hola, {nome}. Mira las casas libres en enero.', button: 'Ver casas' } },
  };
  await admin({ ...draft, texts: { pt: { ...draft.texts.pt, text: 'Oi, {cpf}. Uma mensagem longa o bastante.' } } }, 400);
  await admin({ ...draft, path: 'javascript:alert(1)' }, 400);
  const { id } = await helper(draft);
  assert.equal((await admin()).campaigns.audience.email.all, 1);
  await helper({ action: 'campaignSend', id, total: 1 }, 403);
  await admin({ action: 'campaignSend', id, total: 5 }, 409);
  await admin({ action: 'campaignSend', id, total: 1 });
  await run();
  await run();
  assert.equal(fake.mail.length, 1);
  assert.equal(fake.mail[0].subject, 'Verano en el lago');
  assert.match(fake.mail[0].text, /Hola, Bruno\./);
  assert.match(fake.mail[0].html, /Dejar de recibir ofertas/);
  const done = (await admin()).campaigns.list[0];
  assert.deepEqual([done.state, done.result.accepted], ['sent', 1]);
  for (let i = 0; i < 2; i++) {
    const again = await admin({ ...draft, name: 'Outra ' + i });
    time.now += 1000;
    await admin({ action: 'campaignSend', id: again.id, total: 1 });
    await run();
  }
  assert.equal(fake.mail.length, 2);

  const wa = await admin({ ...draft, channel: 'whatsapp', name: 'Zap' });
  await admin({ action: 'campaignSend', id: wa.id, total: 1 }, 400);
  await admin({ action: 'campaignSubmit', id: wa.id });
  const made = fake.templates.at(-1);
  assert.equal(made.category, 'MARKETING');
  assert.match(made.components.find((c) => c.type === 'footer').text, /PARAR/);
  fake.approve();
  await admin({ action: 'templateSync' });
  await admin({ action: 'campaignSend', id: wa.id, total: 1 });
  await run();
  assert.equal(fake.wa.at(-1).template.language.code, 'es');
  assert.equal(fake.wa.at(-1).template.components[0].parameters[0].text, 'Bruno');
});

test('campanha com cupom leva o link pronto e não sai depois que o cupom deixa de valer', async (t) => {
  const { admin, guest, fake, run, time } = await setup(t, { live: true });
  await guest({ ...prefs, offersEmail: true });
  const day = (n) => new Date(time.now + n * 86400000).toISOString().slice(0, 10);
  const coupon = (body) => admin(body, 200, 'admin/coupons');
  await coupon({ action: 'save', code: 'VERAO10', kind: 'percent', rate: 10, ends: day(3) });
  const draft = { action: 'campaignSave', name: 'Com cupom', channel: 'email', segment: 'all', path: '/buscar#casas', coupon: 'VERAO10', texts: { pt: { title: 'Oferta de verão', text: 'Use o cupom {cupom} e viaje pagando menos.', button: 'Ver casas' } } };
  const { id } = await admin(draft);
  await admin({ action: 'campaignSend', id, total: 1 });
  await run();
  assert.match(fake.mail[0].html, /\/buscar\?cupom=VERAO10#casas/);
  assert.match(fake.mail[0].text, /Use o cupom VERAO10 e/);
  const later = await admin({ ...draft, name: 'Agendada' });
  await admin({ action: 'campaignSend', id: later.id, total: 1, when: new Date(time.now + 86400000).toISOString() });
  await coupon({ action: 'toggle', code: 'VERAO10' });
  time.now += 86400000 + 60000;
  await run();
  assert.equal(fake.mail.length, 1);
  const { state, note } = (await admin()).campaigns.list.find((c) => c.id === later.id);
  assert.equal(state, 'draft');
  assert.match(note, /cupom/);
  await admin({ action: 'campaignSend', id: later.id, total: 1 }, 409);
  await coupon({ action: 'toggle', code: 'VERAO10' });
  assert.deepEqual((await admin()).campaigns.coupons, ['VERAO10']);
  time.now += 4 * 86400000;
  assert.deepEqual((await admin()).campaigns.coupons, []);
  await admin({ action: 'campaignSend', id: later.id, total: 1 }, 409);
});

test('campanha agendada pode ser cancelada e nunca ocupa a cota dos avisos', async (t) => {
  const { admin, guest, fake, run, time, book, db } = await setup(t, { live: true });
  await admin({ ...connectMail, daily: 20 });
  await guest({ ...prefs, offersEmail: true });
  const texts = { pt: { title: 'Novidade', text: 'Uma mensagem com mais de vinte letras.' } };
  const { id } = await admin({ action: 'campaignSave', name: 'Agendada', channel: 'email', segment: 'all', texts });
  await admin({ action: 'campaignSend', id, total: 1, when: new Date(time.now + 3600000).toISOString() });
  await run();
  assert.equal(fake.mail.length, 0);
  await admin({ action: 'campaignCancel', id });
  time.now += 7200000;
  await run();
  assert.equal(fake.mail.length, 0);
  // 12 of 20 used: offers wait for tomorrow, bookings still go out.
  for (let i = 0; i < 12; i++) db.prepare('INSERT INTO mail_log VALUES(?)').run(time.now);
  await admin({ action: 'campaignSend', id, total: 1 });
  book();
  await run();
  assert.equal(fake.mail.length, 2);
  assert.equal((await admin()).campaigns.list[0].state, 'sending');
  time.now += 25 * 3600000;
  await run();
  assert.ok(fake.mail.some((m) => m.subject === 'Novidade'));
});

test('credencial revogada segura as mensagens, e a troca do token entrega tudo', async (t) => {
  const { admin, fake, book, run, time, jobs } = await setup(t, { live: true });
  fake.mailStatus = 401;
  book();
  await run();
  assert.equal((await admin()).channels.email.problem, 'credentials');
  assert.equal((await jobs('email', 'waiting')).filter((j) => /recusou o acesso/.test(j.info)).length, 2);
  fake.mailStatus = 204;
  await admin(connectMail);
  time.now += 11 * 60000;
  await run();
  assert.equal(fake.mail.length, 2);
});

test('conversa avisa uma vez por leva de mensagens; anúncio aprovado avisa o anfitrião', async (t) => {
  const { admin, guest, host, fake, run, time, db } = await setup(t, { live: true });
  const say = (who, body) => who({ stayId: 1, body }, 200, 'chats');
  const { id } = await say(guest, 'Oi! Aceita cachorro?');
  db.exec('UPDATE chat_messages SET ts=' + time.now);
  await run();
  assert.equal(fake.mail.length, 0);
  time.now += 4 * 60000;
  await run();
  await host({ id, body: 'segunda' }, 200, 'chats').catch(() => {});
  await run();
  const toHost = fake.mail.filter((m) => m.to[0] === '3@example.test');
  assert.equal(toHost.length, 1);
  assert.match(toHost[0].text, /mensagem de Bruno Melo sobre Casa da Ana/);
  assert.ok(!toHost[0].text.includes('cachorro'));
  db.prepare("UPDATE listings SET data=json_set(data,'$.review',json('true')) WHERE id=1").run();
  await run();
  assert.ok(fake.mail.some((m) => m.to[0] === '1@example.test' && /Anúncio para analisar/.test(m.subject)));
  db.prepare("UPDATE listings SET data=json_remove(data,'$.review') WHERE id=1").run();
  await run();
  assert.ok(fake.mail.some((m) => m.to[0] === '3@example.test' && /Anúncio publicado/.test(m.subject)));
  await admin();
});

test('conta: nova senha no idioma da pessoa e e-mail confirmado só com o envio ativo', async (t) => {
  const { admin, guest, fake, db, base } = await setup(t);
  const forgot = (email) => fetch(base + 'password/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nostay': '1' }, body: JSON.stringify({ email }) });
  assert.equal((await forgot('2@example.test')).status, 503);
  assert.equal((await guest(null, 200, 'state')).rules.verify, false);
  await admin(connectMail);
  await admin({ action: 'channelMode', mode: 'live' });
  assert.equal((await guest(null, 200, 'state', { 'X-Vemora-Lang': 'es' })).rules.verify, true);
  assert.equal((await forgot('ninguem@example.test')).status, 200);
  assert.equal((await forgot('2@example.test')).status, 200);
  for (let i = 0; i < 50 && !fake.mail.length; i++) await new Promise((ok) => setTimeout(ok, 10));
  assert.equal(fake.mail.length, 1);
  assert.match(fake.mail[0].subject, /^Crea una nueva contraseña/);
  const token = fake.mail[0].text.match(/#redefinir=([a-f0-9]{64})/)[1];
  assert.ok(!fake.mail[0].html.includes('/api/avisos/'));
  assert.equal(db.prepare("SELECT count(*) n FROM account_tokens WHERE purpose='reset'").get().n, 1);
  assert.equal(token.length, 64);
});

test('SMTP: senha recusada, endereço recusado, conexão e entrega incerta têm respostas diferentes', async (t) => {
  const answers = [];
  const makeSmtp = (o) => ({
    verify: async () => {
      if (o.auth.pass !== 'senha certa') throw Object.assign(new Error(), { code: 'EAUTH' });
    },
    sendMail: async (m) => {
      const next = answers.shift();
      if (next) throw Object.assign(new Error(), next);
      return { messageId: '<1@x>', m };
    },
  });
  const { admin } = await setup(t, { makeSmtp });
  const form = { action: 'channelEmail', provider: 'smtp', service: 'other', host: 'smtp.exemplo.com', port: 587, user: 'oi@exemplo.com', password: 'errada' };
  await admin(form, 400);
  await admin({ ...form, host: '127.0.0.1', password: 'senha certa' }, 400);
  await admin({ ...form, port: 25, password: 'senha certa' }, 400);
  await admin({ ...form, password: 'senha certa' });
  await admin({ ...form, password: '', name: 'Vemora' });
  assert.equal((await admin()).channels.email.address, 'oi@exemplo.com');
  let options;
  const smtp = mailTransport({ provider: 'smtp', host: 'smtp.gmail.com', port: 465, user: 'a', password: 'ab cd', address: 'a@b.co', name: 'V' }, { makeSmtp: (o) => ((options = o), makeSmtp(o)) });
  assert.equal(options.auth.pass, 'abcd');
  answers.push({ code: 'EAUTH' }, { responseCode: 550 }, { responseCode: 451 }, { code: 'ESOCKET', command: 'CONN' }, { code: 'ETIMEDOUT', command: 'DATA' });
  const states = [];
  for (let i = 0; i < 6; i++) states.push((await smtp.send({ to: 'x@y.co', subject: 's', html: 'h', text: 't', unsubscribe: 'https://a.test/x' })).state);
  assert.deepEqual(states, ['hold', 'failed', 'retry', 'retry', 'check', 'accepted']);
});
