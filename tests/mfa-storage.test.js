import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mfaKey, sealSecret, openSecret, migrateMfa, replaceRecoveryCodes, consumeRecoveryCode } from '../mfa-storage.js';

test('MFA encryption binds secrets to accounts and rejects tampering', () => {
  const key = randomBytes(32), secret = randomBytes(20);
  assert.equal(mfaKey({}), null);
  assert.equal(mfaKey({NOSTAY_MFA_KEY:'invalid'}), null);
  assert.deepEqual(mfaKey({NOSTAY_MFA_KEY:key.toString('hex')}), key);
  const sealed = sealSecret(key, secret, 1);
  assert.deepEqual(openSecret(key, sealed, 1), secret);
  assert.throws(() => openSecret(key, sealed, 2));
  assert.throws(() => openSecret(randomBytes(32), sealed, 1));
  sealed[sealed.length-1] ^= 1;
  assert.throws(() => openSecret(key, sealed, 1));
});
test('recovery codes are hashed, account scoped, rotated and single use', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES(1),(2)');
    migrateMfa(db); migrateMfa(db);
    const codes = replaceRecoveryCodes(db,1);
    assert.equal(new Set(codes).size,10);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mfa_recovery WHERE user=1').get().n,10);
    assert.equal(db.prepare('SELECT digest FROM mfa_recovery WHERE digest=?').get(codes[0]),undefined);
    assert.equal(consumeRecoveryCode(db,2,codes[0]),false);
    assert.equal(consumeRecoveryCode(db,1,codes[0]),true);
    assert.equal(consumeRecoveryCode(db,1,codes[0]),false);
    replaceRecoveryCodes(db,1);
    assert.equal(consumeRecoveryCode(db,1,codes[1]),false);
  } finally { db.close(); }
});
