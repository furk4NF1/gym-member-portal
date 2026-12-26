import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const PASSWORD_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const SESSION_AGE = 12 * 60 * 60 * 1000;
export const COOKIE_NAME = 'gym_session';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function text(value, label, { min = 0, max = 200, optional = false } = {}) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string') throw new HttpError(400, `${label} geçerli bir metin olmalı.`);
  const result = value.trim();
  if (result.length < min || result.length > max || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(result)) {
    throw new HttpError(400, `${label} ${min}–${max} karakter arasında olmalı.`);
  }
  return result;
}

export function email(value) {
  const result = text(value, 'E-posta', { min: 5, max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new HttpError(400, 'Geçerli bir e-posta adresi yazın.');
  return result;
}

export function password(value) {
  if (typeof value !== 'string' || value.length < 10 || value.length > 128) {
    throw new HttpError(400, 'Parola 10–128 karakter arasında olmalı.');
  }
  return value;
}

export async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(value, salt, 64, PASSWORD_OPTIONS);
  return `scrypt$32768$8$1$${salt}$${hash.toString('hex')}`;
}

export async function verifyPassword(value, encoded) {
  if (typeof value !== 'string' || value.length > 128 || typeof encoded !== 'string') return false;
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt' || parts[1] !== '32768' || parts[2] !== '8' || parts[3] !== '1') return false;
  const expected = Buffer.from(parts[5], 'hex');
  const actual = await derive(value, parts[4], 64, PASSWORD_OPTIONS);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(24).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,?)')
    .run(tokenHash(token), userId, csrfToken, Date.now() + SESSION_AGE);
  return { token, csrfToken };
}

export function sessionCookie(token, secure = false) {
  return `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_AGE / 1000}${secure ? '; Secure' : ''}`;
}

export function clearCookie(secure = false) {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function findSession(db, req) {
  const cookies = (req.headers.cookie || '').split(';').map(item => item.trim());
  const cookie = cookies.find(item => item.startsWith(`${COOKIE_NAME}=`));
  const token = cookie?.slice(COOKIE_NAME.length + 1);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const row = db.prepare(`SELECT u.*, s.csrf_token, s.token_hash FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.is_active=1`)
    .get(tokenHash(token), Date.now());
  return row || null;
}

export function requireUser(user, role) {
  if (!user) throw new HttpError(401, 'Devam etmek için giriş yapın.');
  if (role && user.role !== role) throw new HttpError(403, 'Bu işlem için yetkiniz yok.');
  return user;
}

export function requireCsrf(req, user) {
  if (!user) return;
  const actual = req.headers['x-csrf-token'];
  if (typeof actual !== 'string' || actual !== user.csrf_token) {
    throw new HttpError(403, 'Oturum doğrulanamadı. Sayfayı yenileyip tekrar deneyin.');
  }
}

export function checkRequestOrigin(req) {
  const host = req.headers.host;
  if (!host || !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host)) {
    throw new HttpError(403, 'Bu uygulamaya yalnızca yerel adresinden erişilebilir.');
  }
  const origin = req.headers.origin;
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    throw new HttpError(403, 'Başka bir siteden yapılan işlem kabul edilmedi.');
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'Geçersiz istek kaynağı.');
}

export function createLimiter() {
  const buckets = new Map();
  return function limit(key, maximum, windowMs = 15 * 60 * 1000) {
    const now = Date.now();
    if (buckets.size > 1000) for (const [k, value] of buckets) if (value.until <= now) buckets.delete(k);
    let bucket = buckets.get(key);
    if (!bucket || bucket.until <= now) {
      bucket = { count: 0, until: now + windowMs };
      buckets.set(key, bucket);
    }
    if (++bucket.count > maximum) throw new HttpError(429, 'Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin.');
  };
}
