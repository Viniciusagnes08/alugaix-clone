import { scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const hashPassword = (password, salt) =>
  derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 });

export function matchesPassword(hash, stored) {
  return stored instanceof Uint8Array && hash.length === stored.length &&
    timingSafeEqual(hash, stored);
}

export function validOrigin(origin, host) {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) &&
      url.origin === origin && url.host === host;
  } catch {
    return false;
  }
}
