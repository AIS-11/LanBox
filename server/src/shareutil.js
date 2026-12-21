import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { shares, volumes } from './store.js';
import { getSecret } from './auth.js';
import { normalizeMount, virtualOf } from './volumes.js';
import { extOf, mediaKind } from './util.js';

export function findShareByToken(token) {
  return shares.data.items.find((s) => s.token === token) || null;
}

export function shareGrant(share) {
  return crypto.createHmac('sha256', getSecret()).update(`share|${share.id}|${share.passwordHash || ''}`).digest('base64url').slice(0, 24);
}

export function isShareExpired(share) {
  return !!(share.expiresAt && share.expiresAt < Date.now());
}

/** 分享目标信息（不校验授权） */
export function resolveShareTarget(share) {
  const vol = volumes.data.items.find((v) => v.id === share.volumeId);
  if (!vol) return { error: 'NOT_FOUND' };
  const root = path.resolve(vol.path);
  const rel = String(share.rel || '').replace(/^\/+|\/+$/g, '');
  const abs = rel ? path.resolve(root, rel) : root;
  let st = null;
  try { st = fs.statSync(abs); } catch { st = null; }
  if (!st) return { error: 'MISSING', vol };
  const isDir = st.isDirectory();
  const name = rel ? path.basename(rel) : vol.name;
  return {
    vol,
    root,
    rel,
    abs,
    isDir,
    name,
    size: st.size,
    mtimeMs: Math.round(st.mtimeMs),
    kind: isDir ? 'folder' : mediaKind(name) || extOf(name) || 'file',
    label: share.label || name,
    virtualPath: virtualOf(vol, rel),
  };
}

export function publicShareTarget(share) {
  const t = resolveShareTarget(share);
  if (t.error) return { error: t.error };
  return {
    token: share.token,
    label: t.label,
    volumeName: t.vol.name,
    rootVirtualPath: normalizeMount(t.vol.mount),
    expiresAt: share.expiresAt || null,
    createdAt: share.createdAt,
    isDir: t.isDir,
    name: t.name,
    size: t.isDir ? 0 : t.size,
    kind: t.kind,
    virtualPath: t.virtualPath,
  };
}
