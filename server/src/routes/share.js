import express from 'express';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { shares } from '../store.js';
import { findShareByToken, shareGrant, isShareExpired, resolveShareTarget, publicShareTarget } from '../shareutil.js';
import { resolveInside, isRealInside, kindOf, extOf, isTextExt } from '../util.js';
import { verifyPassword } from '../auth.js';
import { serveFile } from '../sendfile.js';
import { log } from '../log.js';
import { stats } from '../stats.js';

const router = express.Router();

function loadAuthorized(req, res) {
  const share = findShareByToken(req.params.token);
  if (!share || share.revoked) {
    res.status(404).json({ error: '分享链接不存在或已被取消' });
    return null;
  }
  if (isShareExpired(share)) {
    res.status(410).json({ error: '分享链接已过期' });
    return null;
  }
  if (share.passwordHash) {
    const grant = String(req.query.st || req.headers['x-share-grant'] || '');
    if (grant !== shareGrant(share)) {
      res.status(401).json({ error: '需要访问密码', needPassword: true });
      return null;
    }
  }
  const target = resolveShareTarget(share);
  if (target.error) {
    res.status(404).json({ error: '分享的内容已被移除' });
    return null;
  }
  return { share, target };
}

function cleanRel(raw) {
  return String(raw || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

router.get('/:token', (req, res) => {
  const share = findShareByToken(req.params.token);
  if (!share || share.revoked) return res.status(404).json({ error: '分享链接不存在或已被取消' });
  if (isShareExpired(share)) return res.status(410).json({ error: '分享链接已过期' });
  const needsPassword = !!share.passwordHash && String(req.query.st || '') !== shareGrant(share);
  if (needsPassword) return res.json({ needsPassword: true });
  const target = resolveShareTarget(share);
  if (target.error) return res.status(404).json({ error: '分享的内容已被移除' });
  share.visits = (share.visits || 0) + 1;
  shares.save();
  res.json({ needsPassword: false, grant: share.passwordHash ? shareGrant(share) : '', target: publicShareTarget(share) });
});

router.post('/:token/unlock', (req, res) => {
  const share = findShareByToken(req.params.token);
  if (!share || share.revoked) return res.status(404).json({ error: '分享链接不存在或已被取消' });
  if (isShareExpired(share)) return res.status(410).json({ error: '分享链接已过期' });
  if (!share.passwordHash) return res.json({ ok: true, grant: '' });
  if (!verifyPassword(String(req.body?.password || ''), share.passwordHash)) {
    return res.status(401).json({ error: '访问密码不正确' });
  }
  res.json({ ok: true, grant: shareGrant(share) });
});

router.get('/:token/list', async (req, res, next) => {
  try {
    const auth = loadAuthorized(req, res);
    if (!auth) return;
    const { target } = auth;
    if (!target.isDir) return res.status(400).json({ error: '该分享不是文件夹' });
    const rel = cleanRel(req.query.rel);
    if (rel.split('/').includes('..')) return res.status(400).json({ error: '非法的路径' });
    const abs = resolveInside(target.abs, rel);
    if (!abs || !isRealInside(target.abs, abs)) return res.status(400).json({ error: '非法的路径' });
    let st;
    try { st = await fsp.stat(abs); } catch { return res.status(404).json({ error: '目录不存在' }); }
    if (!st.isDirectory()) return res.status(400).json({ error: '该路径不是文件夹' });
    let ents = [];
    try { ents = await fsp.readdir(abs, { withFileTypes: true }); } catch { return res.status(500).json({ error: '无法读取目录' }); }
    const entries = [];
    for (const d of ents) {
      if (d.isSymbolicLink() || d.name.startsWith('.')) continue;
      const isDir = d.isDirectory();
      if (!isDir && !d.isFile()) continue;
      let s2;
      try { s2 = await fsp.stat(path.join(abs, d.name)); } catch { continue; }
      const kind = isDir ? 'folder' : kindOf(d.name);
      entries.push({
        name: d.name,
        rel: rel ? `${rel}/${d.name}` : d.name,
        isDir,
        size: isDir ? 0 : s2.size,
        mtimeMs: Math.round(s2.mtimeMs),
        kind,
        ext: isDir ? '' : extOf(d.name),
        playable: !isDir && (kind === 'video' || kind === 'audio'),
        text: !isDir && isTextExt(d.name),
      });
    }
    entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
    res.json({ rel, entries });
  } catch (e) {
    next(e);
  }
});

function resolveShareFile(auth, req, res) {
  const { target } = auth;
  const rel = cleanRel(req.query.rel);
  let abs;
  if (target.isDir) {
    if (rel.split('/').includes('..')) {
      res.status(400).json({ error: '非法的路径' });
      return null;
    }
    abs = resolveInside(target.abs, rel);
    if (!abs || !isRealInside(target.abs, abs)) {
      res.status(400).json({ error: '非法的路径' });
      return null;
    }
  } else {
    if (rel && rel !== target.rel && rel !== path.basename(target.abs)) {
      res.status(400).json({ error: '非法的路径' });
      return null;
    }
    abs = target.abs;
  }
  return { abs, name: path.basename(abs) };
}

router.get('/:token/download', (req, res) => {
  const auth = loadAuthorized(req, res);
  if (!auth) return;
  const f = resolveShareFile(auth, req, res);
  if (!f) return;
  const result = serveFile(req, res, f.abs, { inline: false });
  if (result.ok && req.method === 'GET') {
    const range = req.headers.range;
    if (!range || /^bytes=0-/.test(String(range))) {
      auth.share.downloads = (auth.share.downloads || 0) + 1;
      shares.save();
      stats.downloads++;
      log('share', `通过分享链接下载：${f.name}`, { user: `分享访客`, ip: req.ip });
    }
  }
});

router.get('/:token/stream', (req, res) => {
  const auth = loadAuthorized(req, res);
  if (!auth) return;
  const f = resolveShareFile(auth, req, res);
  if (!f) return;
  const result = serveFile(req, res, f.abs, { inline: true });
  if (result.ok && req.method === 'GET') {
    const range = req.headers.range;
    if ((!range || /^bytes=0-/.test(String(range))) && ['video', 'audio'].includes(kindOf(f.name))) {
      stats.streams++;
      log('share', `通过分享链接播放：${f.name}`, { user: '分享访客', ip: req.ip });
    }
  }
});

export default router;
