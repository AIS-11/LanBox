import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const LOG_DIR = path.join(DATA_DIR, 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });

export const LOG_TYPES = {
  download: '下载',
  stream: '播放',
  upload: '上传',
  file: '文件',
  login: '登录',
  share: '分享',
  sync: '同步',
  admin: '管理',
  system: '系统',
};

const ring = [];
const MAX_RING = 800;

function dayFile(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return path.join(LOG_DIR, `activity-${y}-${m}-${day}.jsonl`);
}

export function log(type, message, extra = {}) {
  const entry = { ts: Date.now(), type, message, ...extra };
  ring.push(entry);
  if (ring.length > MAX_RING) ring.shift();
  try {
    fs.appendFileSync(dayFile(entry.ts), JSON.stringify(entry) + '\n');
  } catch { /* 日志失败不影响主流程 */ }
  const t = new Date(entry.ts).toLocaleTimeString('zh-CN', { hour12: false });
  const who = [extra.user, extra.ip].filter(Boolean).join(' · ');
  console.log(`[${t}] [${type}] ${message}${who ? '  — ' + who : ''}`);
  return entry;
}

export function getLogs({ limit = 120, type = '', q = '' } = {}) {
  const kw = String(q || '').trim().toLowerCase();
  const max = Math.max(1, Math.min(500, Number(limit) || 120));
  const out = [];
  for (let i = ring.length - 1; i >= 0 && out.length < max; i--) {
    const e = ring[i];
    if (type && e.type !== type) continue;
    if (kw && !(`${e.message} ${e.user || ''} ${e.ip || ''}`.toLowerCase().includes(kw))) continue;
    out.push(e);
  }
  return out;
}
