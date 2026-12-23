import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tokenHash } from './admin.js';
import { createApi } from './api.js';
const folder = resolve(
  process.env.NOSTAY_DATA ||
    resolve(process.env.LOCALAPPDATA || resolve(homedir(), '.local/share'), 'NoStay'),
);
mkdirSync(folder, { recursive: true, mode: 0o700 });
const filename = resolve(folder, 'stay.sqlite');
createApi(filename).close();
const db = new DatabaseSync(filename);
try {
  db.exec('BEGIN IMMEDIATE');
  if (db.prepare('SELECT 1 FROM users WHERE admin=1').get())
    throw new Error('A administração já está configurada.');
  const code = randomBytes(20).toString('hex');
  const output = resolve(folder, 'ativar-admin.txt');
  db.prepare('INSERT OR REPLACE INTO activation(id,digest,expires) VALUES(1,?,?)').run(
    tokenHash(code),
    Date.now() + 7 * 86400000,
  );
  writeFileSync(output, code + '\n', { mode: 0o600 });
  db.exec('COMMIT');
  console.log('Código local de uso único válido por 7 dias em', output);
} finally {
  db.close();
}
