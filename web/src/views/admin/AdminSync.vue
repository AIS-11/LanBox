<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { api } from '../../api.js';
import { toast } from '../../store.js';
import { formatBytes, formatDate, formatSpeed, timeAgo } from '../../utils.js';
import Icon from '../../components/Icon.vue';
import Modal from '../../components/Modal.vue';
import FolderPicker from '../../components/FolderPicker.vue';

const tasks = ref([]);
const liveMap = ref({});
const loading = ref(true);
const error = ref('');

// 编辑弹窗
const editor = ref(null);
const saving = ref(false);
const formError = ref('');
const pickerKey = ref('');

// 删除
const deleteTarget = ref(null);
const deleting = ref(false);

// 运行记录 / 预演结果
const runModal = ref(null); // { taskId, runId?, preview? }

let pollTimer = null;
let polling = false;
const seenRunIds = new Map();

const runModalTask = computed(() => tasks.value.find((t) => t.id === runModal.value?.taskId) || null);
const runModalRun = computed(() => {
  const m = runModal.value;
  if (!m) return null;
  if (m.preview) return m.preview;
  const t = runModalTask.value;
  if (!t?.runs?.length) return null;
  return t.runs.find((r) => r.id === m.runId) || t.runs[0];
});
const runModalIsPreview = computed(() => !!(runModal.value?.preview || runModalRun.value?.dryRun));

async function loadTasks(silent = false) {
  if (!silent) loading.value = true;
  try {
    const res = await api('/admin/sync/tasks');
    tasks.value = res.items || [];
    error.value = '';
    for (const t of tasks.value) {
      if (t.live?.runId && !t.live.running && !seenRunIds.has(t.id)) seenRunIds.set(t.id, t.live.runId);
      if (t.live) liveMap.value = { ...liveMap.value, [t.id]: t.live };
    }
  } catch (e) {
    if (!silent) error.value = e.message;
  } finally {
    loading.value = false;
  }
}

function liveOf(task) {
  return liveMap.value[task.id] || task.live || null;
}

function progressOf(l) {
  if (!l) return 0;
  if (l.bytesTotal > 0) return Math.max(2, Math.min(100, (l.bytesDone / l.bytesTotal) * 100));
  if (l.totalActions > 0) return Math.max(4, Math.min(100, (l.doneActions / l.totalActions) * 100));
  return l.running ? 8 : 100;
}

async function poll() {
  if (polling || document.visibilityState !== 'visible') return;
  polling = true;
  try {
    const res = await api('/admin/sync/status');
    const live = res.live || {};
    liveMap.value = { ...liveMap.value, ...live };
    for (const t of tasks.value) {
      const l = live[t.id];
      if (!l || !l.runId || l.running) continue;
      if (seenRunIds.get(t.id) === l.runId) continue;
      seenRunIds.set(t.id, l.runId);
      await handleFinished(t, l);
    }
  } catch { /* 轮询失败静默 */ } finally {
    polling = false;
  }
}

async function handleFinished(task, l) {
  await loadTasks(true);
  const fresh = tasks.value.find((t) => t.id === task.id);
  if (l.dryRun) {
    openPreview(fresh || task, l);
  } else if (l.phase === 'error') {
    toast(`「${task.name}」同步失败：${l.error || l.message}`, 'error', 5200);
  } else if (l.phase === 'canceled') {
    toast(`「${task.name}」已取消`, 'warn');
  } else {
    const s = l.summary || {};
    const errs = s.errors || 0;
    toast(
      `「${task.name}」同步完成：复制 ${s.copied || 0}，删除 ${s.deleted || 0}，冲突 ${s.conflicts || 0}${errs ? `，失败 ${errs}` : ''}`,
      errs ? 'warn' : 'success',
      4600,
    );
  }
  if (runModal.value && runModal.value.taskId === task.id && !runModal.value.preview) {
    runModal.value = { taskId: task.id, runId: fresh?.runs?.[0]?.id || '' };
  }
}

function openPreview(task, l) {
  const p = l.preview || {};
  runModal.value = {
    taskId: task.id,
    preview: {
      id: l.runId,
      dryRun: true,
      ok: true,
      canceled: false,
      error: null,
      startedAt: l.startedAt,
      finishedAt: l.finishedAt,
      summary: p.summary || l.summary || {},
      actions: p.actions || [],
      actionsTruncated: !!p.truncated,
    },
  };
}

function openRuns(task) {
  runModal.value = { taskId: task.id, runId: task.runs?.[0]?.id || '' };
}

/* ------------------------------ 运行 / 取消 ------------------------------ */

async function runTask(task, dryRun) {
  try {
    await api(`/admin/sync/tasks/${task.id}/run`, { method: 'POST', body: { dryRun } });
    toast(dryRun ? `正在预演「${task.name}」…` : `已开始同步「${task.name}」`, 'info', 2200);
    setTimeout(poll, 150);
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function cancelTask(task) {
  try {
    await api(`/admin/sync/tasks/${task.id}/cancel`, { method: 'POST', body: {} });
    toast('已请求取消，当前文件处理完后停止', 'info');
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function resetBaseline(task) {
  try {
    await api(`/admin/sync/tasks/${task.id}/reset-state`, { method: 'POST', body: {} });
    toast('已重置同步基线，下次运行会重新比对两端文件', 'success');
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ------------------------------ 编辑 ------------------------------ */

function blankForm() {
  return {
    name: '', source: '', target: '', mode: 'oneway', deleteExtras: false, conflictPolicy: 'keepBoth',
    triggerType: 'manual', intervalMin: 30, watch: false, ignore: '',
  };
}

function openCreate() {
  formError.value = '';
  editor.value = { mode: 'create', form: blankForm() };
}

function openEdit(task) {
  formError.value = '';
  editor.value = {
    mode: 'edit',
    id: task.id,
    form: {
      name: task.name,
      source: task.source,
      target: task.target,
      mode: task.mode,
      deleteExtras: !!task.deleteExtras,
      conflictPolicy: task.conflictPolicy || 'keepBoth',
      triggerType: task.trigger?.type === 'interval' ? 'interval' : 'manual',
      intervalMin: task.trigger?.intervalMin || 30,
      watch: !!task.trigger?.watch,
      ignore: (task.ignore || []).join('\n'),
    },
  };
}

function onPicked(p) {
  if (editor.value && pickerKey.value) {
    editor.value.form[pickerKey.value] = p;
    if (!editor.value.form.name && pickerKey.value === 'source') {
      editor.value.form.name = `${p.split(/[\\/]/).filter(Boolean).pop() || '目录'} 同步`;
    }
  }
  pickerKey.value = '';
}

async function save() {
  const f = editor.value.form;
  formError.value = '';
  if (!f.name.trim()) { formError.value = '请填写任务名称'; return; }
  if (!f.source.trim() || !f.target.trim()) { formError.value = '请填写源目录与目标目录的绝对路径'; return; }
  if (f.source.trim().toLowerCase() === f.target.trim().toLowerCase()) { formError.value = '源目录和目标目录不能相同'; return; }
  const min = Math.round(Number(f.intervalMin) || 0);
  if (f.triggerType === 'interval' && (min < 1 || min > 1440)) { formError.value = '定时间隔需在 1 - 1440 分钟之间'; return; }
  saving.value = true;
  try {
    const body = {
      name: f.name.trim(),
      source: f.source.trim(),
      target: f.target.trim(),
      mode: f.mode,
      deleteExtras: !!f.deleteExtras,
      conflictPolicy: f.conflictPolicy,
      trigger: { type: f.triggerType, intervalMin: min || 30, watch: !!f.watch },
      ignore: f.ignore,
    };
    if (editor.value.mode === 'create') {
      await api('/admin/sync/tasks', { method: 'POST', body });
      toast(`已创建同步任务「${body.name}」`, 'success');
    } else {
      await api(`/admin/sync/tasks/${editor.value.id}`, { method: 'PUT', body });
      toast('同步任务已更新', 'success');
    }
    editor.value = null;
    await loadTasks();
  } catch (e) {
    formError.value = e.message;
  } finally {
    saving.value = false;
  }
}

async function confirmDelete() {
  deleting.value = true;
  try {
    await api(`/admin/sync/tasks/${deleteTarget.value.id}`, { method: 'DELETE' });
    toast(`已删除同步任务「${deleteTarget.value.name}」`, 'success');
    if (runModal.value?.taskId === deleteTarget.value.id) runModal.value = null;
    deleteTarget.value = null;
    await loadTasks();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    deleting.value = false;
  }
}

/* ------------------------------ 展示辅助 ------------------------------ */

function lastSummary(task) {
  const l = liveOf(task);
  if (l && !l.running && l.finishedAt && task.lastRun && l.runId === task.lastRun.runId) {
    return { ...task.lastRun, phase: l.phase };
  }
  return task.lastRun || null;
}

function lastStatus(lr) {
  if (!lr) return { cls: '', text: '尚未运行' };
  if (lr.error) return { cls: 'bad', text: `出错：${lr.error}` };
  if (lr.canceled) return { cls: 'warn', text: '已取消' };
  if (lr.ok === false) return { cls: 'warn', text: '部分失败' };
  return { cls: 'ok', text: '成功' };
}

function opInfo(op) {
  switch (op.op) {
    case 'copy': return { label: op.from === 'A' ? '复制 源 → 目标' : '复制 目标 → 源', cls: 'op-copy', icon: 'arrowRight' };
    case 'delete': return { label: op.side === 'A' ? '删除源端文件' : '删除目标端文件', cls: 'op-del', icon: 'trash' };
    case 'conflict': return { label: '保留冲突副本', cls: 'op-conf', icon: 'copy' };
    case 'touch': return { label: '对齐修改时间', cls: 'op-touch', icon: 'clock' };
    case 'error': return { label: '处理失败', cls: 'op-err', icon: 'alert' };
    default: return { label: op.op, cls: 'op-touch', icon: 'file' };
  }
}

function durationOf(run) {
  if (!run || !run.finishedAt || !run.startedAt) return '—';
  const s = (run.finishedAt - run.startedAt) / 1000;
  return s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`;
}

watch(() => runModal.value?.taskId, () => {});

onMounted(async () => {
  await loadTasks();
  pollTimer = setInterval(poll, 900);
});
onBeforeUnmount(() => { if (pollTimer) clearInterval(pollTimer); });
</script>

<template>
  <div class="ad-page">
    <div class="ad-head">
      <div>
        <div class="kicker">FILE SYNC · 文件同步</div>
        <h1>同步任务</h1>
        <p class="sub">在服务端两个目录之间同步文件：单向镜像以源端为准；双向同步按内容哈希增量比对，支持删除传播与冲突副本。可手动、定时或实时监听触发。</p>
      </div>
      <div class="row gap-8">
        <button class="btn btn-sm" type="button" @click="loadTasks()"><Icon name="refresh" :size="15" :class="{ spin: loading }" /> 刷新</button>
        <button class="btn btn-sm btn-primary" type="button" @click="openCreate"><Icon name="plus" :size="15" /> 新建同步任务</button>
      </div>
    </div>

    <div v-if="loading && !tasks.length" class="t-grid">
      <div v-for="i in 2" :key="i" class="ad-card ad-card-pad">
        <div class="skel" style="width: 40%; height: 22px"></div>
        <div class="skel mt-12" style="width: 85%; height: 14px"></div>
        <div class="skel mt-8" style="width: 70%; height: 14px"></div>
        <div class="skel mt-16" style="width: 100%; height: 44px"></div>
      </div>
    </div>

    <div v-else-if="error" class="ad-card empty">
      <div class="empty-icon"><Icon name="alert" :size="26" /></div>
      <h3>加载失败</h3><p>{{ error }}</p>
      <button class="btn mt-8" type="button" @click="loadTasks()">重试</button>
    </div>

    <div v-else-if="tasks.length" class="t-grid">
      <article v-for="task in tasks" :key="task.id" class="ad-card tcard">
        <!-- 头部 -->
        <div class="row between gap-10" style="align-items: flex-start">
          <div class="row gap-10" style="min-width: 0">
            <span class="icon-chip" :class="task.mode === 'twoway' ? 'teal' : 'accent'" style="width: 40px; height: 40px; border-radius: 12px">
              <Icon :name="task.mode === 'twoway' ? 'sync' : 'arrowRight'" :size="19" />
            </span>
            <div style="min-width: 0">
              <h3 class="tc-name">{{ task.name }}</h3>
              <div class="row gap-6 wrap mt-4">
                <span class="tag" :class="task.mode === 'twoway' ? 'tag-private' : 'tag-dark'">{{ task.mode === 'twoway' ? '双向同步' : '单向镜像' }}</span>
                <span v-if="task.deleteExtras" class="tag tag-users">删除传播</span>
                <span v-if="task.mode === 'twoway'" class="tag tag-line">{{ task.conflictPolicy === 'keepBoth' ? '冲突保留副本' : '较新覆盖' }}</span>
                <span v-if="task.trigger.type === 'interval'" class="tag"><Icon name="clock" :size="11" /> 每 {{ task.trigger.intervalMin }} 分钟</span>
                <span v-if="task.trigger.watch" class="tag tag-public"><Icon name="eye" :size="11" /> 实时监听</span>
                <span v-if="task.trigger.type === 'manual' && !task.trigger.watch" class="tag tag-line">手动触发</span>
              </div>
            </div>
          </div>
          <button class="btn-icon" type="button" title="编辑任务" @click="openEdit(task)"><Icon name="edit" :size="16" /></button>
        </div>

        <!-- 路径 -->
        <div class="tc-paths">
          <div class="path-row">
            <span class="path-tag src">源</span>
            <span class="mono ellipsis" :title="task.source">{{ task.source }}</span>
          </div>
          <div class="path-mid"><span class="path-line"></span><Icon :name="task.mode === 'twoway' ? 'sync' : 'arrowDown'" :size="13" /><span class="path-line"></span></div>
          <div class="path-row">
            <span class="path-tag dst">目标</span>
            <span class="mono ellipsis" :title="task.target">{{ task.target }}</span>
          </div>
        </div>

        <!-- 实时进度 -->
        <div v-if="liveOf(task)?.running" class="tc-live">
          <div class="row between gap-8">
            <span class="row gap-8" style="min-width: 0">
              <span class="live-dot"></span>
              <span class="strong ellipsis" style="font-size: 13px">{{ liveOf(task).message }}</span>
            </span>
            <span class="mono tiny muted nowrap">{{ liveOf(task).doneActions }} / {{ liveOf(task).totalActions }}</span>
          </div>
          <div class="bar mt-8" :class="{ indet: !liveOf(task).totalActions }">
            <div class="bar-fill accent" :style="{ width: progressOf(liveOf(task)) + '%' }"></div>
          </div>
          <div class="row between gap-8 mt-6 mono tiny muted">
            <span class="ellipsis">{{ liveOf(task).currentFile || (liveOf(task).dryRun ? '正在预演比对…' : '正在扫描与比对…') }}</span>
            <span class="nowrap">
              {{ liveOf(task).dryRun ? '预演模式' : (liveOf(task).speed ? formatSpeed(liveOf(task).speed) : '') }}
              <template v-if="liveOf(task).bytesTotal"> · {{ formatBytes(liveOf(task).bytesDone) }} / {{ formatBytes(liveOf(task).bytesTotal) }}</template>
            </span>
          </div>
          <div class="row between gap-8 mt-8">
            <span class="mono tiny muted">已扫描 {{ liveOf(task).filesScanned }} 个文件</span>
            <button class="btn btn-sm btn-danger" type="button" @click="cancelTask(task)"><Icon name="x" :size="14" /> 取消运行</button>
          </div>
        </div>

        <!-- 最近一次结果 -->
        <div v-else class="tc-last">
          <template v-if="lastSummary(task)">
            <div class="row between gap-8 wrap">
              <span class="row gap-8">
                <span class="st-dot" :class="lastStatus(lastSummary(task)).cls"></span>
                <span class="small strong">{{ lastStatus(lastSummary(task)).text }}</span>
                <span class="mono tiny muted">{{ lastSummary(task).finishedAt ? timeAgo(lastSummary(task).finishedAt) : '' }}</span>
              </span>
              <span class="mono tiny muted">{{ durationOf(lastSummary(task)) }}</span>
            </div>
            <div v-if="!lastSummary(task).error && lastSummary(task).summary" class="tc-stats mono">
              <span><b>复制</b> {{ lastSummary(task).summary.copied || 0 }}</span>
              <span><b>删除</b> {{ lastSummary(task).summary.deleted || 0 }}</span>
              <span><b>冲突</b> {{ lastSummary(task).summary.conflicts || 0 }}</span>
              <span v-if="lastSummary(task).summary.errors"><b class="danger">失败</b> {{ lastSummary(task).summary.errors }}</span>
              <span v-if="lastSummary(task).summary.copiedBytes"><b>数据量</b> {{ formatBytes(lastSummary(task).summary.copiedBytes) }}</span>
            </div>
            <div v-if="lastSummary(task).error" class="err-line">{{ lastSummary(task).error }}</div>
          </template>
          <span v-else class="small muted">尚未运行过。点击「预演」可先查看差异而不改动任何文件。</span>
        </div>

        <!-- 操作 -->
        <div class="tc-foot row between gap-8 wrap">
          <div class="row gap-6 wrap">
            <button class="btn btn-sm btn-primary" type="button" :disabled="liveOf(task)?.running" @click="runTask(task, false)">
              <Icon name="zap" :size="14" /> 立即同步
            </button>
            <button class="btn btn-sm" type="button" :disabled="liveOf(task)?.running" @click="runTask(task, true)">
              <Icon name="listChecks" :size="14" /> 预演
            </button>
            <button class="btn btn-sm btn-ghost" type="button" @click="openRuns(task)">
              <Icon name="history" :size="14" /> 运行记录
            </button>
          </div>
          <button class="btn btn-sm btn-ghost danger" type="button" @click="deleteTarget = task">
            <Icon name="trash" :size="14" /> 删除
          </button>
        </div>
      </article>
    </div>

    <div v-else class="ad-card empty">
      <div class="empty-icon"><Icon name="sync" :size="26" /></div>
      <h3>还没有同步任务</h3>
      <p>把两个目录配成同步任务：单向镜像适合备份到移动硬盘或 NAS，双向同步适合在多块硬盘之间保持资料一致。第一次运行前可以先用「预演」查看差异。</p>
      <button class="btn btn-primary mt-8" type="button" @click="openCreate"><Icon name="plus" :size="16" /> 新建同步任务</button>
    </div>

    <!-- ============ 新建 / 编辑 ============ -->
    <Modal
      v-if="editor"
      :title="editor.mode === 'create' ? '新建同步任务' : '编辑同步任务'"
      :subtitle="editor.mode === 'create' ? '在服务端的两个目录之间同步文件' : `编辑「${editor.form.name}」`"
      size="modal-lg"
      @close="editor = null"
    >
      <div class="field">
        <label class="label">任务名称</label>
        <input v-model="editor.form.name" class="input" maxlength="40" placeholder="例如：影视库备份、项目资料双向同步" />
      </div>

      <div class="dir-grid">
        <div class="field">
          <label class="label">源目录（A）</label>
          <div class="row gap-6">
            <input v-model="editor.form.source" class="input mono grow" placeholder="D:\Media" />
            <button class="btn btn-dark" type="button" title="浏览服务器文件夹" @click="pickerKey = 'source'"><Icon name="folder" :size="15" /></button>
          </div>
        </div>
        <div class="field">
          <label class="label">目标目录（B）</label>
          <div class="row gap-6">
            <input v-model="editor.form.target" class="input mono grow" placeholder="E:\Backup\Media" />
            <button class="btn btn-dark" type="button" title="浏览服务器文件夹" @click="pickerKey = 'target'"><Icon name="folder" :size="15" /></button>
          </div>
          <div class="hint">目标目录不存在时会自动创建；两个目录不能相同或互相嵌套</div>
        </div>
      </div>

      <div class="field">
        <label class="label">同步模式</label>
        <div class="radio-cards">
          <label class="radio-card">
            <input v-model="editor.form.mode" type="radio" name="sync-mode" value="oneway" />
            <span class="rc-title"><Icon name="arrowRight" :size="14" /> 单向镜像（A → B）</span>
            <span class="rc-desc">以源目录为准，把新增与修改的文件复制到目标；目标端改动会被源端覆盖。适合备份。</span>
          </label>
          <label class="radio-card">
            <input v-model="editor.form.mode" type="radio" name="sync-mode" value="twoway" />
            <span class="rc-title"><Icon name="sync" :size="14" /> 双向同步（A ⇄ B）</span>
            <span class="rc-desc">两端互相补齐新增与修改；需要记录上次同步基线，以识别删除与冲突。适合多盘保持一致。</span>
          </label>
        </div>
      </div>

      <div class="opt-box">
        <label class="row between gap-12 opt-row">
          <span>
            <span class="strong" style="font-size: 13.5px">{{ editor.form.mode === 'twoway' ? '同步删除' : '删除目标端多余文件' }}</span>
            <span class="hint" style="display: block; margin-top: 2px">
              {{ editor.form.mode === 'twoway'
                ? '开启：一端删除文件时，另一端也同步删除；关闭：被删的文件会从另一端自动恢复。'
                : '开启：目标端存在但源端没有的文件会被删除，使目标与源完全一致；关闭：只增改不删除。' }}
            </span>
          </span>
          <span class="switch"><input v-model="editor.form.deleteExtras" type="checkbox" /><span class="track"></span></span>
        </label>

        <template v-if="editor.form.mode === 'twoway'">
          <div class="opt-divider"></div>
          <div class="label" style="margin-bottom: 8px">冲突处理策略（两端都修改了同一文件，或同时出现同名不同内容）</div>
          <div class="radio-cards">
            <label class="radio-card">
              <input v-model="editor.form.conflictPolicy" type="radio" name="conflict-policy" value="keepBoth" />
              <span class="rc-title">保留冲突副本（推荐）</span>
              <span class="rc-desc">较旧的一方先另存为「文件名 (冲突副本 时间)」，再用较新版本覆盖，任何内容都不会丢失。</span>
            </label>
            <label class="radio-card">
              <input v-model="editor.form.conflictPolicy" type="radio" name="conflict-policy" value="newer" />
              <span class="rc-title">较新版本覆盖</span>
              <span class="rc-desc">直接以修改时间较新的一方覆盖另一方，不保留旧版本。</span>
            </label>
          </div>
        </template>
      </div>

      <div class="field mt-16">
        <label class="label">触发方式</label>
        <div class="row gap-10 wrap">
          <label class="mini-radio" :class="{ on: editor.form.triggerType === 'manual' }">
            <input v-model="editor.form.triggerType" type="radio" name="trig-type" value="manual" />
            <Icon name="play" :size="13" /> 手动触发
          </label>
          <label class="mini-radio" :class="{ on: editor.form.triggerType === 'interval' }">
            <input v-model="editor.form.triggerType" type="radio" name="trig-type" value="interval" />
            <Icon name="clock" :size="13" /> 定时执行
          </label>
          <span v-if="editor.form.triggerType === 'interval'" class="row gap-6">
            <span class="small muted">每</span>
            <input v-model.number="editor.form.intervalMin" class="input input-sm" type="number" min="1" max="1440" style="width: 84px" />
            <span class="small muted">分钟</span>
          </span>
        </div>
        <label class="row between gap-12 opt-row" style="margin-top: 10px">
          <span>
            <span class="strong" style="font-size: 13.5px">实时监听文件变动</span>
            <span class="hint" style="display: block; margin-top: 2px">监听源目录（双向时也监听目标目录）的变动，停止写入约 3.5 秒后自动触发同步；可与手动/定时同时启用。</span>
          </span>
          <span class="switch"><input v-model="editor.form.watch" type="checkbox" /><span class="track"></span></span>
        </label>
      </div>

      <div class="field" style="margin-bottom: 0">
        <label class="label">额外忽略规则（每行一个通配符，可留空）</label>
        <textarea v-model="editor.form.ignore" class="textarea mono" style="min-height: 70px; font-size: 12.5px" placeholder="*.tmp&#10;*.log&#10;cache/**"></textarea>
        <div class="hint">始终自动忽略：*.lanbox-tmp、.lanbox/**、Thumbs.db、desktop.ini、.DS_Store、~$*、*.crdownload、*.part</div>
      </div>

      <div v-if="formError" class="notice danger mt-12"><Icon name="alert" :size="15" /> {{ formError }}</div>

      <template #footer>
        <button class="btn btn-ghost" type="button" @click="editor = null">取消</button>
        <button class="btn btn-primary" type="button" :disabled="saving" @click="save">
          <Icon :name="saving ? 'rotate' : 'check'" :size="15" :class="{ spin: saving }" />
          {{ saving ? '保存中…' : (editor.mode === 'create' ? '创建任务' : '保存修改') }}
        </button>
      </template>
    </Modal>

    <FolderPicker
      v-if="pickerKey"
      :initial="editor?.form?.[pickerKey] || ''"
      :title="pickerKey === 'source' ? '选择源目录' : '选择目标目录'"
      @select="onPicked"
      @close="pickerKey = ''"
    />

    <!-- ============ 运行记录 / 预演结果 ============ -->
    <Modal
      v-if="runModal"
      :title="runModalIsPreview ? `预演结果 · ${runModalTask?.name || ''}` : `运行记录 · ${runModalTask?.name || ''}`"
      :subtitle="runModalRun ? `${formatDate(runModalRun.startedAt)} 开始 · 耗时 ${durationOf(runModalRun)}` : '暂无运行记录'"
      size="modal-xl"
      @close="runModal = null"
    >
      <!-- 历史运行切换 -->
      <div v-if="!runModalIsPreview && (runModalTask?.runs?.length || 0) > 1" class="run-switch row gap-6 wrap mb-12">
        <button
          v-for="r in runModalTask.runs"
          :key="r.id"
          type="button"
          class="chip"
          :class="{ active: runModalRun?.id === r.id }"
          @click="runModal = { taskId: runModalTask.id, runId: r.id }"
        >
          {{ formatDate(r.startedAt) }}
          <span v-if="r.dryRun">· 预演</span>
          <span v-else-if="r.canceled">· 取消</span>
          <span v-else-if="r.ok">· 成功</span>
          <span v-else>· 失败</span>
        </button>
      </div>

      <template v-if="runModalRun">
        <div v-if="runModalIsPreview" class="notice info mb-12">
          <Icon name="listChecks" :size="15" />
          <span>这是预演结果：只比对了两端差异，<strong>没有修改任何文件</strong>。确认无误后可关闭本窗口并点击「立即同步」。</span>
        </div>
        <div v-if="runModalRun.error" class="notice danger mb-12"><Icon name="alert" :size="15" /> <span>{{ runModalRun.error }}</span></div>
        <div v-if="runModalRun.canceled" class="notice mb-12"><Icon name="info" :size="15" /> <span>本次运行被手动取消，已完成的变更会保留。</span></div>

        <div class="run-stats">
          <div class="rs"><span class="rs-n">{{ runModalRun.summary?.copied || 0 }}</span><span class="rs-l">复制文件</span></div>
          <div class="rs"><span class="rs-n">{{ formatBytes(runModalRun.summary?.copiedBytes || 0) }}</span><span class="rs-l">复制数据量</span></div>
          <div class="rs"><span class="rs-n">{{ runModalRun.summary?.deleted || 0 }}</span><span class="rs-l">删除文件</span></div>
          <div class="rs"><span class="rs-n">{{ runModalRun.summary?.conflicts || 0 }}</span><span class="rs-l">冲突副本</span></div>
          <div class="rs"><span class="rs-n">{{ runModalRun.summary?.touched || 0 }}</span><span class="rs-l">对齐时间</span></div>
          <div class="rs"><span class="rs-n" :class="{ danger: runModalRun.summary?.errors }">{{ runModalRun.summary?.errors || 0 }}</span><span class="rs-l">失败</span></div>
          <div class="rs"><span class="rs-n">{{ (runModalRun.summary?.scannedA || 0) + (runModalRun.summary?.scannedB || 0) }}</span><span class="rs-l">扫描文件数</span></div>
          <div class="rs"><span class="rs-n">{{ durationOf(runModalRun) }}</span><span class="rs-l">耗时</span></div>
        </div>

        <template v-if="runModalRun.actions?.length">
          <div class="run-actions-title row between mt-16 mb-8">
            <span class="strong" style="font-size: 13.5px">操作明细（{{ runModalRun.actions.length }} 项{{ runModalRun.actionsTruncated || runModalRun.summary?.totalOps > runModalRun.actions.length ? '，仅显示前部分' : '' }}）</span>
            <span class="mono tiny muted">A = 源目录 · B = 目标目录</span>
          </div>
          <div class="run-actions">
            <div v-for="(a, i) in runModalRun.actions" :key="i" class="ra-row">
              <span class="op-badge" :class="opInfo(a).cls"><Icon :name="opInfo(a).icon" :size="12" /> {{ opInfo(a).label }}</span>
              <span class="ra-path mono">
                {{ a.rel }}<template v-if="a.toRel"> → {{ a.toRel }}</template>
              </span>
              <span class="ra-size mono">{{ a.size ? formatBytes(a.size) : '—' }}</span>
              <span class="ra-reason small muted">{{ a.reason }}</span>
            </div>
          </div>
        </template>
        <div v-else-if="!runModalRun.error" class="empty" style="padding: 34px 16px">
          <div class="empty-icon"><Icon name="checkCircle" :size="26" /></div>
          <h3>两端内容一致，无需任何操作</h3>
          <p>共扫描源端 {{ runModalRun.summary?.scannedA || 0 }} 个文件、目标端 {{ runModalRun.summary?.scannedB || 0 }} 个文件。</p>
        </div>
      </template>
      <div v-else class="empty" style="padding: 34px 16px">
        <div class="empty-icon"><Icon name="history" :size="26" /></div>
        <h3>还没有运行记录</h3>
        <p>点击任务卡片上的「预演」或「立即同步」后，这里会显示每次运行的统计与操作明细。</p>
      </div>

      <template #footer>
        <button
          v-if="runModalTask?.mode === 'twoway' && !runModalIsPreview"
          class="btn btn-ghost"
          type="button"
          title="清除双向同步的基线记录，下次运行会把两端当作全新文件重新比对"
          @click="resetBaseline(runModalTask)"
        >
          <Icon name="rotate" :size="14" /> 重置同步基线
        </button>
        <span class="grow"></span>
        <button class="btn btn-dark" type="button" @click="runModal = null">关闭</button>
      </template>
    </Modal>

    <!-- 删除确认 -->
    <Modal v-if="deleteTarget" title="删除同步任务" @close="deleteTarget = null">
      <p style="line-height: 1.7">确定要删除同步任务 <strong>「{{ deleteTarget.name }}」</strong> 吗？</p>
      <div class="notice mt-12">
        <Icon name="info" :size="15" />
        <span>只会删除任务配置、运行记录与同步基线，两个目录里已有的文件<strong>不会被删除</strong>。</span>
      </div>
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
.t-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(440px, 1fr));
  gap: 16px;
  align-items: start;
}
.tcard { padding: 18px 20px 16px; display: flex; flex-direction: column; }
.tc-name { font-size: 17px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.3; word-break: break-word; }

.tc-paths {
  margin-top: 14px;
  background: var(--paper);
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.path-row { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 12px; }
.path-tag {
  flex: 0 0 auto;
  font-size: 10.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 5px;
  background: #39415a;
  color: #e8ebf5;
}
.path-tag.dst { background: var(--accent); color: #fff; }
.path-mid {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  padding-left: 4px;
}
.path-line { flex: 1 1 auto; height: 1px; background: var(--line); opacity: 0.7; }

.tc-live {
  margin-top: 14px;
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 11px 13px;
}
.bar {
  height: 6px;
  border-radius: 999px;
  background: var(--paper-2);
  overflow: hidden;
}
.bar-fill { height: 100%; border-radius: 999px; transition: width 0.35s ease; background: linear-gradient(90deg, #60a5fa, #3b82f6); }
.bar-fill.accent { background: linear-gradient(90deg, #4ade80, #22c55e); }
.bar.indet .bar-fill {
  width: 35% !important;
  animation: indet 1.3s ease-in-out infinite;
}
@keyframes indet {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(320%); }
}

.tc-last {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  min-height: 42px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.st-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--line);
  flex: 0 0 auto;
}
.st-dot.ok { background: var(--teal); }
.st-dot.warn { background: var(--amber); }
.st-dot.bad { background: var(--danger); }
.tc-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 11px;
  color: var(--muted);
}
.tc-stats b { font-weight: 600; color: var(--ink-2); }
.err-line { font-size: 12px; color: var(--danger); word-break: break-word; }

.tc-foot {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
}
.btn-ghost.danger { color: var(--danger); }
.btn-ghost.danger:hover { background: var(--danger-soft); }

/* 编辑表单 */
.dir-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.opt-box {
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--paper);
  padding: 12px 14px;
}
.opt-row { cursor: pointer; }
.opt-divider { height: 1px; background: var(--line); margin: 12px 0; }
.mini-radio {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  transition: all 0.15s;
}
.mini-radio input { display: none; }
.mini-radio.on { background: var(--accent); color: #fff; border-color: var(--accent); }

/* 运行记录 */
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: transparent;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-2);
  transition: all 0.15s;
}
.chip:hover { border-color: #3a4460; }
.chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }

.run-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.rs {
  background: var(--paper);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rs-n { font-family: Georgia, "Times New Roman", serif; font-size: 19px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.15; }
.rs-l { font-size: 10.5px; color: var(--muted); }

.run-actions {
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  max-height: 42vh;
  overflow-y: auto;
}
.ra-row {
  display: grid;
  grid-template-columns: 132px minmax(0, 1.6fr) 84px minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line-soft);
  font-size: 12.5px;
}
.ra-row:last-child { border-bottom: none; }
.op-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 23px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
  width: fit-content;
}
.op-copy { background: var(--teal-soft); color: var(--teal); }
.op-del { background: var(--danger-soft); color: var(--danger); }
.op-conf { background: var(--amber-soft); color: var(--amber); }
.op-touch { background: var(--paper-2); color: var(--ink-2); }
.op-err { background: var(--danger); color: #fff; }
.ra-path { word-break: break-all; line-height: 1.45; }
.ra-size { color: var(--muted); font-size: 11px; white-space: nowrap; }
.ra-reason { line-height: 1.4; }

@media (max-width: 760px) {
  .t-grid { grid-template-columns: 1fr; }
  .dir-grid { grid-template-columns: 1fr; }
  .run-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ra-row { grid-template-columns: 1fr auto; grid-template-areas: "op size" "path path" "reason reason"; row-gap: 4px; }
  .ra-row .op-badge { grid-area: op; }
  .ra-row .ra-path { grid-area: path; }
  .ra-row .ra-size { grid-area: size; }
  .ra-row .ra-reason { grid-area: reason; }
}
</style>
