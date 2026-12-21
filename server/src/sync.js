import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { tasks } from './store.js';
import { compileIgnore, matchesIgnore, randomId, hashFile, copyFileWithMtime, isInside, httpError } from './util.js';
import { log } from './log.js';

const STATE_DIR = path.join(DATA_DIR, 'sync-state');
fs.mkdirSync(STATE_DIR, { recursive: true });

const live = new Map(); // taskId -> 实时/最近一次运行状态
const running = new Map(); // taskId -> { cancelled: false }
const schedules = new Map(); // taskId -> { timer, watchers, debounce, pending, tryRun }

export function getLive(taskId) {
  return live.get(taskId) || null;
}

export function getAllLive() {
  const out = {};
  for (const [k, v] of live) out[k] = v;
  return out;
}

/* ------------------------------ 状态文件 ------------------------------ */

function stateFile(taskId) {
  return path.join(STATE_DIR, `${taskId}.json`);
}

function readState(taskId) {
  try {
    const j = JSON.parse(fs.readFileSync(stateFile(taskId), 'utf8'));
    return j && j.files && typeof j.files === 'object' ? j.files : {};
  } catch {
    return {};
  }
}

function writeState(taskId, files) {
  try {
    const tmp = stateFile(taskId) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ updatedAt: Date.now(), files }));
    fs.renameSync(tmp, stateFile(taskId));
  } catch (e) {
    log('sync', `写入同步状态失败：${e.message}`);
  }
}

export function resetTaskState(taskId) {
  try { fs.rmSync(stateFile(taskId), { force: true }); } catch { /* ignore */ }
}

/* ------------------------------ 参数校验 ------------------------------ */

function isDirSync(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

export function validateTaskInput(body, existingId = null) {
  const name = String(body.name || '').trim();
  if (!name) throw httpError(400, '请填写任务名称');
  if (name.length > 40) throw httpError(400, '任务名称不能超过 40 个字');
  const rawSource = String(body.source || '').trim().replace(/^"+|"+$/g, '');
  const rawTarget = String(body.target || '').trim().replace(/^"+|"+$/g, '');
  if (!rawSource || !path.isAbsolute(rawSource)) throw httpError(400, '请填写有效的源目录绝对路径');
  if (!rawTarget || !path.isAbsolute(rawTarget)) throw httpError(400, '请填写有效的目标目录绝对路径');
  const source = path.resolve(rawSource);
  const target = path.resolve(rawTarget);
  const win = process.platform === 'win32';
  const norm = (s) => (win ? s.toLowerCase() : s);
  if (norm(source) === norm(target)) throw httpError(400, '源目录和目标目录不能相同');
  if (isInside(source, target) || isInside(target, source)) throw httpError(400, '源目录与目标目录不能互相嵌套');
  if (!isDirSync(source)) throw httpError(400, '源目录不存在或不是文件夹');
  try {
    if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
    if (!isDirSync(target)) throw new Error('not dir');
  } catch {
    throw httpError(400, '目标目录不存在且无法自动创建');
  }
  const mode = body.mode === 'twoway' ? 'twoway' : 'oneway';
  const deleteExtras = !!body.deleteExtras;
  const conflictPolicy = body.conflictPolicy === 'newer' ? 'newer' : 'keepBoth';
  const trigIn = body.trigger || {};
  const triggerType = trigIn.type === 'interval' ? 'interval' : 'manual';
  let intervalMin = Math.round(Number(trigIn.intervalMin) || 0);
  if (triggerType === 'interval') {
    if (intervalMin < 1) throw httpError(400, '定时间隔至少为 1 分钟');
    intervalMin = Math.min(intervalMin, 1440);
  }
  const watch = !!trigIn.watch;
  let ignore = [];
  if (Array.isArray(body.ignore)) ignore = body.ignore;
  else if (typeof body.ignore === 'string') ignore = body.ignore.split(/[\n,，;；]+/);
  ignore = ignore.map((s) => String(s).trim()).filter(Boolean).slice(0, 60);
  return {
    name, source, target, mode, deleteExtras, conflictPolicy,
    trigger: { type: triggerType, intervalMin, watch },
    ignore,
  };
}

/* ------------------------------ 扫描与计划 ------------------------------ */

async function scanTree(root, ignoreRes, onCount) {
  const files = new Map();
  const dirs = [];
  async function walk(absDir, relDir) {
    let ents;
    try {
      ents = await fsp.readdir(absDir, { withFileTypes: true });
    } catch (e) {
      throw new Error(`无法读取目录 ${absDir}：${e.message}`);
    }
    for (const ent of ents) {
      if (ent.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${ent.name}` : ent.name;
      if (matchesIgnore(rel, ent.name, ignoreRes)) continue;
      const abs = path.join(absDir, ent.name);
      if (ent.isDirectory()) {
        dirs.push(rel);
        await walk(abs, rel);
      } else if (ent.isFile()) {
        try {
          const st = await fsp.stat(abs);
          files.set(rel, { size: st.size, mtimeMs: Math.round(st.mtimeMs) });
        } catch { /* 跳过瞬时文件 */ }
        if (onCount) onCount(files.size);
      }
    }
  }
  await walk(root, '');
  return { files, dirs };
}

function makeHasher() {
  const cache = new Map();
  return async (side, root, rel, entry) => {
    const key = `${side}|${rel}|${entry.size}|${entry.mtimeMs}`;
    if (cache.has(key)) return cache.get(key);
    const h = await hashFile(path.join(root, rel));
    cache.set(key, h);
    return h;
  };
}

function metaSame(entry, s) {
  return !!s && entry.size === s.size && Math.abs(entry.mtimeMs - s.mtimeMs) <= 2;
}

function pushCopy(ops, mode, from, to, entry, rel, reason, hash) {
  ops.push({
    op: 'copy', from, to, rel, size: entry.size, mtimeMs: entry.mtimeMs, reason,
    stateAfter: mode === 'twoway' ? { size: entry.size, mtimeMs: entry.mtimeMs, ...(hash ? { hash } : {}) } : undefined,
  });
}

async function buildOnewayPlan(task, A, B, hasher, ops) {
  for (const [rel, a] of A.files) {
    const b = B.files.get(rel);
    if (!b) {
      pushCopy(ops, 'oneway', 'A', 'B', a, rel, '新增文件');
      continue;
    }
    if (a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) <= 2) continue;
    if (a.size === b.size) {
      const ha = await hasher('A', task.source, rel, a);
      const hb = await hasher('B', task.target, rel, b);
      if (ha === hb) {
        ops.push({ op: 'touch', sides: ['B'], rel, mtimeMs: a.mtimeMs, size: a.size, reason: '内容一致，对齐时间' });
        continue;
      }
    }
    pushCopy(ops, 'oneway', 'A', 'B', a, rel, '源端已更新');
  }
  if (task.deleteExtras) {
    for (const [rel, b] of B.files) {
      if (!A.files.has(rel)) ops.push({ op: 'delete', side: 'B', rel, size: b.size, reason: '删除目标端多余文件' });
    }
  }
}

function fmtStamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function conflictRel(rel, stamp) {
  const dir = path.posix.dirname(rel);
  const base = path.posix.basename(rel);
  const ext = path.posix.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  const name = `${stem} (冲突副本 ${stamp})${ext}`;
  return dir === '.' ? name : `${dir}/${name}`;
}

async function buildTwowayPlan(task, A, B, hasher, S, ops) {
  const all = new Set([...A.files.keys(), ...B.files.keys(), ...Object.keys(S)]);
  const stamp = fmtStamp(new Date());

  for (const rel of all) {
    const a = A.files.get(rel);
    const b = B.files.get(rel);
    const s = S[rel];

    if (!a && !b) { delete S[rel]; continue; }

    if (a && !b) {
      if (!s) { pushCopy(ops, 'twoway', 'A', 'B', a, rel, '新增文件'); continue; }
      let aUnchanged = metaSame(a, s);
      if (!aUnchanged && s.hash) aUnchanged = (await hasher('A', task.source, rel, a)) === s.hash;
      if (aUnchanged) {
        if (task.deleteExtras) {
          ops.push({ op: 'delete', side: 'A', rel, size: a.size, reason: '同步删除（目标端已删除）' });
        } else {
          pushCopy(ops, 'twoway', 'A', 'B', a, rel, '恢复被删除的文件', s.size === a.size ? s.hash : undefined);
        }
      } else {
        pushCopy(ops, 'twoway', 'A', 'B', a, rel, '源端已修改（目标端缺失）');
      }
      continue;
    }

    if (!a && b) {
      if (!s) { pushCopy(ops, 'twoway', 'B', 'A', b, rel, '新增文件'); continue; }
      let bUnchanged = metaSame(b, s);
      if (!bUnchanged && s.hash) bUnchanged = (await hasher('B', task.target, rel, b)) === s.hash;
      if (bUnchanged) {
        if (task.deleteExtras) {
          ops.push({ op: 'delete', side: 'B', rel, size: b.size, reason: '同步删除（源端已删除）' });
        } else {
          pushCopy(ops, 'twoway', 'B', 'A', b, rel, '恢复被删除的文件', s.size === b.size ? s.hash : undefined);
        }
      } else {
        pushCopy(ops, 'twoway', 'B', 'A', b, rel, '目标端已修改（源端缺失）');
      }
      continue;
    }

    // 两端都存在
    if (a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) <= 2) {
      S[rel] = { size: a.size, mtimeMs: a.mtimeMs, ...(s && s.size === a.size && s.hash ? { hash: s.hash } : {}) };
      continue;
    }
    const ha = await hasher('A', task.source, rel, a);
    const hb = await hasher('B', task.target, rel, b);
    if (ha === hb) {
      if (Math.abs(a.mtimeMs - b.mtimeMs) > 2) {
        ops.push({ op: 'touch', sides: ['A', 'B'], rel, mtimeMs: a.mtimeMs, size: a.size, reason: '内容一致，对齐时间' });
      }
      S[rel] = { size: a.size, mtimeMs: a.mtimeMs, hash: ha };
      continue;
    }

    let aChanged = true;
    let bChanged = true;
    if (s) {
      if (s.hash) {
        aChanged = ha !== s.hash;
        bChanged = hb !== s.hash;
      } else {
        aChanged = !metaSame(a, s);
        bChanged = !metaSame(b, s);
      }
    }
    if (aChanged && !bChanged) { pushCopy(ops, 'twoway', 'A', 'B', a, rel, '源端已修改', ha); continue; }
    if (!aChanged && bChanged) { pushCopy(ops, 'twoway', 'B', 'A', b, rel, '目标端已修改', hb); continue; }

    // 冲突：两端都变化，或两端同时出现不同内容的同名文件
    const winnerSide = a.mtimeMs >= b.mtimeMs ? 'A' : 'B';
    const loserSide = winnerSide === 'A' ? 'B' : 'A';
    const winnerEntry = winnerSide === 'A' ? a : b;
    const loserEntry = loserSide === 'A' ? a : b;
    const winnerHash = winnerSide === 'A' ? ha : hb;
    const reason = s ? '两端均被修改' : '两端存在同名不同内容文件';
    if (task.conflictPolicy === 'keepBoth') {
      ops.push({
        op: 'conflict', side: loserSide, rel, toRel: conflictRel(rel, stamp), size: loserEntry.size,
        reason: `${reason}，保留${loserSide === 'A' ? '源端' : '目标端'}副本`,
      });
    }
    pushCopy(ops, 'twoway', winnerSide, loserSide, winnerEntry, rel, `${reason}，较新版本覆盖`, winnerHash);
  }
}

function summarizeOps(ops, A, B) {
  const sum = {
    scannedA: A.files.size, scannedB: B.files.size, totalOps: ops.length,
    copied: 0, copiedBytes: 0, deleted: 0, conflicts: 0, touched: 0, errors: 0, dirsRemoved: 0,
  };
  for (const op of ops) {
    if (op.op === 'copy') { sum.copied++; sum.copiedBytes += op.size || 0; }
    else if (op.op === 'delete') sum.deleted++;
    else if (op.op === 'conflict') sum.conflicts++;
    else if (op.op === 'touch') sum.touched++;
  }
  return sum;
}

async function pruneEmptyDirs(root, dirs) {
  let n = 0;
  const sorted = [...dirs].sort((a, b) => b.split('/').length - a.split('/').length);
  for (const rel of sorted) {
    try {
      const abs = path.join(root, rel);
      const ents = await fsp.readdir(abs);
      if (!ents.length) {
        await fsp.rmdir(abs);
        n++;
      }
    } catch { /* 目录已不存在或非空 */ }
  }
  return n;
}

function uniqueTargetRel(task, rel, toRel) {
  const exists = (r) => fs.existsSync(path.join(task.source, r)) || fs.existsSync(path.join(task.target, r));
  if (!exists(toRel)) return toRel;
  const dir = path.posix.dirname(toRel);
  const base = path.posix.basename(toRel);
  const ext = path.posix.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  for (let i = 2; i < 1000; i++) {
    const cand = `${stem} (${i})${ext}`;
    const r = dir === '.' ? cand : `${dir}/${cand}`;
    if (!exists(r)) return r;
  }
  return toRel;
}

/* ------------------------------ 执行 ------------------------------ */

export async function runTask(taskId, { dryRun = false } = {}) {
  const task = tasks.data.items.find((t) => t.id === taskId);
  if (!task) throw httpError(404, '同步任务不存在');
  if (running.has(taskId)) throw httpError(409, '该任务正在运行中，请稍候');

  const runId = randomId('r_', 8);
  const startedAt = Date.now();
  const ctrl = { cancelled: false };
  running.set(taskId, ctrl);

  const L = {
    taskId, runId, dryRun, running: true, phase: 'scanning', startedAt, finishedAt: null,
    currentFile: '', message: '准备扫描目录…', filesScanned: 0, totalActions: 0, doneActions: 0,
    bytesTotal: 0, bytesDone: 0, speed: 0, cancelRequested: false,
    planned: { copy: 0, delete: 0, conflict: 0, touch: 0 }, summary: null, error: null, preview: null,
  };
  live.set(taskId, L);

  const run = {
    id: runId, dryRun, startedAt, finishedAt: null, ok: false, canceled: false,
    summary: null, actions: [], actionsTruncated: false, error: null,
  };
  let stateObj = null;
  let stateDirty = false;
  let errored = false;

  try {
    const stA = await fsp.stat(task.source).catch(() => null);
    if (!stA || !stA.isDirectory()) throw new Error('源目录不存在或不是文件夹');
    await fsp.mkdir(task.target, { recursive: true });
    const stB = await fsp.stat(task.target).catch(() => null);
    if (!stB || !stB.isDirectory()) throw new Error('目标目录不存在或不是文件夹');

    const ignoreRes = compileIgnore(task.ignore);
    L.phase = 'scanning';
    L.message = '正在扫描源目录…';
    const A = await scanTree(task.source, ignoreRes, (n) => { L.filesScanned = n; });
    L.message = '正在扫描目标目录…';
    const B = await scanTree(task.target, ignoreRes, (n) => { L.filesScanned = A.files.size + n; });

    if (task.mode === 'twoway') stateObj = readState(taskId);

    L.phase = 'planning';
    L.message = '正在比对两端差异…';
    const ops = [];
    const hasher = makeHasher();
    if (task.mode === 'oneway') await buildOnewayPlan(task, A, B, hasher, ops);
    else {
      const S = stateObj;
      await buildTwowayPlan(task, A, B, hasher, S, ops);
      stateDirty = true;
    }
    for (const op of ops) L.planned[op.op] = (L.planned[op.op] || 0) + 1;
    L.totalActions = ops.length;
    L.bytesTotal = ops.reduce((s, o) => s + (o.op === 'copy' ? o.size || 0 : 0), 0);

    if (dryRun) {
      run.actions = ops.slice(0, 600).map((o) => ({
        op: o.op, rel: o.rel, toRel: o.toRel, from: o.from, to: o.to, side: o.side, size: o.size || 0, reason: o.reason,
      }));
      run.actionsTruncated = ops.length > 600;
      run.summary = { ...summarizeOps(ops, A, B), durationMs: Date.now() - startedAt };
      run.ok = true;
      run.finishedAt = Date.now();
      L.running = false;
      L.phase = 'done';
      L.finishedAt = run.finishedAt;
      L.doneActions = ops.length;
      L.summary = run.summary;
      L.message = ops.length ? `预演完成：共 ${ops.length} 项待处理（未修改任何文件）` : '预演完成：两端内容一致，无需同步';
      L.preview = { actions: run.actions, truncated: run.actionsTruncated, summary: run.summary };
      return run;
    }

    // ---------- 执行计划 ----------
    L.phase = 'copying';
    L.message = ops.length ? '开始同步…' : '两端内容一致，无需同步';
    let bytesDone = 0;
    let copyStart = Date.now();
    const sum = { ...summarizeOps([], A, B) };
    const rootOf = { A: task.source, B: task.target };
    const record = (a) => {
      if (run.actions.length < 400) run.actions.push(a);
      else run.actionsTruncated = true;
    };

    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (ctrl.cancelled) { run.canceled = true; break; }
      L.currentFile = op.rel;
      if (op.op === 'copy' && L.phase !== 'copying') L.phase = 'copying';
      if (op.op !== 'copy' && L.phase === 'scanning') L.phase = 'deleting';
      const srcRoot = op.op === 'copy' ? rootOf[op.from] : null;
      const dstRoot = op.op === 'copy' ? rootOf[op.to] : null;
      const base = bytesDone;
      try {
        if (op.op === 'copy') {
          L.message = `${op.from === 'A' ? '源端' : '目标端'} → ${op.to === 'A' ? '源端' : '目标端'}：${op.rel}`;
          copyStart = Date.now();
          await copyFileWithMtime(
            path.join(srcRoot, op.rel), path.join(dstRoot, op.rel), op.mtimeMs,
            (n) => { L.bytesDone = base + n; L.speed = (base + n) / Math.max(0.2, (Date.now() - copyStart) / 1000); },
            () => ctrl.cancelled,
          );
          bytesDone = base + op.size;
          sum.copied++;
          sum.copiedBytes += op.size;
          if (stateObj && op.stateAfter) { stateObj[op.rel] = op.stateAfter; stateDirty = true; }
          record({ op: 'copy', from: op.from, to: op.to, rel: op.rel, size: op.size, reason: op.reason });
        } else if (op.op === 'delete') {
          L.message = `删除${op.side === 'A' ? '源端' : '目标端'}：${op.rel}`;
          await fsp.rm(path.join(rootOf[op.side], op.rel), { force: true });
          sum.deleted++;
          if (stateObj) { delete stateObj[op.rel]; stateDirty = true; }
          record({ op: 'delete', side: op.side, rel: op.rel, size: op.size, reason: op.reason });
        } else if (op.op === 'conflict') {
          const sideRoot = rootOf[op.side];
          const toRel = uniqueTargetRel(task, op.rel, op.toRel);
          L.message = `保留冲突副本：${toRel}`;
          await fsp.mkdir(path.dirname(path.join(sideRoot, toRel)), { recursive: true });
          await fsp.rename(path.join(sideRoot, op.rel), path.join(sideRoot, toRel));
          sum.conflicts++;
          record({ op: 'conflict', side: op.side, rel: op.rel, toRel, size: op.size, reason: op.reason });
        } else if (op.op === 'touch') {
          const t = new Date(op.mtimeMs);
          for (const side of op.sides) {
            const abs = path.join(rootOf[side], op.rel);
            if (fs.existsSync(abs)) await fsp.utimes(abs, new Date(), t).catch(() => {});
          }
          sum.touched++;
          record({ op: 'touch', rel: op.rel, size: op.size, reason: op.reason });
        }
      } catch (e) {
        if (e.code === 'CANCELED' || ctrl.cancelled) { run.canceled = true; break; }
        sum.errors++;
        L.errors = (L.errors || 0) + 1;
        record({ op: 'error', rel: op.rel, size: op.size || 0, reason: `失败：${e.message}` });
      }
      L.doneActions = i + 1;
      L.bytesDone = bytesDone;
      L.speed = bytesDone / Math.max(0.2, (Date.now() - copyStart) / 1000);
    }

    if (task.deleteExtras) {
      if (ctrl.cancelled) run.canceled = true;
      else {
        sum.dirsRemoved += await pruneEmptyDirs(task.target, B.dirs);
        if (task.mode === 'twoway') sum.dirsRemoved += await pruneEmptyDirs(task.source, A.dirs);
      }
    }
    if (stateObj && stateDirty) writeState(taskId, stateObj);

    run.summary = { ...sum, durationMs: Date.now() - startedAt };
    run.ok = !run.canceled && sum.errors === 0;
    run.finishedAt = Date.now();
    L.phase = run.canceled ? 'canceled' : 'done';
    L.finishedAt = run.finishedAt;
    L.message = run.canceled
      ? '任务已取消，已完成的变更会保留'
      : `同步完成：复制 ${sum.copied}，删除 ${sum.deleted}，冲突 ${sum.conflicts}${sum.errors ? `，失败 ${sum.errors}` : ''}`;
    L.summary = run.summary;
  } catch (e) {
    errored = true;
    run.ok = false;
    run.error = e.message;
    run.finishedAt = Date.now();
    L.running = false;
    L.phase = 'error';
    L.finishedAt = run.finishedAt;
    L.error = e.message;
    L.message = e.message;
    log('sync', `同步任务「${task.name}」失败：${e.message}`);
  } finally {
    running.delete(taskId);
    if (!run.finishedAt) run.finishedAt = Date.now();
    L.running = false;
    L.finishedAt = run.finishedAt;
    L.speed = 0;
    L.currentFile = '';
    if (L.phase !== 'error' && L.phase !== 'canceled') L.phase = 'done';
    if (!dryRun) {
      try {
        task.lastRun = {
          runId, startedAt, finishedAt: run.finishedAt, ok: run.ok, canceled: run.canceled,
          error: run.error || null, summary: run.summary || null,
        };
        task.runs = [run, ...(task.runs || [])].slice(0, 6);
        tasks.save();
      } catch { /* ignore */ }
      if (!errored) {
        const s = run.summary;
        const tail = s
          ? `复制 ${s.copied} · 删除 ${s.deleted} · 冲突 ${s.conflicts} · 失败 ${s.errors} · 耗时 ${((run.finishedAt - startedAt) / 1000).toFixed(1)}s`
          : run.error || '未知错误';
        log('sync', `同步任务「${task.name}」${run.canceled ? '已取消' : run.ok ? '完成' : '结束'}：${tail}`);
      }
    }
    // 监听模式下，把运行期间积压的变更再确认一次
    const sch = schedules.get(taskId);
    if (sch && sch.pending && !sch.debounce) {
      sch.debounce = setTimeout(() => sch.tryRun && sch.tryRun(), 3500);
    }
  }
  return run;
}

export function requestCancel(taskId) {
  const c = running.get(taskId);
  if (!c) return false;
  c.cancelled = true;
  const l = live.get(taskId);
  if (l) l.cancelRequested = true;
  return true;
}

export function isRunning(taskId) {
  return running.has(taskId);
}

/* ------------------------------ 定时 / 实时监听 ------------------------------ */

function clearSchedule(taskId) {
  const s = schedules.get(taskId);
  if (!s) return;
  if (s.timer) clearInterval(s.timer);
  if (s.debounce) clearTimeout(s.debounce);
  for (const w of s.watchers) {
    try { w.close(); } catch { /* ignore */ }
  }
  schedules.delete(taskId);
}

export function scheduleTask(task) {
  clearSchedule(task.id);
  const sch = { timer: null, watchers: [], debounce: null, pending: false, tryRun: null };
  schedules.set(task.id, sch);
  const trig = task.trigger || {};

  if (trig.type === 'interval' && trig.intervalMin > 0) {
    sch.timer = setInterval(() => {
      if (running.has(task.id)) return;
      runTask(task.id).catch(() => {});
    }, Math.max(1, trig.intervalMin) * 60000);
  }

  if (trig.watch) {
    const ignoreRes = compileIgnore(task.ignore);
    sch.tryRun = () => {
      sch.debounce = null;
      if (!tasks.data.items.some((t) => t.id === task.id)) return;
      if (running.has(task.id)) {
        sch.pending = true;
        sch.debounce = setTimeout(() => sch.tryRun && sch.tryRun(), 3000);
        return;
      }
      sch.pending = false;
      runTask(task.id).catch(() => {});
    };
    const onChange = (filename) => {
      if (filename) {
        const rel = String(filename).replace(/\\/g, '/');
        const name = path.posix.basename(rel);
        if (name.endsWith('.lanbox-tmp') || rel.startsWith('.lanbox')) return;
        if (matchesIgnore(rel, name, ignoreRes)) return;
      }
      sch.pending = true;
      if (running.has(task.id)) return; // 运行结束后由 finally 安排复核
      if (sch.debounce) clearTimeout(sch.debounce);
      sch.debounce = setTimeout(() => sch.tryRun && sch.tryRun(), 3500);
    };
    const watchDir = (dir) => {
      try {
        const w = fs.watch(dir, { recursive: true }, (evt, filename) => onChange(filename));
        w.on('error', (e) => log('sync', `目录监听异常（${dir}）：${e.message}`));
        sch.watchers.push(w);
      } catch (e) {
        log('sync', `无法监听目录 ${dir}：${e.message}`);
      }
    };
    if (isDirSync(task.source)) watchDir(task.source);
    if (task.mode === 'twoway' && isDirSync(task.target)) watchDir(task.target);
  }
}

export function scheduleAll() {
  for (const t of tasks.data.items) scheduleTask(t);
}

export function removeTaskSchedule(taskId) {
  clearSchedule(taskId);
  requestCancel(taskId);
  resetTaskState(taskId);
  live.delete(taskId);
}
