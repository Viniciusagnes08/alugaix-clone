import { randomBytes } from 'node:crypto';
import { digest } from './security.js';

const lifetimes = { reset: 30 * 60_000, verify: 24 * 60 * 60_000 };
export function migrateAccountTokens(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS account_tokens (
    digest TEXT PRIMARY KEY,
    user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK(purpose IN ('reset','verify')),
    expires INTEGER NOT NULL,
    UNIQUE(user,purpose)
  );
  CREATE INDEX IF NOT EXISTS account_tokens_expiry ON account_tokens(expires);
  CREATE TABLE IF NOT EXISTS verified_emails (
    user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    verified_at INTEGER NOT NULL
  );`);
}
export function issueAccountToken(db, user, purpose, now = Date.now()) {
  if (!Object.hasOwn(lifetimes, purpose)) throw new Error('Invalid token purpose');
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM account_tokens WHERE expires<=?').run(now);
  db.prepare(`INSERT INTO account_tokens(digest,user,purpose,expires) VALUES(?,?,?,?)
    ON CONFLICT(user,purpose) DO UPDATE SET digest=excluded.digest,expires=excluded.expires`)
    .run(digest(token), user, purpose, now + lifetimes[purpose]);
  return token;
}
// Call within the same transaction as the password or email update.
export function consumeAccountToken(db, token, purpose, now = Date.now()) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
      !Object.hasOwn(lifetimes, purpose)) return null;
  return db.prepare('DELETE FROM account_tokens WHERE digest=? AND purpose=? AND expires>? RETURNING user')
    .get(digest(token), purpose, now)?.user ?? null;
}
