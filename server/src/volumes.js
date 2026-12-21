import { volumes, settings } from './store.js';
import { normalizeVirtual } from './util.js';

export function listVolumes() {
  return volumes.data.items;
}

export function normalizeMount(m) {
  let s = normalizeVirtual(m);
  if (s !== '/') s = s.replace(/\/+$/, '');
  return s;
}

export function virtualOf(vol, rel = '') {
  const m = normalizeMount(vol.mount);
  const r = String(rel || '').replace(/^\/+/, '');
  if (!r) return m;
  return (m === '/' ? '' : m) + '/' + r;
}

export function canAccess(vol, user) {
  if (!vol) return false;
  if (user?.role === 'admin') return true;
  if (vol.access === 'public') return !!user || !!settings.data.allowGuest;
  if (vol.access === 'users') return !!user;
  if (vol.access === 'private') return !!user && ((vol.allowedUsers || []).includes(user.id) || user.role === 'admin');
  return false;
}

export function canWrite(vol, user) {
  if (!canAccess(vol, user)) return false;
  if (user?.role === 'admin') return true;
  return !!user && !!vol.write;
}

export function visibleVolumes(user) {
  return listVolumes().filter((v) => canAccess(v, user));
}

/** 虚拟路径 → { vol, rel, path, mount } */
export function resolveVirtual(vpath) {
  const norm = normalizeVirtual(vpath);
  let best = null;
  for (const v of listVolumes()) {
    const m = normalizeMount(v.mount);
    const hit = m === '/' ? true : norm === m || norm.startsWith(m + '/');
    if (!hit) continue;
    if (!best || m.length > best.mount.length) best = { vol: v, mount: m };
  }
  if (!best) return null;
  let rel = '';
  if (best.mount !== '/') rel = norm.slice(best.mount.length).replace(/^\/+/, '');
  else rel = norm.slice(1);
  return { vol: best.vol, rel, path: norm, mount: best.mount };
}

export function publicVolume(vol, user) {
  return {
    id: vol.id,
    name: vol.name,
    mount: normalizeMount(vol.mount),
    description: vol.description || '',
    access: vol.access,
    write: canWrite(vol, user),
    media: !!vol.media,
    allowedUsers: vol.access === 'private' && user?.role === 'admin' ? vol.allowedUsers || [] : undefined,
  };
}
