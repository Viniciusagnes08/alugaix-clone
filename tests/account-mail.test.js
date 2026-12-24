import test from 'node:test';
import assert from 'node:assert/strict';
import { accountMailConfig, sendAccountMail } from '../account-mail.js';

const env = { NOSTAY_SEND: 'live', RESEND_API_KEY: 'test-only', NOSTAY_FROM: 'test@example.com', NOSTAY_PUBLIC_URL: 'https://example.com' };
test('account mail requires explicit live mode and HTTPS origin', () => {
  assert.equal(accountMailConfig({...env,NOSTAY_SEND:'offline'}), null);
  for (const url of ['http://example.com','https://example.com/path','https://user@example.com','https://example.com/?x=1']) {
    assert.equal(accountMailConfig({...env,NOSTAY_PUBLIC_URL:url}), null);
  }
  assert.equal(accountMailConfig(env).origin, 'https://example.com');
});
test('recovery mail uses configured origin and fragment, without real delivery', async () => {
  let payload;
  await sendAccountMail(accountMailConfig(env), 'guest@example.com', 'reset', 'a'.repeat(64), async (url, options) => {
    assert.equal(url,'https://api.resend.com/emails');
    payload = JSON.parse(options.body);
    return {ok:true};
  });
  assert.deepEqual(payload.to,['guest@example.com']);
  assert.ok(payload.text.includes('https://example.com/entrar#redefinir=' + 'a'.repeat(64)));
  await assert.rejects(sendAccountMail(accountMailConfig(env),'guest@example.com','verify','b'.repeat(64),async()=>({ok:false})));
});
