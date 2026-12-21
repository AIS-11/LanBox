# 蓝匣 LanBox

局域网文件共享中心：把本机文件夹挂到网页上，供同一局域网内的手机、平板、电视和电脑浏览、下载、在线播放，并在服务端目录之间做增量同步。

无需云盘、无需账号体系外联，所有数据只留在本机与局域网内。

## 功能

**文件共享**

- 虚拟目录挂载：把任意本机路径挂到 `/影音`、`/文档` 这样的网页面板，支持多级挂载（最长前缀匹配）
- 三级访问控制：公开（含访客）/ 登录可见 / 指定成员；管理员与普通用户角色分离，目录级可单独开启写入
- 浏览器内操作：新建文件夹、重命名、删除、批量上传（最多 30 个/次）、同名自动改名、覆盖上传
- 下载与打包：单文件直下、整目录 Zip 流式打包（不落临时文件）
- 搜索、列表/网格两种视图、移动端适配

**影音共享与在线播放**

- 后台扫描媒体文件建立索引，按视频/音乐/图片分类，支持按目录、类型、关键词筛选与排序
- 原生播放器：Range 请求分段加载、进度与音量记忆、断点续播、倍速、连播、键盘快捷键（空格/K、←→、↑↓、F、M、Esc）
- 字幕：同名字幕自动匹配，SRT 在服务端转 VTT 后挂载，字幕位置避开控制栏
- 图片查看器：相册式浏览、上一张/下一张、打包下载

**分享链接**

- 为文件、目录或整个挂载点生成只读分享链接 `/s/<token>`
- 可选访问密码、有效期（小时/天/永久）、随时吊销
- 分享页自带目录浏览、在线播放与下载，无需登录

**文件同步**

- 服务端目录之间的单向镜像或双向同步
- 增量比对：先比大小与修改时间，大小相同再比对 SHA-256
- 双向同步维护基线快照，支持删除传播与「对端缺失文件回补」
- 冲突策略：保留双方（较旧一方另存冲突副本）或保留较新
- 触发方式：定时（间隔分钟）、实时监听（文件系统事件防抖）、手动立即同步
- 支持预演（dry run）、进度与速度、可中断、忽略规则（临时文件、系统文件等）

**运营与审计**

- 仪表盘：目录与媒体统计、最近影音、快捷入口
- 管理后台：概览、共享目录、用户、分享、同步、活动日志、系统设置
- 活动日志：内存环形缓冲 + 按天写入 `data/logs/activity-YYYY-MM-DD.jsonl`
- 登录保护：scrypt 密码哈希、HMAC 签名 Cookie、失败 5 次锁定 30 秒

## 技术栈

| 层 | 选型 |
| --- | --- |
| 服务端 | Node.js + Express 5 + multer 2 + archiver 8 + qrcode |
| 前端 | Vue 3 `<script setup>` + Vue Router 4 + Vite 8 |
| 存储 | 无数据库，JSON 文件原子写入（防抖 + 临时文件重命名） |
| 部署形态 | 单个 Node 进程同时提供 API、网页与流媒体，浏览器直连 |

## 快速开始

要求 Node.js ≥ 20（开发使用 Node 25），npm ≥ 10。

```bash
npm run setup        # 安装 server / web 依赖并构建前端
npm start            # 启动服务
```

也可以拆开执行：

```bash
npm --prefix server install
npm --prefix web install
npm run build        # 构建前端到 web/dist
npm start
```

Windows 下也可以直接双击 `start.bat`，会自动安装依赖、构建并启动。

启动后：

- 本机访问 `http://localhost:8080`
- 局域网访问 `http://<本机内网 IP>:8080`（启动日志会打印，后台概览页也有二维码）
- 管理后台 `http://localhost:8080/admin`

默认管理员账号：`admin` / `admin123`（首次启动自动创建，请登录后立即在「用户管理」中修改）。

### 开发模式

```bash
npm start            # 终端 A：API 服务（8080）
npm run dev:web      # 终端 B：Vite 开发服务器，/api 代理到 8080
```

## 配置

| 环境变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` / `LANBOX_PORT` | 监听端口 | `8080` |
| `LANBOX_DATA` | 数据目录 | `./data` |

其余配置（站点名称、访客访问、隐藏点文件、单次上传上限等）在「管理后台 → 系统设置」中修改，写入 `data/settings.json`。

运行期生成的文件：

```
data/
├── settings.json          # 站点设置
├── users.json             # 用户与密码哈希
├── volumes.json           # 共享目录挂载
├── shares.json            # 分享链接
├── sync-tasks.json        # 同步任务定义
├── media-index.json       # 影音索引缓存
├── secret.key             # Cookie 签名密钥
├── sync-state/            # 双向同步基线
├── logs/                  # 按天活动日志
└── tmp/                   # 上传中转
```

`data/` 不入库，备份时整体复制即可。

## 目录结构

```
server/src/
├── index.js            # 应用入口、中间件、静态资源与 SPA 回退
├── config.js           # 路径、端口、版本
├── auth.js             # 密码哈希、Token 签发与校验、中间件
├── store.js            # JSON 存储
├── volumes.js          # 挂载解析、权限判定、虚拟路径
├── sendfile.js         # Range 流式响应
├── media.js            # 媒体索引与查询
├── shareutil.js        # 分享令牌与授权
├── sync.js             # 同步引擎（扫描 / 计划 / 执行 / 调度）
├── log.js              # 活动日志
└── routes/             # auth / public / share / admin / sync

web/src/
├── styles.css          # 设计令牌与通用组件样式
├── api.js  store.js  utils.js  router.js
├── components/         # 布局、媒体卡、播放器组件、弹窗、选择器
└── views/              # 仪表盘、文件库、影音库、播放页、分享页、登录页
    └── admin/          # 后台七个页面
```

## 接口速览

所有接口前缀 `/api`，认证使用 HttpOnly Cookie（也支持 `Authorization: Bearer`）。

- `POST /auth/login`、`POST /auth/logout`、`GET /auth/me`
- `GET /volumes`、`GET /browse`、`GET /download`、`GET /stream`、`GET /subtitle`、`GET /zip`
- `GET /media`、`GET /media/detail`
- `POST /files/mkdir`、`/files/rename`、`/files/delete`、`/files/upload`
- `GET /share/:token`、`POST /share/:token/unlock`、`GET /share/:token/list|download|stream`
- 管理端：`/admin/overview`、`/admin/volumes`、`/admin/users`、`/admin/shares`、`/admin/logs`、`/admin/settings`、`/admin/fs/list`、`/admin/media/rescan`
- 同步：`/admin/sync/tasks`、`/admin/sync/status`、`/admin/sync/tasks/:id/run|cancel|reset-state`

## 已知限制

- 在线播放依赖浏览器自带解码能力：MKV/AVI/HEVC 等编码可能无法播放，此时会提示下载，项目不做转码
- 分享链接为只读，不支持上传或删除
- 同步任务使用服务端绝对路径，仅在管理后台可见；同步不做冲突三方合并，只在两种冲突策略间选择
- 单机单进程架构，未做多实例部署与数据库化

## 许可

见 [LICENSE](LICENSE)。
