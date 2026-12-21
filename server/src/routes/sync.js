import express from 'express';
import { tasks } from '../store.js';
import {
  validateTaskInput, runTask, requestCancel, getLive, getAllLive,
  isRunning, scheduleTask, removeTaskSchedule, resetTaskState,
} from '../sync.js';
import { log } from '../log.js';
import { randomId, httpError } from '../util.js';

const router = express.Router();

function findTask(req, res) {
  const task = tasks.data.items.find((t) => t.id === req.params.id);
  if (!task) {
    res.status(404).json({ error: '同步任务不存在' });
    return null;
  }
  return task;
}

router.get('/tasks', (req, res) => {
  res.json({ items: tasks.data.items.map((t) => ({ ...t, live: getLive(t.id) })) });
});

router.get('/status', (req, res) => {
  res.json({ live: getAllLive(), running: tasks.data.items.filter((t) => isRunning(t.id)).map((t) => t.id) });
});

router.post('/tasks', (req, res, next) => {
  try {
    const data = validateTaskInput(req.body || {});
    const task = { id: randomId('t_', 8), ...data, createdAt: Date.now(), updatedAt: Date.now(), lastRun: null, runs: [] };
    tasks.data.items.push(task);
    tasks.save();
    scheduleTask(task);
    log('sync', `创建同步任务「${task.name}」：${task.source} → ${task.target}（${task.mode === 'twoway' ? '双向同步' : '单向镜像'}）`, { user: req.user.username, ip: req.ip });
    res.json({ item: { ...task, live: null } });
  } catch (e) {
    next(e);
  }
});

router.put('/tasks/:id', (req, res, next) => {
  try {
    const task = findTask(req, res);
    if (!task) return;
    const data = validateTaskInput(req.body || {}, task.id);
    Object.assign(task, data, { updatedAt: Date.now() });
    tasks.save();
    scheduleTask(task);
    log('sync', `更新同步任务「${task.name}」`, { user: req.user.username, ip: req.ip });
    res.json({ item: { ...task, live: getLive(task.id) } });
  } catch (e) {
    next(e);
  }
});

router.delete('/tasks/:id', (req, res, next) => {
  try {
    const task = findTask(req, res);
    if (!task) return;
    removeTaskSchedule(task.id);
    tasks.data.items = tasks.data.items.filter((t) => t.id !== task.id);
    tasks.save();
    log('sync', `删除同步任务「${task.name}」`, { user: req.user.username, ip: req.ip });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.post('/tasks/:id/run', (req, res, next) => {
  try {
    const task = findTask(req, res);
    if (!task) return;
    if (isRunning(task.id)) throw httpError(409, '该任务正在运行中，请稍候');
    const dryRun = !!req.body?.dryRun;
    runTask(task.id, { dryRun }).catch((e) => log('sync', `同步任务启动失败：${e.message}`));
    res.json({ ok: true, started: true, dryRun });
  } catch (e) {
    next(e);
  }
});

router.post('/tasks/:id/cancel', (req, res, next) => {
  try {
    const task = findTask(req, res);
    if (!task) return;
    const ok = requestCancel(task.id);
    res.json({ ok });
  } catch (e) {
    next(e);
  }
});

router.post('/tasks/:id/reset-state', (req, res, next) => {
  try {
    const task = findTask(req, res);
    if (!task) return;
    resetTaskState(task.id);
    log('sync', `重置同步基线：${task.name}`, { user: req.user.username, ip: req.ip });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export default router;
