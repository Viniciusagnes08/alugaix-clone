import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, hashPassword, matchesPassword, validOrigin } from '../security.js';

test('origin validation rejects malformed and foreign origins', () => {
  assert.equal(validOrigin(undefined, 'localhost:4173'), true);
  assert.equal(validOrigin('http://localhost:4173', 'localhost:4173'), true);
  for (const origin of ['null', 'invalid', 'https://evil.example', 'ftp://localhost:4173', 'http://localhost:4173/path']) {
    assert.equal(validOrigin(origin, 'localhost:4173'), false);
  }
});

test('password hashes remain compatible and malformed stored hashes are rejected', async () => {
  const salt = 'test-salt';
  const hash = await hashPassword('example-password', salt);
  assert.equal(hash.length, 64);
  assert.equal(matchesPassword(hash, new Uint8Array(hash)), true);
  assert.equal(matchesPassword(hash, Buffer.alloc(64)), false);
  assert.equal(matchesPassword(hash, Buffer.alloc(1)), false);
  assert.equal(matchesPassword(hash, null), false);
  assert.equal(digest('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
