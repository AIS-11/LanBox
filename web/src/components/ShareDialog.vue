<script setup>
import { ref, computed } from 'vue';
import Modal from './Modal.vue';
import Icon from './Icon.vue';
import { api } from '../api.js';
import { toast } from '../store.js';
import { absoluteUrl, copyText, formatDate } from '../utils.js';

const props = defineProps({
  volumeId: { type: String, required: true },
  rel: { type: String, default: '' },
  targetPath: { type: String, default: '' },
  defaultLabel: { type: String, default: '' },
  mode: { type: String, default: 'create' }, // create | result
});
const emit = defineEmits(['close']);

const form = ref({
  label: props.defaultLabel.slice(0, 40),
  password: '',
  expires: '0',
});
const creating = ref(false);
const error = ref('');
const created = ref(props.mode === 'result' ? { url: props.targetPath, label: props.defaultLabel, expiresAt: null, hasPassword: false } : null);
const copied = ref(false);

const expiryOptions = [
  { value: '0', label: '永久有效' },
  { value: '1', label: '1 小时后过期' },
  { value: '24', label: '24 小时后过期' },
  { value: '168', label: '7 天后过期' },
  { value: '720', label: '30 天后过期' },
];
const fullUrl = computed(() => (created.value ? absoluteUrl(created.value.url) : ''));

async function create() {
  error.value = '';
  if (form.value.password && form.value.password.length < 4) {
    error.value = '访问密码至少 4 位';
    return;
  }
  creating.value = true;
  try {
    const hours = Number(form.value.expires) || 0;
    const res = await api('/admin/shares', {
      method: 'POST',
      body: { volumeId: props.volumeId, rel: props.rel, label: form.value.label, password: form.value.password, expiresInHours: hours },
    });
    created.value = { ...res.item, url: res.item.url };
    toast('分享链接已创建', 'success');
  } catch (e) {
    error.value = e.message;
  } finally {
    creating.value = false;
  }
}

async function copy() {
  if (await copyText(fullUrl.value)) {
    copied.value = true;
    toast('已复制分享链接', 'success');
    setTimeout(() => { copied.value = false; }, 1600);
  } else {
    toast('复制失败，请手动选择链接复制', 'warn');
  }
}
</script>

<template>
  <Modal :title="created ? '分享链接已创建' : '创建分享链接'" :subtitle="created ? '把链接发给局域网内的朋友，无需登录即可访问' : '生成一个免登录的只读访问链接，可设置密码和有效期'" @close="emit('close')">
    <template v-if="!created">
      <div class="field">
        <label class="label">分享说明（可选）</label>
        <input v-model="form.label" class="input" maxlength="40" placeholder="例如：年会照片、电影合集" />
      </div>
      <div class="field">
        <label class="label">访问密码（可选）</label>
        <input v-model="form.password" class="input" type="text" autocomplete="off" placeholder="留空表示不需要密码" />
        <div class="hint">设置后，访问者需要输入密码才能打开链接（至少 4 位）</div>
      </div>
      <div class="field">
        <label class="label">有效期</label>
        <select v-model="form.expires" class="select">
          <option v-for="o in expiryOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </div>
      <div v-if="error" class="err-text">{{ error }}</div>
      <div class="notice info mt-12">
        <Icon name="info" :size="15" />
        <span>分享链接对局域网内拿到链接的人开放，仅可浏览与下载，不能修改或删除原文件。</span>
      </div>
    </template>

    <template v-else>
      <div class="result-box">
        <div class="row between mb-8">
          <span class="label" style="margin: 0">分享链接</span>
          <span class="row gap-6">
            <span v-if="created.hasPassword" class="tag tag-private"><Icon name="lock" :size="11" /> 有密码</span>
            <span v-else class="tag tag-public">免密码</span>
            <span class="tag" :class="created.expiresAt ? 'tag-users' : ''">{{ created.expiresAt ? `${formatDate(created.expiresAt)} 过期` : '永久有效' }}</span>
          </span>
        </div>
        <div class="url-box mono">{{ fullUrl }}</div>
        <div class="row gap-8 mt-12">
          <button class="btn btn-dark grow" type="button" @click="copy">
            <Icon :name="copied ? 'check' : 'copy'" :size="16" />
            {{ copied ? '已复制' : '复制链接' }}
          </button>
          <a class="btn" :href="created.url" target="_blank" rel="noopener">
            <Icon name="external" :size="16" /> 打开预览
          </a>
        </div>
      </div>
      <div class="hint mt-12">可随时在「管理后台 → 分享链接」查看访问次数或取消分享。</div>
    </template>

    <template v-if="!created" #footer>
      <button class="btn btn-ghost" type="button" @click="emit('close')">取消</button>
      <button class="btn btn-primary" type="button" :disabled="creating" @click="create">
        <Icon :name="creating ? 'rotate' : 'link'" :size="16" :class="{ spin: creating }" />
        {{ creating ? '生成中…' : '生成链接' }}
      </button>
    </template>
    <template v-else #footer>
      <button class="btn btn-dark" type="button" @click="emit('close')">完成</button>
    </template>
  </Modal>
</template>

<style scoped>
.result-box {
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
</style>
