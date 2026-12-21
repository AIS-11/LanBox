import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PORT, HOST, WEB_DIST, DATA_DIR, VERSION } from './config.js';
import { attachUser, requireAdmin } from './auth.js';
import { bootstrap, createdDefaultAdmin } from './bootstrap.js';
import { stats } from './stats.js';
import { getLanIps } from './util.js';
import { log } from './log.js';
import { scheduleAll } from './sync.js';
import { runStartupScan } from './media.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import shareRoutes from './routes/share.js';
import adminRoutes from './routes/admin.js';
import syncRoutes from './routes/sync.js';

const isDefaultAdmin = bootstrap();

const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  stats.requests++;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(attachUser);

app.use('/api/auth', authRoutes);
app.use('/api', publicRoutes);
app.use('/api/share', shareRoutes);
app.use('/api/admin/sync', requireAdmin, syncRoutes);
app.use('/api/admin', requireAdmin, adminRoutes);

// 前端静态资源
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, file) => {
      if (file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
}

// API 404
app.use('/api', (req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

// SPA 回退
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const indexFile = path.join(WEB_DIST, 'index.html');
  if (!fs.existsSync(indexFile)) {
    return res.status(200).type('text/plain; charset=utf-8').send('LanBox 前端尚未构建。请在项目根目录运行：npm run build，然后刷新本页。');
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(indexFile);
});

// 兜底 404
app.use((req, res) => {
  res.status(404).type('text/plain; charset=utf-8').send('404 Not Found');
});

// 统一错误处理
app.use((err, req, res, next) => {
  if (res.headersSent) {
    try { res.destroy(); } catch { /* ignore */ }
    return;
  }
  let status = err.statusCode || err.status || 500;
  let message = err.message || '服务器内部错误';
  if (err.name === 'MulterError') {
    status = 400;
    if (err.code === 'LIMIT_FILE_SIZE') message = '单个文件大小超出服务器允许的上限';
    else if (err.code === 'LIMIT_FILE_COUNT') message = '一次上传的文件数量过多';
    else message = `上传失败：${err.message}`;
  }
  if (err.type === 'entity.too.large') { status = 413; message = '请求内容过大'; }
  if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
    log('system', `服务器错误：${req.method} ${req.path} — ${message}`);
  }
  res.status(status).json({ error: message });
});

const server = app.listen(PORT, HOST, () => {
  const ips = getLanIps().filter((x) => !x.virtual);
  const lines = [
    '',
    '  ┌────────────────────────────────────────────────────────────┐',
    `  │  ${(createdDefaultAdmin ? 'LanBox 蓝匣 · 首次启动，已创建默认管理员' : 'LanBox 蓝匣 · 局域网共享与影音中心').padEnd(52)}│`,
    '  └────────────────────────────────────────────────────────────┘',
    `  本机访问   http://localhost:${PORT}`,
  ];
  for (const ip of ips.length ? ips : getLanIps()) lines.push(`  局域网访问 http://${ip.address}:${PORT}  （${ip.name}）`);
  lines.push(`  数据目录   ${DATA_DIR}`);
  if (isDefaultAdmin || createdDefaultAdmin) lines.push('  默认账号   admin / admin123  （请登录后在「用户管理」中修改密码）');
  lines.push(`  系统信息   ${os.platform()} ${os.release()} · Node ${process.version} · v${VERSION}`);
  lines.push('');
  console.log(lines.join('\n'));
  log('system', `LanBox 服务已启动，监听 ${HOST}:${PORT}`);
  scheduleAll();
  runStartupScan().catch(() => {});
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[启动失败] 端口 ${PORT} 已被占用。可设置环境变量 LANBOX_PORT 指定其它端口后重试，例如：\n  set LANBOX_PORT=8090 && npm start\n`);
  } else {
    console.error('[启动失败]', err);
  }
  process.exit(1);
});
