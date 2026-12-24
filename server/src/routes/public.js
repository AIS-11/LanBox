import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { ZipArchive } from 'archiver';
import { settings } from '../store.js';
import { resolveVirtual, virtualOf, normalizeMount, canAccess, canWrite, visibleVolumes, publicVolume } from '../volumes.js';
import { DATA_DIR } from '../config.js';
import { resolveInside, isRealInside, kindOf, extOf, fmtBytes, sanitizeName, srtToVtt, mediaKind, randomId, isTextExt, httpError, normalizeVirtual } from '../util.js';
import { queryMedia, countVolumeMedia } from '../media.js';
import { log } from '../log.js';
import { stats } from '../stats.js';
import { requireUser } from '../auth.js';
import { serveFile } from '../sendfile.js';

const router = express.Router();

/* ------------------------------ 公共辅助 ------------------------------ */

function resolveReadable(req, res, vpath) {
  const r = resolveVirtual(vpath);
  if (!r) {
    res.status(404).json({ error: '路径不存在' });
    return null;
  }
  if (!canAccess(r.vol, req.user)) {
    res.status(403).json({ error: req.user ? '没有权限访问该目录' : '请先登录后再访问该内容' });
    return null;
  }
  if (!fs.existsSync(r.vol.path)) {
    res.status(404).json({ error: '共享目录不存在或已被移动，请联系管理员' });
    return null;
  }
  const abs = resolveInside(r.vol.path, r.rel);
  if (!abs || !isRealInside(r.vol.path, abs)) {
    res.status(400).json({ error: '非法的文件路径' });
    return null;
  }
  return { ...r, abs };
}

function entryFromStat(vol, name, relDir, absDir, st, isDir, extra = {}) {
  const relPath = relDir ? `${relDir}/${name}` : name;
  const kind = isDir ? 'folder' : kindOf(name);
  const ext = isDir ? '' : extOf(name);
  return {
    name,
    rel: relPath,
    path: virtualOf(vol, relPath),
    isDir,
    size: isDir ? 0 : st.size,
    mtimeMs: Math.round(st.mtimeMs),
    kind,
    ext,
    playable: !isDir && (kind === 'video' || kind === 'audio'),
    previewable: !isDir && (kind === 'image' || isTextExt(name) || ext === 'pdf'),
    text: !isDir && isTextExt(name),
    ...extra,
  };
}

async function listDir(absDir, vol, relDir) {
  const hide = settings.data.hideDotFiles !== false;
  let ents;
  try {
    ents = await fsp.readdir(absDir, { withFileTypes: true });
  } catch (e) {
    throw httpError(500, `无法读取目录：${e.message}`);
  }
  const out = [];
  for (const d of ents) {
    if (d.isSymbolicLink()) continue;
    if (hide && d.name.startsWith('.')) continue;
    const isDir = d.isDirectory();
    if (!isDir && !d.isFile()) continue;
    let st;
    try { st = await fsp.stat(path.join(absDir, d.name)); } catch { continue; }
    out.push(entryFromStat(vol, d.name, relDir, absDir, st, isDir));
  }
  out.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  return out;
}

async function searchDir(rootAbs, vol, baseRel, q) {
  const hide = settings.data.hideDotFiles !== false;
  const kw = q.toLowerCase();
  const out = [];
  const stack = [{ abs: rootAbs, rel: baseRel, sub: '', depth: 0 }];
  while (stack.length && out.length < 200) {
    const cur = stack.shift();
    let ents;
    try { ents = await fsp.readdir(cur.abs, { withFileTypes: true }); } catch { continue; }
    for (const d of ents) {
      if (d.isSymbolicLink()) continue;
      if (hide && d.name.startsWith('.')) continue;
      const isDir = d.isDirectory();
      if (!isDir && !d.isFile()) continue;
      const sub = cur.sub ? `${cur.sub}/${d.name}` : d.name;
      const relPath = cur.rel ? `${cur.rel}/${d.name}` : d.name;
      if (d.name.toLowerCase().includes(kw)) {
        let st;
        try { st = await fsp.stat(path.join(cur.abs, d.name)); } catch { continue; }
        out.push(entryFromStat(vol, d.name, cur.rel, cur.abs, st, isDir, { sub, depth: cur.depth }));
      }
      if (isDir && cur.depth < 8) stack.push({ abs: path.join(cur.abs, d.name), rel: relPath, sub, depth: cur.depth + 1 });
      if (out.length >= 200) break;
    }
  }
  out.sort((a, b) => {
    const as = a.name.toLowerCase().startsWith(kw) ? 0 : 1;
    const bs = b.name.toLowerCase().startsWith(kw) ? 0 : 1;
    return as - bs || Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
  });
  return out;
}

/* ------------------------------ 共享目录 ------------------------------ */

router.get('/volumes', (req, res) => {
  const vols = visibleVolumes(req.user).map((v) => ({
    ...publicVolume(v, req.user),
    exists: fs.existsSync(v.path),
    mediaCounts: v.media ? countVolumeMedia(v.id) : null,
  }));
  res.json({ volumes: vols });
});

router.get('/browse', async (req, res, next) => {
  try {
    const vpath = normalizeVirtual(req.query.path || '/');
    const kw = String(req.query.q || '').trim();
    if (vpath === '/') {
      const vols = visibleVolumes(req.user);
      if (kw) {
        let found = [];
        for (const v of vols) {
          if (!fs.existsSync(v.path)) continue;
          const part = await searchDir(v.path, v, '', kw);
          found = found.concat(part);
          if (found.length >= 160) break;
        }
        found = found.slice(0, 160).sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
        return res.json({
          root: false,
          global: true,
          volume: { id: 'search', name: '搜索结果', mount: '/', access: 'public' },
          path: '/',
          rel: '',
          dirName: `搜索：${kw}`,
          description: '',
          parent: null,
          breadcrumbs: [{ name: '全部文件', path: '/' }, { name: `搜索 “${kw}”`, path: '/' }],
          entries: found,
          canWrite: false,
          canShare: false,
          search: { q: kw, count: found.length },
        });
      }
      const list = vols.map((v) => ({
        ...publicVolume(v, req.user),
        exists: fs.existsSync(v.path),
        mediaCounts: v.media ? countVolumeMedia(v.id) : null,
      }));
      return res.json({ root: true, volumes: list });
    }
    const r = resolveReadable(req, res, vpath);
    if (!r) return;
    let st;
    try { st = await fsp.stat(r.abs); } catch { return res.status(404).json({ error: '目录不存在' }); }
    if (!st.isDirectory()) return res.status(400).json({ error: '该路径不是文件夹' });
    const q = String(req.query.q || '').trim();
    const entries = q ? await searchDir(r.abs, r.vol, r.rel, q) : await listDir(r.abs, r.vol, r.rel);

    const segs = r.rel ? r.rel.split('/').filter(Boolean) : [];
    const breadcrumbs = [{ name: '全部文件', path: '/' }];
    if (r.mount === '/') {
      breadcrumbs.push({ name: r.vol.name, path: '/' });
    } else {
      breadcrumbs.push({ name: r.vol.name, path: r.mount });
    }
    let cur = r.mount === '/' ? '' : r.mount;
    for (const s of segs) {
      cur = `${cur}/${s}`;
      breadcrumbs.push({ name: s, path: cur || '/' });
    }
    const parent = r.rel ? (segs.length > 1 ? breadcrumbs[breadcrumbs.length - 2].path : r.mount) : '/';
    res.json({
      root: false,
      volume: publicVolume(r.vol, req.user),
      path: vpath,
      rel: r.rel,
      dirName: segs.length ? segs[segs.length - 1] : r.vol.name,
      description: r.vol.description || '',
      parent,
      breadcrumbs,
      entries,
      canWrite: canWrite(r.vol, req.user),
      canShare: req.user?.role === 'admin',
      search: q ? { q, count: entries.length } : null,
    });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ 下载 / 播放 / 字幕 / 打包 ------------------------------ */

function isFirstChunk(req) {
  const r = req.headers.range;
  return !r || /^bytes=0-/.test(String(r));
}

router.get('/download', (req, res) => {
  const r = resolveReadable(req, res, req.query.path);
  if (!r) return;
  const result = serveFile(req, res, r.abs, { inline: false });
  if (result.ok && req.method === 'GET' && isFirstChunk(req)) {
    stats.downloads++;
    log('download', `下载文件：${path.basename(r.abs)}`, { user: req.user?.username || '访客', ip: req.ip, meta: { path: r.path, size: result.size } });
  }
});

router.get('/stream', (req, res) => {
  const r = resolveReadable(req, res, req.query.path);
  if (!r) return;
  const result = serveFile(req, res, r.abs, { inline: true });
  if (result.ok && req.method === 'GET' && isFirstChunk(req)) {
    const kind = mediaKind(r.abs);
    if (kind === 'video' || kind === 'audio') {
      stats.streams++;
      log('stream', `${kind === 'video' ? '播放视频' : '播放音乐'}：${path.basename(r.abs)}`, { user: req.user?.username || '访客', ip: req.ip, meta: { path: r.path } });
    }
  }
});

router.get('/subtitle', async (req, res) => {
  const r = resolveReadable(req, res, req.query.path);
  if (!r) return;
  const ext = extOf(r.abs);
  if (ext !== 'srt' && ext !== 'vtt') return res.status(400).json({ error: '仅支持 SRT / VTT 字幕' });
  try {
    let text = await fsp.readFile(r.abs, 'utf8');
    if (ext === 'srt') text = srtToVtt(text);
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(text);
  } catch {
    res.status(404).json({ error: '字幕文件不存在' });
  }
});

router.get('/zip', (req, res) => {
  const r = resolveReadable(req, res, req.query.path);
  if (!r) return;
  let st;
  try { st = fs.statSync(r.abs); } catch { return res.status(404).json({ error: '路径不存在' }); }
  if (st.isFile()) {
    const result = serveFile(req, res, r.abs, { inline: false });
    if (result.ok && req.method === 'GET') {
      stats.downloads++;
      log('download', `下载文件：${path.basename(r.abs)}`, { user: req.user?.username || '访客', ip: req.ip });
    }
    return;
  }
  const base = path.basename(r.abs) || r.vol.name || 'files';
  const zipName = `${base}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="archive.zip"; filename*=UTF-8''${encodeURIComponent(zipName)}`);
  const archive = new ZipArchive({ zlib: { level: 1 } });
  archive.on('warning', (err) => { if (err.code !== 'ENOENT') log('system', `打包提示：${err.message}`); });
  archive.on('error', (err) => {
    log('system', `打包失败：${err.message}`);
    try { res.destroy(); } catch { /* ignore */ }
  });
  archive.pipe(res);
  archive.directory(r.abs, base);
  archive.finalize();
  if (req.method === 'GET') {
    log('download', `打包下载目录：${base}`, { user: req.user?.username || '访客', ip: req.ip, meta: { path: r.path } });
  }
});

/* ------------------------------ 影音 ------------------------------ */

router.get('/media', async (req, res, next) => {
  try {
    const out = await queryMedia(req.user, {
      kind: ['video', 'audio', 'image'].includes(req.query.kind) ? req.query.kind : 'video',
      volumeId: req.query.volumeId || '',
      q: req.query.q || '',
      sort: req.query.sort || 'recent',
      limit: req.query.limit || 400,
    });
    res.json(out);
  } catch (e) {
    next(e);
  }
});

router.get('/media/detail', async (req, res, next) => {
  try {
    const r = resolveReadable(req, res, req.query.path);
    if (!r) return;
    let st;
    try { st = await fsp.stat(r.abs); } catch { return res.status(404).json({ error: '媒体文件不存在' }); }
    if (!st.isFile()) return res.status(400).json({ error: '不是媒体文件' });
    const kind = mediaKind(r.abs);
    if (kind !== 'video' && kind !== 'audio') return res.status(400).json({ error: '该文件不是可播放的音视频' });
    const name = path.basename(r.abs);
    const dirAbs = path.dirname(r.abs);
    const relDir = path.posix.dirname(r.rel) === '.' ? '' : path.posix.dirname(r.rel);
    const baseName = name.replace(/\.[^.]+$/, '');
    let sibs = [];
    try { sibs = await fsp.readdir(dirAbs, { withFileTypes: true }); } catch { /* ignore */ }
    const playlist = [];
    const subtitles = [];
    for (const d of sibs) {
      if (d.isSymbolicLink() || !d.isFile()) continue;
      const nm = d.name;
      const nmKind = mediaKind(nm);
      if (nmKind === kind) {
        const sRel = relDir ? `${relDir}/${nm}` : nm;
        let sz = 0;
        let mt = 0;
        try { const s2 = await fsp.stat(path.join(dirAbs, nm)); sz = s2.size; mt = Math.round(s2.mtimeMs); } catch { /* ignore */ }
        playlist.push({ name: nm, virtualPath: virtualOf(r.vol, sRel), size: sz, mtimeMs: mt, kind });
      }
      const e = extOf(nm);
      if ((e === 'srt' || e === 'vtt') && (nm.slice(0, -(e.length + 1)) === baseName || nm.startsWith(baseName + '.'))) {
        const sRel = relDir ? `${relDir}/${nm}` : nm;
        const suffix = nm.slice(0, -(e.length + 1)) === baseName ? '' : nm.slice(baseName.length + 1, -(e.length + 1));
        subtitles.push({
          name: nm,
          label: suffix ? `${suffix.toUpperCase()} 字幕` : '默认字幕',
          lang: /zh|chs|chi|cn/i.test(suffix) ? 'zh' : /en|eng/i.test(suffix) ? 'en' : '',
          url: `/api/subtitle?path=${encodeURIComponent(virtualOf(r.vol, sRel))}`,
        });
      }
    }
    playlist.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
    res.json({
      item: { name, virtualPath: r.path, volumeId: r.vol.id, volumeName: r.vol.name, size: st.size, mtimeMs: Math.round(st.mtimeMs), kind, ext: extOf(name) },
      playlist: playlist.slice(0, 800),
      subtitles: subtitles.slice(0, 12),
    });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------ 文件写入操作 ------------------------------ */

function writableFromPath(req, res, vpath) {
  if (!req.user) {
    res.status(401).json({ error: '请先登录' });
    return null;
  }
  const r = resolveVirtual(vpath);
  if (!r) {
    res.status(404).json({ error: '目录不存在' });
    return null;
  }
  if (!canWrite(r.vol, req.user)) {
    res.status(403).json({ error: '当前目录为只读，没有修改权限' });
    return null;
  }
  if (!fs.existsSync(r.vol.path)) {
    res.status(404).json({ error: '共享目录不存在' });
    return null;
  }
  const abs = resolveInside(r.vol.path, r.rel);
  if (!abs || !isRealInside(r.vol.path, abs)) {
    res.status(400).json({ error: '非法的文件路径' });
    return null;
  }
  return { ...r, abs };
}

router.post('/files/mkdir', requireUser, async (req, res) => {
  const dir = writableFromPath(req, res, req.body?.path ?? '/');
  if (!dir) return;
  const name = sanitizeName(req.body?.name);
  if (!name) return res.status(400).json({ error: '请输入有效的文件夹名称' });
  const abs = path.join(dir.abs, name);
  if (!isRealInside(dir.vol.path, abs)) return res.status(400).json({ error: '非法的文件路径' });
  if (fs.existsSync(abs)) return res.status(409).json({ error: '同名文件或文件夹已存在' });
  try {
    await fsp.mkdir(abs);
  } catch (e) {
    return res.status(500).json({ error: `创建失败：${e.message}` });
  }
  const relPath = dir.rel ? `${dir.rel}/${name}` : name;
  log('file', `新建文件夹：${name}`, { user: req.user.username, ip: req.ip });
  res.json({ ok: true, path: virtualOf(dir.vol, relPath) });
});

router.post('/files/rename', requireUser, async (req, res) => {
  const src = resolveVirtual(req.body?.path);
  if (!src) return res.status(404).json({ error: '路径不存在' });
  if (!src.rel) return res.status(400).json({ error: '不能重命名共享目录的根' });
  const w = writableFromPath(req, res, src.path);
  if (!w) return;
  if (!fs.existsSync(w.abs)) return res.status(404).json({ error: '文件或文件夹不存在' });
  const name = sanitizeName(req.body?.newName);
  if (!name) return res.status(400).json({ error: '请输入有效的新名称' });
  const dst = path.join(path.dirname(w.abs), name);
  if (!isRealInside(w.vol.path, dst)) return res.status(400).json({ error: '非法的文件路径' });
  if (dst === w.abs) return res.json({ ok: true, path: w.path });
  if (fs.existsSync(dst)) return res.status(409).json({ error: '同名文件或文件夹已存在' });
  try {
    await fsp.rename(w.abs, dst);
  } catch (e) {
    return res.status(500).json({ error: `重命名失败：${e.message}` });
  }
  const relDir = path.posix.dirname(w.rel) === '.' ? '' : path.posix.dirname(w.rel);
  const newRel = relDir ? `${relDir}/${name}` : name;
  log('file', `重命名：${path.posix.basename(w.rel)} → ${name}`, { user: req.user.username, ip: req.ip });
  res.json({ ok: true, path: virtualOf(w.vol, newRel) });
});

router.post('/files/delete', requireUser, async (req, res) => {
  const raw = Array.isArray(req.body?.paths) ? req.body.paths : (req.body?.path ? [req.body.path] : []);
  if (!raw.length) return res.status(400).json({ error: '请选择要删除的文件' });
  const deleted = [];
  for (const p of raw.slice(0, 300)) {
    const src = resolveVirtual(p);
    if (!src || !src.rel) continue;
    if (!canWrite(src.vol, req.user)) return res.status(403).json({ error: '没有删除权限' });
    const abs = resolveInside(src.vol.path, src.rel);
    if (!abs || abs === path.resolve(src.vol.path) || !isRealInside(src.vol.path, abs)) continue;
    try {
      await fsp.rm(abs, { recursive: true, force: true });
      deleted.push(path.posix.basename(src.rel));
      log('file', `删除：${src.rel}`, { user: req.user.username, ip: req.ip });
    } catch (e) {
      return res.status(500).json({ error: `删除失败：${e.message}` });
    }
  }
  res.json({ ok: true, deleted });
});

/* ------------------------------ 上传 ------------------------------ */

const tmpDir = path.join(DATA_DIR, 'tmp');
fs.mkdirSync(tmpDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, tmpDir),
    filename: (req, file, cb) => cb(null, randomId('up_', 14)),
  }),
  limits: { files: 30, fileSize: 64 * 1024 * 1024 * 1024 },
});

function fixUploadName(raw) {
  const s = String(raw || '');
  try {
    const conv = Buffer.from(s, 'latin1').toString('utf8');
    if (conv && !conv.includes('\uFFFD') && Buffer.from(conv, 'utf8').toString('latin1') === s) return conv;
  } catch { /* ignore */ }
  return s;
}

function uniqueDestName(dirAbs, name) {
  let stem = name;
  let ext = '';
  const m = /^(.*?)(\.[^.]+)$/.exec(name);
  if (m) { stem = m[1]; ext = m[2]; }
  let i = 1;
  let base = name;
  while (fs.existsSync(path.join(dirAbs, base))) {
    base = `${stem} (${i})${ext}`;
    i++;
  }
  return base;
}

async function handleUpload(req, res) {
  const t = req.uploadTarget;
  const maxBytes = Math.max(1, Number(settings.data.maxUploadMB) || 4096) * 1024 * 1024;
  const overwrite = req.query.overwrite === '1' || req.body?.overwrite === '1';
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: '没有收到任何文件' });
  const results = [];
  for (const f of files) {
    const orig = fixUploadName(f.originalname);
    const clean = sanitizeName(orig) || '未命名文件';
    const cleanup = async () => { await fsp.rm(f.path, { force: true }).catch(() => {}); };
    if (f.size > maxBytes) {
      await cleanup();
      results.push({ name: clean, error: `超过单文件上限 ${settings.data.maxUploadMB} MB` });
      continue;
    }
    let finalName = clean;
    let destAbs = path.join(t.abs, finalName);
    if (!isRealInside(t.vol.path, destAbs)) {
      await cleanup();
      results.push({ name: clean, error: '非法的文件名' });
      continue;
    }
    if (fs.existsSync(destAbs)) {
      if (overwrite) {
        try { await fsp.rm(destAbs, { recursive: true, force: true }); } catch { /* ignore */ }
      } else {
        finalName = uniqueDestName(t.abs, finalName);
        destAbs = path.join(t.abs, finalName);
      }
    }
    try {
      await fsp.mkdir(t.abs, { recursive: true });
      try {
        await fsp.rename(f.path, destAbs);
      } catch (e) {
        if (e.code === 'EXDEV') {
          await fsp.copyFile(f.path, destAbs);
          await cleanup();
        } else throw e;
      }
      const relPath = t.rel ? `${t.rel}/${finalName}` : finalName;
      stats.uploads++;
      log('upload', `上传文件：${finalName}（${fmtBytes(f.size)}）`, { user: req.user.username, ip: req.ip, meta: { path: virtualOf(t.vol, relPath) } });
      results.push({ name: finalName, ok: true, size: f.size, path: virtualOf(t.vol, relPath) });
    } catch (e) {
      await cleanup();
      results.push({ name: clean, error: `保存失败：${e.message}` });
    }
  }
  res.json({ ok: results.some((r) => r.ok), results });
}

router.post('/files/upload', (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  const t = writableFromPath(req, res, req.query.path ?? '/');
  if (!t) return;
  req.uploadTarget = t;
  upload.array('files', 30)(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: '单个文件大小超出服务器允许的上限' });
      if (err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: '一次最多上传 30 个文件' });
      if (err.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ error: '上传字段不正确，请使用 files 字段' });
      return next(err);
    }
    handleUpload(req, res).catch(next);
  });
});

export default router;
