import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceOf } from '../src/visits.js';

const from = (x) => sourceOf({ search: '', referrer: '', agent: '', host: 'vemora.test', ...x });
test('a origem da visita vem do link, do aplicativo ou do site anterior', () => {
  assert.equal(from({}), 'direto');
  assert.equal(from({ search: '?utm_source=Instagram' }), 'instagram');
  assert.equal(from({ search: '?utm_source=ig' }), 'instagram');
  assert.equal(from({ agent: 'Mozilla/5.0 (iPhone) Instagram 300.0' }), 'instagram');
  assert.equal(from({ referrer: 'https://l.instagram.com/?u=x' }), 'instagram');
  assert.equal(from({ referrer: 'https://www.google.com.br/' }), 'google');
  assert.equal(from({ referrer: 'https://l.facebook.com/' }), 'facebook');
  assert.equal(from({ referrer: 'https://wa.me/' }), 'whatsapp');
  assert.equal(from({ referrer: 'https://vemora.test/buscar' }), 'direto');
  assert.equal(from({ referrer: 'https://blog.exemplo.com/' }), 'outro');
  assert.equal(from({ referrer: 'https://google.com.exemplo.net/' }), 'outro');
  assert.equal(from({ referrer: 'quebrado' }), 'direto');
});
