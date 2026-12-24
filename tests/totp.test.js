import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeBase32, newTotpSecret, totpAt, verifyTotp } from '../totp.js';
test('RFC 6238 SHA1 vectors', () => {
  const secret = Buffer.from('12345678901234567890');
  for (const [time, expected] of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']]) {
    assert.equal(totpAt(secret, Math.floor(time/30), 8), expected);
  }
});
test('base32 and replay protection', () => {
  assert.equal(encodeBase32(Buffer.from('foobar')), 'MZXW6YTBOI');
  const secret = newTotpSecret();
  assert.equal(secret.length,20);
  const code = totpAt(secret,100);
  assert.equal(verifyTotp(secret,code,3000000),100);
  assert.equal(verifyTotp(secret,code,3000000,100),null);
  assert.equal(verifyTotp(secret,'invalid',3000000),null);
});
