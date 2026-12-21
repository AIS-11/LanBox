import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

export const MIME = {
  // 视频
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime',
  avi: 'video/x-msvideo', ts: 'video/mp2t', flv: 'video/x-flv', wmv: 'video/x-ms-wmv', mpg: 'video/mpeg', mpeg: 'video/mpeg', '3gp': 'video/3gpp',
  // 音频
  mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wma: 'audio/x-ms-wma', ape: 'audio/x-ape',
  // 图片
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon', heic: 'image/heic',
  // 文档 / 文本
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', log: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  xml: 'application/xml; charset=utf-8', csv: 'text/csv; charset=utf-8', yml: 'text/plain; charset=utf-8', yaml: 'text/plain; charset=utf-8',
  ini: 'text/plain; charset=utf-8', conf: 'text/plain; charset=utf-8', srt: 'text/plain; charset=utf-8', vtt: 'text/vtt; charset=utf-8',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // 压缩包 / 其他
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed', tar: 'application/x-tar', gz: 'application/gzip', iso: 'application/x-iso9660-image',
  exe: 'application/vnd.microsoft.portable-executable', apk: 'application/vnd.android.package-archive',
};

export const MEDIA_EXT = {
  video: new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'ts', 'flv', 'wmv', 'mpg', 'mpeg', '3gp']),
  audio: new Set(['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wma', 'ape']),
  image: new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico']),
};

export const SUBTITLE_EXT = new Set(['srt', 'vtt', 'ass', 'ssa']);
const ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso']);
const DOC_EXT = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'rtf', 'csv', 'json', 'xml', 'html', 'htm', 'js', 'ts', 'css', 'py', 'java', 'c', 'cpp', 'h', 'go', 'rs', 'sh', 'bat', 'ps1']);

export function extOf(name) {
  return path.extname(String(name || '')).slice(1).toLowerCase();
}

export function mimeOf(name) {
  return MIME[extOf(name)] || 'application/octet-stream';
}

export function mediaKind(name) {
  const ext = extOf(name);
  for (const k of ['video', 'audio', 'image']) if (MEDIA_EXT[k].has(ext)) return k;
  return null;
}

export function kindOf(name) {
  const ext = extOf(name);
  const mk = mediaKind(name);
  if (mk) return mk;
  if (SUBTITLE_EXT.has(ext)) return 'subtitle';
  if (ARCHIVE_EXT.has(ext)) return 'archive';
  if (DOC_EXT.has(ext)) return 'doc';
  return 'file';
}

export function isTextExt(name) {
  const ext = extOf(name);
  return ['txt', 'md', 'json', 'xml', 'csv', 'yml', 'yaml', 'ini', 'conf', 'log', 'js', 'mjs', 'ts', 'css', 'html', 'htm', 'py', 'java', 'c', 'cpp', 'h', 'go', 'rs', 'sh', 'bat', 'ps1', 'srt', 'vtt'].includes(ext);
}

export function randomId(prefix = '', len = 10) {
  return prefix + crypto.randomBytes(Math.ceil(len / 2) + 1).toString('hex').slice(0, len);
}

export function randomToken(len = 12) {
  let s = '';
  while (s.length < len) s += crypto.randomBytes(16).toString('base64url').replace(/[-_]/g, 'x');
  return s.slice(0, len);
}

export function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}

export function fmtBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  return `${n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)} ${units[i]}`;
}

/** 虚拟路径 / 挂载点规范化 */
export function normalizeVirtual(p) {
  let s = String(p ?? '/').replace(/\\/g, '/').trim();
  if (!s.startsWith('/')) s = '/' + s;
  s = s.replace(/\/+/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s;
}

export function isInside(rootAbs, abs) {
  const r = path.resolve(rootAbs);
  const a = path.resolve(abs);
  const win = process.platform === 'win32';
  const rl = win ? r.toLowerCase() : r;
  const al = win ? a.toLowerCase() : a;
  return al === rl || al.startsWith(rl.endsWith(path.sep) ? rl : rl + path.sep);
}

/** 词法 + 符号链接双重越界检查（目标可以尚不存在） */
export function isRealInside(rootAbs, abs) {
  if (!isInside(rootAbs, abs)) return false;
  try {
    const rr = fs.realpathSync(rootAbs);
    let cur = path.resolve(abs);
    while (!fs.existsSync(cur)) {
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    const rc = fs.realpathSync(cur);
    return isInside(rr, rc);
  } catch {
    return false;
  }
}

export function resolveInside(rootAbs, rel = '') {
  const root = path.resolve(rootAbs);
  const abs = path.resolve(root, String(rel || '').replace(/^[/\\]+/, ''));
  if (!isInside(root, abs)) return null;
  return abs;
}

/** 清理用户提供的文件名：去掉路径分隔符与非法字符 */
export function sanitizeName(name) {
  let s = String(name ?? '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.+$/, '');
  if (!s || s === '.' || s === '..') return '';
  return s.slice(0, 160);
}

export function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m) return 'invalid';
  let [, s, e] = m;
  if (s === '' && e === '') return 'invalid';
  let start, end;
  if (s === '') {
    const n = parseInt(e, 10);
    if (!n || n <= 0) return 'invalid';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = parseInt(s, 10);
    if (Number.isNaN(start)) return 'invalid';
    end = e === '' ? size - 1 : Math.min(parseInt(e, 10), size - 1);
  }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

export function globToRegExp(glob) {
  const g = String(glob || '').trim().replace(/\\/g, '/');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        re += '.*';
        i++;
        if (g[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', process.platform === 'win32' ? 'i' : '');
}

export const DEFAULT_IGNORE = ['*.lanbox-tmp', '.lanbox/**', 'Thumbs.db', 'desktop.ini', '.DS_Store', '~$*', '*.crdownload', '*.part'];

export function compileIgnore(patterns) {
  const list = [...DEFAULT_IGNORE, ...(Array.isArray(patterns) ? patterns : [])].filter(Boolean);
  const res = [];
  for (const p of list) {
    try { res.push(globToRegExp(p)); } catch { /* 忽略非法表达式 */ }
  }
  return res;
}

export function matchesIgnore(rel, name, regexes) {
  for (const re of regexes) if (re.test(name) || re.test(rel)) return true;
  return false;
}

export function hashFile(abs) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(abs);
    rs.on('data', (d) => h.update(d));
    rs.on('error', reject);
    rs.on('end', () => resolve(h.digest('hex')));
  });
}

/** 带进度、可取消、写临时文件后原子替换的复制，并保留修改时间 */
export async function copyFileWithMtime(src, dst, mtimeMs, onProgress, isCancelled) {
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  const tmp = dst + '.lanbox-tmp';
  try {
    await new Promise((resolve, reject) => {
      const rs = fs.createReadStream(src);
      const ws = fs.createWriteStream(tmp);
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        rs.destroy();
        ws.destroy();
        reject(err);
      };
      rs.on('data', (chunk) => {
        if (onProgress) onProgress(chunk.length);
        if (isCancelled && isCancelled()) {
          const e = new Error('CANCELED');
          e.code = 'CANCELED';
          fail(e);
        }
      });
      rs.on('error', fail);
      ws.on('error', fail);
      ws.on('finish', () => {
        if (settled) return;
        settled = true;
        resolve();
      });
      rs.pipe(ws);
    });
    try {
      await fsp.rename(tmp, dst);
    } catch (e) {
      if (['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) {
        await fsp.rm(dst, { force: true });
        await fsp.rename(tmp, dst);
      } else throw e;
    }
    const t = new Date(mtimeMs || Date.now());
    await fsp.utimes(dst, t, t).catch(() => {});
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

export function srtToVtt(input) {
  const s = String(input || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = s.split(/\n{2,}/);
  const out = ['WEBVTT', ''];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (!lines.length) continue;
    let idx = 0;
    if (/^\d+$/.test(lines[0].trim()) && lines[1] && lines[1].includes('-->')) idx = 1;
    const tl = lines[idx];
    if (!tl || !tl.includes('-->')) continue;
    out.push(tl.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2').replace(/(\d{1,2}:\d{2}),(\d{3})/g, '$1.$2').replace(/\s+/g, ' ').trim());
    for (let i = idx + 1; i < lines.length; i++) out.push(lines[i]);
    out.push('');
  }
  return out.join('\n');
}

/** 汇总局域网 IPv4 地址，物理网卡优先 */
export function getLanIps() {
  const out = [];
  let nets = {};
  try { nets = os.networkInterfaces(); } catch { return out; }
  const virtualName = /(vmware|virtualbox|vethernet|hyper-v|wsl|docker|loopback|tap|tun|zerotier|tailscale|bluetooth)/i;
  for (const [name, list] of Object.entries(nets)) {
    for (const n of list || []) {
      if (n.family !== 'IPv4' || n.internal) continue;
      out.push({ name, address: n.address, virtual: virtualName.test(name) });
    }
  }
  out.sort((a, b) => Number(a.virtual) - Number(b.virtual) || (a.address.startsWith('192.168.') ? -1 : 0) - (b.address.startsWith('192.168.') ? -1 : 0));
  return out;
}
