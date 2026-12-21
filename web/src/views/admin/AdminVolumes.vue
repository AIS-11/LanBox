<script setup>
import { ref, computed, onMounted } from 'vue';
import { api } from '../../api.js';
import { toast } from '../../store.js';
import { formatBytes, filesUrl } from '../../utils.js';
import Icon from '../../components/Icon.vue';
import Modal from '../../components/Modal.vue';
import FolderPicker from '../../components/FolderPicker.vue';

const items = ref([]);
const users = ref([]);
const loading = ref(true);
const error = ref('');

const modal = ref(null); // { mode, form }
const saving = ref(false);
const formError = ref('');
const pickerOpen = ref(false);
const deleteTarget = ref(null);
const deleting = ref(false);

const accessLabel = { public: '公开访问', users: '登录可见', private: '指定成员' };
const accessClass = { public: 'tag-public', users: 'tag-users', private: 'tag-private' };
const accessOptions = [
  { value: 'public', title: '公开访问', desc: '局域网内任何人无需登录即可浏览与下载' },
  { value: 'users', title: '登录可见', desc: '任何已登录的账号都可以访问' },
  { value: 'private', title: '指定成员', desc: '仅管理员与选中的账号可以访问' },
];

const privateUsers = computed(() => users.value.filter((u) => u.role !== 'admin'));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [v, u] = await Promise.all([api('/admin/volumes'), api('/admin/users')]);
    items.value = v.items || [];
    users.value = u.items || [];
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  formError.value = '';
  modal.value = {
    mode: 'create',
    form: { name: '', mount: '', path: '', description: '', access: 'public', allowedUsers: [], write: false, media: true },
  };
}

function openEdit(v) {
  formError.value = '';
  modal.value = {
    mode: 'edit',
    form: {
      id: v.id,
      name: v.name,
      mount: v.mount,
      path: v.path,
      description: v.description || '',
      access: v.access,
      allowedUsers: [...(v.allowedUsers || [])],
      write: !!v.write,
      media: !!v.media,
    },
  };
}

function onPicked(p) {
  pickerOpen.value = false;
  if (!modal.value) return;
  const f = modal.value.form;
  f.path = p;
  const base = p.split(/[\\/]/).filter(Boolean).pop() || '';
  if (!f.name) f.name = base;
  if (!f.mount) f.mount = `/${base}`;
}

function toggleMember(id) {
  const list = modal.value.form.allowedUsers;
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.push(id);
}

async function save() {
  const f = modal.value.form;
  formError.value = '';
  if (!f.name.trim()) { formError.value = '请填写显示名称'; return; }
  if (!f.mount.trim()) { formError.value = '请填写挂载路径，例如 /影视'; return; }
  if (!f.path.trim()) { formError.value = '请选择或填写本地文件夹'; return; }
  if (f.access === 'private' && !f.allowedUsers.length) { formError.value = '「指定成员」至少需要选择一名用户'; return; }
  saving.value = true;
  try {
    const body = { ...f };
    if (modal.value.mode === 'create') {
      await api('/admin/volumes', { method: 'POST', body });
      toast(`已挂载目录：${f.mount}`, 'success');
    } else {
      await api(`/admin/volumes/${f.id}`, { method: 'PUT', body });
      toast('共享目录已更新', 'success');
    }
    modal.value = null;
    await load();
  } catch (e) {
    formError.value = e.message;
  } finally {
    saving.value = false;
  }
}

async function confirmDelete() {
  deleting.value = true;
  try {
    const res = await api(`/admin/volumes/${deleteTarget.value.id}`, { method: 'DELETE' });
    toast(`已移除共享目录「${deleteTarget.value.name}」${res.removedShares ? `，同时取消 ${res.removedShares} 个分享链接` : ''}`, 'success');
    deleteTarget.value = null;
    await load();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    deleting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="ad-page">
    <div class="ad-head">
      <div>
        <div class="kicker">VOLUMES · 共享目录</div>
        <h1>共享目录</h1>
        <p class="sub">把电脑上的文件夹挂载为网页路径，配置访问权限与写入能力。移除挂载只影响网页访问，不会删除本地文件。</p>
      </div>
      <div class="row gap-8">
        <button class="btn btn-sm" type="button" @click="load"><Icon name="refresh" :size="15" :class="{ spin: loading }" /> 刷新</button>
        <button class="btn btn-sm btn-primary" type="button" @click="openCreate"><Icon name="plus" :size="15" /> 挂载目录</button>
      </div>
    </div>

    <div v-if="loading && !items.length" class="v-grid">
      <div v-for="i in 3" :key="i" class="ad-card ad-card-pad">
        <div class="skel" style="width: 45%; height: 22px"></div>
        <div class="skel mt-12" style="width: 70%; height: 13px"></div>
        <div class="skel mt-16" style="width: 100%; height: 40px"></div>
      </div>
    </div>

    <div v-else-if="error" class="ad-card empty">
      <div class="empty-icon"><Icon name="alert" :size="26" /></div>
      <h3>加载失败</h3>
      <p>{{ error }}</p>
      <button class="btn mt-8" type="button" @click="load">重试</button>
    </div>

    <div v-else-if="items.length" class="v-grid">
      <article v-for="v in items" :key="v.id" class="ad-card vcard">
        <div class="row between gap-10" style="align-items: flex-start">
          <div class="row gap-10" style="min-width: 0">
            <span class="icon-chip dark" style="width: 40px; height: 40px; border-radius: 12px"><Icon name="folder" :size="19" /></span>
            <div style="min-width: 0">
              <h3 class="v-name">{{ v.name }}</h3>
              <div class="mono v-mount">{{ v.mount }}</div>
            </div>
          </div>
          <div class="row gap-6 wrap" style="justify-content: flex-end">
            <span v-if="!v.exists" class="tag tag-danger">目录不可用</span>
            <span class="tag" :class="accessClass[v.access]">{{ accessLabel[v.access] }}</span>
            <span v-if="v.write" class="tag tag-dark">可写</span>
          </div>
        </div>

        <p class="v-desc">{{ v.description || '暂无描述' }}</p>

        <div class="v-path row gap-8">
          <Icon name="drive" :size="14" class="muted" style="flex: 0 0 auto" />
          <span class="mono ellipsis" :title="v.path">{{ v.path }}</span>
        </div>

        <div class="v-stats">
          <div class="vs"><span class="vs-n">{{ v.stats?.files ?? 0 }}</span><span class="vs-l">文件</span></div>
          <div class="vs"><span class="vs-n">{{ formatBytes(v.stats?.size || 0) }}</span><span class="vs-l">占用空间</span></div>
          <div class="vs">
            <span class="vs-n">
              <template v-if="v.media && v.mediaCounts">{{ v.mediaCounts.total }}</template>
              <template v-else-if="v.media">索引中…</template>
              <template v-else>未启用</template>
            </span>
            <span class="vs-l">影音库</span>
          </div>
        </div>

        <div class="v-foot row between gap-8">
          <RouterLink :to="filesUrl(v.mount)" class="btn btn-sm btn-ghost"><Icon name="external" :size="14" /> 在门户打开</RouterLink>
          <div class="row gap-6">
            <button class="btn btn-sm" type="button" @click="openEdit(v)"><Icon name="edit" :size="14" /> 编辑</button>
            <button class="btn btn-sm btn-danger" type="button" @click="deleteTarget = v"><Icon name="trash" :size="14" /> 移除</button>
          </div>
        </div>
      </article>
    </div>

    <div v-else class="ad-card empty">
      <div class="empty-icon"><Icon name="folder" :size="26" /></div>
      <h3>还没有挂载共享目录</h3>
      <p>选择一个本机文件夹，设置它在网页上显示的路径与访问权限，就能在局域网内共享其中的文件与影音。</p>
      <button class="btn btn-primary mt-8" type="button" @click="openCreate"><Icon name="plus" :size="16" /> 挂载第一个目录</button>
    </div>

    <!-- 编辑 / 新建 -->
    <Modal
      v-if="modal"
      :title="modal.mode === 'create' ? '挂载共享目录' : '编辑共享目录'"
      :subtitle="modal.mode === 'create' ? '把本机文件夹映射到网页路径，并设置访问权限' : '修改后立即生效，无需重启服务'"
      size="modal-lg"
      @close="modal = null"
    >
      <div class="form-grid">
        <div class="field">
          <label class="label">显示名称</label>
          <input v-model="modal.form.name" class="input" maxlength="30" placeholder="例如：影视库、办公资料" />
        </div>
        <div class="field">
          <label class="label">挂载路径</label>
          <input v-model="modal.form.mount" class="input mono" placeholder="/影视" />
          <div class="hint">访问 URL 中的虚拟路径，以 / 开头，例如 /影视/电影</div>
        </div>
      </div>

      <div class="field">
        <label class="label">本地文件夹（服务器上的绝对路径）</label>
        <div class="row gap-8">
          <input v-model="modal.form.path" class="input mono grow" placeholder="D:\Media\Movies" />
          <button class="btn btn-dark" type="button" @click="pickerOpen = true"><Icon name="folder" :size="15" /> 浏览…</button>
        </div>
        <div class="hint">文件夹必须已经存在；服务会以当前系统账号的权限读取它</div>
      </div>

      <div class="field">
        <label class="label">描述（可选）</label>
        <input v-model="modal.form.description" class="input" maxlength="120" placeholder="一句话说明这个目录里有什么" />
      </div>

      <div class="field">
        <label class="label">访问权限</label>
        <div class="radio-cards">
          <label v-for="o in accessOptions" :key="o.value" class="radio-card">
            <input v-model="modal.form.access" type="radio" name="vol-access" :value="o.value" />
            <span class="rc-title">{{ o.title }}</span>
            <span class="rc-desc">{{ o.desc }}</span>
          </label>
        </div>
        <div v-if="modal.form.access === 'private'" class="member-box">
          <div class="tiny muted mb-8">选择可以访问该目录的普通用户（管理员始终可见）：</div>
          <div v-if="privateUsers.length" class="row wrap gap-8">
            <label v-for="u in privateUsers" :key="u.id" class="member-chip" :class="{ on: modal.form.allowedUsers.includes(u.id) }">
              <input type="checkbox" :checked="modal.form.allowedUsers.includes(u.id)" @change="toggleMember(u.id)" />
              <span>{{ u.displayName || u.username }}</span>
              <span class="mono tiny muted">@{{ u.username }}</span>
            </label>
          </div>
          <div v-else class="hint">还没有普通用户账号，请先到「用户管理」中创建用户。</div>
        </div>
      </div>

      <div class="opt-grid">
        <label class="opt-card">
          <span class="row between gap-10">
            <span>
              <span class="strong" style="font-size: 13.5px">允许上传与文件管理</span>
              <span class="hint" style="display: block; margin-top: 2px">公开/登录可见目录中，已登录用户可上传、新建文件夹、重命名与删除；管理员始终可写</span>
            </span>
            <span class="switch"><input v-model="modal.form.write" type="checkbox" /><span class="track"></span></span>
          </span>
        </label>
        <label class="opt-card">
          <span class="row between gap-10">
            <span>
              <span class="strong" style="font-size: 13.5px">纳入影音库</span>
              <span class="hint" style="display: block; margin-top: 2px">自动索引目录中的视频、音乐与图片，并展示在「影音中心」</span>
            </span>
            <span class="switch"><input v-model="modal.form.media" type="checkbox" /><span class="track"></span></span>
          </span>
        </label>
      </div>

      <div v-if="formError" class="notice danger mt-12"><Icon name="alert" :size="15" /> {{ formError }}</div>

      <template #footer>
        <button class="btn btn-ghost" type="button" @click="modal = null">取消</button>
        <button class="btn btn-primary" type="button" :disabled="saving" @click="save">
          <Icon :name="saving ? 'rotate' : 'check'" :size="15" :class="{ spin: saving }" />
          {{ saving ? '保存中…' : (modal.mode === 'create' ? '挂载目录' : '保存修改') }}
        </button>
      </template>
    </Modal>

    <FolderPicker v-if="pickerOpen" :initial="modal?.form?.path || ''" title="选择要挂载的本地文件夹" @select="onPicked" @close="pickerOpen = false" />

    <!-- 删除确认 -->
    <Modal v-if="deleteTarget" title="移除共享目录" @close="deleteTarget = null">
      <p style="line-height: 1.7">
        确定要移除共享目录 <strong>「{{ deleteTarget.name }}」</strong>（{{ deleteTarget.mount }}）吗？
      </p>
      <div class="notice mt-12">
        <Icon name="info" :size="15" />
        <span>仅移除网页挂载与相关分享链接，本地文件夹 <span class="mono">{{ deleteTarget.path }}</span> 中的文件不会被删除。</span>
      </div>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="deleteTarget = null">取消</button>
        <button class="btn btn-danger" type="button" :disabled="deleting" @click="confirmDelete">
          <Icon name="trash" :size="15" /> {{ deleting ? '移除中…' : '确认移除' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.v-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 16px;
}
.vcard {
  padding: 18px 20px 16px;
  display: flex;
  flex-direction: column;
}
.v-name { font-size: 17px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.3; word-break: break-word; }
.v-mount { font-size: 12px; color: var(--accent-ink); margin-top: 3px; word-break: break-all; }
.v-desc {
  font-size: 13px;
  color: var(--muted);
  line-height: 1.6;
  margin-top: 10px;
  min-height: 1.6em;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.v-path {
  margin-top: 12px;
  background: var(--paper);
  border: 1px solid var(--line-soft);
  border-radius: 9px;
  padding: 7px 10px;
  font-size: 11.5px;
  color: var(--ink-2);
  min-width: 0;
}
.v-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin-top: 14px;
  border-top: 1px dashed var(--line);
  padding-top: 12px;
}
.vs { display: flex; flex-direction: column; gap: 2px; }
.vs + .vs { border-left: 1px solid var(--line-soft); padding-left: 12px; }
.vs-n { font-size: 14.5px; font-weight: 800; letter-spacing: -0.01em; }
.vs-l { font-size: 11px; color: var(--muted); }
.v-foot { margin-top: 14px; padding-top: 12px; border-top: 1px dashed var(--line); }

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.member-box {
  margin-top: 10px;
  padding: 12px;
  border: 1px dashed var(--line);
  border-radius: 12px;
  background: var(--paper);
}
.member-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  transition: all 0.15s;
}
.member-chip input { display: none; }
.member-chip.on { border-color: var(--accent); background: var(--accent); color: #fff; }
.member-chip.on .muted { color: rgba(255, 255, 255, 0.62); }

.opt-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.opt-card {
  display: block;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  cursor: pointer;
}

@media (max-width: 720px) {
  .form-grid, .opt-grid { grid-template-columns: 1fr; }
  .v-grid { grid-template-columns: 1fr; }
}
</style>
