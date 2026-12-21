<script setup>
import { ref, computed, onMounted } from 'vue';
import { api } from '../../api.js';
import { store, toast } from '../../store.js';
import { formatDate, timeAgo } from '../../utils.js';
import Icon from '../../components/Icon.vue';
import Modal from '../../components/Modal.vue';

const items = ref([]);
const loading = ref(true);
const error = ref('');

const modal = ref(null); // { mode:'create'|'edit', id?, username, displayName, role, password, disabled }
const saving = ref(false);
const formError = ref('');
const deleteTarget = ref(null);
const deleting = ref(false);

const admins = computed(() => items.value.filter((u) => u.role === 'admin' && !u.disabled).length);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await api('/admin/users');
    items.value = res.items || [];
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  formError.value = '';
  modal.value = { mode: 'create', username: '', displayName: '', role: 'user', password: '', disabled: false };
}

function openEdit(u) {
  formError.value = '';
  modal.value = { mode: 'edit', id: u.id, username: u.username, displayName: u.displayName || '', role: u.role, password: '', disabled: !!u.disabled };
}

async function save() {
  const f = modal.value;
  formError.value = '';
  if (f.mode === 'create') {
    if (!/^[a-zA-Z0-9_.-]{2,24}$/.test(f.username.trim())) {
      formError.value = '用户名需为 2-24 位字母、数字、下划线、点或短横线';
      return;
    }
    if ((f.password || '').length < 4) {
      formError.value = '密码至少 4 位';
      return;
    }
  } else if (f.password && f.password.length < 4) {
    formError.value = '新密码至少 4 位';
    return;
  }
  saving.value = true;
  try {
    if (f.mode === 'create') {
      await api('/admin/users', { method: 'POST', body: { username: f.username.trim(), displayName: f.displayName, role: f.role, password: f.password } });
      toast(`已创建用户：${f.username.trim()}`, 'success');
    } else {
      const body = { displayName: f.displayName, role: f.role, disabled: f.disabled };
      if (f.password) body.password = f.password;
      await api(`/admin/users/${f.id}`, { method: 'PUT', body });
      toast('用户信息已更新', 'success');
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
    await api(`/admin/users/${deleteTarget.value.id}`, { method: 'DELETE' });
    toast(`已删除用户：${deleteTarget.value.username}`, 'success');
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
        <div class="kicker">USERS &amp; ROLES · 用户管理</div>
        <h1>用户管理</h1>
        <p class="sub">管理员可管理共享目录、同步任务与系统设置；普通用户按目录权限访问、上传与播放。当前共有 {{ items.length }} 个账号，其中 {{ admins }} 名可用管理员。</p>
      </div>
      <div class="row gap-8">
        <button class="btn btn-sm" type="button" @click="load"><Icon name="refresh" :size="15" :class="{ spin: loading }" /> 刷新</button>
        <button class="btn btn-sm btn-primary" type="button" @click="openCreate"><Icon name="plus" :size="15" /> 新建用户</button>
      </div>
    </div>

    <div v-if="loading && !items.length" class="ad-card ad-card-pad">
      <div v-for="i in 3" :key="i" class="skel" :style="{ width: `${78 - i * 9}%`, height: '18px', marginTop: i === 1 ? 0 : '14px' }"></div>
    </div>
    <div v-else-if="error" class="ad-card empty">
      <div class="empty-icon"><Icon name="alert" :size="26" /></div>
      <h3>加载失败</h3><p>{{ error }}</p>
      <button class="btn mt-8" type="button" @click="load">重试</button>
    </div>
    <div v-else class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>用户</th>
            <th>角色</th>
            <th>状态</th>
            <th>最后登录</th>
            <th>创建时间</th>
            <th class="col-actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in items" :key="u.id">
            <td>
              <div class="row gap-10">
                <span class="avatar" :class="{ admin: u.role === 'admin' }">{{ (u.displayName || u.username).slice(0, 1).toUpperCase() }}</span>
                <div>
                  <div class="strong" style="font-size: 14px">
                    {{ u.displayName || u.username }}
                    <span v-if="u.id === store.user?.id" class="tag tag-line" style="margin-left: 4px">当前登录</span>
                  </div>
                  <div class="mono tiny muted">@{{ u.username }}</div>
                </div>
              </div>
            </td>
            <td>
              <span class="tag" :class="u.role === 'admin' ? 'tag-dark' : 'tag-line'">
                <Icon :name="u.role === 'admin' ? 'shield' : 'user'" :size="11" />
                {{ u.role === 'admin' ? '管理员' : '普通用户' }}
              </span>
            </td>
            <td>
              <span class="tag" :class="u.disabled ? 'tag-danger' : 'tag-public tag-dot'">{{ u.disabled ? '已停用' : '正常' }}</span>
            </td>
            <td class="small nowrap">
              <template v-if="u.lastLoginAt">{{ timeAgo(u.lastLoginAt) }}</template>
              <span v-else class="muted">从未登录</span>
            </td>
            <td class="small nowrap muted">{{ formatDate(u.createdAt, false) }}</td>
            <td class="col-actions">
              <div class="row gap-2" style="justify-content: flex-end">
                <button class="btn btn-sm btn-ghost" type="button" @click="openEdit(u)"><Icon name="edit" :size="14" /> 编辑</button>
                <button class="btn-icon danger" type="button" title="删除用户" :disabled="u.id === store.user?.id" @click="deleteTarget = u">
                  <Icon name="trash" :size="16" />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 编辑 -->
    <Modal v-if="modal" :title="modal.mode === 'create' ? '新建用户' : '编辑用户'" :subtitle="modal.mode === 'create' ? '为同事或家人创建一个局域网账号' : `编辑账号 @${modal.username}`" @close="modal = null">
      <div class="field">
        <label class="label">用户名</label>
        <input v-model="modal.username" class="input mono" :disabled="modal.mode === 'edit'" maxlength="24" placeholder="2-24 位字母、数字、_ . -" autocomplete="off" />
        <div v-if="modal.mode === 'edit'" class="hint">用户名创建后不可修改</div>
      </div>
      <div class="field">
        <label class="label">显示名称</label>
        <input v-model="modal.displayName" class="input" maxlength="20" placeholder="例如：张三（留空则使用用户名）" />
      </div>
      <div class="field">
        <label class="label">角色</label>
        <div class="radio-cards">
          <label class="radio-card">
            <input v-model="modal.role" type="radio" name="user-role" value="user" />
            <span class="rc-title"><Icon name="user" :size="14" /> 普通用户</span>
            <span class="rc-desc">只能访问有权限的共享目录，按目录设置上传文件，不能进入管理后台</span>
          </label>
          <label class="radio-card">
            <input v-model="modal.role" type="radio" name="user-role" value="admin" />
            <span class="rc-title"><Icon name="shield" :size="14" /> 管理员</span>
            <span class="rc-desc">拥有全部权限：管理挂载目录、分享链接、同步任务、用户与系统设置</span>
          </label>
        </div>
      </div>
      <div class="field">
        <label class="label">{{ modal.mode === 'create' ? '密码' : '新密码（留空则不修改）' }}</label>
        <input v-model="modal.password" class="input" type="password" autocomplete="new-password" :placeholder="modal.mode === 'create' ? '至少 4 位' : '不修改请留空'" />
      </div>
      <label v-if="modal.mode === 'edit'" class="switch" style="margin-top: 4px">
        <input v-model="modal.disabled" type="checkbox" :disabled="modal.id === store.user?.id" />
        <span class="track"></span>
        <span>停用该账号（停用后无法登录，已登录会话将立即失效）</span>
      </label>
      <div v-if="formError" class="notice danger mt-12"><Icon name="alert" :size="15" /> {{ formError }}</div>

      <template #footer>
        <button class="btn btn-ghost" type="button" @click="modal = null">取消</button>
        <button class="btn btn-primary" type="button" :disabled="saving" @click="save">
          <Icon :name="saving ? 'rotate' : 'check'" :size="15" :class="{ spin: saving }" />
          {{ saving ? '保存中…' : (modal.mode === 'create' ? '创建用户' : '保存修改') }}
        </button>
      </template>
    </Modal>

    <!-- 删除 -->
    <Modal v-if="deleteTarget" title="删除用户" @close="deleteTarget = null">
      <p style="line-height: 1.7">确定要删除用户 <strong>@{{ deleteTarget.username }}</strong>（{{ deleteTarget.displayName || deleteTarget.username }}）吗？</p>
      <p class="hint">删除后该账号将立即无法登录，历史操作日志与已创建的分享链接会保留。</p>
      <template #footer>
        <button class="btn btn-ghost" type="button" @click="deleteTarget = null">取消</button>
        <button class="btn btn-danger" type="button" :disabled="deleting" @click="confirmDelete">
          <Icon name="trash" :size="15" /> {{ deleting ? '删除中…' : '确认删除' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--paper-2);
  color: var(--ink-2);
  font-weight: 800;
  font-size: 13px;
  flex: 0 0 auto;
}
.avatar.admin { background: var(--ink); color: var(--paper); }
</style>
