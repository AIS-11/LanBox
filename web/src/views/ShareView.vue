<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { store } from '../store.js';
import { formatBytes, formatDate, kindLabel, extOf } from '../utils.js';
import Icon from '../components/Icon.vue';

const route = useRoute();
const router = useRouter();
const token = computed(() => String(route.params.token || ''));

const loading = ref(true);
const error = ref('');
const needsPassword = ref(false);
const password = ref('');
const pwError = ref('');
const unlocking = ref(false);
const grant = ref('');
const target = ref(null);

const rel = ref('');
const entries = ref([]);
const listLoading = ref(false);
const listError = ref('');
const playing = ref(null); // { kind, name, rel }

const storageKey = () => `lanbox_share_${token.value}`;

async function loadInfo() {
  loading.value = true;
  error.value = '';
  try {
    let g = '';
    try { g = sessionStorage.getItem(storageKey()) || ''; } catch { /* ignore */ }
    const qs = g ? `?st=${encodeURIComponent(g)}` : '';
    const res = await api(`/share/${token.value}${qs}`);
    if (res.needsPassword) {
      needsPassword.value = true;
      grant.value = '';
      target.value = null;
      return;
    }
    needsPassword.value = false;
    grant.value = res.grant || '';
    target.value = res.target;
    rel.value = '';
    playing.value = null;
    if (res.target.isDir) loadList('');
    document.title = `${res.target.label} · 分享 · ${store.settings.siteName}`;
  } catch (e) {
    error.value = e.message;
    target.value = null;
  } finally {
    loading.value = false;
  }
}

async function unlock() {
  pwError.value = '';
  if (!password.value) {
    pwError.value = '请输入访问密码';
    return;
  }
  unlocking.value = true;
  try {
    const res = await api(`/share/${token.value}/unlock`, { method: 'POST', body: { password: password.value } });
    try { sessionStorage.setItem(storageKey(), res.grant || ''); } catch { /* ignore */ }
    grant.value = res.grant || '';
    needsPassword.value = false;
    password.value = '';
    await loadInfo();
  } catch (e) {
    pwError.value = e.message;
  } finally {
    unlocking.value = false;
  }
}

async function loadList(r) {
  listLoading.value = true;
  listError.value = '';
  try {
    const qs = new URLSearchParams({ rel: r });
    if (grant.value) qs.set('st', grant.value);
    const res = await api(`/share/${token.value}/list?${qs.toString()}`);
    rel.value = res.rel || '';
    entries.value = res.entries || [];
  } catch (e) {
    listError.value = e.message;
  } finally {
    listLoading.value = false;
  }
}

function qsWith(relPath) {
  const qs = new URLSearchParams();
  if (relPath) qs.set('rel', relPath);
  if (grant.value) qs.set('st', grant.value);
  return qs.toString();
}
function shareFileUrl(kind, relPath) {
  return `/api/share/${token.value}/${kind}?${qsWith(relPath)}`;
}
function downloadUrlOf(relPath) {
  return shareFileUrl('download', relPath);
}
function streamUrlOf(relPath) {
  return shareFileUrl('stream', relPath);
}

const singleKind = computed(() => {
  if (!target.value || target.value.isDir) return '';
  if (['video', 'audio', 'image'].includes(target.value.kind)) return target.value.kind;
  return '';
});
const singlePlayable = computed(() => ['video', 'audio'].includes(singleKind.value));

function openEntry(e) {
  if (e.isDir) {
    playing.value = null;
    loadList(e.rel);
    return;
  }
  if (e.playable) {
    playing.value = { kind: e.kind, name: e.name, rel: e.rel };
    return;
  }
  window.location.href = downloadUrlOf(e.rel);
}

function breadcrumbParts() {
  return rel.value ? rel.value.split('/').filter(Boolean) : [];
}
function goRel(r) {
  playing.value = null;
  loadList(r);
}
function goUp() {
  const parts = breadcrumbParts();
  parts.pop();
  goRel(parts.join('/'));
}
function entryIcon(e) {
  if (e.isDir) return 'folder';
  return { video: 'film', audio: 'music', image: 'image', archive: 'archive', subtitle: 'subtitles', doc: 'text' }[e.kind] || 'file';
}
function entryIconClass(e) {
  if (e.isDir) return 'ico-folder';
  return `ico-${e.kind}`;
}

watch(token, () => loadInfo());
onMounted(loadInfo);
</script>

<template>
  <div class="share-page">
    <header class="share-top">
      <div class="container row between">
        <RouterLink to="/" class="row gap-10 brand-link">
          <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
            <defs>
              <linearGradient id="share-logo" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="#4b8dfb" />
                <stop offset="1" stop-color="#2f6fed" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" rx="19" fill="url(#share-logo)" />
            <path d="M20 17h8v23h17v7H20z" fill="#fff" />
            <circle cx="45" cy="21" r="5.5" fill="#2b2f4a" opacity="0.78" />
          </svg>
          <span class="strong">{{ store.settings.siteName }}</span>
        </RouterLink>
        <span class="kicker no-line">SHARED LINK · 分享链接</span>
      </div>
    </header>

    <main class="container share-main">
      <!-- 加载 -->
      <div v-if="loading" class="card share-card card-pad">
        <div class="skel" style="width: 34%; height: 14px"></div>
        <div class="skel mt-16" style="width: 62%; height: 32px"></div>
        <div class="skel mt-16" style="width: 100%; height: 80px"></div>
      </div>

      <!-- 失效 -->
      <div v-else-if="error" class="card share-card empty">
        <div class="empty-icon"><Icon name="link" :size="26" /></div>
        <h3>分享链接无法访问</h3>
        <p>{{ error }}</p>
        <RouterLink to="/" class="btn btn-dark mt-8">回到首页</RouterLink>
      </div>

      <!-- 密码 -->
      <div v-else-if="needsPassword" class="card share-card card-pad pw-card">
        <div class="pw-ico"><Icon name="lock" :size="24" /></div>
        <h1 class="display pw-title">此分享受密码保护</h1>
        <p class="muted" style="font-size: 14px">请输入分享者提供的访问密码后继续。</p>
        <div class="pw-form">
          <input
            v-model="password"
            class="input"
            type="password"
            placeholder="访问密码"
            autocomplete="off"
            autofocus
            @keydown.enter="unlock"
          />
          <button class="btn btn-primary" type="button" :disabled="unlocking" @click="unlock">
            <Icon :name="unlocking ? 'rotate' : 'unlock'" :size="16" :class="{ spin: unlocking }" />
            {{ unlocking ? '验证中…' : '打开分享' }}
          </button>
        </div>
        <div v-if="pwError" class="err-text">{{ pwError }}</div>
      </div>

      <!-- 分享内容 -->
      <template v-else-if="target">
        <div class="card share-card">
          <div class="share-head">
            <div class="share-ico" :class="{ dir: target.isDir }">
              <Icon :name="target.isDir ? 'folder' : (singleKind === 'video' ? 'film' : singleKind === 'audio' ? 'music' : singleKind === 'image' ? 'image' : 'file')" :size="26" />
            </div>
            <div class="grow">
              <div class="kicker no-line">来自 {{ target.volumeName }} · {{ target.isDir ? '文件夹' : kindLabel(target.kind, extOf(target.name)) }}</div>
              <h1 class="display share-title">{{ target.label }}</h1>
              <div class="row wrap gap-8 mt-8">
                <span class="tag tag-public">只读分享</span>
                <span v-if="!target.isDir && target.size" class="tag"><span class="mono">{{ formatBytes(target.size) }}</span></span>
                <span class="tag" :class="target.expiresAt ? 'tag-users' : ''">{{ target.expiresAt ? `${formatDate(target.expiresAt)} 过期` : '长期有效' }}</span>
                <span class="tag tag-line">创建于 {{ formatDate(target.createdAt, false) }}</span>
              </div>
            </div>
            <a v-if="!target.isDir" class="btn btn-primary" :href="downloadUrlOf('')">
              <Icon name="download" :size="16" /> 下载文件
            </a>
          </div>

          <!-- 单个媒体文件：直接播放 -->
          <template v-if="!target.isDir">
            <div v-if="singlePlayable" class="single-player">
              <video v-if="singleKind === 'video'" class="single-video" :src="streamUrlOf('')" controls playsinline preload="metadata"></video>
              <div v-else class="single-audio">
                <div class="sa-ico"><Icon name="music" :size="30" /></div>
                <div class="grow" style="min-width: 0">
                  <div class="strong ellipsis">{{ target.name }}</div>
                  <div class="mono tiny muted">{{ formatBytes(target.size) }}</div>
                </div>
                <audio :src="streamUrlOf('')" controls autoplay style="max-width: 100%"></audio>
              </div>
            </div>
            <div v-else-if="singleKind === 'image'" class="single-image">
              <img :src="streamUrlOf('')" :alt="target.name" />
            </div>
            <div v-else class="single-fallback">
              <Icon name="file" :size="22" />
              <span>点击右上角「下载文件」保存到本地查看</span>
            </div>
          </template>

          <!-- 文件夹 -->
          <template v-else>
            <div class="folder-bar">
              <nav class="crumbs">
                <button type="button" class="crumb" :class="{ current: !rel }" @click="goRel('')">{{ target.label }}</button>
                <template v-for="(part, i) in breadcrumbParts()" :key="i">
                  <Icon name="chevronRight" :size="13" class="crumb-sep" />
                  <button
                    type="button"
                    class="crumb"
                    :class="{ current: i === breadcrumbParts().length - 1 }"
                    @click="goRel(breadcrumbParts().slice(0, i + 1).join('/'))"
                  >{{ part }}</button>
                </template>
              </nav>
              <button v-if="rel" class="btn btn-sm" type="button" @click="goUp"><Icon name="arrowLeft" :size="14" /> 上一级</button>
            </div>

            <!-- 内嵌播放 -->
            <div v-if="playing" class="inline-player">
              <div class="row between gap-10 mb-8">
                <div class="row gap-8" style="min-width: 0">
                  <Icon :name="playing.kind === 'video' ? 'film' : 'music'" :size="16" class="accent" />
                  <span class="strong ellipsis" style="font-size: 13.5px">{{ playing.name }}</span>
                </div>
                <div class="row gap-6">
                  <a class="btn btn-sm" :href="downloadUrlOf(playing.rel)"><Icon name="download" :size="14" /> 下载</a>
                  <button class="btn-icon" type="button" title="关闭播放" @click="playing = null"><Icon name="x" :size="16" /></button>
                </div>
              </div>
              <video v-if="playing.kind === 'video'" :key="playing.rel" class="inline-video" :src="streamUrlOf(playing.rel)" controls autoplay playsinline></video>
              <audio v-else :key="playing.rel" :src="streamUrlOf(playing.rel)" controls autoplay style="width: 100%"></audio>
            </div>

            <!-- 目录内容 -->
            <div v-if="listLoading" class="share-list">
              <div v-for="i in 4" :key="i" class="sl-row">
                <div class="skel" style="width: 34px; height: 34px; border-radius: 10px"></div>
                <div class="skel" :style="{ width: `${30 + i * 9}%`, height: '15px' }"></div>
              </div>
            </div>
            <div v-else-if="listError" class="notice danger mt-12"><Icon name="alert" :size="16" /> {{ listError }}</div>
            <div v-else-if="entries.length" class="share-list">
              <div
                v-for="e in entries"
                :key="e.rel"
                class="sl-row"
                :class="{ clickable: e.isDir || e.playable }"
                tabindex="0"
                @click="openEntry(e)"
                @keydown.enter="openEntry(e)"
              >
                <div class="sl-ico" :class="entryIconClass(e)"><Icon :name="entryIcon(e)" :size="18" /></div>
                <div class="sl-name">
                  <div class="ellipsis nm" :title="e.name">{{ e.name }}</div>
                  <div class="mono tiny muted">{{ e.isDir ? '文件夹' : kindLabel(e.kind, e.ext) }}<template v-if="!e.isDir"> · {{ formatBytes(e.size) }}</template></div>
                </div>
                <div class="mono tiny muted hide-m">{{ formatDate(e.mtimeMs) }}</div>
                <div class="sl-actions" @click.stop>
                  <button v-if="!e.isDir && e.playable" class="btn btn-sm" type="button" @click="playing = { kind: e.kind, name: e.name, rel: e.rel }">
                    <Icon name="play" :size="13" /> 播放
                  </button>
                  <a v-if="!e.isDir" class="btn-icon" :href="downloadUrlOf(e.rel)" :title="`下载 ${e.name}`"><Icon name="download" :size="16" /></a>
                  <button v-if="e.isDir" class="btn-icon" type="button" title="进入文件夹" @click="openEntry(e)"><Icon name="chevronRight" :size="17" /></button>
                </div>
              </div>
            </div>
            <div v-else class="empty" style="padding: 40px 16px">
              <div class="empty-icon"><Icon name="folder" :size="24" /></div>
              <h3>文件夹是空的</h3>
              <p>这个目录里暂时没有任何文件。</p>
            </div>
          </template>
        </div>
      </template>

      <div class="share-foot mono tiny">
        <Icon name="shield" :size="13" /> 由 {{ store.settings.siteName }} 提供局域网分享 · 内容仅限内网访问
      </div>
    </main>
  </div>
</template>

<style scoped>
.share-page {
  min-height: 100vh;
  background:
    radial-gradient(700px 380px at 20% -10%, rgba(59, 130, 246, 0.12) 0%, rgba(59, 130, 246, 0) 62%),
    var(--paper);
  display: flex;
  flex-direction: column;
}
.share-top {
  padding: 20px 0;
}
.brand-link { color: var(--ink); }
.share-main {
  flex: 1 1 auto;
  width: min(860px, calc(100% - 40px));
  padding: 14px 0 50px;
}
.share-card {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  overflow: hidden;
}
.share-head {
  display: flex;
  align-items: flex-start;
  gap: 18px;
  padding: 24px 26px 20px;
  border-bottom: 1px solid var(--line);
  flex-wrap: wrap;
}
.share-ico {
  width: 58px;
  height: 58px;
  border-radius: 16px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.share-ico.dir { background: var(--purple-soft); color: #a78bfa; }
.share-title {
  font-size: clamp(22px, 3vw, 30px);
  margin-top: 6px;
  word-break: break-word;
  line-height: 1.2;
}

/* 密码 */
.pw-card {
  max-width: 460px;
  margin: 30px auto 0;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 36px 30px;
}
.pw-ico {
  width: 58px;
  height: 58px;
  border-radius: 16px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  display: grid;
  place-items: center;
  margin-bottom: 16px;
}
.pw-title { font-size: 23px; margin-bottom: 8px; }
.pw-form {
  display: flex;
  gap: 8px;
  width: 100%;
  margin-top: 20px;
}
.pw-form .input { flex: 1 1 auto; }
.pw-card .err-text { width: 100%; text-align: left; }

/* 单文件 */
.single-player { padding: 20px 26px 26px; }
.single-video {
  width: 100%;
  max-height: 62vh;
  background: #000;
  border-radius: 12px;
  aspect-ratio: 16 / 9;
  object-fit: contain;
}
.single-audio {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 16px;
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 14px;
}
.sa-ico {
  width: 58px;
  height: 58px;
  border-radius: 16px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.single-image {
  padding: 20px 26px 26px;
  display: flex;
  justify-content: center;
  background: var(--paper);
}
.single-image img {
  max-height: 64vh;
  border-radius: 10px;
  object-fit: contain;
  box-shadow: var(--shadow);
}
.single-fallback {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 26px;
  color: var(--muted);
  font-size: 14px;
}

/* 文件夹 */
.folder-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--line-soft);
  background: var(--surface);
  flex-wrap: wrap;
}
.crumbs { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
.crumb {
  height: 28px;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.crumb:hover { background: var(--paper-2); color: var(--ink); }
.crumb.current { color: var(--ink); background: var(--paper); border: 1px solid var(--line); }
.crumb-sep { color: var(--muted); opacity: 0.5; }

.inline-player {
  padding: 14px 18px 16px;
  background: var(--paper);
  border-bottom: 1px solid var(--line);
}
.inline-video {
  width: 100%;
  max-height: 52vh;
  background: #000;
  border-radius: 10px;
  aspect-ratio: 16 / 9;
  object-fit: contain;
}

.share-list { padding: 6px 8px 10px; }
.sl-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 11px;
  transition: background 0.12s;
}
.sl-row.clickable { cursor: pointer; }
.sl-row.clickable:hover { background: var(--paper); }
.sl-row:hover .nm { color: var(--accent-ink); }
.sl-ico {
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
.sl-name { flex: 1 1 auto; min-width: 0; }
.sl-name .nm { font-size: 14px; font-weight: 600; transition: color 0.12s; }
.sl-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }

.share-foot {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 22px;
  color: var(--muted);
}

@media (max-width: 640px) {
  .share-head { padding: 18px 16px 16px; gap: 12px; }
  .hide-m { display: none; }
  .single-player, .single-image { padding: 14px 14px 18px; }
  .share-card { border-radius: var(--radius); }
  .pw-card { padding: 28px 20px; }
  .pw-form { flex-direction: column; }
  .sl-row { gap: 8px; padding: 8px 6px; }
  .share-top { padding: 14px 0; }
}
</style>
