<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { store, setUser, toast } from '../../store.js';
import { api } from '../../api.js';
import Icon from '../../components/Icon.vue';

const route = useRoute();
const router = useRouter();
const drawerOpen = ref(false);

const navGroups = [
  { label: '总览', items: [{ to: '/admin', exact: true, label: '概览', icon: 'activity' }] },
  {
    label: '内容与分享',
    items: [
      { to: '/admin/volumes', label: '共享目录', icon: 'folder' },
      { to: '/admin/shares', label: '分享链接', icon: 'share' },
      { to: '/admin/sync', label: '同步任务', icon: 'sync' },
    ],
  },
  {
    label: '系统',
    items: [
      { to: '/admin/users', label: '用户管理', icon: 'users' },
      { to: '/admin/logs', label: '活动日志', icon: 'history' },
      { to: '/admin/settings', label: '系统设置', icon: 'settings' },
    ],
  },
];

const pageTitle = computed(() => route.meta.title || '管理后台');

function isActive(item) {
  if (item.exact) return route.path === item.to;
  return route.path === item.to || route.path.startsWith(item.to + '/');
}

watch(() => route.fullPath, () => { drawerOpen.value = false; });

async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  setUser(null);
  toast('已退出登录', 'info');
  router.push('/login');
}

onMounted(() => {
  document.title = `${pageTitle.value} · 管理后台 · ${store.settings.siteName}`;
});
watch(pageTitle, (t) => {
  document.title = `${t} · 管理后台 · ${store.settings.siteName}`;
});
</script>

<template>
  <div class="admin-shell">
    <aside class="admin-side" :class="{ open: drawerOpen }">
      <RouterLink to="/admin" class="side-brand">
        <svg viewBox="0 0 64 64" width="34" height="34" aria-hidden="true">
          <defs>
            <linearGradient id="admin-logo" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#4b8dfb" />
              <stop offset="1" stop-color="#2f6fed" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="19" fill="url(#admin-logo)" />
          <path d="M20 17h8v23h17v7H20z" fill="#fff" />
          <circle cx="45" cy="21" r="5.5" fill="#2b2f4a" opacity="0.78" />
        </svg>
        <span class="sb-text">
          <span class="sb-name">{{ store.settings.siteName }}</span>
          <span class="sb-sub mono">ADMIN CONSOLE</span>
        </span>
      </RouterLink>

      <nav class="side-nav" aria-label="后台导航">
        <div v-for="g in navGroups" :key="g.label" class="side-group">
          <div class="side-glabel mono">{{ g.label }}</div>
          <RouterLink
            v-for="item in g.items"
            :key="item.to"
            :to="item.to"
            class="side-link"
            :class="{ active: isActive(item) }"
          >
            <Icon :name="item.icon" :size="17" />
            <span>{{ item.label }}</span>
            <span v-if="isActive(item)" class="side-dot"></span>
          </RouterLink>
        </div>
      </nav>

      <div class="side-foot">
        <RouterLink to="/" class="side-link portal-link">
          <Icon name="external" :size="16" />
          <span>返回门户网站</span>
        </RouterLink>
        <div class="side-user">
          <span class="su-avatar">{{ (store.user?.displayName || store.user?.username || '?').slice(0, 1).toUpperCase() }}</span>
          <div class="grow" style="min-width: 0">
            <div class="ellipsis strong" style="font-size: 13px">{{ store.user?.displayName || store.user?.username }}</div>
            <div class="mono tiny" style="color: var(--muted)">{{ store.user?.role === 'admin' ? '管理员' : '普通用户' }}</div>
          </div>
          <button class="side-logout" type="button" title="退出登录" @click="logout">
            <Icon name="logout" :size="16" />
          </button>
        </div>
      </div>
    </aside>
    <div v-if="drawerOpen" class="side-mask" @click="drawerOpen = false"></div>

    <div class="admin-content">
      <header class="admin-topbar">
        <button class="btn-icon" type="button" aria-label="打开菜单" @click="drawerOpen = true">
          <Icon name="menu" :size="20" />
        </button>
        <span class="strong">{{ pageTitle }}</span>
        <RouterLink to="/" class="btn btn-sm btn-ghost" style="margin-left: auto">
          <Icon name="external" :size="14" /> 门户
        </RouterLink>
      </header>
      <main class="admin-main">
        <RouterView />
      </main>
    </div>
  </div>
</template>

<style scoped>
.admin-shell {
  min-height: 100vh;
  background: transparent;
}

.admin-side {
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  width: 204px;
  z-index: 60;
  background: #1b202c;
  color: var(--ink);
  display: flex;
  flex-direction: column;
  padding: 14px 12px;
  overflow-y: auto;
  border-right: 1px solid var(--line);
}
.admin-side::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.14); }

.side-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 4px 6px 16px;
  margin-bottom: 8px;
}
.sb-text { display: flex; flex-direction: column; line-height: 1.2; min-width: 0; }
.sb-name { font-size: 14px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #fff; }
.sb-sub { font-size: 9px; letter-spacing: 0.14em; color: var(--muted); margin-top: 3px; }

.side-nav { flex: 1 1 auto; }
.side-group { margin-bottom: 14px; }
.side-glabel {
  font-size: 10.5px;
  color: #6d7690;
  padding: 6px 10px 6px;
}
.side-link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 38px;
  padding: 0 11px;
  border-radius: 9px;
  font-size: 13.5px;
  font-weight: 500;
  color: #b3bacc;
  transition: background 0.15s, color 0.15s;
}
.side-link:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
}
.side-link.active {
  background: var(--accent);
  color: #fff;
  font-weight: 600;
}
.side-dot {
  margin-left: auto;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #fff;
  opacity: 0.85;
}

.side-foot {
  padding-top: 10px;
  border-top: 1px solid var(--line-soft);
}
.portal-link { margin-bottom: 8px; }
.side-user {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px;
  border-radius: 10px;
  background: #212736;
}
.su-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: linear-gradient(140deg, #4b8dfb, #8b5cf6);
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
  flex: 0 0 auto;
}
.side-logout {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: var(--muted);
  flex: 0 0 auto;
}
.side-logout:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
}

.admin-content {
  margin-left: 204px;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.admin-topbar {
  display: none;
  align-items: center;
  gap: 10px;
  height: 54px;
  padding: 0 14px;
  background: rgba(23, 26, 36, 0.9);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--line);
  position: sticky;
  top: 0;
  z-index: 40;
}
.admin-main {
  flex: 1 1 auto;
  padding: 30px 34px 70px;
  max-width: 1360px;
  width: 100%;
}
.side-mask { display: none; }

@media (max-width: 960px) {
  .admin-side {
    transform: translateX(-104%);
    transition: transform 0.24s var(--ease);
    width: 224px;
    box-shadow: 24px 0 50px -30px #000;
  }
  .admin-side.open { transform: none; }
  .side-mask {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 55;
    background: rgba(8, 10, 16, 0.6);
    backdrop-filter: blur(2px);
  }
  .admin-content { margin-left: 0; }
  .admin-topbar { display: flex; }
  .admin-main { padding: 20px 16px 64px; }
}
</style>
