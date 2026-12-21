<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api.js';
import { store } from '../store.js';
import { filesUrl, formatBytes, playUrl, streamUrl, timeAgo } from '../utils.js';
import Icon from '../components/Icon.vue';

const router = useRouter();
const volumes = ref([]);
const recent = ref([]);
const counts = ref({ video: 0, audio: 0, image: 0 });
const loading = ref(true);

onMounted(async () => {
  try {
    const [vRes, vids, auds, imgs] = await Promise.all([
      api('/volumes'),
      api('/media?kind=video&limit=6&sort=recent'),
      api('/media?kind=audio&limit=6&sort=recent'),
      api('/media?kind=image&limit=6&sort=recent'),
    ]);
    volumes.value = vRes.volumes || [];
    counts.value = {
      video: vids.counts?.video || 0,
      audio: auds.counts?.audio || 0,
      image: imgs.counts?.image || 0,
    };
    const all = [...vids.items, ...auds.items, ...imgs.items].sort((a, b) => b.mtimeMs - a.mtimeMs);
    recent.value = all.slice(0, 6);
  } catch { /* 保持空状态 */ } finally {
    loading.value = false;
  }
});

const mediaTotal = computed(() => counts.value.video + counts.value.audio + counts.value.image);
const pct = (n) => (mediaTotal.value ? Math.max(4, Math.round((n / mediaTotal.value) * 100)) : 0);
const publicCount = computed(() => volumes.value.filter((v) => v.access === 'public').length);

const stats = computed(() => [
  {
    label: '共享目录',
    value: volumes.value.length,
    unit: '个',
    tone: 'blue',
    bar: 100,
    sub: `公开 ${publicCount.value} 个 · 其余需登录或授权`,
    icon: 'folder',
  },
  {
    label: '影音文件',
    value: mediaTotal.value,
    unit: '项',
    tone: 'purple',
    bar: 100,
    sub: `视频 ${counts.value.video} · 音乐 ${counts.value.audio} · 图片 ${counts.value.image}`,
    icon: 'film',
  },
  {
    label: '影片',
    value: counts.value.video,
    unit: '部',
    tone: 'orange',
    bar: pct(counts.value.video),
    sub: '点击即可在线播放，支持断点续播',
    icon: 'playCircle',
  },
  {
    label: '图片',
    value: counts.value.image,
    unit: '张',
    tone: 'green',
    bar: pct(counts.value.image),
    sub: '支持相册预览与打包下载',
    icon: 'image',
  },
]);

const quickActions = computed(() => {
  const list = [
    { label: '快速上传', icon: 'upload', tone: 'green', to: '/files' },
    { label: '打开影音库', icon: 'playCircle', tone: 'blue', to: '/media' },
  ];
  if (store.isAdmin) {
    list.push({ label: '新建分享', icon: 'share', tone: 'purple', to: '/admin/shares' });
    list.push({ label: '新建同步', icon: 'sync', tone: 'orange', to: '/admin/sync' });
  } else {
    list.push({ label: '浏览文件库', icon: 'folder', tone: 'purple', to: '/files' });
    list.push({ label: '最近添加', icon: 'clock', tone: 'orange', to: '/media' });
  }
  return list;
});

const kindIcon = { video: 'film', audio: 'music', image: 'image' };
const kindLabel = { video: '视频', audio: '音乐', image: '图片' };
const accessLabel = { public: '公开', users: '登录可见', private: '指定成员' };
const accessClass = { public: 'tag-public', users: 'tag-users', private: 'tag-private' };

function openVolume(v) {
  router.push(filesUrl(v.mount));
}
function openMedia(item) {
  if (item.kind === 'image') router.push({ path: '/media', query: { kind: 'image', focus: item.virtualPath } });
  else router.push(playUrl(item.virtualPath));
}
</script>

<template>
  <div class="dash">
    <div class="page-head">
      <div>
        <h1>仪表盘</h1>
        <p class="sub">{{ store.settings.tagline }} · 数据全部留在本机与局域网内</p>
      </div>
      <div class="row gap-8 wrap">
        <RouterLink to="/files" class="btn">
          <Icon name="folder" :size="15" /> 浏览文件
        </RouterLink>
        <RouterLink to="/media" class="btn btn-primary">
          <Icon name="playCircle" :size="15" /> 打开影音库
        </RouterLink>
      </div>
    </div>

    <div class="stat-grid">
      <article v-for="s in stats" :key="s.label" class="stat sc">
        <div class="sc-top">
          <span class="sc-ico" :class="s.tone"><Icon :name="s.icon" :size="17" /></span>
          <span class="sc-label">{{ s.label }}</span>
        </div>
        <div class="sc-value">
          {{ s.value }}<span class="sc-unit">{{ s.unit }}</span>
        </div>
        <div class="sc-bar"><span :class="s.tone" :style="{ width: (loading ? 0 : s.bar) + '%' }"></span></div>
        <div class="sc-sub">{{ s.sub }}</div>
      </article>
    </div>

    <div class="dash-grid">
      <section class="card panel">
        <div class="panel-head">
          <h2>最近影音</h2>
          <RouterLink to="/media" class="more">
            全部 <Icon name="arrowRight" :size="14" />
          </RouterLink>
        </div>

        <div v-if="loading" class="act-list">
          <div v-for="i in 4" :key="i" class="act-row">
            <span class="skel" style="width: 34px; height: 34px; border-radius: 9px"></span>
            <span class="skel grow" style="height: 12px; max-width: 220px"></span>
          </div>
        </div>

        <ul v-else-if="recent.length" class="act-list">
          <li v-for="item in recent" :key="item.virtualPath" class="act-row" tabindex="0" role="button" @click="openMedia(item)" @keydown.enter="openMedia(item)">
            <span class="act-ico" :class="item.kind"><Icon :name="kindIcon[item.kind]" :size="16" /></span>
            <div class="act-main">
              <div class="act-name ellipsis">{{ item.name }}</div>
              <div class="act-meta">
                <span>{{ kindLabel[item.kind] }}</span>
                <span class="dot">·</span>
                <span class="ellipsis">{{ item.volumeName || '媒体库' }}</span>
                <span class="dot">·</span>
                <span>{{ timeAgo(item.mtimeMs) }}</span>
              </div>
            </div>
            <span class="act-size mono">{{ formatBytes(item.size) }}</span>
            <Icon name="chevronRight" :size="15" class="act-arrow" />
          </li>
        </ul>

        <div v-else class="empty">
          <div class="empty-icon"><Icon name="film" :size="24" /></div>
          <h3>影音库还是空的</h3>
          <p>在共享目录里放入视频、音乐或图片，并在挂载时开启「纳入影音库」，它们就会出现在这里。</p>
        </div>
      </section>

      <aside class="card panel">
        <div class="panel-head">
          <h2>共享目录</h2>
          <RouterLink to="/files" class="more">
            全部 <Icon name="arrowRight" :size="14" />
          </RouterLink>
        </div>

        <div v-if="loading" class="act-list">
          <div v-for="i in 3" :key="i" class="act-row">
            <span class="skel" style="width: 34px; height: 34px; border-radius: 9px"></span>
            <span class="skel grow" style="height: 12px; max-width: 140px"></span>
          </div>
        </div>

        <ul v-else-if="volumes.length" class="act-list">
          <li v-for="v in volumes" :key="v.id" class="act-row" tabindex="0" role="button" @click="openVolume(v)" @keydown.enter="openVolume(v)">
            <span class="act-ico folder"><Icon name="folder" :size="16" /></span>
            <div class="act-main">
              <div class="act-name ellipsis">{{ v.name }}</div>
              <div class="act-meta mono ellipsis">{{ v.mount }}</div>
            </div>
            <span class="tag" :class="accessClass[v.access]">{{ accessLabel[v.access] }}</span>
          </li>
        </ul>

        <div v-else class="empty">
          <div class="empty-icon"><Icon name="folder" :size="24" /></div>
          <h3>还没有挂载目录</h3>
          <p>管理员可在「管理后台 → 共享目录」把本机文件夹挂载到网页路径。</p>
          <RouterLink v-if="store.isAdmin" to="/admin/volumes" class="btn btn-sm btn-primary mt-8">去挂载</RouterLink>
        </div>
      </aside>
    </div>

    <section class="card quick">
      <button v-for="q in quickActions" :key="q.label" class="quick-item" type="button" @click="router.push(q.to)">
        <span class="q-ico" :class="q.tone"><Icon :name="q.icon" :size="18" /></span>
        <span class="q-label">{{ q.label }}</span>
      </button>
    </section>
  </div>
</template>

<style scoped>
.dash { display: flex; flex-direction: column; gap: 16px; }
.page-head { margin-bottom: 2px; }

/* 统计卡 */
.sc { padding: 14px 16px 15px; }
.sc-top { display: flex; align-items: center; gap: 8px; }
.sc-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.sc-ico.blue { background: var(--accent-soft); color: #7caeff; }
.sc-ico.purple { background: var(--purple-soft); color: #a78bfa; }
.sc-ico.orange { background: var(--orange-soft); color: #fbbf24; }
.sc-ico.green { background: var(--green-soft); color: #4ade80; }
.sc-label { font-size: 12.5px; font-weight: 600; color: var(--ink-2); }
.sc-value {
  font-size: 27px;
  font-weight: 700;
  line-height: 1.2;
  margin-top: 10px;
  color: #fff;
  letter-spacing: -0.01em;
}
.sc-unit { font-size: 12px; font-weight: 500; color: var(--muted); margin-left: 4px; }
.sc-bar {
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  margin-top: 10px;
  overflow: hidden;
}
.sc-bar > span {
  display: block;
  height: 100%;
  border-radius: 999px;
  transition: width 0.6s var(--ease);
}
.sc-bar > span.blue { background: linear-gradient(90deg, #60a5fa, #3b82f6); }
.sc-bar > span.purple { background: linear-gradient(90deg, #a78bfa, #8b5cf6); }
.sc-bar > span.orange { background: linear-gradient(90deg, #fbbf24, #f59e0b); }
.sc-bar > span.green { background: linear-gradient(90deg, #4ade80, #22c55e); }
.sc-sub { font-size: 11.5px; color: var(--muted); margin-top: 8px; }

/* 两栏 */
.dash-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.panel { padding: 4px 6px 6px; }
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 12px 10px;
}
.panel-head h2 { font-size: 14.5px; font-weight: 700; }
.more {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: var(--muted);
  transition: color 0.15s;
}
.more:hover { color: var(--accent-ink); }

.act-list { display: flex; flex-direction: column; }
.act-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 9px;
  cursor: pointer;
  outline: none;
  transition: background 0.14s;
  min-width: 0;
}
.act-row:hover { background: rgba(255, 255, 255, 0.05); }
.act-row:focus-visible { background: rgba(255, 255, 255, 0.06); box-shadow: inset 0 0 0 1px var(--accent); }
.act-ico {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.act-ico.video { background: var(--orange-soft); color: #fbbf24; }
.act-ico.audio { background: var(--green-soft); color: #4ade80; }
.act-ico.image { background: var(--accent-soft); color: #7caeff; }
.act-ico.folder { background: var(--purple-soft); color: #a78bfa; }
.act-main { flex: 1 1 auto; min-width: 0; }
.act-name { font-size: 13px; font-weight: 600; }
.act-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--muted);
  margin-top: 2px;
  min-width: 0;
}
.act-meta .dot { opacity: 0.5; }
.act-size { font-size: 11.5px; color: var(--muted); flex: 0 0 auto; }
.act-arrow { color: #5c6478; flex: 0 0 auto; }

/* 快捷操作 */
.quick {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  padding: 16px 10px;
}
.quick-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 8px 6px;
  border-radius: 10px;
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
  transition: background 0.15s, color 0.15s;
}
.quick-item:hover { background: rgba(255, 255, 255, 0.05); color: #fff; }
.quick-item + .quick-item { border-left: 1px solid var(--line-soft); border-radius: 0; }
.q-ico {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
}
.q-ico.green { background: linear-gradient(140deg, #34d399, #10b981); color: #06281c; }
.q-ico.blue { background: linear-gradient(140deg, #60a5fa, #3b82f6); color: #0b1e3c; }
.q-ico.purple { background: linear-gradient(140deg, #a78bfa, #8b5cf6); color: #1d1140; }
.q-ico.orange { background: linear-gradient(140deg, #fbbf24, #f59e0b); color: #3a2205; }
.q-label { font-size: 12.5px; }

@media (max-width: 1100px) {
  .dash-grid { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .sc-value { font-size: 23px; }
  .quick { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; }
  .quick-item:nth-child(3) { border-left: none; }
  .quick-item:nth-child(n + 3) { border-top: 1px solid var(--line-soft); }
  .act-size { display: none; }
}
</style>
