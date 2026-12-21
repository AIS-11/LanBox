import fsp from 'node:fs/promises';
import path from 'node:path';

const cache = new Map();
const MAX_FILES = 60000;

export function clearVolumeStats(id) {
  if (id) cache.delete(id);
  else cache.clear();
}

export async function getVolumeStats(vol, maxAgeMs = 45000) {
  const c = cache.get(vol.id);
  if (c && c.path === vol.path && Date.now() - c.at < maxAgeMs) return c;
  const root = path.resolve(vol.path);
  const out = { at: Date.now(), path: vol.path, files: 0, dirs: 0, size: 0, exists: true, truncated: false };
  try {
    const st = await fsp.stat(root);
    if (!st.isDirectory()) { out.exists = false; cache.set(vol.id, out); return out; }
  } catch {
    out.exists = false;
    cache.set(vol.id, out);
    return out;
  }
  const stack = [''];
  let seen = 0;
  while (stack.length) {
    const rel = stack.pop();
    let entries;
    try { entries = await fsp.readdir(rel ? path.join(root, rel) : root, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const childRel = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        out.dirs++;
        stack.push(childRel);
      } else if (e.isFile()) {
        out.files++;
        seen++;
        try { const s = await fsp.stat(path.join(root, childRel)); out.size += s.size; } catch { /* ignore */ }
        if (seen >= MAX_FILES) { out.truncated = true; break; }
      }
    }
    if (out.truncated) break;
  }
  cache.set(vol.id, out);
  return out;
}
