import fsp from 'node:fs/promises';
import path from 'node:path';
import { mediaIndex } from './store.js';
import { listVolumes, virtualOf, canAccess } from './volumes.js';
import { mediaKind, extOf } from './util.js';
import { log } from './log.js';

const SCAN_LIMIT = 30000;
const scanState = { scanning: false, volumeId: null, volumeName: '', startedAt: null, queue: [] };

export function getScanStatus() {
  return scanState.scanning
    ? { scanning: true, volumeId: scanState.volumeId, volumeName: scanState.volumeName, startedAt: scanState.startedAt, queued: scanState.queue.length }
    : { scanning: false, queued: 0 };
}

export async function scanVolume(vol) {
  if (!vol.media) {
    delete mediaIndex.data.volumes[vol.id];
    mediaIndex.save();
    return;
  }
  const root = path.resolve(vol.path);
  let st;
  try { st = await fsp.stat(root); } catch { st = null; }
  if (!st || !st.isDirectory()) {
    delete mediaIndex.data.volumes[vol.id];
    mediaIndex.save();
    return;
  }
  const items = [];
  let truncated = false;
  const stack = [''];
  while (stack.length) {
    if (items.length >= SCAN_LIMIT) { truncated = true; break; }
    const rel = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(rel ? path.join(root, rel) : root, { withFileTypes: true });
    } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.isSymbolicLink()) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { stack.push(r); continue; }
      if (!e.isFile()) continue;
      const kind = mediaKind(e.name);
      if (!kind) continue;
      try {
        const s = await fsp.stat(path.join(root, r));
        items.push({ rel: r, name: e.name, ext: extOf(e.name), kind, size: s.size, mtimeMs: Math.round(s.mtimeMs) });
        if (items.length >= SCAN_LIMIT) { truncated = true; break; }
      } catch { /* 跳过读取失败的文件 */ }
    }
  }
  mediaIndex.data.volumes[vol.id] = { path: vol.path, scannedAt: Date.now(), items, truncated };
  mediaIndex.data.builtAt = Date.now();
  mediaIndex.save();
  log('system', `影音索引完成：${vol.name}，共 ${items.length} 个媒体文件${truncated ? '（已达上限）' : ''}`);
}

async function runQueue() {
  if (scanState.scanning) return;
  while (scanState.queue.length) {
    const job = scanState.queue.shift();
    scanState.scanning = true;
    scanState.volumeId = job.id;
    scanState.volumeName = job.name;
    scanState.startedAt = Date.now();
    try {
      const vol = listVolumes().find((v) => v.id === job.id);
      if (vol) await scanVolume(vol);
    } catch (e) {
      log('system', `扫描影音库失败：${job.name} — ${e.message}`);
    } finally {
      scanState.scanning = false;
      scanState.volumeId = null;
      scanState.volumeName = '';
    }
  }
}

/** 触发后台扫描（不阻塞请求）；volumeId 为空表示全部媒体目录 */
export function triggerScan(volumeId = null) {
  const vols = listVolumes().filter((v) => v.media && (!volumeId || v.id === volumeId));
  for (const v of vols) {
    if (!scanState.queue.some((j) => j.id === v.id) && scanState.volumeId !== v.id) {
      scanState.queue.push({ id: v.id, name: v.name });
    }
  }
  runQueue();
  return { queued: scanState.queue.length + (scanState.scanning ? 1 : 0) };
}

export async function scanAllNow(volumeId = null) {
  const vols = listVolumes().filter((v) => v.media && (!volumeId || v.id === volumeId));
  scanState.scanning = true;
  try {
    for (const v of vols) {
      scanState.volumeId = v.id;
      scanState.volumeName = v.name;
      scanState.startedAt = Date.now();
      await scanVolume(v);
    }
  } finally {
    scanState.scanning = false;
    scanState.volumeId = null;
    scanState.volumeName = '';
  }
}

/** 启动时补齐缺失或目录已变更的索引 */
export async function runStartupScan() {
  for (const v of listVolumes()) {
    if (!v.media) continue;
    const idx = mediaIndex.data.volumes[v.id];
    if (!idx || idx.path !== v.path) {
      try { await scanVolume(v); } catch (e) { log('system', `影音索引失败：${v.name} — ${e.message}`); }
    }
  }
}

export function countVolumeMedia(volId) {
  const idx = mediaIndex.data.volumes[volId];
  if (!idx) return null;
  const counts = { video: 0, audio: 0, image: 0, total: idx.items.length };
  for (const it of idx.items) counts[it.kind] = (counts[it.kind] || 0) + 1;
  return counts;
}

export function getMediaIndexSnapshot() {
  const out = [];
  for (const v of listVolumes()) {
    if (!v.media) continue;
    const idx = mediaIndex.data.volumes[v.id];
    out.push({ volumeId: v.id, volumeName: v.name, indexed: !!idx, scannedAt: idx?.scannedAt || null, truncated: !!idx?.truncated, counts: countVolumeMedia(v.id) || { video: 0, audio: 0, image: 0, total: 0 } });
  }
  return out;
}

export async function queryMedia(user, { kind = 'video', volumeId = '', q = '', sort = 'recent', limit = 400 } = {}) {
  const visible = listVolumes().filter((v) => v.media && canAccess(v, user));
  for (const v of visible) {
    if (!mediaIndex.data.volumes[v.id]) {
      try { await scanVolume(v); } catch { /* ignore */ }
    }
  }
  const counts = { video: 0, audio: 0, image: 0 };
  let items = [];
  const kw = String(q || '').trim().toLowerCase();
  for (const v of visible) {
    const idx = mediaIndex.data.volumes[v.id];
    if (!idx) continue;
    for (const it of idx.items) {
      counts[it.kind] = (counts[it.kind] || 0) + 1;
      if (volumeId && v.id !== volumeId) continue;
      if (it.kind !== kind) continue;
      if (kw && !it.name.toLowerCase().includes(kw)) continue;
      items.push({ ...it, volumeId: v.id, volumeName: v.name, virtualPath: virtualOf(v, it.rel) });
    }
  }
  if (sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  else if (sort === 'size') items.sort((a, b) => b.size - a.size);
  else items.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  const total = items.length;
  items = items.slice(0, Math.max(1, Math.min(1000, Number(limit) || 400)));
  return { items, total, counts };
}
