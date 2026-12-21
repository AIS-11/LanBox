<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { store } from '../store.js';
import { playUrl, debounce, streamUrl } from '../utils.js';
import Icon from '../components/Icon.vue';
import MediaCard from '../components/MediaCard.vue';
import ImageViewer from '../components/ImageViewer.vue';

const route = useRoute();
const router = useRouter();

const kind = ref(['video', 'audio', 'image'].includes(route.query.kind) ? route.query.kind : 'video');
const qInput = ref(String(route.query.q || ''));
const q = ref(String(route.query.q || ''));
const volumeId = ref('');
const sort = ref('recent');
const items = ref([]);
const total = ref(0);
const counts = ref({ video: 0, audio: 0, image: 0 });
const volumes = ref([]);
const loading = ref(true);
const error = ref('');
const viewer = ref(null);

const tabs = [
  { key: 'video', label: '视频', icon: 'film', unit: '部' },
  { key: 'audio', label: '音乐', icon: 'music', unit: '首' },
  { key: 'image', label: '图片', icon: 'image', unit: '张' },
];
const sortOptions = [
  { value: 'recent', label: '最近添加' },
  { value: 'name', label: '按名称' },
  { value: 'size', label: '按大小' },
];

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const params = new URLSearchParams({ kind: kind.value, sort: sort.value, limit: '600' });
    if (q.value) params.set('q', q.value);
    if (volumeId.value) params.set('volumeId', volumeId.value);
    const res = await api('/media?' + params.toString());
    items.value = res.items || [];
    total.value = res.total || 0;
    counts.value = res.counts || { video: 0, audio: 0, image: 0 };
    handleFocus();
  } catch (e) {
    error.value = e.message;
    items.value = [];
  } finally {
    loading.value = false;
  }
}

function handleFocus() {
  const focus = route.query.focus;
  if (!focus || kind.value !== 'image') return;
  const idx = items.value.findIndex((x) => x.virtualPath === focus);
  if (idx >= 0) openViewer(idx);
  const next = { ...route.query };
  delete next.focus;
  router.replace({ path: '/media', query: next });
}

const applySearch = debounce(() => {
  q.value = qInput.value.trim();
}, 320);
watch(qInput, () => applySearch());

watch([kind, q, volumeId, sort], () => {
  const query = { ...route.query, kind: kind.value };
  if (q.value) query.q = q.value; else delete query.q;
  delete query.focus;
  router.replace({ path: '/media', query });
  load();
});

function countOf(k) {
  return counts.value[k] || 0;
}

function openItem(item) {
  if (item.kind === 'image') {
    const idx = items.value.findIndex((x) => x.virtualPath === item.virtualPath);
    openViewer(Math.max(0, idx));
  } else {
    router.push(playUrl(item.virtualPath));
  }
}

function openViewer(index) {
  const imgs = items.value.filter((x) => x.kind === 'image').map((x) => ({ name: x.name, virtualPath: x.virtualPath, size: x.size }));
  const target = items.value[index];
  let i = target ? imgs.findIndex((x) => x.virtualPath === target.virtualPath) : 0;
  if (i < 0) i = 0;
  viewer.value = { items: imgs, index: i };
}

function setKind(k) {
  if (kind.value !== k) {
    kind.value = k;
    viewer.value = null;
  }
}
function clearFilters() {
  qInput.value = '';
  q.value = '';
  volumeId.value = '';
}

const totalMedia = computed(() => counts.value.video + counts.value.audio + counts.value.image);
const mediaVolumes = computed(() => volumes.value.filter((v) => v.media && v.exists));

onMounted(async () => {
  document.title = `影音中心 · ${store.settings.siteName}`;
  try {
    const res = await api('/volumes');
    volumes.value = res.volumes || [];
  } catch { /* ignore */ }
  load();
});
</script>

<template>
  <div class="container page media-page">
    <div class="page-head">
      <div>
        <div class="kicker">MEDIA LIBRARY — 影音共享</div>
        <h1 class="display">影音中心</h1>
        <p class="sub">
          共 <strong class="mono">{{ counts.video }}</strong> 部视频 · <strong class="mono">{{ counts.audio }}</strong> 首音乐 · <strong class="mono">{{ counts.image }}</strong> 张图片。点击即可在线播放或查看，支持断点续播与字幕。
        </p>
      </div>
      <button class="btn btn-sm" type="button" @click="load">
        <Icon name="refresh" :size="15" :class="{ spin: loading }" /> 刷新
      </button>
    </div>

    <!-- 分类标签 -->
    <div class="media-tabs row between wrap gap-12">
      <div class="seg" role="tablist" aria-label="媒体类型">
        <button
          v-for="t in tabs"
          :key="t.key"
          type="button"
          role="tab"
          class="seg-btn"
          :class="{ active: kind === t.key }"
          :aria-selected="kind === t.key"
          @click="setKind(t.key)"
        >
          <Icon :name="t.icon" :size="16" />
          <span>{{ t.label }}</span>
          <span class="seg-count mono">{{ countOf(t.key) }}</span>
        </button>
      </div>
      <div class="row gap-8 wrap">
        <div class="input-icon media-search">
          <Icon name="search" :size="15" />
          <input v-model="qInput" class="input input-sm" type="search" :placeholder="`搜索${tabs.find((x) => x.key === kind)?.label || '媒体'}…`" />
        </div>
        <select v-model="sort" class="select input-sm" style="width: 118px" aria-label="排序">
          <option v-for="o in sortOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </div>
    </div>

    <!-- 目录筛选 -->
    <div v-if="mediaVolumes.length > 1" class="vol-chips row wrap gap-8">
      <button type="button" class="chip" :class="{ active: !volumeId }" @click="volumeId = ''">全部目录</button>
      <button
        v-for="v in mediaVolumes"
        :key="v.id"
        type="button"
        class="chip"
        :class="{ active: volumeId === v.id }"
        @click="volumeId = v.id"
      >
        <Icon name="folder" :size="13" /> {{ v.name }}
      </button>
    </div>

    <!-- 加载 -->
    <div v-if="loading" class="m-grid" :class="`g-${kind}`">
      <div v-for="i in 8" :key="i" class="card" style="overflow: hidden">
        <div class="skel" :style="{ aspectRatio: kind === 'audio' ? '1 / 1' : kind === 'image' ? '4 / 3' : '16 / 9', borderRadius: 0 }"></div>
        <div style="padding: 12px 14px">
          <div class="skel" style="width: 82%; height: 14px"></div>
          <div class="skel mt-8" style="width: 48%; height: 11px"></div>
        </div>
      </div>
    </div>

    <!-- 错误 -->
    <div v-else-if="error" class="card empty mt-20">
      <div class="empty-icon"><Icon name="alert" :size="26" /></div>
      <h3>影音库加载失败</h3>
      <p>{{ error }}</p>
      <button class="btn mt-8" type="button" @click="load"><Icon name="refresh" :size="15" /> 重试</button>
    </div>

    <!-- 列表 -->
    <template v-else-if="items.length">
      <div class="result-line row between">
        <span class="mono tiny muted">{{ q || volumeId ? `筛选出 ${total} 个结果` : `共 ${total} 个${tabs.find((x) => x.key === kind)?.label}` }}</span>
        <button v-if="q || volumeId" class="btn btn-sm btn-ghost" type="button" @click="clearFilters">清除筛选</button>
      </div>
      <div class="m-grid" :class="`g-${kind}`">
        <MediaCard v-for="item in items" :key="item.virtualPath" :item="item" @open="openItem" />
      </div>
    </template>

    <!-- 空状态 -->
    <div v-else class="card empty mt-20">
      <div class="empty-icon"><Icon :name="q || volumeId ? 'search' : 'film'" :size="26" /></div>
      <h3>{{ q || volumeId ? '没有找到匹配的内容' : '影音库还是空的' }}</h3>
      <p v-if="q || volumeId">换个关键词或切换目录试试。</p>
      <p v-else-if="!store.settings.allowGuest && !store.user">登录后即可查看局域网内共享的影音内容。</p>
      <p v-else>还没有索引到视频、音乐或图片。管理员可在「共享目录」中挂载文件夹并开启「纳入影音库」。</p>
      <RouterLink v-if="store.isAdmin && !q && !volumeId" to="/admin/volumes" class="btn btn-dark mt-8"><Icon name="plus" :size="16" /> 去挂载媒体目录</RouterLink>
      <button v-if="q || volumeId" class="btn btn-sm mt-8" type="button" @click="clearFilters">清除筛选</button>
    </div>

    <ImageViewer v-if="viewer" :items="viewer.items" :start-index="viewer.index" @close="viewer = null" />
  </div>
</template>

<style scoped>
.media-tabs {
  margin-bottom: 14px;
  align-items: center;
}
.seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
}
.seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 15px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-2);
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;
}
.seg-btn:hover { background: var(--paper-2); color: var(--ink); }
.seg-btn.active {
  background: var(--accent);
  color: #fff;
}
.seg-count {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(43, 47, 74, 0.08);
  margin-left: 1px;
}
.seg-btn.active .seg-count {
  background: rgba(255, 255, 255, 0.24);
  color: #fff;
}
.media-search { width: 190px; }
.vol-chips { margin-bottom: 16px; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: transparent;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-2);
  transition: all 0.15s;
}
.chip:hover { border-color: var(--accent); background: rgba(59, 130, 246, 0.1); color: var(--accent-ink); }
.chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }

.result-line { margin-bottom: 12px; min-height: 28px; }

.m-grid {
  display: grid;
  gap: 18px;
}
.g-video { grid-template-columns: repeat(auto-fill, minmax(248px, 1fr)); }
.g-audio { grid-template-columns: repeat(auto-fill, minmax(196px, 1fr)); }
.g-image { grid-template-columns: repeat(auto-fill, minmax(216px, 1fr)); }

@media (max-width: 640px) {
  .media-search { width: 150px; }
  .seg-btn { padding: 0 11px; height: 32px; }
  .m-grid { gap: 12px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .media-tabs { gap: 10px; }
}
</style>
