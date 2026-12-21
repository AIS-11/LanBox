export function formatBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  return `${n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)} ${units[i]}`;
}

const pad = (n) => String(n).padStart(2, '0');

export function formatDate(ts, withTime = true) {
  if (!ts) return '—';
  const d = new Date(ts);
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}

export function formatClock(ts) {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function timeAgo(ts) {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  if (diff < 0) return formatDate(ts);
  if (diff < 60e3) return '刚刚';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`;
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小时前`;
  if (diff < 7 * 86400e3) return `${Math.floor(diff / 86400e3)} 天前`;
  return formatDate(ts, false);
}

export function formatDuration(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatSpeed(bytesPerSec) {
  if (!bytesPerSec || bytesPerSec < 1) return '—';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function extOf(name) {
  const i = String(name || '').lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function kindLabel(kind, ext = '') {
  const map = { folder: '文件夹', video: '视频', audio: '音频', image: '图片', subtitle: '字幕', archive: '压缩包', doc: ext ? ext.toUpperCase() : '文档', file: ext ? ext.toUpperCase() : '文件' };
  return map[kind] || (ext ? ext.toUpperCase() : '文件');
}

export function streamUrl(path) {
  return `/api/stream?path=${encodeURIComponent(path)}`;
}
export function downloadUrl(path) {
  return `/api/download?path=${encodeURIComponent(path)}`;
}
export function zipUrl(path) {
  return `/api/zip?path=${encodeURIComponent(path)}`;
}

export function playUrl(path) {
  return `/play?path=${encodeURIComponent(path)}`;
}
export function filesUrl(path) {
  return path && path !== '/' ? `/files?path=${encodeURIComponent(path)}` : '/files';
}

/* 根据文件名生成稳定的封面渐变，保证媒体卡片视觉丰富且一致 */
const PALETTES = [
  ['#1f2937', '#0e7490'],
  ['#3b1f2b', '#c2410c'],
  ['#14213d', '#b45309'],
  ['#1b4332', '#4d9a7a'],
  ['#2b2d42', '#6d7b99'],
  ['#3d0c11', '#d1603d'],
  ['#1d3557', '#7fb3c8'],
  ['#432818', '#b08968'],
  ['#0b132b', '#3f8f8c'],
  ['#2d1e2f', '#c9a66b'],
  ['#203731', '#d97706'],
  ['#2a1b3d', '#7c5cbf'],
];

export function artFor(name = '') {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const p = PALETTES[h % PALETTES.length];
  return {
    bg: `linear-gradient(135deg, ${p[0]} 0%, ${p[1]} 100%)`,
    dark: p[0],
    light: p[1],
    index: (h % 90) + 10,
    initial: (name.replace(/\.[^.]+$/, '').trim()[0] || '·').toUpperCase(),
  };
}

export function mediaInitial(name = '') {
  const s = String(name).replace(/\.[^.]+$/, '').trim();
  return (s[0] || '·').toUpperCase();
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 降级处理 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function absoluteUrl(path) {
  return `${window.location.origin}${path}`;
}

export function debounce(fn, ms = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function triggerDownload(url) {
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
