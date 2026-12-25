<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../../api.js';
import { store, toast } from '../../store.js';
import { formatBytes, formatDate, timeAgo, copyText } from '../../utils.js';
import Icon from '../../components/Icon.vue';

const router = useRouter();
const data = ref(null);
const loading = ref(true);
const error = ref('');
const copiedUrl = ref('');
let timer = null;
let rescanPoller = null;

const logMeta = {
  download: { icon: 'download', cls: 'lt-download' },
  stream: { icon: 'play', cls: 'lt-stream' },
  upload: { icon: 'upload', cls: 'lt-upload' },
  file: { icon: 'file', cls: 'lt-file' },
  login: { icon: 'login', cls: 'lt-login' },
  share: { icon: 'share', cls: 'lt-share' },
  sync: { icon: 'sync', cls: 'lt-sync' },
  admin: { icon: 'shield', cls: 'lt-admin' },
  system: { icon: 'server', cls: 'lt-system' },
};
const logLabel = { download: '下载', stream: '播放', upload: '上传', file: '文件', login: '登录', share: '分享', sync: '同步', admin: '管理', system: '系统' };

const greeting = computed(() => {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
});
const today = computed(() => {
  const d = new Date();
  const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${wd}`;
});
const uptimeText = computed(() => {
  const s = data.value?.server?.uptime || 0;
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} 天 ${h} 小时` : h > 0 ? `${h} 小时 ${m} 分钟` : `${m} 分钟`;
});
const totalVolumeSize = computed(() => (data.value?.volumes || []).reduce((s, v) => s + (v.stats?.size || 0), 0));
const maxVolumeSize = computed(() => Math.max(1, ...(data.value?.volumes || []).map((v) => v.stats?.size || 0)));
const mediaTotal = computed(() => (data.value?.media?.index || []).reduce((s, x) => s + (x.counts?.total || 0), 0));
const scanning = computed(() => data.value?.media?.scanning?.scanning);

async function load(silent = false) {
  if (!silent) loading.value = true;
  try {
    data.value = await api('/admin/overview');
    error.value = '';
  } catch (e) {
    if (!silent) error.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function rescan() {
  try {
    await api('/admin/media/rescan', { method: 'POST', body: {} });
    toast('已开始重新扫描影音库', 'info');
    await load(true);
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function copyUrl(url) {
  if (await copyText(url)) {
    copiedUrl.value = url;
    toast('已复制访问地址', 'success');
    setTimeout(() => { if (copiedUrl.value === url) copiedUrl.value = ''; }, 1600);
  }
}

function syncSummary(t) {
  const lr = t.lastRun;
  if (t.running) return '正在同步…';
  if (!lr) return '尚未运行';
  if (lr.error) return `出错：${lr.error}`;
  if (lr.canceled) return '上次运行已取消';
  const s = lr.summary || {};
  return `复制 ${s.copied || 0} · 删除 ${s.deleted || 0} · 冲突 ${s.conflicts || 0} · ${timeAgo(lr.finishedAt)}`;
}

onMounted(async () => {
  await load();
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') load(true);
  }, 6000);
});
onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  if (rescanPoller) clearInterval(rescanPoller);
});
</script>

<template>
  <div class="ad-page">
    <div class="ad-head">
      <div>
        <h1>{{ greeting }}，{{ store.user?.displayName || store.user?.username }}</h1>
        <p class="sub">{{ today }} · 已连续运行 {{ uptimeText }}</p>
      </div>
      <div class="row gap-8 wrap">
        <button class="btn btn-sm" type="button" :disabled="scanning" @click="rescan">
          <Icon :name="scanning ? 'rotate' : 'refresh'" :size="15" :class="{ spin: scanning }" />
          {{ scanning ? '正在扫描影音库…' : '重新扫描影音库' }}
        </button>
        <RouterLink to="/admin/sync" class="btn btn-sm btn-primary"><Icon name="plus" :size="15" /> 新建同步任务</RouterLink>
      </div>
    </div>

    <div v-if="loading && !data" class="stat-grid">
      <div v-for="i in 5" :key="i" class="stat"><div class="skel" style="width: 50%; height: 11px"></div><div class="skel mt-12" style="width: 40%; height: 28px"></div></div>
    </div>
    <div v-else-if="error && !data" class="ad-card empty">
      <div class="empty-icon"><Icon name="alert" :size="26" /></div>
      <h3>加载失败</h3>
      <p>{{ error }}</p>
      <button class="btn mt-8" type="button" @click="load()">重试</button>
    </div>

    <template v-else-if="data">
      <!-- 指标 -->
      <div class="stat-grid">
        <div class="stat">
          <div class="s-label"><Icon name="activity" :size="12" /> 访问请求</div>
          <div class="s-value">{{ data.stats.requests.toLocaleString() }}</div>
        </div>
        <div class="stat">
          <div class="s-label"><Icon name="download" :size="12" /> 下载次数</div>
          <div class="s-value">{{ data.stats.downloads.toLocaleString() }}</div>
        </div>
        <div class="stat">
          <div class="s-label"><Icon name="play" :size="12" /> 在线播放</div>
          <div class="s-value">{{ data.stats.streams.toLocaleString() }}</div>
        </div>
        <div class="stat">
          <div class="s-label"><Icon name="upload" :size="12" /> 上传文件</div>
          <div class="s-value">{{ data.stats.uploads.toLocaleString() }}</div>
        </div>
        <div class="stat">
          <div class="s-label"><Icon name="wifi" :size="12" /> 对外流量</div>
          <div class="s-value">{{ formatBytes(data.stats.bytesOut) }}</div>
        </div>
      </div>

      <div class="dash-cols mt-20">
        <!-- 左列 -->
        <div class="dash-col">
          <!-- 局域网访问 -->
          <section class="ad-card ad-card-pad lan-card">
            <div class="ad-sec-title">
              <span class="row gap-8"><Icon name="wifi" :size="17" /> 局域网访问</span>
              <span class="tag tag-public tag-dot">服务运行中</span>
            </div>
            <div class="lan-body">
              <div class="lan-info grow">
                <div class="mono tiny muted">主访问地址</div>
                <div class="lan-primary mono">{{ data.server.primaryUrl }}</div>
                <div class="lan-list">
                  <div v-for="u in data.server.lanIps" :key="u.url" class="lan-row">
                    <div class="grow" style="min-width: 0">
                      <div class="mono" style="font-size: 12.5px">{{ u.url }}</div>
                      <div class="tiny muted">{{ u.name }}<span v-if="u.virtual"> · 虚拟网卡</span></div>
                    </div>
                    <button class="btn-icon" type="button" :title="copiedUrl === u.url ? '已复制' : '复制地址'" @click="copyUrl(u.url)">
                      <Icon :name="copiedUrl === u.url ? 'check' : 'copy'" :size="15" />
                    </button>
                  </div>
                </div>
                <div class="hint" style="margin-top: 4px">同一局域网内的设备在浏览器打开任一地址即可访问。</div>
              </div>
              <div v-if="data.server.qr" class="qr-box">
                <img :src="data.server.qr" alt="局域网访问二维码" width="124" height="124" />
                <div class="mono tiny muted" style="text-align: center; margin-top: 6px">扫码访问</div>
              </div>
            </div>
          </section>

          <!-- 共享目录 -->
          <section class="ad-card ad-card-pad">
            <div class="ad-sec-title">
              <span class="row gap-8"><Icon name="folder" :size="17" /> 共享目录与存储</span>
              <RouterLink to="/admin/volumes" class="btn btn-sm btn-ghost">管理 <Icon name="arrowRight" :size="14" /></RouterLink>
            </div>
            <div v-if="data.volumes.length" class="vol-list">
              <div v-for="v in data.volumes" :key="v.id" class="dvol">
                <div class="row between gap-10">
                  <div class="row gap-10" style="min-width: 0">
                    <span class="icon-chip dark"><Icon name="folder" :size="16" /></span>
                    <div style="min-width: 0">
                      <div class="row gap-6">
                        <span class="ellipsis strong" style="font-size: 13px">{{ v.name }}</span>
                        <span class="mono tiny muted">{{ v.mount }}</span>
                        <span v-if="!v.exists" class="tag tag-danger">不可用</span>
                        <span v-if="v.write" class="tag tag-dark">可写</span>
                      </div>
                      <div class="ellipsis mono tiny muted" :title="v.path">{{ v.path }}</div>
                    </div>
                  </div>
                  <div class="right-meta mono tiny">
                    <span class="strong" style="font-size: 12px; color: var(--ink)">{{ formatBytes(v.stats.size) }}</span>
                    <span class="muted"> · {{ v.stats.files }} 个文件</span>
                  </div>
                </div>
                <div class="bar"><div class="bar-fill" :style="{ width: Math.max(2, (v.stats.size / maxVolumeSize) * 100) + '%' }"></div></div>
              </div>
              <div class="row between total-row mono tiny muted">
                <span>共 {{ data.volumes.length }} 个目录</span>
                <span>占用 {{ formatBytes(totalVolumeSize) }}</span>
              </div>
            </div>
            <div v-else class="empty" style="padding: 26px 10px">
              <div class="empty-icon"><Icon name="folder" :size="22" /></div>
              <h3>还没有挂载目录</h3>
              <p>把本机文件夹挂载为网页目录，即可开始共享。</p>
              <RouterLink to="/admin/volumes" class="btn btn-sm btn-dark mt-8"><Icon name="plus" :size="14" /> 挂载目录</RouterLink>
            </div>
          </section>

          <!-- 影音索引 -->
          <section class="ad-card ad-card-pad">
            <div class="ad-sec-title">
              <span class="row gap-8"><Icon name="film" :size="17" /> 影音索引 <span class="tag">{{ mediaTotal }} 个媒体文件</span></span>
              <button class="btn btn-sm btn-ghost" type="button" :disabled="scanning" @click="rescan">
                <Icon name="refresh" :size="14" :class="{ spin: scanning }" /> 重新扫描
              </button>
            </div>
            <div v-if="scanning" class="notice info" style="margin-bottom: 12px">
              <Icon name="rotate" :size="15" class="spin" />
              <span>正在扫描「{{ data.media.scanning.volumeName }}」… 完成后新内容会自动出现在影音中心。</span>
            </div>
            <div v-if="data.media.index.length" class="mi-list">
              <div v-for="m in data.media.index" :key="m.volumeId" class="mi-row row between gap-10">
                <div class="row gap-10" style="min-width: 0">
                  <span class="icon-chip accent"><Icon name="film" :size="15" /></span>
                  <div style="min-width: 0">
                    <div class="ellipsis strong" style="font-size: 13px">{{ m.volumeName }} <span v-if="m.truncated" class="tag tag-users" style="margin-left: 4px">已达上限</span></div>
                    <div class="mono tiny muted">
                      视频 {{ m.counts.video }} · 音乐 {{ m.counts.audio }} · 图片 {{ m.counts.image }}
                      <template v-if="m.indexed"> · 更新于 {{ timeAgo(m.scannedAt) }}</template>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div v-else class="hint">暂无可索引的影音目录。在「共享目录」中编辑目录并开启「纳入影音库」即可。</div>
          </section>
        </div>

        <!-- 右列 -->
        <div class="dash-col">
          <!-- 同步任务 -->
          <section class="ad-card ad-card-pad">
            <div class="ad-sec-title">
              <span class="row gap-8"><Icon name="sync" :size="17" /> 同步任务</span>
              <RouterLink to="/admin/sync" class="btn btn-sm btn-ghost">管理 <Icon name="arrowRight" :size="14" /></RouterLink>
            </div>
            <div v-if="data.sync.tasks.length" class="sync-mini-list">
              <RouterLink v-for="t in data.sync.tasks" :key="t.id" to="/admin/sync" class="sync-mini">
                <span class="sm-dot" :class="t.running ? 'run' : (t.lastRun && t.lastRun.ok && !t.lastRun.canceled ? 'ok' : t.lastRun ? 'warn' : '')"></span>
                <div class="grow" style="min-width: 0">
                  <div class="row gap-6">
                    <span class="ellipsis strong" style="font-size: 13.5px">{{ t.name }}</span>
                    <span class="tag" :class="t.mode === 'twoway' ? 'tag-private' : 'tag-ghost'">{{ t.mode === 'twoway' ? '双向' : '单向' }}</span>
                  </div>
                  <div class="mono tiny muted ellipsis" style="margin-top: 2px">{{ syncSummary(t) }}</div>
                </div>
                <Icon name="chevronRight" :size="15" class="muted" />
              </RouterLink>
            </div>
            <div v-else class="empty" style="padding: 24px 10px">
              <div class="empty-icon"><Icon name="sync" :size="22" /></div>
              <h3>还没有同步任务</h3>
              <p>为两个目录建立镜像或双向同步，支持定时与实时监听。</p>
              <RouterLink to="/admin/sync" class="btn btn-sm btn-dark mt-8"><Icon name="plus" :size="14" /> 新建同步任务</RouterLink>
            </div>
          </section>

          <!-- 最近动态 -->
          <section class="ad-card ad-card-pad">
            <div class="ad-sec-title">
              <span class="row gap-8"><Icon name="history" :size="17" /> 最近动态</span>
              <RouterLink to="/admin/logs" class="btn btn-sm btn-ghost">全部日志 <Icon name="arrowRight" :size="14" /></RouterLink>
            </div>
            <div v-if="data.recentLogs.length" class="log-list">
              <div
                v-for="(l, i) in data.recentLogs.slice(0, 6)"
                :key="l.ts + '-' + i"
                class="log-row"
                :title="`${logLabel[l.type] || l.type} · ${l.user || '系统'}${l.ip ? ' · ' + l.ip : ''}`"
              >
                <span class="log-ico" :class="logMeta[l.type]?.cls || 'lt-system'"><Icon :name="logMeta[l.type]?.icon || 'info'" :size="14" /></span>
                <span class="log-msg ellipsis">{{ l.message }}</span>
                <span class="mono tiny muted nowrap">{{ timeAgo(l.ts) }}</span>
              </div>
            </div>
            <div v-else class="hint">暂无活动记录。有人访问、下载、播放或同步时，会显示在这里。</div>
          </section>

          <!-- 分享与账户 -->
          <section class="ad-card ad-card-pad">
            <div class="ad-sec-title">
              <span class="row gap-8"><Icon name="share" :size="17" /> 分享与账户</span>
            </div>
            <div class="quick-grid">
              <RouterLink to="/admin/shares" class="quick-item">
                <span class="icon-chip amber"><Icon name="link" :size="16" /></span>
                <div><div class="qi-n">{{ data.shares.active }}</div><div class="tiny muted">有效分享 · 共 {{ data.shares.total }}</div></div>
              </RouterLink>
              <RouterLink to="/admin/users" class="quick-item">
                <span class="icon-chip"><Icon name="users" :size="16" /></span>
                <div><div class="qi-n">{{ data.users.total }}</div><div class="tiny muted">系统账号</div></div>
              </RouterLink>
              <RouterLink to="/media" class="quick-item">
                <span class="icon-chip teal"><Icon name="playCircle" :size="16" /></span>
                <div><div class="qi-n">影音中心</div><div class="tiny muted">预览门户播放效果</div></div>
              </RouterLink>
              <RouterLink to="/admin/settings" class="quick-item">
                <span class="icon-chip"><Icon name="settings" :size="16" /></span>
                <div><div class="qi-n">系统设置</div><div class="tiny muted">站点名称与访客权限</div></div>
              </RouterLink>
            </div>
          </section>

          <!-- 服务信息 -->
          <section class="ad-card ad-card-pad">
            <div class="ad-sec-title">
              <span class="row gap-8"><Icon name="server" :size="16" /> 服务信息</span>
            </div>
            <dl class="info-list">
              <div><dt>主机名</dt><dd>{{ data.server.hostname }}</dd></div>
              <div><dt>运行环境</dt><dd>{{ data.server.platform }} · Node {{ data.server.node }}</dd></div>
              <div><dt>连续运行</dt><dd>{{ uptimeText }}</dd></div>
            </dl>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dash-cols {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  gap: 18px;
  align-items: start;
}
.dash-col {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}

/* LAN */
.lan-body { display: flex; gap: 18px; align-items: flex-start; }
.lan-primary {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.02em;
  margin-top: 4px;
  word-break: break-all;
}
.lan-list { margin-top: 12px; display: flex; flex-direction: column; gap: 4px; }
.lan-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 9px;
  background: var(--paper);
}
.qr-box {
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 10px 10px 8px;
  flex: 0 0 auto;
}
.qr-box img { display: block; border-radius: 6px; }

/* 目录 */
.vol-list { display: flex; flex-direction: column; gap: 0; }
.dvol { padding: 11px 0; border-bottom: 1px solid var(--line-soft); }
.dvol:first-child { padding-top: 2px; }
.vol-list .dvol:last-of-type { border-bottom: none; padding-bottom: 2px; }
.dvol .right-meta { flex: 0 0 auto; }
.bar {
  height: 4px;
  border-radius: 999px;
  background: var(--paper-2);
  margin-top: 8px;
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #60a5fa, #3b82f6);
}
.total-row { padding-top: 10px; border-top: 1px dashed var(--line); }

/* 影音索引 */
.mi-list { display: flex; flex-direction: column; gap: 8px; }
.mi-row { padding: 8px 10px; border-radius: 11px; background: var(--paper); }

/* 同步 */
.sync-mini-list { display: flex; flex-direction: column; gap: 2px; margin: 0 -8px; }
.sync-mini {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 8px;
  border-radius: 11px;
  transition: background 0.12s;
}
.sync-mini:hover { background: var(--paper); }
.sm-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--line);
  flex: 0 0 auto;
}
.sm-dot.ok { background: var(--teal); }
.sm-dot.warn { background: var(--amber); }
.sm-dot.run { background: var(--accent); animation: pulse-dot 1.2s infinite; }

/* 日志 */
.log-list { display: flex; flex-direction: column; gap: 0; }
.log-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px solid var(--line-soft);
  min-width: 0;
}
.log-row:last-child { border-bottom: none; }
.log-ico {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.log-msg { flex: 1 1 auto; min-width: 0; font-size: 12.5px; line-height: 1.45; }

/* 快捷入口 */
.quick-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.quick-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  transition: border-color 0.15s, transform 0.15s, background 0.15s;
}
.quick-item:hover {
  border-color: #3a4460;
  background: #262c3d;
  transform: translateY(-1px);
}
.qi-n { font-size: 14px; font-weight: 700; }

/* 服务信息 */
.info-list { display: flex; flex-direction: column; }
.info-list > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 0;
  border-bottom: 1px solid var(--line-soft);
  font-size: 12.5px;
}
.info-list > div:last-child { border-bottom: none; }
.info-list dt { color: var(--muted); flex: 0 0 auto; }
.info-list dd { margin: 0; color: var(--ink-2); text-align: right; word-break: break-all; }

@media (max-width: 1100px) {
  .dash-cols { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .lan-body { flex-direction: column; align-items: stretch; }
  .qr-box { align-self: center; }
  .quick-grid { grid-template-columns: 1fr; }
}
</style>
