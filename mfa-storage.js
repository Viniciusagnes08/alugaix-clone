import { verifyTotp } from './totp.js';
import { randomBytes, createCipheriv, createDecipheriv, hkdfSync } from 'node:crypto';
import { digest } from './security.js';
export function mfaKey(env = process.env) {
  const key = env.NOSTAY_MFA_KEY;
  return typeof key === 'string' && /^[a-fA-F0-9]{64}$/.test(key) ? Buffer.from(key,'hex') : null;
}
// Hosts' Pix keys are stored encrypted with a key of their own, derived from the server secret.
const derive = (env, use) => {
  const key = mfaKey(env);
  return key && Buffer.from(hkdfSync('sha256', key, '', use, 32));
};
export const payoutKey = (env = process.env) => derive(env, 'vemora host payout keys');
export const bankKey = (env = process.env) => derive(env, 'vemora host bank link');
export const cardKey = (env = process.env) => derive(env, 'vemora host card link');
export const channelKey = (env = process.env) => derive(env, 'vemora host message channels');
export const identityKey = (env = process.env) => derive(env, 'vemora host identity documents');
export const pushKey = (env = process.env) => derive(env, 'vemora host push');
export const contactLinkKey = (env = process.env) => derive(env, 'vemora host contact links');
// Credentials typed in the panel: base64 of iv, data and tag.
export function sealText(key, text) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
export function openText(key, sealed) {
  const bytes = Buffer.from(sealed, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8');
}
export function sealSecret(key, secret, user) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(String(user)));
  const data = Buffer.concat([cipher.update(secret),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]);
}
export function openSecret(key, sealed, user) {
  const bytes = Buffer.from(sealed);
  const cipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  cipher.setAAD(Buffer.from(String(user)));
  cipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]);
}
export function migrateMfa(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS user_mfa (
    user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    secret BLOB NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
    last_counter INTEGER NOT NULL DEFAULT -1
  );
  CREATE TABLE IF NOT EXISTS mfa_recovery (
    user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    digest TEXT NOT NULL, PRIMARY KEY(user,digest)
  );`);
}
export function replaceRecoveryCodes(db,user) {
  db.prepare('DELETE FROM mfa_recovery WHERE user=?').run(user);
  const insert = db.prepare('INSERT INTO mfa_recovery(user,digest) VALUES(?,?)');
  return Array.from({length:10},()=>{
    const code = randomBytes(16).toString('hex');
    insert.run(user,digest(code));
    return code;
  });
}
export function consumeRecoveryCode(db,user,code) {
  if(typeof code !== 'string' || !/^[a-f0-9]{32}$/.test(code)) return false;
  return db.prepare('DELETE FROM mfa_recovery WHERE user=? AND digest=?').run(user,digest(code)).changes === 1;
}

// Caller must hold the same transaction as session issuance.
export function consumeMfaFactor(db, key, user, code, now = Date.now()) {
  const row = db.prepare('SELECT secret,last_counter FROM user_mfa WHERE user=? AND enabled=1').get(user);
  if (!row || !key) return false;
  if (typeof code === 'string' && /^[a-f0-9]{32}$/.test(code)) return consumeRecoveryCode(db,user,code);
  const counter = verifyTotp(openSecret(key,row.secret,user),code,now,row.last_counter);
  if (counter === null) return false;
  return db.prepare('UPDATE user_mfa SET last_counter=? WHERE user=? AND enabled=1 AND last_counter<?').run(counter,user,counter).changes === 1;
}
