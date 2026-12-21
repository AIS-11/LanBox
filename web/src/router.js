import { createRouter, createWebHistory } from 'vue-router';
import { store, initApp } from './store.js';
import PortalLayout from './components/PortalLayout.vue';
import HomeView from './views/HomeView.vue';
import FilesView from './views/FilesView.vue';
import MediaView from './views/MediaView.vue';
import PlayerView from './views/PlayerView.vue';
import ShareView from './views/ShareView.vue';
import LoginView from './views/LoginView.vue';
import AdminLayout from './views/admin/AdminLayout.vue';
import AdminDashboard from './views/admin/AdminDashboard.vue';
import AdminVolumes from './views/admin/AdminVolumes.vue';
import AdminShares from './views/admin/AdminShares.vue';
import AdminUsers from './views/admin/AdminUsers.vue';
import AdminSync from './views/admin/AdminSync.vue';
import AdminLogs from './views/admin/AdminLogs.vue';
import AdminSettings from './views/admin/AdminSettings.vue';

const routes = [
  {
    path: '/',
    component: PortalLayout,
    children: [
      { path: '', name: 'home', component: HomeView },
      { path: 'files', name: 'files', component: FilesView },
      { path: 'media', name: 'media', component: MediaView },
    ],
  },
  { path: '/play', name: 'play', component: PlayerView },
  { path: '/s/:token', name: 'share', component: ShareView },
  { path: '/login', name: 'login', component: LoginView },
  {
    path: '/admin',
    component: AdminLayout,
    meta: { admin: true },
    children: [
      { path: '', name: 'admin-dashboard', component: AdminDashboard, meta: { title: '概览' } },
      { path: 'volumes', name: 'admin-volumes', component: AdminVolumes, meta: { title: '共享目录' } },
      { path: 'shares', name: 'admin-shares', component: AdminShares, meta: { title: '分享链接' } },
      { path: 'sync', name: 'admin-sync', component: AdminSync, meta: { title: '同步任务' } },
      { path: 'users', name: 'admin-users', component: AdminUsers, meta: { title: '用户管理' } },
      { path: 'logs', name: 'admin-logs', component: AdminLogs, meta: { title: '活动日志' } },
      { path: 'settings', name: 'admin-settings', component: AdminSettings, meta: { title: '系统设置' } },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, saved) {
    if (saved) return saved;
    if (to.name === 'files' && to.query.path !== from.query.path) return { top: 0 };
    return { top: 0 };
  },
});

router.beforeEach(async (to) => {
  if (!store.ready) await initApp();
  if (to.meta.admin) {
    if (!store.user) return { path: '/login', query: { redirect: to.fullPath } };
    if (!store.isAdmin) return { path: '/' };
  }
  if (to.name === 'login' && store.user) return { path: store.isAdmin ? '/admin' : '/' };
  return true;
});
