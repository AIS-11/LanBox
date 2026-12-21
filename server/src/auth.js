import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { users } from './store.js';

let secretCache = null;

export function getSecret() {
  if (secretCache) return secretCache;
  const file = path.join(DATA_DIR, 'secret.key');
  try {
    const s = fs.readFileSync(file, 'utf8').trim();
    if (s.length >= 32) {
      secretCache = s;
      return s;
    }
  } catch { /* 首次运行生成 */ }
  secretCache = crypto.randomBytes(32).toString('hex');
  try { fs.writeFileSync(file, secretCache, { mode: 0o600 }); } catch { /* ignore */ }
  return secretCache;
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return `s1$${salt}$${hash}`;
}

export function verifyPassword(pw, stored) {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 3 || parts[0] !== 's1') return false;
  const [, salt, hash] = parts;
  try {
    const calc = crypto.scryptSync(String(pw), salt, 32);
    const exp = Buffer.from(hash, 'hex');
    return calc.length === exp.length && crypto.timingSafeEqual(calc, exp);
  } catch {
    return false;
  }
}

export function signToken(payload, ttlMs = 7 * 864e5) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const idx = token.lastIndexOf('.');
  const body = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expect = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p || typeof p.exp !== 'number' || p.exp < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

export function publicUser(u) {
  if (!u) return null;
  const { passwordHash, ...rest } = u;
  return rest;
}

export const COOKIE = 'lanbox_auth';

export function attachUser(req, res, next) {
  let token = req.cookies?.[COOKIE];
  if (!token) {
    const h = req.headers.authorization;
    if (h && h.startsWith('Bearer ')) token = h.slice(7);
  }
  const p = token ? verifyToken(token) : null;
  req.user = p ? users.data.items.find((u) => u.id === p.uid && !u.disabled) || null : null;
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: '需要管理员权限' });
  next();
}
