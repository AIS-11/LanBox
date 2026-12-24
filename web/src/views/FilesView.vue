<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { store, toast } from '../store.js';
import {
  formatBytes, formatDate, kindLabel, downloadUrl, zipUrl, streamUrl, playUrl, filesUrl, triggerDownload, debounce,
} from '../utils.js';
import Icon from '../components/Icon.vue';
import Modal from '../components/Modal.vue';
import ImageViewer from '../components/ImageViewer.vue';
import ShareDialog from '../components/ShareDialog.vue';

const route = useRoute();
const router = useRouter();

const path = computed(() => String(route.query.path || '/'));
const isRoot = computed(() => path.value === '/');
const data = ref(null);
const loading = ref(true);
const error = ref('');

const sortKey = ref('name');
const sortOrder = ref('asc');
const view = ref(localStorage.getItem('lanbox_files_view') || 'list');
const initialKeyword = String(route.query.q || '');
const searchInput = ref(initialKeyword);
const q = ref(initialKeyword);
const searching = ref(false);

watch(() => route.query.q, (v) => {
  const next = String(v || '');
  if (next === q.value) return;
  searchInput.value = next;
  q.value = next;
});

const dragging = ref(false);

// 弹窗状态
const viewer = ref(null);
const preview = ref(null);
const shareTarget = ref(null);
const mkdirOpen = ref(false);
const mkdirName = ref('');
const mkdirBusy = ref(false);
const renameTarget = ref(null);
const renameName = ref('');
const renameBusy = ref(false);
const deleteTarget = ref(null);
const deleteBusy = ref(false);

// 上传状态
const uploadInput = ref(null);
const uploadState = ref(null);

const canWrite = computed(() => !!data.value?.canWrite && !data.value?.root);
const accessLabel = { public: '公开访问', users: '登录可见', private: '指定成员' };
const accessClass = { public: 'tag-public', users: 'tag-users', private: 'tag-private' };

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const params = new URLSearchParams();
    if (path.value && path.value !== '/') params.set('path', path.value);
    if (q.value) params.set('q', q.value);
    const res = await api('/browse' + (params.toString() ? `?${params.toString()}` : ''));
    data.value = res;
  } catch (e) {
    error.value = e.message;
    data.value = null;
  } finally {
    loading.value = false;
    searching.value = false;
  }
}

watch([path, q], () => {
  viewer.value = null;
  preview.value = null;
  load();
}, { immediate: true });

const applySearch = debounce(() => {
  const v = searchInput.value.trim();
  if (v !== q.value) {
    searching.value = true;
    q.value = v;
  }
}, 320);
watch(searchInput, () => applySearch());

function clearSearch() {
  searchInput.value = '';
  q.value = '';
}

function go(p) {
  if (searchInput.value || q.value) {
    searchInput.value = '';
    q.value = '';
  }
  if (p === path.value) {
    load();
    return;
  }
  router.push(p === '/' ? { path: '/files' } : { path: '/files', query: { path: p } });
}

const sortedEntries = computed(() => {
  const list = [...(data.value?.entries || [])];
  if (data.value?.search) return list;
  const dir = sortOrder.value === 'asc' ? 1 : -1;
  const key = sortKey.value;
  list.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let r = 0;
    if (key === 'name') r = a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
    else if (key === 'size') r = a.size - b.size;
    else if (key === 'mtime') r = a.mtimeMs - b.mtimeMs;
    else if (key === 'kind') r = a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
    return r * dir;
  });
  return list;
});

const imageEntries = computed(() => sortedEntries.value.filter((x) => !x.isDir && x.kind === 'image'));

function setView(v) {
  view.value = v;
  localStorage.setItem('lanbox_files_view', v);
}
function toggleOrder() {
  sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
}

function kindIcon(e) {
  if (e.isDir) return 'folder';
  if (e.kind === 'video') return 'film';
  if (e.kind === 'audio') return 'music';
  if (e.kind === 'image') return 'image';
  if (e.kind === 'archive') return 'archive';
  if (e.kind === 'subtitle') return 'subtitles';
  if (e.kind === 'doc') return 'text';
  return 'file';
}

function openEntry(e) {
  if (e.isDir) return go(e.path);
  if (e.kind === 'image') return openImage(e);
  if (e.playable) return router.push(playUrl(e.path));
  if (e.text) return openText(e);
  if (e.ext === 'pdf') {
    window.open(streamUrl(e.path), '_blank', 'noopener');
    return;
  }
  triggerDownload(downloadUrl(e.path));
  toast(`开始下载：${e.name}`, 'info', 2000);
}

function openImage(e) {
  const imgs = imageEntries.value.map((x) => ({ name: x.name, virtualPath: x.path, size: x.size }));
  let i = imgs.findIndex((x) => x.virtualPath === e.path);
  if (i < 0) {
    imgs.unshift({ name: e.name, virtualPath: e.path, size: e.size });
    i = 0;
  }
  viewer.value = { items: imgs, index: i };
}

async function openText(e) {
  preview.value = { name: e.name, path: e.path, loading: true, text: '', error: '', truncated: false };
  try {
    const res = await fetch(streamUrl(e.path), { credentials: 'same-origin' });
    if (!res.ok) throw new Error('无法读取文件内容');
    const buf = await res.arrayBuffer();
    const truncated = buf.byteLength > 256 * 1024;
    const text = new TextDecoder('utf-8').decode(truncated ? buf.slice(0, 256 * 1024) : buf);
    if (preview.value) {
      preview.value.text = text;
      preview.value.truncated = truncated;
      preview.value.loading = false;
    }
  } catch (err) {
    if (preview.value) {
      preview.value.error = err.message;
      preview.value.loading = false;
    }
  }
}

function downloadEntry(e) {
  if (e.isDir) {
    triggerDownload(zipUrl(e.path));
    toast(`正在打包下载：${e.name}.zip`, 'info');
    return;
  }
  triggerDownload(downloadUrl(e.path));
  toast(`开始下载：${e.name}`, 'info', 2000);
}

/* ------------------------------ 分享 ------------------------------ */

function shareEntry(e) {
  shareTarget.value = {
    volumeId: data.value.volume.id,
    rel: e.rel,
    defaultLabel: e.name,
    targetPath: e.path,
    mode: 'create',
  };
}
function shareCurrentDir() {
  shareTarget.value = {
    volumeId: data.value.volume.id,
    rel: data.value.rel,
    defaultLabel: data.value.dirName,
    targetPath: data.value.path,
    mode: 'create',
  };
}

/* ------------------------------ 新建 / 重命名 / 删除 ------------------------------ */

function openMkdir() {
  mkdirName.value = '';
  mkdirOpen.value = true;
}
async function submitMkdir() {
  const name = mkdirName.value.trim();
  if (!name) {
    toast('请输入文件夹名称', 'warn');
    return;
  }
  mkdirBusy.value = true;
  try {
    await api('/files/mkdir', { method: 'POST', body: { path: path.value, name } });
    toast(`已创建文件夹：${name}`, 'success');
    mkdirOpen.value = false;
    load();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    mkdirBusy.value = false;
  }
}

function openRename(e) {
  renameTarget.value = e;
  renameName.value = e.name;
}
async function submitRename() {
  const newName = renameName.value.trim();
  if (!newName) {
    toast('请输入新名称', 'warn');
    return;
  }
  if (newName === renameTarget.value.name) {
    renameTarget.value = null;
    return;
  }
  renameBusy.value = true;
  try {
    await api('/files/rename', { method: 'POST', body: { path: renameTarget.value.path, newName } });
    toast('已重命名', 'success');
    renameTarget.value = null;
    load();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    renameBusy.value = false;
  }
}

function openDelete(e) {
  deleteTarget.value = e;
}
async function submitDelete() {
  deleteBusy.value = true;
  try {
    await api('/files/delete', { method: 'POST', body: { paths: [deleteTarget.value.path] } });
    toast(`已删除：${deleteTarget.value.name}`, 'success');
    deleteTarget.value = null;
    load();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    deleteBusy.value = false;
  }
}

/* ------------------------------ 上传 ------------------------------ */

function pickFiles() {
  uploadInput.value?.click();
}

function onFilesPicked(ev) {
  const files = Array.from(ev.target.files || []);
  ev.target.value = '';
  if (files.length) uploadFiles(files);
}

function onDrop(ev) {
  dragging.value = false;
  if (!canWrite.value) return;
  const files = Array.from(ev.dataTransfer?.files || []);
  if (files.length) uploadFiles(files);
}

function uploadFiles(files) {
  const list = files.slice(0, 30);
  if (files.length > 30) toast('一次最多上传 30 个文件，已选取前 30 个', 'warn');
  uploadState.value = {
    active: true,
    fileName: list[0].name,
    count: list.length,
    percent: 0,
    loaded: 0,
    total: list.reduce((s, f) => s + f.size, 0),
  };
  const fd = new FormData();
  for (const f of list) fd.append('files', f);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', `/api/files/upload?path=${encodeURIComponent(path.value)}`);
  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable && uploadState.value) {
      uploadState.value.percent = Math.min(99, Math.round((e.loaded / e.total) * 100));
      uploadState.value.loaded = e.loaded;
      uploadState.value.total = e.total;
    }
  };
  xhr.onload = () => {
    let res = null;
    try { res = JSON.parse(xhr.responseText); } catch { /* ignore */ }
    const st = uploadState.value;
    if (st) {
      st.active = false;
      st.percent = 100;
    }
    if (xhr.status >= 200 && xhr.status < 300 && res) {
      const okList = (res.results || []).filter((r) => r.ok);
      const failList = (res.results || []).filter((r) => r.error);
      if (okList.length) toast(`已上传 ${okList.length} 个文件${failList.length ? `，${failList.length} 个失败` : ''}`, failList.length ? 'warn' : 'success');
      if (failList.length) toast(`上传失败：${failList[0].name} — ${failList[0].error}`, 'error', 5000);
      if (!okList.length && !failList.length) toast('上传已完成', 'success');
      load();
    } else {
      toast(res?.error || `上传失败（${xhr.status}）`, 'error');
    }
    setTimeout(() => {
      if (uploadState.value && !uploadState.value.active) uploadState.value = null;
    }, 3800);
  };
  xhr.onerror = () => {
    if (uploadState.value) uploadState.value.active = false;
    toast('上传失败：网络错误', 'error');
  };
  xhr.send(fd);
}

onMounted(() => {
  document.title = `文件 · ${store.settings.siteName}`;
});
</script>

<template>
  <div class="files-page" :class="{ dragging: dragging && canWrite }" @dragover.prevent="canWrite && (dragging = true)" @dragleave.prevent="dragging = false" @drop.prevent="onDrop">
    <!-- ======================= 根目录：共享目录列表 ======================= -->
    <div v-if="isRoot && !q" class="container page">
      <div class="page-head">
        <div>
          <div class="kicker">FILE BROWSER — 文件共享</div>
          <h1 class="display">共享目录</h1>
          <p class="sub">所有对外共享的文件夹都在这里。点击目录即可浏览、在线播放、下载或上传文件。</p>
        </div>
        <RouterLink v-if="store.isAdmin" to="/admin/volumes" class="btn btn-sm btn-ghost">
          <Icon name="settings" :size="15" /> 管理挂载
        </RouterLink>
      </div>

      <div v-if="loading" class="vol-grid">
        <div v-for="i in 4" :key="i" class="card card-pad">
          <div class="skel" style="width: 30%; height: 14px"></div>
          <div class="skel mt-16" style="width: 60%; height: 26px"></div>
          <div class="skel mt-12" style="width: 100%; height: 42px"></div>
        </div>
      </div>

      <div v-else-if="error" class="card empty">
        <div class="empty-icon"><Icon name="lock" :size="26" /></div>
        <h3>无法查看共享目录</h3>
        <p>{{ error }}</p>
        <RouterLink :to="{ path: '/login', query: { redirect: '/files' } }" class="btn btn-dark mt-8">去登录</RouterLink>
      </div>

      <div v-else-if="data?.volumes?.length" class="vol-grid">
        <article
          v-for="(v, i) in data.volumes"
          :key="v.id"
          class="vol-card card card-hover"
          tabindex="0"
          role="button"
          @click="go(v.mount)"
          @keydown.enter="go(v.mount)"
        >
          <div class="row between">
            <span class="vol-idx mono">{{ String(i + 1).padStart(2, '0') }}</span>
            <span class="row gap-6">
              <span class="tag" :class="accessClass[v.access]">{{ accessLabel[v.access] }}</span>
              <span v-if="v.write" class="tag tag-dark">可写</span>
            </span>
          </div>
          <div class="row gap-16 mt-16" style="align-items: flex-start">
            <div class="vol-ico"><Icon name="folder" :size="24" /></div>
            <div class="grow">
              <h3 class="vol-name">{{ v.name }}</h3>
              <div class="vol-mount mono">{{ v.mount }}</div>
            </div>
          </div>
          <p class="vol-desc">{{ v.description || '点击进入浏览目录内容' }}</p>
          <div class="vol-foot row between">
            <span class="vol-count mono">
              <template v-if="v.mediaCounts && v.mediaCounts.total">{{ v.mediaCounts.video }} 视频 · {{ v.mediaCounts.audio }} 音乐 · {{ v.mediaCounts.image }} 图片</template>
              <template v-else-if="!v.exists">目录当前不可用</template>
              <template v-else>打开浏览</template>
            </span>
            <span class="vol-arrow"><Icon name="arrowUpRight" :size="17" /></span>
          </div>
        </article>
      </div>

      <div v-else class="card empty">
        <div class="empty-icon"><Icon name="folder" :size="26" /></div>
        <h3>还没有可访问的共享目录</h3>
        <p v-if="store.isAdmin">进入管理后台挂载本机文件夹，即可开始共享。</p>
        <p v-else>管理员尚未挂载共享目录，或当前账号没有访问权限。</p>
        <RouterLink v-if="store.isAdmin" to="/admin/volumes" class="btn btn-dark mt-8"><Icon name="plus" :size="16" /> 去挂载目录</RouterLink>
      </div>
    </div>

    <!-- ======================= 目录浏览 ======================= -->
    <div v-else class="container page">
      <!-- 面包屑 -->
      <nav v-if="data && !data.root" class="crumbs" aria-label="路径导航">
        <template v-for="(c, i) in data.breadcrumbs" :key="c.path + i">
          <button type="button" class="crumb" :class="{ current: i === data.breadcrumbs.length - 1 }" @click="go(c.path)">
            <Icon v-if="i === 0" name="home" :size="14" />
            <span>{{ c.name }}</span>
          </button>
          <Icon v-if="i < data.breadcrumbs.length - 1" name="chevronRight" :size="13" class="crumb-sep" />
        </template>
      </nav>
      <div v-else-if="loading" class="crumbs"><div class="skel" style="width: 220px; height: 26px"></div></div>
      <div v-else class="crumbs"><div class="skel" style="width: 180px; height: 26px"></div></div>

      <!-- 加载骨架 -->
      <template v-if="loading && !data">
        <div class="mt-20">
          <div class="skel" style="width: 36%; height: 38px"></div>
          <div class="skel mt-12" style="width: 24%; height: 16px"></div>
        </div>
        <div class="card mt-24">
          <div v-for="i in 6" :key="i" class="skel-row">
            <div class="skel" style="width: 38px; height: 38px; border-radius: 11px"></div>
            <div class="skel" :style="{ width: `${38 + i * 7}%`, height: '16px' }"></div>
          </div>
        </div>
      </template>

      <!-- 错误 -->
      <div v-else-if="error && !data" class="card empty mt-24">
        <div class="empty-icon"><Icon name="alert" :size="26" /></div>
        <h3>无法打开该目录</h3>
        <p>{{ error }}</p>
        <div class="row gap-10 mt-8">
          <button class="btn" type="button" @click="load"><Icon name="refresh" :size="15" /> 重试</button>
          <RouterLink to="/files" class="btn btn-dark">返回全部目录</RouterLink>
          <RouterLink v-if="!store.user" :to="{ path: '/login', query: { redirect: route.fullPath } }" class="btn btn-primary">登录</RouterLink>
        </div>
      </div>

      <!-- 正常内容 -->
      <template v-else-if="data && !data.root">
        <div class="dir-head">
          <div class="grow">
            <div class="kicker">{{ data.volume.name }} · {{ data.path }}</div>
            <h1 class="display dir-title">{{ data.dirName }}</h1>
            <p class="sub">
              <template v-if="data.search">搜索 “{{ data.search.q }}” 共 {{ data.search.count }} 个结果</template>
              <template v-else>{{ sortedEntries.length }} 项{{ data.description ? ` · ${data.description}` : '' }}</template>
              <span v-if="!data.canWrite" class="tag tag-line" style="margin-left: 8px">只读</span>
            </p>
          </div>
          <div class="row gap-8 wrap">
            <RouterLink v-if="data.parent && data.parent !== data.path" :to="filesUrl(data.parent)" class="btn btn-sm">
              <Icon name="arrowLeft" :size="15" /> 上一级
            </RouterLink>
            <button v-if="data.canShare" class="btn btn-sm" type="button" @click="shareCurrentDir">
              <Icon name="share" :size="15" /> 分享此目录
            </button>
          </div>
        </div>

        <!-- 工具栏 -->
        <div class="toolbar card">
          <div class="input-icon toolbar-search">
            <Icon name="search" :size="16" />
            <input v-model="searchInput" class="input" type="search" :placeholder="`在「${data.dirName}」及子目录中搜索…`" aria-label="搜索文件" />
            <button v-if="searchInput" class="search-clear" type="button" aria-label="清空搜索" @click="clearSearch"><Icon name="x" :size="14" /></button>
          </div>
          <div class="row gap-6 wrap toolbar-right">
            <select v-model="sortKey" class="select input-sm sort-select" aria-label="排序方式">
              <option value="name">按名称</option>
              <option value="mtime">按修改时间</option>
              <option value="size">按大小</option>
              <option value="kind">按类型</option>
            </select>
            <button class="btn-icon" type="button" :title="sortOrder === 'asc' ? '当前升序，点击切换' : '当前降序，点击切换'" @click="toggleOrder">
              <Icon :name="sortOrder === 'asc' ? 'arrowUp' : 'arrowDown'" :size="16" />
            </button>
            <span class="v-sep"></span>
            <button class="btn-icon" :class="{ active: view === 'list' }" type="button" title="列表视图" @click="setView('list')"><Icon name="list" :size="17" /></button>
            <button class="btn-icon" :class="{ active: view === 'grid' }" type="button" title="网格视图" @click="setView('grid')"><Icon name="grid" :size="17" /></button>
            <button class="btn-icon" type="button" title="刷新" @click="load"><Icon name="refresh" :size="16" :class="{ spin: loading }" /></button>
            <template v-if="data.canWrite">
              <span class="v-sep"></span>
              <button class="btn btn-sm" type="button" @click="openMkdir"><Icon name="plus" :size="15" /> 新建文件夹</button>
              <button class="btn btn-sm btn-primary" type="button" @click="pickFiles"><Icon name="upload" :size="15" /> 上传文件</button>
            </template>
          </div>
        </div>
        <input ref="uploadInput" type="file" multiple hidden @change="onFilesPicked" />

        <!-- 列表 / 网格 -->
        <div v-if="sortedEntries.length" class="file-table card" :class="view === 'grid' ? 'grid-mode' : ''">
          <div class="ft-head">
            <span></span>
            <span>名称</span>
            <span>大小</span>
            <span>修改时间</span>
            <span class="right">操作</span>
          </div>
          <div
            v-for="e in sortedEntries"
            :key="e.path"
            class="ft-row"
            tabindex="0"
            role="button"
            @click="openEntry(e)"
            @keydown.enter="openEntry(e)"
          >
            <div class="ft-ico" :class="`ico-${e.isDir ? 'folder' : e.kind}`">
              <Icon :name="kindIcon(e)" :size="18" />
            </div>
            <div class="ft-name">
              <div class="nm ellipsis" :title="e.name">{{ e.name }}</div>
              <div class="sub mono">
                <template v-if="e.sub">{{ e.sub }} · </template>{{ kindLabel(e.kind, e.ext) }}<template v-if="!e.isDir && e.kind === 'video'"> · 点击播放</template>
              </div>
            </div>
            <div class="ft-size mono">{{ e.isDir ? '—' : formatBytes(e.size) }}</div>
            <div class="ft-time mono">{{ formatDate(e.mtimeMs) }}</div>
            <div class="ft-actions" @click.stop>
              <button class="btn-icon" type="button" :title="e.isDir ? '打包为 ZIP 下载' : (e.playable ? '下载文件' : '下载')" @click="downloadEntry(e)">
                <Icon :name="e.isDir ? 'archive' : 'download'" :size="16" />
              </button>
              <button v-if="data.canShare" class="btn-icon" type="button" title="创建分享链接" @click="shareEntry(e)">
                <Icon name="share" :size="16" />
              </button>
              <button v-if="data.canWrite" class="btn-icon" type="button" title="重命名" @click="openRename(e)">
                <Icon name="edit" :size="16" />
              </button>
              <button v-if="data.canWrite" class="btn-icon danger" type="button" title="删除" @click="openDelete(e)">
                <Icon name="trash" :size="16" />
              </button>
            </div>
          </div>
        </div>

        <!-- 空目录 -->
        <div v-else class="card empty mt-20">
          <div class="empty-icon"><Icon :name="data.search ? 'search' : 'folder'" :size="26" /></div>
          <h3>{{ data.search ? '没有找到匹配的文件' : '这个文件夹是空的' }}</h3>
          <p v-if="data.search">换个关键词试试，或在上一级目录中搜索。</p>
          <p v-else-if="data.canWrite">把文件拖到这里，或点击右上方「上传文件」开始填充内容。</p>
          <p v-else>目录里暂时没有任何内容。</p>
          <button v-if="data.search" class="btn btn-sm mt-8" type="button" @click="clearSearch">清除搜索</button>
        </div>
      </template>
    </div>

    <!-- 拖拽上传提示 -->
    <div v-if="dragging && canWrite" class="drop-mask">
      <div class="drop-box">
        <Icon name="upload" :size="34" />
        <div class="strong" style="font-size: 17px">松开即可上传到「{{ data?.dirName }}」</div>
        <div class="tiny muted">支持一次拖入多个文件</div>
      </div>
    </div>

    <!-- 上传进度 -->
    <Transition name="fade">
      <div v-if="uploadState" class="upload-panel card">
        <div class="row between gap-10">
          <div class="row gap-8 grow" style="min-width: 0">
            <Icon :name="uploadState.active ? 'upload' : 'checkCircle'" :size="17" :class="uploadState.active ? 'accent' : 'teal'" />
            <div class="grow" style="min-width: 0">
              <div class="ellipsis strong" style="font-size: 13px">{{ uploadState.active ? `正在上传 ${uploadState.count} 个文件` : '上传完成' }}</div>
              <div class="ellipsis mono tiny muted">{{ uploadState.fileName }} · {{ formatBytes(uploadState.loaded) }} / {{ formatBytes(uploadState.total) }}</div>
            </div>
          </div>
          <span class="mono strong">{{ uploadState.percent }}%</span>
          <button v-if="!uploadState.active" class="btn-icon" type="button" aria-label="关闭" @click="uploadState = null"><Icon name="x" :size="15" /></button>
        </div>
        <div class="up-bar"><div class="up-fill" :style="{ width: uploadState.percent + '%' }"></div></div>
      </div>
    </Transition>

    <!-- 图片预览 -->
    <ImageViewer v-if="viewer" :items="viewer.items" :start-index="viewer.index" @close="viewer = null" />

    <!-- 文本预览 -->
    <Modal v-if="preview" :title="preview.name" subtitle="文本预览（最多显示前 256 KB）" size="modal-lg" @close="preview = null">
      <div v-if="preview.loading" class="row gap-10 muted" style="padding: 24px 0"><Icon name="rotate" :size="18" class="spin" /> 正在读取…</div>
      <div v-else-if="preview.error" class="notice danger"><Icon name="alert" :size="16" /> {{ preview.error }}</div>
      <template v-else>
        <pre class="text-preview">{{ preview.text }}</pre>
        <div v-if="preview.truncated" class="hint">文件较大，仅显示前 256 KB，完整内容请下载查看。</div>
      </template>
      <template #footer>
        <a class="btn" :href="downloadUrl(preview.path)" target="_blank" rel="noopener"><Icon name="download" :size="15" /> 下载原文件</a>
        <button class="btn btn-dark" type="button" @click="preview = null">关闭</button>
      </template>
    </Modal>

    <!-- 分享 -->
    <ShareDialog
      v-if="shareTarget"
      :volume-id="shareTarget.volumeId"
      :rel="shareTarget.rel"
      :default-label="shareTarget.defaultLabel"
      :target-path="shareTarget.targetPath"
      :mode="shareTarget.mode"
      @close="shareTarget = null"
    />

    <!-- 新建文件夹 -->
    <Modal v-if="mkdirOpen" title="新建文件夹" :subtitle="`位置：${data?.path}`" @close="mkdirOpen = false">
      <div class="field">
        <label class="label">文件夹名称</label>
        <input v-model="mkdirName" class="input" maxlength="80" placeholder="例如：2026 年会照片" autofocus @keydown.enter="submitMkdir" />
        <div class="hint">名称中的 \ / : * ? " &lt; &gt; | 等字符会自动替换为下划线</div>
      </div>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="mkdirOpen = false">取消</button>
        <button class="btn btn-primary" type="button" :disabled="mkdirBusy" @click="submitMkdir">
          <Icon :name="mkdirBusy ? 'rotate' : 'plus'" :size="15" :class="{ spin: mkdirBusy }" /> 创建
        </button>
      </template>
    </Modal>

    <!-- 重命名 -->
    <Modal v-if="renameTarget" title="重命名" :subtitle="renameTarget.isDir ? '文件夹' : '文件'" @close="renameTarget = null">
      <div class="field">
        <label class="label">新名称</label>
        <input v-model="renameName" class="input" maxlength="120" @keydown.enter="submitRename" />
      </div>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="renameTarget = null">取消</button>
        <button class="btn btn-primary" type="button" :disabled="renameBusy" @click="submitRename">保存</button>
      </template>
    </Modal>

    <!-- 删除确认 -->
    <Modal v-if="deleteTarget" title="确认删除" @close="deleteTarget = null">
      <p style="line-height: 1.7">
        确定要删除{{ deleteTarget.isDir ? '文件夹' : '文件' }}
        <strong class="break-all">「{{ deleteTarget.name }}」</strong> 吗？
      </p>
      <p v-if="deleteTarget.isDir" class="hint">文件夹内的所有内容都会被一并删除，此操作无法撤销。</p>
      <p v-else class="hint">文件将从磁盘上移除，此操作无法撤销。</p>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="deleteTarget = null">取消</button>
        <button class="btn btn-danger" type="button" :disabled="deleteBusy" @click="submitDelete">
          <Icon name="trash" :size="15" /> {{ deleteBusy ? '删除中…' : '确认删除' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.files-page {
  min-height: 70vh;
}

/* ------------------------------ 根目录目录卡片 ------------------------------ */

.vol-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 18px;
}
.vol-card {
  padding: 18px 20px 16px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  outline: none;
}
.vol-card:focus-visible { border-color: var(--accent); }
.vol-idx { font-size: 11px; color: var(--muted); letter-spacing: 0.1em; }
.vol-ico {
  width: 42px;
  height: 42px;
  border-radius: 11px;
  background: var(--purple-soft);
  color: #a78bfa;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  transition: background 0.18s, color 0.18s;
}
.vol-card:hover .vol-ico { background: var(--accent); color: #fff; }
.vol-name { font-size: 19px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.3; word-break: break-word; }
.vol-mount { font-size: 12px; color: var(--accent-ink); margin-top: 4px; word-break: break-all; }
.vol-desc {
  font-size: 13.5px;
  color: var(--muted);
  line-height: 1.6;
  margin-top: 12px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 2.9em;
}
.vol-foot { margin-top: 16px; padding-top: 12px; border-top: 1px dashed var(--line); gap: 10px; }
.vol-count { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vol-arrow {
  width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--line);
  display: grid; place-items: center; flex: 0 0 auto;
  transition: background 0.2s, color 0.2s, border-color 0.2s, transform 0.2s;
}
.vol-card:hover .vol-arrow { background: var(--accent); border-color: var(--accent); color: #fff; transform: rotate(45deg); }

/* ------------------------------ 面包屑 ------------------------------ */

.crumbs {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.crumb {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 13px;
  color: var(--muted);
  font-weight: 600;
  transition: background 0.15s, color 0.15s;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.crumb:hover { background: var(--paper-2); color: var(--ink); }
.crumb.current { color: var(--ink); background: var(--surface); border: 1px solid var(--line); }
.crumb-sep { color: var(--muted); opacity: 0.55; flex: 0 0 auto; }

.dir-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.dir-title {
  font-size: clamp(26px, 3.4vw, 40px);
  margin-top: 8px;
  word-break: break-word;
}
.dir-head .sub {
  color: var(--muted);
  font-size: 13.5px;
  margin-top: 6px;
  line-height: 1.6;
  word-break: break-word;
}

/* ------------------------------ 工具栏 ------------------------------ */

.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 14px;
  margin-bottom: 14px;
  flex-wrap: wrap;
  background: var(--surface);
}
.toolbar-search {
  flex: 1 1 220px;
  min-width: 180px;
  position: relative;
}
.toolbar-search .input {
  height: 36px;
  background: var(--paper);
  border-color: transparent;
  font-size: 13.5px;
  padding-right: 34px;
}
.toolbar-search .input:focus { background: #1d2230; border-color: var(--accent); }
.toolbar-search .input::-webkit-search-cancel-button { display: none; }
.search-clear {
  position: absolute;
  right: 6px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--muted);
}
.search-clear:hover { background: var(--paper-3); color: var(--ink); }
.toolbar-right { flex: 0 0 auto; }
.sort-select { width: 116px; height: 32px; font-size: 12.5px; padding-left: 10px; background-color: transparent; border-color: transparent; }
.sort-select:hover { background-color: var(--paper-2); }
.v-sep { width: 1px; height: 20px; background: var(--line); margin: 0 2px; }

/* ------------------------------ 文件列表 ------------------------------ */

.file-table { overflow: hidden; }
.ft-head {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 96px 146px 148px;
  gap: 8px;
  align-items: center;
  padding: 10px 14px;
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted);
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}
.ft-head .right { text-align: right; padding-right: 4px; }
.ft-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 96px 146px auto;
  gap: 8px;
  align-items: center;
  padding: 8px 14px;
  border-bottom: 1px solid var(--line-soft);
  cursor: pointer;
  transition: background 0.12s;
  outline: none;
}
.ft-row:last-child { border-bottom: none; }
.ft-row:hover { background: rgba(255, 255, 255, 0.04); }
.ft-row:focus-visible { background: var(--accent-soft); }
.ft-row:hover .nm { color: var(--accent-ink); }

.ft-ico {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: var(--paper-2);
  color: var(--ink-2);
}
.ico-folder { background: var(--purple-soft); color: #a78bfa; }
.ico-video { background: var(--accent-soft); color: var(--accent-ink); }
.ico-audio { background: var(--teal-soft); color: var(--teal); }
.ico-image { background: var(--amber-soft); color: var(--amber); }
.ico-archive { background: var(--paper-3); color: var(--ink); }
.ico-subtitle { background: var(--paper-2); color: var(--teal); }
.ico-doc { background: var(--paper-2); color: var(--ink-2); }

.ft-name { min-width: 0; }
.ft-name .nm { font-size: 14px; font-weight: 600; transition: color 0.12s; }
.ft-name .sub { font-size: 10.5px; color: var(--muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ft-size, .ft-time { font-size: 11.5px; color: var(--muted); white-space: nowrap; }
.ft-actions { display: flex; align-items: center; justify-content: flex-end; gap: 1px; }
.ft-actions .btn-icon { width: 31px; height: 31px; border-radius: 8px; }

/* 网格模式：同一套 DOM 重排成卡片 */
.file-table.grid-mode {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 14px;
  border: none;
  background: transparent;
  border-radius: 0;
  overflow: visible;
}
.grid-mode .ft-head { display: none; }
.grid-mode .ft-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-areas: "ico actions" "name name" "size time";
  gap: 0 8px;
  padding: 14px 14px 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
  align-items: center;
  transition: transform 0.2s var(--ease), box-shadow 0.2s, border-color 0.2s;
}
.grid-mode .ft-row:hover {
  transform: translateY(-2px);
  border-color: #3a4460;
  box-shadow: var(--shadow);
  background: var(--surface);
}
.grid-mode .ft-ico { grid-area: ico; width: 42px; height: 42px; border-radius: 12px; }
.grid-mode .ft-name { grid-area: name; margin-top: 12px; }
.grid-mode .ft-name .nm { font-size: 14px; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; min-height: 2.8em; line-height: 1.4; }
.grid-mode .ft-size { grid-area: size; margin-top: 8px; }
.grid-mode .ft-time { grid-area: time; margin-top: 8px; padding-left: 10px; position: relative; }
.grid-mode .ft-time::before { content: "·"; position: absolute; left: 2px; }
.grid-mode .ft-size:first-of-type { display: block; }
.grid-mode .ft-time { overflow: hidden; text-overflow: ellipsis; }
.grid-mode .ft-actions { grid-area: actions; }
.grid-mode .ft-actions .btn-icon { width: 29px; height: 29px; }

.skel-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line-soft);
}
.skel-row:last-child { border-bottom: none; }

/* ------------------------------ 拖拽 & 上传 ------------------------------ */

.drop-mask {
  position: fixed;
  inset: 0;
  z-index: 800;
  background: rgba(12, 15, 22, 0.72);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  padding: 24px;
  pointer-events: none;
}
.drop-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 44px 56px;
  border: 2px dashed var(--ink);
  border-radius: 22px;
  background: var(--surface);
  color: var(--ink);
}
.drop-box svg { color: var(--accent); }

.upload-panel {
  position: fixed;
  left: 22px;
  bottom: 22px;
  z-index: 700;
  width: min(360px, calc(100vw - 32px));
  padding: 12px 14px;
  border: 1px solid #333b4f;
  box-shadow: var(--shadow-lg);
}
.up-bar {
  height: 5px;
  border-radius: 999px;
  background: var(--paper-2);
  margin-top: 9px;
  overflow: hidden;
}
.up-fill {
  height: 100%;
  background: var(--accent);
  border-radius: 999px;
  transition: width 0.2s ease;
}

/* 文本预览 */
.text-preview {
  margin: 0;
  padding: 14px;
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 10px;
  font-family: var(--mono);
  font-size: 12.5px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 56vh;
  overflow: auto;
}

@media (max-width: 860px) {
  .ft-head { display: none; }
  .ft-row {
    grid-template-columns: 40px minmax(0, 1fr) auto;
    grid-template-areas: "ico name actions" "ico meta actions";
    padding: 10px 12px;
    row-gap: 0;
  }
  .ft-ico { grid-area: ico; width: 34px; height: 34px; }
  .ft-name { grid-area: name; }
  .ft-size { grid-area: meta; display: inline; font-size: 10.5px; margin-top: 2px; }
  .ft-time { display: none; }
  .ft-actions { grid-area: actions; }
  .ft-actions .btn-icon { width: 30px; height: 30px; }
  .grid-mode .ft-row { grid-template-columns: auto minmax(0, 1fr); }
  .grid-mode .ft-size { margin-top: 8px; }
  .grid-mode .ft-time { display: block; }
  .sort-select { width: 104px; }
  .toolbar-right { width: 100%; }
  .toolbar-search { flex-basis: 100%; }
  .crumb { max-width: 140px; }
  .upload-panel { left: 12px; right: 12px; bottom: 12px; width: auto; }
  .vol-grid { grid-template-columns: 1fr; }
}
</style>
