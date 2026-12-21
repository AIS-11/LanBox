<script setup>
import { ref, computed, onMounted } from 'vue';
import { api } from '../../api.js';
import { toast } from '../../store.js';
import { absoluteUrl, copyText, formatBytes, formatDate } from '../../utils.js';
import Icon from '../../components/Icon.vue';
import Modal from '../../components/Modal.vue';

const items = ref([]);
const volumes = ref([]);
const loading = ref(true);
const error = ref('');
const copiedId = ref('');

const createOpen = ref(false);
const form = ref({ volumeId: '', rel: '', label: '', password: '', expires: '0' });
const creating = ref(false);
const formError = ref('');
const created = ref(null);
const deleteTarget = ref(null);
const deleting = ref(false);

const expiryOptions = [
  { value: '0', label: '永久有效' },
  { value: '1', label: '1 小时后过期' },
  { value: '24', label: '24 小时后过期' },
  { value: '168', label: '7 天后过期' },
  { value: '720', label: '30 天后过期' },
];

const selectedVolume = computed(() => volumes.value.find((v) => v.id === form.value.volumeId));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, v] = await Promise.all([api('/admin/shares'), api('/admin/volumes')]);
    items.value = s.items || [];
    volumes.value = v.items || [];
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  formError.value = '';
  created.value = null;
  form.value = { volumeId: volumes.value[0]?.id || '', rel: '', label: '', password: '', expires: '0' };
  createOpen.value = true;
}

async function submitCreate() {
  formError.value = '';
  if (!form.value.volumeId) { formError.value = '请选择共享目录'; return; }
  if (form.value.password && form.value.password.length < 4) { formError.value = '访问密码至少 4 位'; return; }
  creating.value = true;
  try {
    const res = await api('/admin/shares', {
      method: 'POST',
      body: {
        volumeId: form.value.volumeId,
        rel: form.value.rel,
        label: form.value.label,
        password: form.value.password,
        expiresInHours: Number(form.value.expires) || 0,
      },
    });
    created.value = { ...res.item, volumeName: selectedVolume.value?.name || '' };
    toast('分享链接已创建', 'success');
    load();
  } catch (e) {
    formError.value = e.message;
  } finally {
    creating.value = false;
  }
}

async function copyLink(item) {
  const url = absoluteUrl(item.url);
  if (await copyText(url)) {
    copiedId.value = item.id;
    toast('已复制分享链接', 'success');
    setTimeout(() => { if (copiedId.value === item.id) copiedId.value = ''; }, 1600);
  } else {
    toast('复制失败，请手动复制', 'warn');
  }
}

async function confirmDelete() {
  deleting.value = true;
  try {
    await api(`/admin/shares/${deleteTarget.value.id}`, { method: 'DELETE' });
    toast('已取消分享链接', 'success');
    deleteTarget.value = null;
    load();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    deleting.value = false;
  }
}

function stateOf(s) {
  if (s.missing) return { label: '内容已移除', cls: 'tag-danger' };
  if (s.expired) return { label: '已过期', cls: 'tag-users' };
  return { label: '有效', cls: 'tag-public' };
}

onMounted(load);
</script>

<template>
  <div class="ad-page">
    <div class="ad-head">
      <div>
        <div class="kicker">SHARE LINKS · 分享链接</div>
        <h1>分享链接</h1>
        <p class="sub">为某个文件或文件夹生成免登录的只读链接，可设置访问密码与有效期。随时可以取消，取消后链接立即失效。</p>
      </div>
      <div class="row gap-8">
        <button class="btn btn-sm" type="button" @click="load"><Icon name="refresh" :size="15" :class="{ spin: loading }" /> 刷新</button>
        <button class="btn btn-sm btn-primary" type="button" @click="openCreate"><Icon name="plus" :size="15" /> 创建分享链接</button>
      </div>
    </div>

    <div v-if="loading && !items.length" class="ad-card ad-card-pad">
      <div v-for="i in 4" :key="i" class="skel" :style="{ width: `${80 - i * 8}%`, height: '18px', marginTop: i === 1 ? 0 : '14px' }"></div>
    </div>

    <div v-else-if="error" class="ad-card empty">
      <div class="empty-icon"><Icon name="alert" :size="26" /></div>
      <h3>加载失败</h3><p>{{ error }}</p>
      <button class="btn mt-8" type="button" @click="load">重试</button>
    </div>

    <div v-else-if="items.length" class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>分享内容</th>
            <th>来源</th>
            <th>状态</th>
            <th>保护</th>
            <th>有效期</th>
            <th>访问 / 下载</th>
            <th>创建</th>
            <th class="col-actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in items" :key="s.id">
            <td>
              <div class="row gap-10">
                <span class="icon-chip" :class="s.isDir ? 'dark' : 'accent'"><Icon :name="s.isDir ? 'folder' : 'file'" :size="15" /></span>
                <div style="min-width: 0">
                  <div class="strong ellipsis" style="font-size: 13.5px; max-width: 220px">{{ s.label }}</div>
                  <div class="mono tiny muted ellipsis" style="max-width: 220px">{{ s.isDir ? '文件夹' : formatBytes(s.size) }} · {{ s.rel || '根目录' }}</div>
                </div>
              </div>
            </td>
            <td><span class="small">{{ s.volumeName || '—' }}</span></td>
            <td><span class="tag" :class="stateOf(s).cls">{{ stateOf(s).label }}</span></td>
            <td>
              <span v-if="s.hasPassword" class="tag tag-private"><Icon name="lock" :size="11" /> 有密码</span>
              <span v-else class="tag tag-line">免密</span>
            </td>
            <td class="nowrap small">{{ s.expiresAt ? formatDate(s.expiresAt) : '永久有效' }}</td>
            <td class="mono small nowrap">{{ s.visits }} / {{ s.downloads }}</td>
            <td class="nowrap small">
              <div>{{ formatDate(s.createdAt, false) }}</div>
              <div class="tiny muted">{{ s.createdBy || '—' }}</div>
            </td>
            <td class="col-actions">
              <div class="row gap-2" style="justify-content: flex-end">
                <button class="btn-icon" type="button" :title="copiedId === s.id ? '已复制' : '复制链接'" :disabled="s.missing || s.expired" @click="copyLink(s)">
                  <Icon :name="copiedId === s.id ? 'check' : 'copy'" :size="16" />
                </button>
                <a class="btn-icon" :class="{ disabled: s.missing || s.expired }" :href="s.url" target="_blank" rel="noopener" title="打开链接">
                  <Icon name="external" :size="16" />
                </a>
                <button class="btn-icon danger" type="button" title="取消分享" @click="deleteTarget = s">
                  <Icon name="trash" :size="16" />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else class="ad-card empty">
      <div class="empty-icon"><Icon name="share" :size="26" /></div>
      <h3>还没有分享链接</h3>
      <p>为文件或文件夹生成一个免登录的只读链接，适合临时发给局域网内的同事或家人。也可以直接在「文件」浏览页面中点击分享按钮创建。</p>
      <button class="btn btn-primary mt-8" type="button" @click="openCreate"><Icon name="plus" :size="16" /> 创建分享链接</button>
    </div>

    <!-- 创建 -->
    <Modal v-if="createOpen" :title="created ? '分享链接已创建' : '创建分享链接'" :subtitle="created ? '复制链接发给对方即可，无需登录' : '选择共享目录与要分享的文件/文件夹，可设置密码与有效期'" @close="createOpen = false">
      <template v-if="!created">
        <div class="field">
          <label class="label">共享目录</label>
          <select v-model="form.volumeId" class="select">
            <option v-if="!volumes.length" value="">（请先挂载共享目录）</option>
            <option v-for="v in volumes" :key="v.id" :value="v.id">{{ v.name }}（{{ v.mount }}）</option>
          </select>
        </div>
        <div class="field">
          <label class="label">相对路径</label>
          <input v-model="form.rel" class="input mono" placeholder="留空表示整个目录，例如：电影/2026" />
          <div class="hint">相对于所选共享目录根目录的路径，指向一个文件夹或单个文件；留空则分享整个目录</div>
        </div>
        <div class="field">
          <label class="label">分享说明（可选）</label>
          <input v-model="form.label" class="input" maxlength="40" placeholder="例如：年会照片、电影合集" />
        </div>
        <div class="form-2">
          <div class="field">
            <label class="label">访问密码（可选）</label>
            <input v-model="form.password" class="input" type="text" autocomplete="off" placeholder="留空表示不需要密码" />
          </div>
          <div class="field">
            <label class="label">有效期</label>
            <select v-model="form.expires" class="select">
              <option v-for="o in expiryOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
        </div>
        <div v-if="formError" class="notice danger"><Icon name="alert" :size="15" /> {{ formError }}</div>
      </template>

      <template v-else>
        <div class="res-box">
          <div class="row between mb-8 wrap gap-8">
            <span class="strong">{{ created.label }}</span>
            <span class="row gap-6">
              <span v-if="created.hasPassword" class="tag tag-private"><Icon name="lock" :size="11" /> 有密码</span>
              <span v-else class="tag tag-public">免密码</span>
              <span class="tag" :class="created.expiresAt ? 'tag-users' : ''">{{ created.expiresAt ? `${formatDate(created.expiresAt)} 过期` : '永久有效' }}</span>
            </span>
          </div>
          <div class="url-box mono">{{ absoluteUrl(created.url) }}</div>
          <div class="row gap-8 mt-12 wrap">
            <button class="btn btn-dark grow" type="button" @click="copyLink(created)">
              <Icon :name="copiedId === created.id ? 'check' : 'copy'" :size="15" /> {{ copiedId === created.id ? '已复制' : '复制链接' }}
            </button>
            <a class="btn" :href="created.url" target="_blank" rel="noopener"><Icon name="external" :size="15" /> 打开预览</a>
          </div>
        </div>
        <div class="hint mt-12">访问次数与下载次数会实时统计在列表里；如果设置了密码，请通过其它方式把密码告诉对方。</div>
      </template>

      <template #footer>
        <template v-if="!created">
          <button class="btn btn-ghost" type="button" @click="createOpen = false">取消</button>
          <button class="btn btn-primary" type="button" :disabled="creating" @click="submitCreate">
            <Icon :name="creating ? 'rotate' : 'link'" :size="15" :class="{ spin: creating }" />
            {{ creating ? '生成中…' : '生成链接' }}
          </button>
        </template>
        <button v-else class="btn btn-dark" type="button" @click="createOpen = false">完成</button>
      </template>
    </Modal>

    <!-- 取消分享 -->
    <Modal v-if="deleteTarget" title="取消分享链接" @close="deleteTarget = null">
      <p style="line-height: 1.7">确定要取消 <strong>「{{ deleteTarget.label }}」</strong> 的分享链接吗？</p>
      <p class="hint">取消后，任何拿到链接的人都将无法再访问；原文件不受影响。</p>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="deleteTarget = null">保留</button>
        <button class="btn btn-danger" type="button" :disabled="deleting" @click="confirmDelete">
          <Icon name="trash" :size="15" /> {{ deleting ? '处理中…' : '取消分享' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.form-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.res-box {
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 14px;
}
.url-box {
  background: #1b202c;
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 10px 12px;
  font-size: 12.5px;
  word-break: break-all;
  user-select: all;
  line-height: 1.5;
}
.btn-icon.disabled {
  opacity: 0.35;
  pointer-events: none;
}
@media (max-width: 640px) {
  .form-2 { grid-template-columns: 1fr; }
}
</style>
