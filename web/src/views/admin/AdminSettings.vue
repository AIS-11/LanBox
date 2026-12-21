<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { store, initApp, toast } from '../../store.js';
import { formatBytes } from '../../utils.js';
import Icon from '../../components/Icon.vue';

const form = ref({ siteName: '', tagline: '', allowGuest: true, hideDotFiles: true, maxUploadMB: 4096 });
const loading = ref(true);
const saving = ref(false);
const error = ref('');
const overview = ref(null);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, o] = await Promise.all([api('/admin/settings'), api('/admin/overview')]);
    const d = s.settings;
    form.value = {
      siteName: d.siteName || '',
      tagline: d.tagline || '',
      allowGuest: !!d.allowGuest,
      hideDotFiles: d.hideDotFiles !== false,
      maxUploadMB: Number(d.maxUploadMB) || 4096,
    };
    overview.value = o;
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function save() {
  error.value = '';
  if (!form.value.siteName.trim()) { error.value = '站点名称不能为空'; return; }
  const mb = Number(form.value.maxUploadMB);
  if (!Number.isFinite(mb) || mb < 1 || mb > 65536) { error.value = '单文件上传上限需在 1 - 65536 MB 之间'; return; }
  saving.value = true;
  try {
    const res = await api('/admin/settings', { method: 'PUT', body: { ...form.value, maxUploadMB: Math.round(mb) } });
    await initApp(true);
    toast('设置已保存并立即生效', 'success');
    form.value.maxUploadMB = res.settings.maxUploadMB;
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}

function uptimeText(s) {
  s = s || 0;
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} 天 ${h} 小时 ${m} 分钟` : h > 0 ? `${h} 小时 ${m} 分钟` : `${m} 分钟`;
}

onMounted(load);
</script>

<template>
  <div class="ad-page">
    <div class="ad-head">
      <div>
        <div class="kicker">SETTINGS · 系统设置</div>
        <h1>系统设置</h1>
        <p class="sub">调整站点名称、访客访问策略与上传限制。保存后立即生效，无需重启服务。</p>
      </div>
    </div>

    <div v-if="loading" class="ad-card ad-card-pad">
      <div v-for="i in 4" :key="i" class="skel" :style="{ width: `${70 - i * 8}%`, height: '20px', marginTop: i === 1 ? 0 : '16px' }"></div>
    </div>

    <div v-else class="set-grid">
      <section class="ad-card ad-card-pad">
        <div class="ad-sec-title"><span class="row gap-8"><Icon name="settings" :size="17" /> 站点与访问</span></div>
        <div class="field">
          <label class="label">站点名称</label>
          <input v-model="form.siteName" class="input" maxlength="30" placeholder="蓝匣 LanBox" />
          <div class="hint">显示在顶部导航、登录页与浏览器标题中，最多 30 个字</div>
        </div>
        <div class="field">
          <label class="label">站点标语</label>
          <input v-model="form.tagline" class="input" maxlength="80" placeholder="局域网共享 · 影音中心 · 文件同步" />
        </div>

        <div class="set-row">
          <div>
            <div class="strong" style="font-size: 14px">允许匿名访客浏览</div>
            <div class="hint" style="margin-top: 2px">开启后，未登录的局域网设备可以浏览「公开访问」的共享目录与影音中心；关闭后所有内容都需要登录。</div>
          </div>
          <label class="switch"><input v-model="form.allowGuest" type="checkbox" /><span class="track"></span></label>
        </div>

        <div class="set-row">
          <div>
            <div class="strong" style="font-size: 14px">隐藏点文件</div>
            <div class="hint" style="margin-top: 2px">在目录列表中隐藏以 . 开头的文件与文件夹（如 .git、.DS_Store），影音索引始终跳过它们。</div>
          </div>
          <label class="switch"><input v-model="form.hideDotFiles" type="checkbox" /><span class="track"></span></label>
        </div>

        <div class="field" style="margin-top: 16px; margin-bottom: 0">
          <label class="label">单文件上传上限（MB）</label>
          <div class="row gap-8">
            <input v-model.number="form.maxUploadMB" class="input" type="number" min="1" max="65536" style="width: 160px" />
            <span class="muted small" style="align-self: center">≈ {{ formatBytes((Number(form.maxUploadMB) || 0) * 1024 * 1024) }}</span>
          </div>
          <div class="hint">超过该大小的上传文件会被拒绝；一次最多上传 30 个文件</div>
        </div>

        <div v-if="error" class="notice danger mt-16"><Icon name="alert" :size="15" /> {{ error }}</div>

        <div class="row gap-10 mt-20">
          <button class="btn btn-primary" type="button" :disabled="saving" @click="save">
            <Icon :name="saving ? 'rotate' : 'check'" :size="15" :class="{ spin: saving }" />
            {{ saving ? '保存中…' : '保存设置' }}
          </button>
          <button class="btn btn-ghost" type="button" @click="load">重置</button>
        </div>
      </section>

      <div class="set-side">
        <section class="ad-card ad-card-pad">
          <div class="ad-sec-title"><span class="row gap-8"><Icon name="server" :size="17" /> 服务器信息</span></div>
          <div v-if="overview" class="info-list">
            <div class="info-row"><span class="muted">主访问地址</span><span class="mono strong">{{ overview.server.primaryUrl }}</span></div>
            <div class="info-row"><span class="muted">监听端口</span><span class="mono">{{ overview.server.port }}（可用环境变量 LANBOX_PORT 修改）</span></div>
            <div class="info-row"><span class="muted">主机名</span><span class="mono">{{ overview.server.hostname }}</span></div>
            <div class="info-row"><span class="muted">运行环境</span><span class="mono">{{ overview.server.platform }} · Node {{ overview.server.node }}</span></div>
            <div class="info-row"><span class="muted">服务版本</span><span class="mono">LanBox v{{ overview.server.version }}</span></div>
            <div class="info-row"><span class="muted">已运行</span><span class="mono">{{ uptimeText(overview.server.uptime) }}</span></div>
            <div class="info-row"><span class="muted">数据目录</span><span class="mono break-all">{{ overview.server.dataDir }}</span></div>
            <div class="info-row"><span class="muted">本次对外流量</span><span class="mono">{{ formatBytes(overview.stats.bytesOut) }}</span></div>
          </div>
        </section>

        <section class="ad-card ad-card-pad">
          <div class="ad-sec-title"><span class="row gap-8"><Icon name="shield" :size="17" /> 安全建议</span></div>
          <div class="notice">
            <Icon name="alert" :size="15" />
            <span>首次启动会自动创建默认管理员 <strong>admin / admin123</strong>。请尽快前往「用户管理」修改密码，并为不同使用者创建各自的普通账号。</span>
          </div>
          <RouterLink to="/admin/users" class="btn btn-sm btn-dark mt-12"><Icon name="users" :size="14" /> 前往用户管理</RouterLink>
          <hr class="rule mt-16 mb-12" />
          <div class="hint" style="margin-top: 0">
            所有配置、用户与同步状态都保存在数据目录中（settings.json、users.json、volumes.json、shares.json、sync-tasks.json、sync-state/、media-index.json、logs/）。备份该目录即可迁移整套服务。
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.set-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 18px;
  align-items: start;
}
.set-side { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.set-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  padding: 14px 0;
  border-top: 1px dashed var(--line);
}
.info-list { display: flex; flex-direction: column; }
.info-row {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  padding: 8px 0;
  border-bottom: 1px solid var(--line-soft);
  font-size: 13px;
}
.info-row:last-child { border-bottom: none; }
.info-row > span:first-child { flex: 0 0 auto; }
.info-row > span:last-child { text-align: right; word-break: break-all; }

@media (max-width: 1000px) {
  .set-grid { grid-template-columns: 1fr; }
}
</style>
