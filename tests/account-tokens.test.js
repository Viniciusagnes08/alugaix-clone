import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrateAccountTokens, issueAccountToken, consumeAccountToken } from '../account-tokens.js';

test('account tokens are hashed, scoped, rotated, expiring and single-use', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES(1)');
    migrateAccountTokens(db);
    migrateAccountTokens(db);
    const first = issueAccountToken(db, 1, 'reset', 1000);
    const second = issueAccountToken(db, 1, 'reset', 1001);
    assert.notEqual(first, second);
    assert.notEqual(db.prepare('SELECT digest FROM account_tokens').get().digest, second);
    assert.equal(consumeAccountToken(db, first, 'reset', 1002), null);
    assert.equal(consumeAccountToken(db, second, 'verify', 1002), null);
    assert.equal(consumeAccountToken(db, second, 'reset', 1002), 1);
    assert.equal(consumeAccountToken(db, second, 'reset', 1002), null);
    const expired = issueAccountToken(db, 1, 'reset', 1000);
    assert.equal(consumeAccountToken(db, expired, 'reset', 1000 + 30 * 60_000), null);
    const verify = issueAccountToken(db, 1, 'verify', 1000);
    assert.equal(consumeAccountToken(db, verify, 'verify', 1000 + 31 * 60_000), 1);
  } finally { db.close(); }
});
