<script setup>
import { ref, onMounted } from 'vue';
import Modal from './Modal.vue';
import Icon from './Icon.vue';
import { api } from '../api.js';

const props = defineProps({
  initial: { type: String, default: '' },
  title: { type: String, default: '选择服务器上的文件夹' },
});
const emit = defineEmits(['select', 'close']);

const cur = ref('');
const gotoInput = ref('');
const data = ref(null);
const loading = ref(false);
const error = ref('');

async function load(p) {
  loading.value = true;
  error.value = '';
  try {
    const res = await api('/admin/fs/list' + (p ? `?path=${encodeURIComponent(p)}` : ''));
    data.value = res;
    cur.value = res.path || '';
    gotoInput.value = res.path || '';
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

function gotoPath() {
  const p = gotoInput.value.trim();
  if (!p) return;
  load(p);
}

function enter(dir) {
  load(dir.path);
}

onMounted(() => {
  load(props.initial || '');
});
</script>

<template>
  <Modal :title="title" subtitle="浏览这台电脑上的磁盘与文件夹，进入目标文件夹后点击「选择此文件夹」" size="modal-lg" @close="emit('close')">
    <div class="fp-drives row gap-6 wrap">
      <button
        v-for="d in data?.drives || []"
        :key="d.path"
        type="button"
        class="fp-drive"
        :class="{ active: cur && cur.toLowerCase().startsWith(d.path.toLowerCase()) }"
        @click="load(d.path)"
      >
        <Icon name="drive" :size="14" /> {{ d.name }}
      </button>
    </div>
    <div class="row gap-6 mt-10">
      <button class="btn btn-sm" type="button" :disabled="!data?.parent" @click="load(data.parent)">
        <Icon name="arrowUp" :size="14" /> 上一级
      </button>
      <div class="input-icon grow">
        <Icon name="folder" :size="15" />
        <input v-model="gotoInput" class="input input-sm mono" placeholder="也可以直接输入绝对路径后回车，如 D:\Media" @keydown.enter="gotoPath" />
      </div>
      <button class="btn btn-sm" type="button" @click="gotoPath">前往</button>
    </div>

    <div class="fp-body">
      <div v-if="loading" class="fp-state"><Icon name="rotate" :size="18" class="spin" /> 正在读取目录…</div>
      <div v-else-if="!cur && data" class="fp-drives-big">
        <button v-for="d in data.drives" :key="d.path" type="button" class="fp-drive-card" @click="load(d.path)">
          <Icon name="drive" :size="20" />
          <span class="mono strong">{{ d.name }}</span>
        </button>
      </div>
      <template v-else-if="data">
        <div v-if="data.dirs.length" class="fp-dirs">
          <button v-for="dir in data.dirs" :key="dir.path" type="button" class="fp-dir" :title="dir.path" @click="enter(dir)">
            <span class="fp-dir-ico"><Icon name="folder" :size="17" /></span>
            <span class="ellipsis grow">{{ dir.name }}</span>
            <Icon name="chevronRight" :size="15" class="muted" />
          </button>
        </div>
        <div v-else class="fp-state" style="flex-direction: column; gap: 6px">
          <Icon name="folder" :size="26" />
          <span>当前文件夹下没有子文件夹，可直接选择它</span>
        </div>
      </template>
    </div>
    <div v-if="error" class="err-text mt-8">{{ error }}</div>

    <template #footer>
      <span class="grow mono tiny muted ellipsis">{{ cur || '未选择文件夹' }}</span>
      <button class="btn btn-ghost" type="button" @click="emit('close')">取消</button>
      <button class="btn btn-primary" type="button" :disabled="!cur" @click="emit('select', cur)">
        <Icon name="check" :size="15" /> 选择此文件夹
      </button>
    </template>
  </Modal>
</template>

<style scoped>
.fp-drive {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--paper);
  font-family: var(--mono);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-2);
  transition: all 0.15s;
}
.fp-drive:hover { border-color: #3a4460; }
.fp-drive.active { background: var(--accent); color: #fff; border-color: var(--accent); }

.fp-body {
  margin-top: 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  height: 280px;
  overflow-y: auto;
  padding: 8px;
}
.fp-state {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}
.fp-drives-big {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 10px;
  padding: 8px;
}
.fp-drive-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 20px 10px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  transition: all 0.15s;
}
.fp-drive-card:hover { border-color: #3a4460; transform: translateY(-1px); box-shadow: var(--shadow); }

.fp-dirs { display: flex; flex-direction: column; gap: 1px; }
.fp-dir {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 8px;
  border-radius: 9px;
  font-size: 13.5px;
  font-weight: 600;
  text-align: left;
  transition: background 0.12s;
  width: 100%;
}
.fp-dir:hover { background: var(--surface); }
.fp-dir-ico {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--line);
  display: grid;
  place-items: center;
  color: var(--ink-2);
  flex: 0 0 auto;
}
</style>
