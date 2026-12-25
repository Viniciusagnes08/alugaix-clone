import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { createApi } from '../api.js';
import { totpAt } from '../totp.js';
import { addDays, quote, todayISO } from '../src/rules.js';

const base32 = (text) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of text.replace(/\s/g, '')) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};

async function start(t, env = {}, options = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'vemora-account-'));
  const file = join(folder, 'test.sqlite');
  const store = createApi(file, null, { env, ...options });
  const app = express();
  app.use('/api', store.api);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    server.close();
    await once(server, 'close');
    store.close();
    rmSync(folder, { recursive: true, force: true });
  });
  function client() {
    let cookie = '';
    return async (route, body, status) => {
      const res = await fetch(url + '/api/' + route, {
        headers: { cookie, 'Content-Type': 'application/json', 'X-Nostay': '1' },
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
      });
      const set = res.headers.get('set-cookie');
      if (set?.startsWith('nostay=')) cookie = set.split(';')[0];
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = { text };
      }
      if (status) assert.equal(res.status, status, route + ' ' + (data.error || ''));
      return { ...data, status: res.status, headers: res.headers };
    };
  }
  return { client, file, store, url };
}

test('2FA: cadastro com QR, login em duas etapas, código de recuperação e desativação', async (t) => {
  const key = randomBytes(32).toString('hex');
  const { client } = await start(t, { NOSTAY_MFA_KEY: key });
  const me = client();
  const user = { name: 'Marina', email: 'marina@example.test', password: 'senha-forte-123' };
  await me('register', user, 200);
  assert.equal((await me('account/mfa')).available, true);
  await me('mfa/setup', { password: 'errada-123456' }, 401);
  const setup = await me('mfa/setup', { password: user.password }, 200);
  assert.match(setup.uri, /^otpauth:\/\/totp\//);
  assert.match(setup.qr, /^<svg/);
  const secret = base32(setup.secret);
  const counter = Math.floor(Date.now() / 30000);
  await me('mfa/enable', { code: '000000' }, 400);
  const { codes } = await me('mfa/enable', { code: totpAt(secret, counter) }, 200);
  assert.equal(codes.length, 10);
  assert.equal((await me('account/mfa')).enabled, true);
  await me('logout', {}, 200);

  const step = await me('login', { email: user.email, password: user.password }, 401);
  assert.equal(step.mfaRequired, true);
  await me('login', { ...user, mfaCode: totpAt(secret, counter) }, 401);
  await me('login', { ...user, mfaCode: totpAt(secret, counter + 1) }, 200);
  await me('logout', {}, 200);
  await me('login', { ...user, mfaCode: codes[0] }, 200);
  await me('logout', {}, 200);
  await me('login', { ...user, mfaCode: codes[0] }, 401);
  await me('login', { ...user, mfaCode: codes[1] }, 200);
  assert.equal((await me('account/mfa')).recoveryLeft, 8);
  const renewed = await me('mfa/recovery', { password: user.password, code: codes[2] }, 200);
  assert.equal(renewed.codes.length, 10);
  await me('mfa/disable', { password: user.password, code: renewed.codes[0] }, 200);
  assert.equal((await me('account/mfa')).enabled, false);
});

test('login Google cria a conta, abre sessão e respeita o 2FA sem gastar o desafio', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const clientId = '123-abc.apps.googleusercontent.com';
  const key = randomBytes(32).toString('hex');
  const { file, url } = await start(
    t,
    { NOSTAY_MFA_KEY: key },
    { googleClientId: clientId, googleKeys: createLocalJWKSet({ keys: [jwk] }) },
  );
  const sign = (nonce) =>
    new SignJWT({ email: 'guest@example.test', email_verified: true, nonce, name: 'Guest' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer('https://accounts.google.com')
      .setAudience(clientId)
      .setSubject('google-sub-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
  const headers = { 'Content-Type': 'application/json', 'X-Nostay': '1' };
  async function challenge() {
    const res = await fetch(url + '/api/google');
    const { nonce } = await res.json();
    return { nonce, cookie: res.headers.get('set-cookie').split(';')[0] };
  }
  async function post(c, body) {
    const res = await fetch(url + '/api/google', {
      method: 'POST',
      headers: { ...headers, cookie: c.cookie },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') };
  }
  const first = await challenge();
  const created = await post(first, { credential: await sign(first.nonce) });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  assert.match(created.cookie, /^nostay=/);

  const db = new DatabaseSync(file);
  const { sealSecret } = await import('../mfa-storage.js');
  const secret = randomBytes(20);
  const id = db.prepare("SELECT id FROM users WHERE email='guest@example.test'").get().id;
  db.prepare('INSERT INTO user_mfa(user,secret,enabled,last_counter) VALUES(?,?,1,-1)').run(
    id,
    sealSecret(Buffer.from(key, 'hex'), secret, id),
  );
  db.close();

  const second = await challenge();
  const credential = await sign(second.nonce);
  const step = await post(second, { credential });
  assert.equal(step.status, 401);
  assert.equal(step.data.mfaRequired, true);
  const code = totpAt(secret, Math.floor(Date.now() / 30000));
  const done = await post(second, { credential, mfaCode: code });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const replay = await post(second, { credential, mfaCode: code });
  assert.equal(replay.status, 401);
});

test('limites de reserva e prazo para pagar', async (t) => {
  const { client, file, store } = await start(t, {
    NOSTAY_MAX_NIGHTS: '20',
    NOSTAY_MAX_OPEN_BOOKINGS: '2',
    NOSTAY_HOLD_HOURS: '24',
  });
  const guest = client();
  await guest('register', { name: 'Hóspede', email: 'h@example.test', password: 'senha-forte-123' }, 200);
  const state = await guest('state');
  assert.deepEqual(state.rules, { maxNights: 20, maxOpen: 2, verify: false, mfa: false, withdrawal: 7 });
  const stay = state.list.find((s) => s.id === 1);
  const book = (offset, nights, status) => {
    const start = addDays(todayISO(), offset),
      end = addDays(start, nights);
    return guest('bookings', { stayId: 1, start, end, guests: 1, total: quote(stay, start, end).total, terms: state.terms }, status);
  };
  await book(100, 21, 400);
  const first = await book(100, 5, 201);
  await book(120, 5, 201);
  const blocked = await book(140, 5, 429);
  assert.match(blocked.error, /aguardando pagamento/);

  const db = new DatabaseSync(file);
  db.prepare('UPDATE bookings SET created=? WHERE id=?').run(Date.now() - 25 * 3600000, first.id);
  db.close();
  await store.run();
  const after = await guest('state');
  assert.equal(after.mine.find((r) => r.id === first.id).cancelled, 1);
  await book(140, 5, 201);
});

test('contato público chega ao painel e conta pode exportar e excluir os dados', async (t) => {
  const { client, file } = await start(t);
  const anon = client();
  await anon('contact', { name: 'Ana', email: 'ana@example.test', topic: 'reserva', body: 'curta', consent: true }, 400);
  await anon(
    'contact',
    { name: 'Ana', email: 'ana@example.test', topic: 'reserva', body: 'Preciso alterar a data da minha reserva.', consent: false },
    400,
  );
  await anon(
    'contact',
    { name: 'Ana', email: 'ana@example.test', topic: 'reserva', body: 'Preciso alterar a data da minha reserva.', consent: true },
    201,
  );
  const admin = client();
  await admin('register', { name: 'Equipe', email: 'equipe@example.test', password: 'senha-forte-123' }, 200);
  const db = new DatabaseSync(file);
  db.prepare("UPDATE users SET admin=1,master=1 WHERE email='equipe@example.test'").run();
  const panel = await admin('admin', undefined, 200);
  assert.equal(panel.contacts.length, 1);
  assert.equal(panel.contacts[0].topicLabel, 'Ajuda com uma reserva');
  await admin('admin/contact', { id: panel.contacts[0].id, handled: true }, 200);
  assert.equal((await admin('admin')).contacts[0].handled, 1);

  const me = client();
  const user = { name: 'Paulo', email: 'paulo@example.test', password: 'senha-forte-123' };
  await me('register', user, 200);
  await me('account/profile', { name: 'Paulo Souza', phone: '+55 45 99999-0000' }, 200);
  const exported = await me('account/export', undefined, 200);
  assert.equal(exported.headers.get('content-disposition'), 'attachment; filename="nostay-meus-dados.json"');
  assert.equal(exported.profile.name, 'Paulo Souza');
  await me('account/delete', { password: user.password, confirm: 'apagar' }, 400);
  await me('account/delete', { password: 'senha-errada-1', confirm: 'EXCLUIR' }, 401);
  await me('account/delete', { password: user.password, confirm: 'EXCLUIR' }, 200);
  await me('state').then((s) => assert.equal(s.user, null));
  await me('login', user, 401);
  const row = db.prepare("SELECT name,email,disabled FROM users WHERE email LIKE 'excluida-%'").get();
  assert.equal(row.name, 'Conta excluída');
  assert.equal(row.disabled, 1);
  db.close();
});
