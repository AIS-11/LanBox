import { reactive } from 'vue';
import { api } from './api.js';

export const store = reactive({
  user: null,
  isAdmin: false,
  ready: false,
  settings: {
    siteName: '蓝匣 LanBox',
    tagline: '局域网共享 · 影音中心 · 文件同步',
    allowGuest: true,
    maxUploadMB: 4096,
  },
});

export async function initApp(force = false) {
  if (store.ready && !force) return;
  try {
    const r = await api('/auth/me');
    store.user = r.user;
    store.isAdmin = !!r.isAdmin;
    store.settings = r.settings;
  } catch { /* 离线时保留默认值 */ }
  store.ready = true;
  applyTitle();
}

export function setUser(u) {
  store.user = u;
  store.isAdmin = u?.role === 'admin';
}

export function applyTitle() {
  if (typeof document !== 'undefined') document.title = store.settings.siteName || '蓝匣 LanBox';
}

/* ------------------------------ 轻提示 ------------------------------ */

export const toasts = reactive([]);
let tid = 0;

export function toast(message, type = 'info', ms = 3400) {
  const id = ++tid;
  toasts.push({ id, message, type });
  setTimeout(() => dismissToast(id), ms);
}

export function dismissToast(id) {
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}
