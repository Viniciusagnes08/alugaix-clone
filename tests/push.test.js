import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { encrypt } from '../push.js';
import { world } from './world.js';

const b64 = (x) => Buffer.from(x, 'base64url');
// What the browser does with the message it receives.
function read(body, device) {
  const salt = body.subarray(0, 16),
    size = body[20],
    sender = body.subarray(21, 21 + size);
  const secret = device.ecdh.computeSecret(sender);
  const ikm = Buffer.from(hkdfSync('sha256', secret, device.auth, Buffer.concat([Buffer.from('WebPush: info\0'), device.ecdh.getPublicKey(), sender]), 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16)),
    nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12)),
    data = body.subarray(21 + size);
  const open = createDecipheriv('aes-128-gcm', key, nonce);
  open.setAuthTag(data.subarray(-16));
  const text = Buffer.concat([open.update(data.subarray(0, -16)), open.final()]);
  assert.equal(text.at(-1), 2);
  return JSON.parse(text.subarray(0, -1));
}
function browser(name = 'a') {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + name.repeat(20), keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } } };
}
async function setup(t, answer = () => 201) {
  const sent = [];
  const push = async (url, init) => {
    sent.push({ url, headers: init.headers, body: Buffer.from(init.body) });
    return { status: answer(url, sent.length), headers: new Headers() };
  };
  return { ...(await world(t, { push })), sent };
}

test('a cifra segue o exemplo oficial da RFC 8291', () => {
  const out = encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { salt: b64('DGv6ra1nlYgDCS1FRnbzlw'), secret: b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('aparelho autorizado recebe o aviso cifrado, mesmo com e-mail e WhatsApp em simulação', async (t) => {
  const w = await setup(t);
  const phone = browser();
  const { key, on } = await w.host('push');
  assert.equal(on, true);
  assert.equal((await w.host('push', { action: 'add', subscription: phone.subscription })).devices, 1);
  const { terms } = await w.guest('state');
  const { addDays } = await import('../src/rules.js'), { today } = await import('./world.js');
  await w.guest('bookings', { stayId: 1, start: addDays(today, 40), end: addDays(today, 42), guests: 2, total: 480, terms }, 201);
  await w.store.run();
  assert.equal(w.sent.length, 1);
  const [{ url, headers, body }] = w.sent;
  assert.equal(url, phone.subscription.endpoint);
  assert.equal(headers['Content-Encoding'], 'aes128gcm');
  const message = read(body, phone);
  assert.match(message.title + message.body, /reserva/i);
  assert.match(message.url, /^\/anfitriao/);
  // The signature proves to the push service that the message is from this site.
  const [, token, mark] = headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  assert.equal(mark, key);
  const [head, claims, signature] = token.split('.');
  const point = b64(key);
  const publicKey = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(head + '.' + claims), { key: publicKey, dsaEncoding: 'ieee-p1363' }, b64(signature)));
  assert.equal(JSON.parse(b64(claims)).aud, 'https://fcm.googleapis.com');
  // The same event does not repeat.
  await w.store.run();
  assert.equal(w.sent.length, 1);
  const row = w.db.prepare("SELECT state FROM outbox WHERE channel='push' AND recipient=3").get();
  assert.equal(row.state, 'accepted');
});

test('endereço fora dos serviços dos navegadores é recusado', async (t) => {
  const w = await setup(t);
  const { subscription } = browser();
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://fcm.googleapis.com.evil.com/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x'])
    await w.guest('push', { action: 'add', subscription: { ...subscription, endpoint } }, 400);
  await w.guest('push', { action: 'add', subscription: { ...subscription, keys: { p256dh: 'abc', auth: 'abc' } } }, 400);
  await w.anon('push', undefined, 401);
  for (const good of ['https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://web.push.apple.com/abc', 'https://db5p.notify.windows.com/w/?token=abc'])
    await w.guest('push', { action: 'add', subscription: { ...subscription, endpoint: good } });
});

test('aparelho que saiu é esquecido, e o mesmo navegador fica só com a última conta', async (t) => {
  const w = await setup(t, () => 410);
  const { subscription } = browser();
  await w.guest('push', { action: 'add', subscription });
  await w.guest('push', { action: 'test' }, 409);
  assert.equal((await w.guest('push')).devices, 0);
  await w.guest('push', { action: 'add', subscription });
  await w.host('push', { action: 'add', subscription });
  assert.deepEqual([(await w.guest('push')).devices, (await w.host('push')).devices], [0, 1]);
  await w.guest('push', { action: 'remove', endpoint: subscription.endpoint });
  assert.equal((await w.host('push')).devices, 1);
  await w.host('sessions/revoke-others', {});
  assert.equal((await w.host('push')).devices, 0);
});

test('o master desliga as notificações, e a chave privada fica cifrada', async (t) => {
  const w = await setup(t);
  await w.guest('push', { action: 'add', subscription: browser().subscription });
  await w.guest('push', { action: 'test' });
  assert.equal(w.sent.length, 1);
  await w.helper('admin/automation', { action: 'pushSwitch', on: false }, 403);
  await w.master('admin/automation', { action: 'pushSwitch', on: false });
  assert.equal((await w.guest('push')).on, false);
  await w.guest('push', { action: 'test' }, 409);
  assert.equal(w.sent.length, 1);
  const row = w.db.prepare('SELECT * FROM push_keys').get();
  assert.ok(!/^[\w-]{43}$/.test(row.private), 'chave em texto aberto');
  assert.equal((await w.master('admin/automation')).channels.push.devices, 1);
});
