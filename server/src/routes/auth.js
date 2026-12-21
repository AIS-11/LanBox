import express from 'express';
import { users, settings } from '../store.js';
import { verifyPassword, signToken, publicUser, COOKIE } from '../auth.js';
import { log } from '../log.js';
import { stats } from '../stats.js';

const router = express.Router();
const fails = new Map(); // ip -> { count, until }

export function publicSettings() {
  const s = settings.data;
  return {
    siteName: s.siteName,
    tagline: s.tagline,
    allowGuest: s.allowGuest,
    maxUploadMB: s.maxUploadMB,
  };
}

router.post('/login', (req, res) => {
  const ip = req.ip || '';
  const f = fails.get(ip);
  if (f && f.until > Date.now()) {
    return res.status(429).json({ error: `尝试次数过多，请 ${Math.ceil((f.until - Date.now()) / 1000)} 秒后再试` });
  }
  const { username, password } = req.body || {};
  const user = users.data.items.find((u) => u.username.toLowerCase() === String(username || '').trim().toLowerCase());
  if (!user || !verifyPassword(String(password || ''), user.passwordHash)) {
    const prev = f && f.until <= Date.now() ? 0 : f?.count || 0;
    const count = prev + 1;
    fails.set(ip, { count, until: count >= 5 ? Date.now() + 30000 : 0 });
    log('login', `登录失败：${String(username || '(空)').slice(0, 24)}`, { ip });
    return res.status(401).json({ error: '用户名或密码不正确' });
  }
  if (user.disabled) return res.status(403).json({ error: '该账号已被停用，请联系管理员' });
  fails.delete(ip);
  user.lastLoginAt = Date.now();
  users.save();
  stats.logins++;
  const token = signToken({ uid: user.id });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 7 * 864e5 });
  log('login', `登录成功：${user.username}`, { user: user.username, ip });
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json({
    user: publicUser(req.user),
    settings: publicSettings(),
    isAdmin: req.user?.role === 'admin',
  });
});

export default router;
