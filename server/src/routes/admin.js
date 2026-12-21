import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import QRCode from 'qrcode';
import { settings, users, volumes, shares, tasks, mediaIndex } from '../store.js';
import { hashPassword, publicUser } from '../auth.js';
import { log, getLogs } from '../log.js';
import { getScanStatus, getMediaIndexSnapshot, triggerScan, countVolumeMedia } from '../media.js';
import { getVolumeStats, clearVolumeStats } from '../volstats.js';
import { normalizeMount } from '../volumes.js';
import { resolveShareTarget, isShareExpired } from '../shareutil.js';
import { resolveInside, isRealInside, normalizeVirtual, randomId, randomToken, getLanIps, httpError } from '../util.js';
import { stats } from '../stats.js';
import { isRunning } from '../sync.js';
import { VERSION, PORT, DATA_DIR } from '../config.js';

const router = express.Router();

/* ------------------------------ 概览 ------------------------------ */

let qrCache = null;
async function getQr(url) {
  if (qrCache && qrCache.url === url) return qrCache.data;
  const data = await QRCode.toDataURL(url, {
    margin: 1, width: 360, errorCorrectionLevel: 'M',
    color: { dark: '#121417', light: '#ffffff' },
  });
  qrCache = { url, data };
  return data;
}

router.get('/overview', async (req, res, next) => {
  try {
    const lanIps = getLanIps();
    const urls = lanIps.map((x) => ({ name: x.name, virtual: x.virtual, url: `http://${x.address}:${PORT}` }));
    const primaryUrl = urls.find((u) => !u.virtual)?.url || urls[0]?.url || `http://127.0.0.1:${PORT}`;
    let qr = '';
    try { qr = await getQr(primaryUrl); } catch { /* ignore */ }
    const vols = [];
    for (const v of volumes.data.items) {
      const st = await getVolumeStats(v);
      vols.push({
        ...v,
        mount: normalizeMount(v.mount),
        exists: st.exists,
        stats: { files: st.files, dirs: st.dirs, size: st.size, truncated: st.truncated },
        mediaCounts: v.media ? countVolumeMedia(v.id) : null,
      });
    }
    const now = Date.now();
    const shareItems = shares.data.items;
    res.json({
      server: {
        port: PORT, hostname: os.hostname(), version: VERSION, node: process.version,
        platform: process.platform, uptime: Math.round(process.uptime()), startedAt: stats.startedAt,
        dataDir: DATA_DIR, primaryUrl, qr, lanIps: urls,
      },
      stats: { requests: stats.requests, downloads: stats.downloads, streams: stats.streams, uploads: stats.uploads, bytesOut: stats.bytesOut, logins: stats.logins },
      volumes: vols,
      media: { scanning: getScanStatus(), index: getMediaIndexSnapshot() },
      shares: { total: shareItems.length, active: shareItems.filter((s) => !s.revoked && !(s.expiresAt && s.expiresAt < now)).length },
      users: { total: users.data.items.length },
      sync: { tasks: tasks.data.items.map((t) => ({ id: t.id, name: t.name, mode: t.mode, running: isRunning(t.id), lastRun: t.lastRun || null })) },
      recentLogs: getLogs({ limit: 12 }),
    });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ 服务器目录浏览 ------------------------------ */

function getDrives() {
  const drives = [];
  if (process.platform === 'win32') {
    for (let c = 65; c <= 90; c++) {
      const p = String.fromCharCode(c) + ':\\';
      try { if (fs.existsSync(p)) drives.push({ name: String.fromCharCode(c) + ':', path: p }); } catch { /* ignore */ }
    }
  } else {
    drives.push({ name: '/', path: '/' });
  }
  return drives;
}

router.get('/fs/list', async (req, res, next) => {
  try {
    const drives = getDrives();
    const raw = String(req.query.path || '').trim();
    if (!raw) return res.json({ path: '', parent: null, dirs: [], drives });
    const abs = path.resolve(raw);
    let st;
    try { st = await fsp.stat(abs); } catch { return res.status(404).json({ error: '目录不存在' }); }
    if (!st.isDirectory()) return res.status(400).json({ error: '该路径不是文件夹' });
    let ents = [];
    try { ents = await fsp.readdir(abs, { withFileTypes: true }); } catch (e) { return res.status(403).json({ error: `无法读取该目录：${e.message}` }); }
    const dirs = [];
    for (const d of ents) {
      if (d.isSymbolicLink() || !d.isDirectory()) continue;
      if (d.name.startsWith('.') || d.name.startsWith('$')) continue;
      const child = path.join(abs, d.name);
      if (process.platform === 'win32' && /^(system volume information|config\.msi)$/i.test(d.name)) continue;
      dirs.push({ name: d.name, path: child });
    }
    dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
    const parent = path.dirname(abs) === abs ? null : path.dirname(abs);
    res.json({ path: abs, parent, dirs, drives });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ 共享目录管理 ------------------------------ */

function volPayload(body, existing = null) {
  const name = String(body.name || '').trim();
  if (!name) throw httpError(400, '请填写显示名称');
  if (name.length > 30) throw httpError(400, '显示名称不能超过 30 个字');
  const mount = normalizeMount(body.mount);
  const segs = mount.split('/').filter(Boolean);
  if (segs.length > 4) throw httpError(400, '挂载路径最多 4 层');
  if (segs.some((s) => s === '.' || s === '..')) throw httpError(400, '挂载路径不合法');
  const rawPath = String(body.path || '').trim().replace(/^"+|"+$/g, '');
  if (!rawPath || !path.isAbsolute(rawPath)) throw httpError(400, '请选择本地文件夹（需为绝对路径）');
  const dirPath = path.resolve(rawPath);
  let st;
  try { st = fs.statSync(dirPath); } catch { st = null; }
  if (!st || !st.isDirectory()) throw httpError(400, '本地文件夹不存在或不是目录');
  const dup = volumes.data.items.find((v) => v.id !== existing?.id && normalizeMount(v.mount).toLowerCase() === mount.toLowerCase());
  if (dup) throw httpError(409, `挂载路径 ${mount} 已被「${dup.name}」占用`);
  const access = ['public', 'users', 'private'].includes(body.access) ? body.access : 'public';
  let allowedUsers = [];
  if (access === 'private') {
    allowedUsers = Array.isArray(body.allowedUsers) ? body.allowedUsers.filter((id) => users.data.items.some((u) => u.id === id)) : [];
    if (!allowedUsers.length) throw httpError(400, '指定成员可见时至少选择一名用户');
  }
  return {
    name, mount, path: dirPath,
    description: String(body.description || '').trim().slice(0, 120),
    access, allowedUsers,
    write: !!body.write,
    media: body.media !== false,
  };
}

router.get('/volumes', async (req, res, next) => {
  try {
    const items = [];
    for (const v of volumes.data.items) {
      const st = await getVolumeStats(v);
      items.push({
        ...v, mount: normalizeMount(v.mount), exists: st.exists,
        stats: { files: st.files, dirs: st.dirs, size: st.size, truncated: st.truncated },
        mediaCounts: v.media ? countVolumeMedia(v.id) : null,
      });
    }
    res.json({ items });
  } catch (e) {
    next(e);
  }
});

router.post('/volumes', (req, res, next) => {
  try {
    const data = volPayload(req.body || {});
    const vol = { id: randomId('v_', 8), ...data, createdAt: Date.now(), updatedAt: Date.now() };
    volumes.data.items.push(vol);
    volumes.save();
    log('admin', `挂载共享目录：${vol.name} → ${vol.mount}（${vol.path}）`, { user: req.user.username, ip: req.ip });
    if (vol.media) triggerScan(vol.id);
    res.json({ item: vol });
  } catch (e) {
    next(e);
  }
});

router.put('/volumes/:id', (req, res, next) => {
  try {
    const vol = volumes.data.items.find((v) => v.id === req.params.id);
    if (!vol) throw httpError(404, '共享目录不存在');
    const data = volPayload(req.body || {}, vol);
    const needScan = data.media && (data.path !== vol.path || !vol.media || !mediaIndex.data.volumes[vol.id]);
    Object.assign(vol, data, { updatedAt: Date.now() });
    volumes.save();
    clearVolumeStats(vol.id);
    if (data.media) {
      if (needScan) triggerScan(vol.id);
    } else {
      delete mediaIndex.data.volumes[vol.id];
      mediaIndex.save();
    }
    log('admin', `更新共享目录：${vol.name}（${vol.mount}）`, { user: req.user.username, ip: req.ip });
    res.json({ item: vol });
  } catch (e) {
    next(e);
  }
});

router.delete('/volumes/:id', (req, res, next) => {
  try {
    const vol = volumes.data.items.find((v) => v.id === req.params.id);
    if (!vol) throw httpError(404, '共享目录不存在');
    volumes.data.items = volumes.data.items.filter((v) => v.id !== vol.id);
    volumes.save();
    clearVolumeStats(vol.id);
    delete mediaIndex.data.volumes[vol.id];
    mediaIndex.save();
    const removedShares = shares.data.items.filter((s) => s.volumeId === vol.id).length;
    if (removedShares) {
      shares.data.items = shares.data.items.filter((s) => s.volumeId !== vol.id);
      shares.save();
    }
    log('admin', `移除共享目录：${vol.name}（不删除本地文件）`, { user: req.user.username, ip: req.ip });
    res.json({ ok: true, removedShares });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ 用户管理 ------------------------------ */

router.get('/users', (req, res) => {
  res.json({ items: users.data.items.map(publicUser) });
});

router.post('/users', (req, res, next) => {
  try {
    const username = String(req.body?.username || '').trim();
    if (!/^[a-zA-Z0-9_.-]{2,24}$/.test(username)) throw httpError(400, '用户名需为 2-24 位字母、数字、下划线、点或短横线');
    if (users.data.items.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw httpError(409, '用户名已存在');
    const password = String(req.body?.password || '');
    if (password.length < 4) throw httpError(400, '密码至少 4 位');
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    const u = {
      id: randomId('u_', 8), username,
      displayName: String(req.body?.displayName || '').trim().slice(0, 20) || username,
      role, passwordHash: hashPassword(password), disabled: false,
      createdAt: Date.now(), lastLoginAt: null,
    };
    users.data.items.push(u);
    users.save();
    log('admin', `创建用户：${username}（${role === 'admin' ? '管理员' : '普通用户'}）`, { user: req.user.username, ip: req.ip });
    res.json({ item: publicUser(u) });
  } catch (e) {
    next(e);
  }
});

router.put('/users/:id', (req, res, next) => {
  try {
    const u = users.data.items.find((x) => x.id === req.params.id);
    if (!u) throw httpError(404, '用户不存在');
    const p = req.body || {};
    const nextRole = p.role && ['admin', 'user'].includes(p.role) ? p.role : u.role;
    const nextDisabled = p.disabled !== undefined ? !!p.disabled : u.disabled;
    if (u.id === req.user.id && (nextRole !== 'admin' || nextDisabled)) throw httpError(400, '不能停用或降级当前登录的管理员账号');
    if (u.role === 'admin' && !u.disabled && (nextRole !== 'admin' || nextDisabled)) {
      const others = users.data.items.filter((x) => x.id !== u.id && x.role === 'admin' && !x.disabled);
      if (!others.length) throw httpError(400, '至少保留一名可用的管理员');
    }
    if (p.password !== undefined && p.password !== '') {
      if (String(p.password).length < 4) throw httpError(400, '密码至少 4 位');
      u.passwordHash = hashPassword(String(p.password));
    }
    if (p.displayName !== undefined) u.displayName = String(p.displayName).trim().slice(0, 20) || u.username;
    u.role = nextRole;
    u.disabled = nextDisabled;
    u.updatedAt = Date.now();
    users.save();
    log('admin', `更新用户：${u.username}${p.password ? '（已重置密码）' : ''}`, { user: req.user.username, ip: req.ip });
    res.json({ item: publicUser(u) });
  } catch (e) {
    next(e);
  }
});

router.delete('/users/:id', (req, res, next) => {
  try {
    const u = users.data.items.find((x) => x.id === req.params.id);
    if (!u) throw httpError(404, '用户不存在');
    if (u.id === req.user.id) throw httpError(400, '不能删除当前登录的账号');
    if (u.role === 'admin' && !u.disabled && users.data.items.filter((x) => x.id !== u.id && x.role === 'admin' && !x.disabled).length === 0) {
      throw httpError(400, '至少保留一名可用的管理员');
    }
    users.data.items = users.data.items.filter((x) => x.id !== u.id);
    users.save();
    log('admin', `删除用户：${u.username}`, { user: req.user.username, ip: req.ip });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ 分享链接 ------------------------------ */

router.get('/shares', (req, res) => {
  const items = shares.data.items.map((s) => {
    const t = resolveShareTarget(s);
    const expired = isShareExpired(s);
    const ok = !t.error;
    return {
      id: s.id, token: s.token, volumeId: s.volumeId, rel: s.rel || '',
      label: s.label || (ok ? t.label : '(内容已移除)'),
      volumeName: ok ? t.vol.name : '', virtualPath: ok ? t.virtualPath : '',
      isDir: ok ? t.isDir : true, targetName: ok ? t.name : '',
      size: ok ? t.size || 0 : 0, missing: !ok,
      hasPassword: !!s.passwordHash, expiresAt: s.expiresAt || null, expired,
      visits: s.visits || 0, downloads: s.downloads || 0,
      createdAt: s.createdAt, createdBy: s.createdByUsername || '',
      url: `/s/${s.token}`,
    };
  }).sort((a, b) => b.createdAt - a.createdAt);
  res.json({ items });
});

router.post('/shares', (req, res, next) => {
  try {
    const vol = volumes.data.items.find((v) => v.id === req.body?.volumeId);
    if (!vol) throw httpError(404, '请选择有效的共享目录');
    const rel = String(req.body?.rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim();
    if (rel.split('/').includes('..')) throw httpError(400, '路径不合法');
    const abs = resolveInside(vol.path, rel);
    if (!abs || !isRealInside(vol.path, abs)) throw httpError(400, '路径不合法');
    try {
      if (!fs.statSync(abs)) throw new Error('missing');
    } catch {
      throw httpError(400, '目标文件或文件夹不存在');
    }
    const password = String(req.body?.password || '');
    const hours = Number(req.body?.expiresInHours);
    const expiresAt = hours > 0 ? Date.now() + Math.min(hours, 24 * 365) * 3600e3 : null;
    const token = randomToken(10);
    const label = String(req.body?.label || '').trim().slice(0, 40);
    const share = {
      id: randomId('s_', 8), token, volumeId: vol.id, rel, label,
      passwordHash: password ? hashPassword(password) : null, expiresAt,
      createdBy: req.user.id, createdByUsername: req.user.username,
      createdAt: Date.now(), visits: 0, downloads: 0, revoked: false,
    };
    shares.data.items.push(share);
    shares.save();
    const dispName = label || (rel ? path.posix.basename(rel) : vol.name);
    log('share', `创建分享链接：${dispName}（${vol.name}${rel ? '/' + rel : ''}）`, { user: req.user.username, ip: req.ip });
    res.json({ item: { id: share.id, token, label: dispName, url: `/s/${token}`, hasPassword: !!password, expiresAt } });
  } catch (e) {
    next(e);
  }
});

router.delete('/shares/:id', (req, res, next) => {
  try {
    const s = shares.data.items.find((x) => x.id === req.params.id);
    if (!s) throw httpError(404, '分享链接不存在');
    shares.data.items = shares.data.items.filter((x) => x.id !== s.id);
    shares.save();
    log('admin', `取消分享链接：${s.label || s.token}`, { user: req.user.username, ip: req.ip });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ 影音扫描 / 日志 / 设置 ------------------------------ */

router.post('/media/rescan', (req, res) => {
  const volumeId = req.body?.volumeId || req.query.volumeId || null;
  const r = triggerScan(volumeId || null);
  log('admin', volumeId ? '重新扫描影音目录' : '重新扫描全部影音目录', { user: req.user.username, ip: req.ip });
  res.json({ ok: true, ...r });
});

router.get('/media/status', (req, res) => {
  res.json({ scanning: getScanStatus(), index: getMediaIndexSnapshot() });
});

router.get('/logs', (req, res) => {
  res.json({ items: getLogs({ limit: req.query.limit, type: req.query.type, q: req.query.q }) });
});

router.get('/settings', (req, res) => {
  res.json({ settings: settings.data });
});

router.put('/settings', (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.siteName !== undefined) {
      const s = String(b.siteName).trim();
      if (!s || s.length > 30) throw httpError(400, '站点名称需为 1-30 个字');
      settings.data.siteName = s;
    }
    if (b.tagline !== undefined) settings.data.tagline = String(b.tagline).trim().slice(0, 80);
    if (b.allowGuest !== undefined) settings.data.allowGuest = !!b.allowGuest;
    if (b.hideDotFiles !== undefined) settings.data.hideDotFiles = !!b.hideDotFiles;
    if (b.maxUploadMB !== undefined) {
      const n = Number(b.maxUploadMB);
      if (!Number.isFinite(n) || n < 1 || n > 65536) throw httpError(400, '上传上限需在 1 - 65536 MB 之间');
      settings.data.maxUploadMB = Math.round(n);
    }
    settings.save();
    log('admin', '更新系统设置', { user: req.user.username, ip: req.ip });
    res.json({ settings: settings.data });
  } catch (e) {
    next(e);
  }
});

export default router;
