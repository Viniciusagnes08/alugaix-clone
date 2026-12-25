import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createApi } from '../api.js';
import { crc16 } from '../pix.js';
import { payoutKey, sealSecret } from '../mfa-storage.js';
import { newTotpSecret, totpAt } from '../totp.js';
import { amountToCents, dateToISO, matchStatement, readStatement } from '../src/statement.js';
import { addDays, todayISO } from '../src/rules.js';

const today = todayISO();
const hour = 3600000;
const pixKey = '7f3a1c52-1111-4222-8333-abcdef123456';
const e2e = (n) => 'E' + '12345678' + '202612241530' + String(n).padStart(11, 'A');

async function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'nostay-own-')),
    file = join(folder, 'test.sqlite');
  const store = createApi(file, null, { env: { NOSTAY_MFA_KEY: 'ab'.repeat(32) } }),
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
  // 1 master and owner of listing 2; 2 guest; 3 host; 4 second administrator, also a guest and host.
  const [admin, guest, host, helper] = [1, 2, 3, 4].map((id) => {
    const token = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
    db.prepare("INSERT INTO users(id,email,name,salt,hash,admin,master,grants) VALUES(?,?,?,'test',randomblob(64),?,?,?)").run(
      id, id + '@example.test', ['', 'Vera Master', 'Bruno Melo', 'Ana Lima', 'Caio Ajuda'][id], +(id === 1 || id === 4), +(id === 1), '["financeiro"]',
    );
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 600000);
    return async (body, expected = 200, route = 'finance') => {
      const r = await fetch(base + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Nostay': '1', cookie: 'nostay=' + token },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json();
      assert.equal(r.status, expected, JSON.stringify(data));
      return data;
    };
  });
  db.prepare("UPDATE listings SET owner=CASE id WHEN 1 THEN 3 WHEN 2 THEN 1 ELSE 4 END,data=json_set(data,'$.demo',json('false')) WHERE id<4").run();
  const book = (stay, user, start = 0, total = 400, created = Date.now()) => {
    const id = randomUUID();
    db.prepare('INSERT INTO bookings(id,stayId,user,start,end,guests,total,created) VALUES(?,?,?,?,?,1,?,?)').run(
      id, stay, user, addDays(today, start), addDays(today, start + 2), total, created,
    );
    return id;
  };
  const account = async (id) => (await admin(null, 200, 'finance?admin=1')).accounts.find((a) => a.id === id);
  const activate = () => admin({ action: 'configurePix', pixKey, name: 'Vemora Host', city: 'Toledo', checked: true });
  const charge = (booking, cents, method = 'PIX') => ({ action: 'charge', booking, method, part: 'total', cents });
  return { admin, guest, host, helper, db, store, book, account, activate, charge };
}

test('Pix próprio: extrato confirma, concilia uma vez só e protege a própria reserva', async (t) => {
  const { admin, guest, helper, book, account, activate, charge, db } = await setup(t);
  const first = book(1, 2);
  await guest(charge(first, 40000), 409);
  await guest({ action: 'configurePix', pixKey, name: 'Golpe', city: 'Toledo', checked: true }, 403);
  await helper({ action: 'configurePix', pixKey, name: 'Golpe', city: 'Toledo', checked: true }, 403);
  await activate();
  assert.deepEqual((await guest()).ways, ['PIX']);
  assert.equal((await guest()).receiver, undefined);
  await guest(charge(first, 40000));
  const m = (await account(first)).moves[0];
  const code = await guest({ action: 'pix', id: m.id });
  assert.ok(code.payload.includes(pixKey) && code.payload.includes('5406400.00') && code.payload.includes(code.txid));
  assert.equal(code.payload.slice(-4), crc16(code.payload.slice(0, -4)));
  // Swapping the key while someone may be paying is refused; saving the same data is not.
  await admin({ action: 'configurePix', pixKey: 'outra@example.org', name: 'Vemora Host', city: 'Toledo', checked: true }, 409);
  await activate();

  const line = { type: 'charge', id: m.id, ref: 'banco 1', date: today, cents: 40000 };
  await guest({ action: 'statement', lines: [line] }, 403);
  assert.equal((await admin({ action: 'statement', lines: [{ ...line, cents: 39999 }] })).failed.length, 1);
  assert.equal((await admin({ action: 'statement', lines: [line] })).done, 1);
  const paid = await account(first);
  assert.equal(paid.received, 40000);
  assert.equal(paid.moves[0].bankRef, 'banco 1');
  assert.equal((await admin({ action: 'statement', lines: [line] })).failed.length, 1);

  // The same credit cannot pay two bookings.
  const second = book(2, 2, 5);
  await guest(charge(second, 40000));
  const n = (await account(second)).moves[0];
  assert.match((await admin({ action: 'statement', lines: [{ ...line, id: n.id }] })).failed[0].error, /já foi usado/);
  // The master owns listing 2 and also the receiving account, so may confirm it.
  await admin({ action: 'confirmPix', id: n.id, checked: true, cents: 40000, fee: 0, date: today, reference: e2e(2) });
  assert.equal((await account(second)).status, 'Pago');

  // Nobody confirms their own trip, and another administrator does not confirm their own listing.
  const own = book(1, 1, 9), theirs = book(3, 2, 5);
  await admin(charge(own, 40000));
  await guest(charge(theirs, 40000));
  const mine = (await account(own)).moves[0], rival = (await account(theirs)).moves[0];
  await admin({ action: 'confirmPix', id: mine.id, checked: true, cents: 40000, fee: 0, date: today, reference: e2e(3) }, 403);
  await helper({ action: 'confirmPix', id: rival.id, checked: true, cents: 40000, fee: 0, date: today, reference: e2e(4) }, 403);
  assert.equal(db.prepare("SELECT count(*) n FROM payment_notices WHERE status='paid'").get().n, 2);
});

test('com 2FA ligado, trocar a conta que recebe pede o código de novo', async (t) => {
  const { admin, db } = await setup(t);
  const secret = newTotpSecret();
  db.prepare('INSERT INTO user_mfa(user,secret,enabled) VALUES(1,?,1)').run(sealSecret(Buffer.from('ab'.repeat(32), 'hex'), secret, 1));
  const body = { action: 'configurePix', pixKey, name: 'Vemora Host', city: 'Toledo', checked: true };
  assert.equal((await admin(body, 401)).mfaRequired, true);
  await admin({ ...body, mfaCode: '000000' }, 401);
  assert.equal((await admin(null, 200, 'finance?admin=1')).receiver, null);
  await admin({ ...body, mfaCode: totpAt(secret, Math.floor(Date.now() / 30000)) });
  assert.equal((await admin(null, 200, 'finance?admin=1')).receiver.pixKey, pixKey);
});

test('viajante troca a forma de pagamento, informa o código e a transferência aceita o valor recebido', async (t) => {
  const { admin, guest, host, book, account, activate, charge } = await setup(t);
  const id = book(1, 2);
  await activate();
  await guest(charge(id, 40000, 'BANK'), 409);
  const wire = { action: 'configureWire', holder: 'Vemora Host Ltda', bank: 'Banco Exemplo', swift: 'exexbrsp', account: 'BR15 0000 0000 0000 1093 2840 814 P2', country: 'Brasil', note: '', checked: true };
  await admin({ ...wire, swift: 'curto' }, 409);
  await admin(wire);
  await guest(charge(id, 40000));
  const first = (await account(id)).moves[0];
  await host({ action: 'void', id: first.id }, 404);
  await guest({ action: 'void', id: first.id });
  assert.equal((await guest(null, 200, 'payment-notices')).items.length, 0);
  await guest(charge(id, 40000, 'BANK'));
  const m = (await account(id)).moves[0];
  const info = await guest({ action: 'pix', id: m.id });
  assert.equal(info.wire.swift, 'EXEXBRSP');
  assert.equal(info.txid.length, 12);
  await guest({ action: 'reportPix', id: m.id, proof: ' swift 991 ' });
  await guest({ action: 'void', id: m.id }, 409);
  assert.equal((await account(id)).moves[0].pix.proof, 'SWIFT 991');
  await admin({ action: 'confirmPix', id: m.id, checked: true, cents: 38750, fee: 0, date: today, reference: 'Ordem 991' });
  const row = await account(id);
  assert.equal(row.received, 38750);
  assert.equal(row.due, 1250);
  assert.equal(row.status, 'Parcial');
});

test('repasse mostra o Pix do anfitrião e o extrato registra a saída', async (t) => {
  const { admin, guest, host, db, book, account, activate, charge } = await setup(t);
  const id = book(1, 2);
  await activate();
  await guest(charge(id, 40000));
  await admin({ action: 'statement', lines: [{ type: 'charge', id: (await account(id)).moves[0].id, ref: 'banco 7', date: today, cents: 40000 }] });
  await admin({ action: 'payoutQr', booking: id }, 409);
  db.prepare('UPDATE bookings SET departure=? WHERE id=?').run(new Date().toISOString(), id);
  await host({ action: 'destination', type: 'CPF', key: '123' }, 409);
  await host({ action: 'destination', type: 'EMAIL', key: 'ana@example.org' });
  const saved = db.prepare('SELECT encrypted FROM payout_profiles').get().encrypted;
  assert.ok(!Buffer.from(saved, 'base64').toString('latin1').includes('ana@'));
  await admin({ action: 'payoutQr', booking: id }, 409);
  const wait = (await admin(null, 200, 'finance?admin=1')).payouts.destinations[0];
  assert.equal(wait.key, 'ana@example.org');
  await admin({ action: 'verifyDestination', version: wait.version, approve: true, checked: true });
  const row = await account(id);
  const code = await admin({ action: 'payoutQr', booking: id });
  assert.equal(code.cents, row.share);
  assert.ok(code.payload.includes('ana@example.org') && code.payload.includes('ANA LIMA'));
  assert.equal(code.payload.slice(-4), crc16(code.payload.slice(0, -4)));
  await guest({ action: 'payoutQr', booking: id }, 403);
  const out = { type: 'payout', id, owner: 3, ref: 'saida 1', date: today, cents: -row.share };
  assert.equal((await admin({ action: 'statement', lines: [{ ...out, cents: -1 }] })).failed.length, 1);
  assert.equal((await admin({ action: 'statement', lines: [out] })).done, 1);
  assert.equal((await account(id)).paidOut, row.share);
  assert.equal((await admin({ action: 'statement', lines: [{ ...out, ref: 'saida 2' }] })).failed.length, 1);
  assert.notDeepEqual(payoutKey({ NOSTAY_MFA_KEY: 'ab'.repeat(32) }), Buffer.from('ab'.repeat(32), 'hex'));
});

test('prazo libera só reservas novas e sem pagamento informado', async (t) => {
  const { admin, guest, db, store, book, activate, charge, account } = await setup(t);
  const old = book(1, 2, 0, 400, Date.now() - 90 * hour);
  await activate();
  await admin({ action: 'configureHold', hold: 24 });
  await store.run();
  const cancelled = (id) => db.prepare('SELECT cancelled FROM bookings WHERE id=?').get(id).cancelled;
  assert.equal(cancelled(old), 0);
  db.prepare('UPDATE pay_settings SET since=?').run(Date.now() - 80 * hour);
  const [idle, open, told, fresh] = [3, 6, 9, 12].map((d) => book(1, 2, d, 400, Date.now() - (d === 12 ? 1 : 30) * hour));
  assert.ok((await account(fresh)).deadline > Date.now());
  for (const id of [open, told]) await guest(charge(id, 40000));
  await guest({ action: 'reportPix', id: (await account(told)).moves[0].id });
  await store.run();
  // The code opened a moment ago still has time to be paid.
  assert.deepEqual([idle, open, told, fresh].map(cancelled), [1, 0, 0, 0]);
  db.prepare("UPDATE movements SET created=? WHERE booking=?").run(new Date(Date.now() - 2 * hour).toISOString(), open);
  await store.run();
  assert.deepEqual([open, told].map(cancelled), [1, 0]);
  const row = await account(open);
  assert.equal(row.moves[0].state, 'void');
  assert.equal(row.status, 'Cancelada');
  assert.equal((await account(told)).deadline, null);
});

test('leitura de OFX e CSV de bancos diferentes', () => {
  assert.deepEqual(['1.234,56', '-1,234.56', 'R$ 90', '90,5', '(12,00)', '10,00 D', '1.200', 'x'].map(amountToCents), [123456, -123456, 9000, 9050, -1200, -1000, 120000, NaN]);
  assert.deepEqual(['24/12/2026', '20261224120000[-3:BRT]', '2026-12-24', '24/12/26', '31/02/2026'].map(dateToISO), ['2026-12-24', '2026-12-24', '2026-12-24', '2026-12-24', '']);
  const day = today.replaceAll('-', '');
  const ofx = `OFXHEADER:100\n<OFX><BANKTRANLIST>\n<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>${day}100000[-3:BRT]<TRNAMT>400.00<FITID>A1<MEMO>PIX RECEBIDO BRUNO MELO &amp; CIA</STMTTRN>\n<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>${day}\n<TRNAMT>-35,90\n<FITID>A2\n<MEMO>TARIFA\n</STMTTRN></BANKTRANLIST></OFX>`;
  const lines = readStatement(ofx);
  assert.deepEqual(lines.map((l) => [l.date, l.cents, l.memo]), [[today, 40000, 'PIX RECEBIDO BRUNO MELO & CIA'], [today, -3590, 'TARIFA']]);
  assert.deepEqual(readStatement(ofx).map((l) => l.ref), lines.map((l) => l.ref));
  const [y, m, d] = today.split('-');
  const csv = `Conta;123\nPeriodo;dezembro\nData;Histórico;Documento;Valor (R$);Saldo (R$)\n${d}/${m}/${y};"Pix recebido; ${e2e(9)}";77;1.250,00;9.000,00\n${d}/${m}/${y};Pix;;1.250,00;1\n${d}/${m}/${y};Pix;;1.250,00;1`;
  const rows = readStatement(csv);
  assert.equal(rows[0].ref, e2e(9));
  assert.equal(rows[0].cents, 125000);
  assert.ok(!rows[0].memo.includes('9.000'));
  assert.equal(new Set(rows.map((r) => r.ref)).size, 3);
  assert.throws(() => readStatement('nome;cidade\na;b'), /colunas/);
});

test('correspondência: código é certeza, nome e valor pedem conferência', () => {
  const line = (cents, text, ref = text) => ({ date: today, cents, memo: text, ref, text: text.toLowerCase().replace(/[^a-z0-9]/g, '') });
  const charge = (id, cents, txid, who, type = 'charge') => ({ type, id, cents, keys: [txid], from: today, who });
  const targets = [
    charge('a', 100, 'VHAAAAAA1', 'Bruno Melo'),
    charge('b', 100, 'VHBBBBBB2', 'Carla Dias'),
    charge('c', 100, 'VHCCCCCC3', 'Davi Reis'),
    charge('d', 700, 'VHDDDDDD4', 'Eva Lins'),
    charge('e', 900, 'VHEEEEEE5', 'Fabio Sá'),
    charge('z', 100, 'VHZZZZZZ9', 'Zeca Paz', 'closed'),
  ];
  const got = matchStatement(
    [line(100, 'pix VHBBBBBB2'), line(100, 'pix de Bruno Alves Melo'), line(100, 'pix sem nome'), line(700, 'ted'), line(900, 'x1'), line(900, 'x2'), line(100, 'VHZZZZZZ9'), line(100, 'usada')],
    targets,
    new Set(['usada']),
  );
  assert.deepEqual(got.map((r) => [r.level, r.target?.id]), [
    ['certa', 'b'], ['nome', 'a'], ['valor', 'c'], ['valor', 'd'], ['', undefined], ['', undefined], ['encerrada', 'z'], ['usada', undefined],
  ]);
});
