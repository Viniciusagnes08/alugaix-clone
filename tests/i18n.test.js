import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { transform, translates } from '../i18n-plugin.js';

const src = new URL('../src/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL('locales/' + name + '.json', src), 'utf8'));
const slots = (text) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();

for (const code of ['en', 'es'])
  test('todo texto público tem tradução: ' + code, () => {
    const dictionary = read(code);
    const missing = [];
    for (const file of readdirSync(src).filter((f) => translates('/src/' + f)))
      for (const { key, line } of transform(readFileSync(new URL(file, src), 'utf8'), file).found)
        if (!dictionary[key.trim()]) missing.push(`${file}:${line} ${key}`);
    assert.deepEqual(missing, []);
    for (const [key, text] of Object.entries(dictionary)) assert.equal(slots(text), slots(key), key);
  });

test('dados e comparações não são traduzidos', () => {
  const { code } = transform(
    "const a = s === 'Revisar'; const b = { features: ['Aceita pets'] }; const c = <p className=\"Nome\">Olá, {n}!</p>;",
    'x.jsx',
  );
  assert.match(code, /s === 'Revisar'/);
  assert.match(code, /features: \['Aceita pets'\]/);
  assert.match(code, /__x\("Olá, \{0\}!", \(n\)\)/);
});
