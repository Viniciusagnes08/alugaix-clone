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
import { todayISO, addDays } from '../src/rules.js';
import { parseCalendar, calendarUrl } from '../calendar-sync.js';
const today = todayISO(),
  day = (n) => addDays(today, n);
async function setup(t, options = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-auto-')),
    file = join(folder, 'test.sqlite');
  let now = Date.now() + 5000;
  const sent = [];
  const env = {
    NOSTAY_SEND: 'live',
    NOSTAY_PUBLIC_URL: 'https://stay.example.test',
    NOSTAY_CRM_SECRET: 'x'.repeat(32),
    NOSTAY_CRM_WEBHOOK: 'https://crm.example.test',
    RESEND_API_KEY: 'test',
    NOSTAY_FROM: 'test@example.test',
    TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32),
    TWILIO_AUTH_TOKEN: 'test',
    TWILIO_WHATSAPP_FROM: '+5511999999999',
    TWILIO_CONTENT_SID: 'HX' + '1'.repeat(32),
  };
  const send = async (url, req) => {
    sent.push({ url, ...req });
    return Response.json({ id: 'email', sid: 'whatsapp' });
  };
  const store = createApi(file, null, { clock: () => now, env, send, ...options }),
    app = express();
  const db = new DatabaseSync(file);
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
  const clients = [1, 2, 3].map((id) => {
    const token = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    db.prepare(
      "INSERT INTO users(id,email,name,salt,hash,admin,master) VALUES(?,?,?,'test',randomblob(64),?,?)",
    ).run(id, id + '@example.test', 'Nome ' + id, +(id === 1), +(id === 1));
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(
      createHash('sha256').update(token).digest('hex'),
      id,
      Date.now() + 600000,
    );
    db.prepare('INSERT INTO verified_emails(user,email,verified_at) VALUES(?,?,?)').run(
      id,
      id + '@example.test',
      Date.now(),
    );
    return async (body, expected = 200, route = id === 1 ? 'admin/automation' : 'guest-center') => {
      const r = await fetch(base + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Nostay': '1', cookie: 'nostay=' + token },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json();
      if (expected) assert.equal(r.status, expected, JSON.stringify(data));
      return { ...data, status: r.status };
    };
  });

  const [admin, guest, other] = clients;
  db.prepare("UPDATE listings SET owner=3,data=json_set(data,'$.demo',0) WHERE id=1").run();
  const book = randomUUID();
  const reserve = () =>
    db
      .prepare('INSERT INTO bookings(id,stayId,user,start,end,guests,total) VALUES(?,1,2,?,?,1,431.01)')
      .run(book, day(40), day(42));
  const go = (n, h = 12) => {
    now = Date.parse(day(n) + 'T' + h + ':00:00-03:00');
  };
  return { book, admin, guest, other, db, reserve, go, sent, env, run: store.run, base };
}
const prefs = { action: 'preferences', email: true, whatsapp: true, phone: '+55 (45) 99999-9999' };
test('autorização, entrega única por canal, CRM assinado e revogação antes do lembrete', async (t) => {
  const { admin, guest, other, go, sent, env, run, reserve } = await setup(t);
  await other(null, 403, 'admin/automation');
  await guest({ ...prefs, phone: '123' }, 400);
  await guest(prefs);
  reserve();
  await Promise.all([run(), run()]);
  await run();
  assert.equal(sent.length, 3);
  assert.equal((await guest()).inbox[0].kind, 'confirmed');
  assert.deepEqual((await other()).inbox, []);
  await guest({ action: 'seen' });
  assert.equal((await guest()).inbox[0].seen, 1);
  const mail = sent.find((x) => x.url.includes('resend'));
  assert.equal(JSON.parse(mail.body).to[0], '2@example.test');
  const wa = new URLSearchParams(sent.find((x) => x.url.includes('twilio')).body);
  assert.equal(wa.get('To'), 'whatsapp:+5545999999999');
  assert.equal(JSON.parse(wa.get('ContentVariables'))['3'], env.NOSTAY_PUBLIC_URL + '/viagens');
  const crm = sent.find((x) => x.url === env.NOSTAY_CRM_WEBHOOK);
  assert.equal(
    crm.headers['X-Nostay-Signature'],
    createHmac('sha256', env.NOSTAY_CRM_SECRET).update(crm.body).digest('hex'),
  );
  assert.equal(JSON.parse(crm.body).balanceCents, 43101);
  await guest({ action: 'preferences' });
  go(37);
  await run();
  assert.equal(sent.length, 4);
  assert.equal(JSON.parse(sent.at(-1).body).event, 'reminder');
  assert.equal((await admin()).list.filter((x) => x.state === 'accepted').length, 4);
});
test('quitação suprime lembrete, guia protegido por data e pesquisa única da reserva', async (t) => {
  const { admin, guest, other, book, reserve, go, run, sent } = await setup(t);
  await admin({ action: 'guide', stay: 1, body: 'Portaria B' });
  reserve();
  const rate = { action: 'rate', booking: book, score: 5, comment: 'Ótima localização' };
  await guest(rate, 403);
  await admin(
    {
      booking: book,
      action: 'manual',
      cents: 43101,
      fee: 0,
      method: 'BANK',
      date: today,
      reference: 'Extrato-1',
    },
    200,
    'finance',
  );
  go(38);
  await run();
  const first = await guest();
  assert.equal(first.trips[0].guide, '');
  assert.ok(first.inbox.some((x) => x.kind === 'payment'));
  assert.ok(!first.inbox.some((x) => x.kind === 'reminder'));
  go(39, 10);
  assert.equal((await guest()).trips[0].guide, 'Portaria B');
  assert.deepEqual((await other()).trips, []);
  go(42);
  await run();
  assert.ok(sent.every((x) => !x.body.includes('Portaria B')));
  const last = await guest();
  assert.equal(last.trips[0].guide, '');
  assert.ok(last.inbox.some((x) => x.kind === 'survey'));
  await other(rate, 403);
  await guest({ ...rate, score: 6 }, 400);
  await guest(rate);
  await guest(rate, 409);
  await admin({ action: 'handled', booking: book, handled: true });
  assert.equal((await admin()).feedback[0].handled, 1);
});
test('alteração substitui fila anterior, cancelamento suspende todos os próximos avisos', async (t) => {
  const { guest, admin, reserve, run, db, book, go, sent } = await setup(t);
  db.exec("UPDATE listings SET data=json_set(data,'$.demo',1) WHERE id=1");
  await guest(prefs);
  reserve();
  await run();
  db.prepare('UPDATE bookings SET start=? WHERE id=?').run(day(39), book);
  await run();
  await guest({}, 200, 'bookings/' + book + '/cancel');
  go(43);
  await run();
  assert.equal(sent.length, 0);
  assert.deepEqual((await guest()).inbox.map((j) => j.kind).sort(), [
    'cancelled',
    'changed',
    'confirmed',
  ]);
  assert.equal(
    (await admin()).list.some((j) => j.state === 'waiting'),
    false,
  );
});
test('reenvio usa a mesma chave e uma falha ambígua do WhatsApp exige revisão', async (t) => {
  const ids = [];
  let count = 0;
  const { guest, admin, go, reserve, run } = await setup(t, {
    send: async (url, { headers }) => {
      if (url.includes('twilio')) {
        count++;
        throw Error();
      }
      if (url.includes('resend')) {
        ids.push(headers['Idempotency-Key']);
        if (ids.length === 1) return new Response(null, { status: 503 });
      }
      return Response.json({ id: 'ok' });
    },
  });
  await guest(prefs);
  reserve();
  await run();
  go(1);
  await run();
  assert.equal(count, 1);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.ok((await admin()).list.some((x) => x.state === 'check' && x.channel === 'whatsapp'));
});
const date = (n) => day(n).replaceAll('-', '');
const ics = (a, b, extra = '') =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:private',
    'SUMMARY:Privado',
    'DTSTART;VALUE=DATE:' + date(a),
    'DTEND;VALUE=DATE:' + date(b),
    extra,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
test('iCal preserva checkout livre, rejeita recorrência e limita origens', () => {
  assert.deepEqual(parseCalendar(ics(45, 48)), [{ start: day(45), end: day(48) }]);
  assert.deepEqual(parseCalendar(ics(45, 48, 'STATUS:CANCELLED')), []);
  assert.throws(() => parseCalendar(ics(45, 48, 'RRULE:FREQ=DAILY')));
  assert.throws(() => parseCalendar(ics(45, 44)));
  assert.throws(() => parseCalendar(ics(45, 48).replace(date(45), '20270230')));
  for (const url of [
    'http://www.airbnb.com',
    'https://127.0.0.1',
    'https://www.airbnb.com.example.test',
    'https://user@www.airbnb.com',
  ])
    assert.throws(() => calendarUrl(url, {}));
});
test('iCal mescla fontes, mantém a reserva em conflito, protege exportações e bloqueia novas reservas', async (t) => {
  const { guest, admin, reserve, base } = await setup(t);
  reserve();
  const source = { action: 'source', name: 'A', content: ics(41, 45), stay: 1 };
  await admin(source);
  await admin({ ...source, name: 'B', content: ics(44, 47) });
  const { calendar } = await admin();
  assert.equal(calendar.conflicts.length, 1);
  const state = await guest(null, 200, 'state');
  assert.deepEqual(
    state.ranges.filter((x) => x.external),
    [{ stayId: 1, start: day(42), end: day(47), external: true }],
  );
  const booking = {
    start: day(44),
    end: day(45),
    stayId: 1,
    user: 2,
    guests: 1,
    total: 1,
    mode: 'create',
  };
  for (const [client, route] of [
    [admin, 'admin/bookings'],
    [guest, 'bookings'],
  ])
    assert.match((await client(booking, 409, route)).error, /indispon/i);
  const item = { stay: 1, id: calendar.sources[0].id };
  await admin({ ...item, action: 'sync', content: 'broken' }, 400);
  assert.equal((await admin()).calendar.sources[0].events, 1);
  const rotate = async () => new URL((await admin({ action: 'rotate', stay: 1 })).path, base);
  const first = await rotate(),
    text = await (await fetch(first)).text();
  assert.ok(text.includes('DTSTART;VALUE=DATE:' + date(40)));
  assert.ok(!text.includes(date(44)) && !/Nome|example.test|Privado/.test(text));
  const next = await rotate();
  assert.equal((await fetch(first)).status, 404);
  await admin({ action: 'revoke', stay: 1 });
  assert.equal((await fetch(next)).status, 404);
  await admin({ ...item, action: 'disconnect' });
  assert.equal((await admin()).calendar.sources.length, 1);
});
test('falha de atualização remota preserva dados e a próxima sincronização recupera o calendário', async (t) => {
  let count = 0;
  const { admin, go, run } = await setup(t, {
    fetchCalendar: async () => {
      count++;
      if (count === 2) throw Error();
      return count === 1 ? ics(44, 46) : ics(45, 49);
    },
  });
  await admin({ action: 'source', stay: 1, url: 'https://www.airbnb.com/secret.ics', name: 'A' });
  await run();
  assert.equal(count, 1);
  go(1);
  await run();
  const snapshot = await admin();
  assert.ok(!JSON.stringify(snapshot).includes('secret.ics'));
  assert.ok(snapshot.calendar.sources[0].error);
  assert.equal(snapshot.calendar.sources[0].events, 1);
  go(2);
  await run();
  assert.equal((await admin()).calendar.sources[0].error, null);
});
test('mudança da antecedência reprograma lembretes, pausa e estorno são respeitados', async (t) => {
  const { admin, guest, reserve, book, go, run, db } = await setup(t, { env: {} });
  reserve();
  const { rules } = await admin();
  const reminder = rules.find((x) => x.kind === 'reminder');
  await admin({ ...reminder, action: 'routine', days: 7, body: 'Saldo de {saldo}' });
  await admin({ ...reminder, action: 'routine', days: 2, body: 'Teste {chave}' }, 400);
  await admin({ ...rules.find((x) => x.kind === 'checkin'), action: 'routine', enabled: false });
  go(33);
  await run();
  assert.match((await guest()).inbox[0].body, /Saldo de/);
  await admin(
    {
      booking: book,
      action: 'manual',
      cents: 11000,
      fee: 0,
      method: 'BANK',
      date: today,
      reference: 'Extrato-2',
    },
    200,
    'finance',
  );
  await run();
  const m = db.prepare('SELECT * FROM movements WHERE booking=?').get(book);
  await admin({ action: 'refund', id: m.id, cents: m.cents, reason: 'Comprovante 235' }, 200, 'finance');
  go(39);
  await run();
  const kinds = (await guest()).inbox.map((x) => x.kind);
  assert.ok(kinds.includes('refund'));
  assert.ok(!kinds.includes('checkin'));
  assert.equal(kinds.filter((k) => k === 'reminder').length, 1);
});
