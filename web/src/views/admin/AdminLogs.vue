<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { api } from '../../api.js';
import { formatDate, debounce } from '../../utils.js';
import Icon from '../../components/Icon.vue';

const items = ref([]);
const loading = ref(true);
const error = ref('');
const type = ref('');
const qInput = ref('');
const q = ref('');
const autoRefresh = ref(true);
const lastLoaded = ref(null);
let timer = null;

const types = [
  { value: '', label: '全部类型' },
  { value: 'download', label: '下载' },
  { value: 'stream', label: '播放' },
  { value: 'upload', label: '上传' },
  { value: 'file', label: '文件操作' },
  { value: 'login', label: '登录' },
  { value: 'share', label: '分享' },
  { value: 'sync', label: '同步' },
  { value: 'admin', label: '管理操作' },
  { value: 'system', label: '系统' },
];
const logMeta = {
  download: { icon: 'download', cls: 'lt-download', label: '下载' },
  stream: { icon: 'play', cls: 'lt-stream', label: '播放' },
  upload: { icon: 'upload', cls: 'lt-upload', label: '上传' },
  file: { icon: 'file', cls: 'lt-file', label: '文件' },
  login: { icon: 'login', cls: 'lt-login', label: '登录' },
  share: { icon: 'share', cls: 'lt-share', label: '分享' },
  sync: { icon: 'sync', cls: 'lt-sync', label: '同步' },
  admin: { icon: 'shield', cls: 'lt-admin', label: '管理' },
  system: { icon: 'server', cls: 'lt-system', label: '系统' },
};

async function load(silent = false) {
  if (!silent) loading.value = true;
  error.value = '';
  try {
    const params = new URLSearchParams({ limit: '200' });
    if (type.value) params.set('type', type.value);
    if (q.value) params.set('q', q.value);
    const res = await api('/admin/logs?' + params.toString());
    items.value = res.items || [];
    lastLoaded.value = Date.now();
  } catch (e) {
    if (!silent) error.value = e.message;
  } finally {
    loading.value = false;
  }
}

const applySearch = debounce(() => {
  q.value = qInput.value.trim();
  load();
}, 350);
watch(qInput, () => applySearch());
watch(type, () => load());

onMounted(async () => {
  await load();
  timer = setInterval(() => {
    if (autoRefresh.value && document.visibilityState === 'visible') load(true);
  }, 5000);
});
onBeforeUnmount(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <div class="ad-page">
    <div class="ad-head">
      <div>
        <div class="kicker">ACTIVITY LOG · 活动日志</div>
        <h1>活动日志</h1>
        <p class="sub">记录最近 800 条访问、下载、播放、上传、分享、同步与管理操作，并同时按天写入 data/logs 目录下的 JSONL 文件。当前显示 {{ items.length }} 条。</p>
      </div>
      <button class="btn btn-sm" type="button" @click="load()"><Icon name="refresh" :size="15" :class="{ spin: loading }" /> 刷新</button>
    </div>

    <div class="ad-card ad-card-pad log-toolbar">
      <div class="row gap-8 wrap">
        <div class="input-icon" style="width: 240px; max-width: 100%">
          <Icon name="search" :size="15" />
          <input v-model="qInput" class="input input-sm" type="search" placeholder="搜索消息、用户或 IP…" />
        </div>
        <select v-model="type" class="select input-sm" style="width: 140px">
          <option v-for="t in types" :key="t.value" :value="t.value">{{ t.label }}</option>
        </select>
        <label class="switch" style="margin-left: auto">
          <input v-model="autoRefresh" type="checkbox" />
          <span class="track"></span>
          <span class="small muted">每 5 秒自动刷新</span>
        </label>
      </div>
    </div>

    <div v-if="error" class="notice danger mt-16"><Icon name="alert" :size="15" /> {{ error }}</div>

    <div v-else-if="loading && !items.length" class="ad-card ad-card-pad mt-16">
      <div v-for="i in 6" :key="i" class="skel" :style="{ width: `${88 - i * 6}%`, height: '16px', marginTop: i === 1 ? 0 : '14px' }"></div>
    </div>

    <div v-else-if="items.length" class="table-wrap mt-16">
      <table class="table logs-table">
        <thead>
          <tr>
            <th style="width: 148px">时间</th>
            <th style="width: 84px">类型</th>
            <th>内容</th>
            <th style="width: 110px">用户</th>
            <th style="width: 130px">来源 IP</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(l, i) in items" :key="l.ts + '-' + i">
            <td class="mono tiny muted nowrap">{{ formatDate(l.ts) }}</td>
            <td>
              <span class="log-type" :class="logMeta[l.type]?.cls || 'lt-system'">
                <Icon :name="logMeta[l.type]?.icon || 'info'" :size="11" style="margin-right: 4px" />
                {{ logMeta[l.type]?.label || l.type }}
              </span>
            </td>
            <td class="log-msg">{{ l.message }}</td>
            <td class="small ellipsis" style="max-width: 130px">{{ l.user || '—' }}</td>
            <td class="mono tiny muted">{{ l.ip || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else class="ad-card empty mt-16">
      <div class="empty-icon"><Icon name="history" :size="26" /></div>
      <h3>没有符合条件的日志</h3>
      <p>换个关键词或类型筛选试试。新的访问与操作会实时记录在这里。</p>
    </div>
  </div>
</template>

<style scoped>
.log-toolbar { padding: 12px 14px; }
.log-msg { font-size: 13.5px; line-height: 1.5; word-break: break-word; }
.logs-table td { padding-top: 9px; padding-bottom: 9px; }
</style>
