<script setup>
import { computed, ref, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { store, setUser, toast } from '../store.js';
import { api } from '../api.js';
import Icon from './Icon.vue';

const router = useRouter();
const route = useRoute();
const drawerOpen = ref(false);
const searchInput = ref('');

onMounted(() => {
  document.title = store.settings.siteName || '蓝匣 LanBox';
});

const navItems = computed(() => [
  { name: 'home', label: '首页', to: '/', icon: 'home' },
  { name: 'files', label: '文件库', to: '/files', icon: 'folder' },
  { name: 'media', label: '影音库', to: '/media', icon: 'film' },
]);

function isActive(item) {
  if (item.name === 'home') return route.name === 'home';
  return route.path === item.to || route.path.startsWith(item.to + '/');
}

const lanUrl = `${window.location.host}`;
const initial = computed(() => (store.user?.displayName || store.user?.username || '?').slice(0, 1).toUpperCase());

function goSearch() {
  const q = searchInput.value.trim();
  if (!q) return;
  router.push({ path: '/files', query: { q } });
}

async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  setUser(null);
  toast('已退出登录', 'info');
  if (route.meta.admin) router.push('/');
}
</script>

<template>
  <div class="shell">
    <aside class="side" :class="{ open: drawerOpen }">
      <RouterLink to="/" class="side-brand" :title="store.settings.siteName">
        <span class="brand-logo" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="18" height="18">
            <path d="M8 7h5v13h9v5H8z" fill="#fff" />
          </svg>
        </span>
        <span class="brand-name">{{ store.settings.siteName }}</span>
      </RouterLink>

      <nav class="side-nav" aria-label="主导航">
        <RouterLink
          v-for="item in navItems"
          :key="item.name"
          :to="item.to"
          class="side-item"
          :class="{ active: isActive(item) }"
        >
          <Icon :name="item.icon" :size="17" />
          <span>{{ item.label }}</span>
        </RouterLink>
        <RouterLink v-if="store.isAdmin" to="/admin" class="side-item side-admin">
          <Icon name="shield" :size="17" />
          <span>管理后台</span>
        </RouterLink>
      </nav>

      <div class="side-foot">
        <div class="lan-box">
          <div class="lan-label">局域网地址</div>
          <div class="lan-addr mono">{{ lanUrl }}</div>
        </div>
        <div v-if="store.user" class="side-user">
          <span class="su-avatar">{{ initial }}</span>
          <div class="grow" style="min-width: 0">
            <div class="su-name ellipsis">{{ store.user.displayName || store.user.username }}</div>
            <div class="su-role">{{ store.user.role === 'admin' ? '管理员' : '普通用户' }}</div>
          </div>
          <button class="btn-icon" type="button" title="退出登录" @click="logout">
            <Icon name="logout" :size="16" />
          </button>
        </div>
        <RouterLink v-else :to="{ path: '/login', query: { redirect: route.fullPath } }" class="btn btn-primary btn-sm btn-block">
          <Icon name="login" :size="15" />
          <span>登录</span>
        </RouterLink>
      </div>
    </aside>
    <div v-if="drawerOpen" class="side-mask" @click="drawerOpen = false"></div>

    <div class="main">
      <header class="topbar">
        <button class="btn-icon menu-btn" type="button" aria-label="打开菜单" @click="drawerOpen = true">
          <Icon name="menu" :size="19" />
        </button>
        <form class="topbar-search" @submit.prevent="goSearch">
          <Icon name="search" :size="15" />
          <input v-model="searchInput" class="search-input" type="search" placeholder="搜索文件、影片…" aria-label="搜索" />
        </form>
        <div class="topbar-right">
          <span class="run-pill"><span class="live-dot"></span><span class="run-text">服务运行中</span></span>
          <span class="topbar-ip mono">{{ lanUrl }}</span>
          <span v-if="store.user" class="tu-avatar" :title="store.user.displayName || store.user.username">{{ initial }}</span>
          <RouterLink v-else :to="{ path: '/login', query: { redirect: route.fullPath } }" class="btn btn-sm btn-primary">登录</RouterLink>
        </div>
      </header>

      <main class="content">
        <RouterView />
      </main>

      <footer class="main-foot">
        <span>{{ store.settings.siteName }} · {{ store.settings.tagline }}</span>
        <span class="mono">LAN ONLY · © {{ new Date().getFullYear() }}</span>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  min-height: 100vh;
}

/* 侧边栏 */
.side {
  position: sticky;
  top: 0;
  height: 100vh;
  flex: 0 0 204px;
  width: 204px;
  background: #1b202c;
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  padding: 14px 12px;
  z-index: 60;
}
.side-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 4px 6px 16px;
  min-width: 0;
}
.brand-logo {
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: linear-gradient(140deg, #4b8dfb, #2f6fed);
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  box-shadow: 0 6px 16px -8px rgba(59, 130, 246, 0.9);
}
.brand-name {
  font-size: 14px;
  font-weight: 700;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.side-nav {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1 1 auto;
}
.side-item {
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
.side-item:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
}
.side-item.active {
  background: var(--accent);
  color: #fff;
  font-weight: 600;
  box-shadow: 0 10px 22px -14px rgba(59, 130, 246, 0.9);
}
.side-admin {
  margin-top: 8px;
  border: 1px dashed rgba(255, 255, 255, 0.12);
}

.side-foot {
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.lan-box {
  background: #212736;
  border: 1px solid var(--line-soft);
  border-radius: 9px;
  padding: 8px 10px;
}
.lan-label {
  font-size: 11px;
  color: var(--muted);
}
.lan-addr {
  font-size: 12.5px;
  color: var(--ink-2);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.side-user {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px;
  border-radius: 10px;
  background: #212736;
  min-width: 0;
}
.su-avatar,
.tu-avatar {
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
.su-name { font-size: 13px; font-weight: 600; }
.su-role { font-size: 11px; color: var(--muted); }

/* 主区 */
.main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 58px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 20px;
  background: rgba(23, 26, 36, 0.86);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--line);
}
.menu-btn { display: none; }
.topbar-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  flex: 0 1 360px;
  padding: 0 12px;
  border-radius: 999px;
  background: #1f2432;
  border: 1px solid var(--line);
  color: var(--muted);
}
.search-input {
  flex: 1 1 auto;
  min-width: 0;
  background: none;
  border: none;
  outline: none;
  font-size: 13px;
  color: var(--ink);
}
.search-input::-webkit-search-cancel-button { display: none; }
.topbar-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.run-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(59, 130, 246, 0.16);
  color: #7caeff;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.topbar-ip {
  font-size: 12.5px;
  color: var(--ink-2);
  white-space: nowrap;
}

.content {
  flex: 1 1 auto;
  padding: 20px 20px 28px;
  width: 100%;
  max-width: 1480px;
}
.main-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px;
  border-top: 1px solid var(--line-soft);
  font-size: 12px;
  color: var(--muted);
  flex-wrap: wrap;
}
.side-mask { display: none; }

@media (max-width: 960px) {
  .side {
    position: fixed;
    left: 0;
    top: 0;
    bottom: 0;
    transform: translateX(-103%);
    transition: transform 0.24s var(--ease);
    width: 220px;
    flex: 0 0 220px;
    box-shadow: 24px 0 50px -30px #000;
  }
  .side.open { transform: none; }
  .side-mask {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 55;
    background: rgba(8, 10, 16, 0.6);
    backdrop-filter: blur(2px);
  }
  .menu-btn { display: inline-flex; }
  .topbar { padding: 0 12px; gap: 8px; }
  .topbar-search { flex: 1 1 auto; }
  .topbar-ip { display: none; }
  .content { padding: 14px 12px 24px; }
}
@media (max-width: 560px) {
  .run-text { display: none; }
  .run-pill { padding: 0 8px; }
  .main-foot { justify-content: center; }
}
</style>
