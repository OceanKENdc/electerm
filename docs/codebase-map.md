# Electerm 项目结构摸底文档（codebase-map）

> 二次开发「AI 网络运维终端」的基础参考。本文档基于实际源码摸底，路径均已核实。
> 版本：Electerm 3.15.58 · Electron 41.2.0 · React 19 · Node 22.12.0
> 生成日期：2026-06-17

## 0. 一句话结论

Electerm **已经内置**了本项目最需要的两个能力：**SSH 跳板机（hop）链式连接** 与 **键盘交互 / 2FA 验证码提示识别**。计划文件里很多"要新建"的底层能力，其实已经有现成实现可改可复用，**后续 Task 应基于这些现成模块做扩展，而不是从零造**。

---

## 1. 顶层结构

源码根目录：`E:\python\Electerm\electerm\`

```
electerm/
├── src/
│   ├── app/        ← Electron 主进程（后端：SSH/会话/数据库/IPC/AI）
│   └── client/     ← 渲染进程（前端 UI：React 19 + antd）
├── build/
│   ├── bin/        ← 构建/启动脚本（app.js / start.js / post-install.js 等）
│   └── vite/       ← Vite dev-server 子工程（端口 5570）
├── npm/            ← npm 发布相关
├── test/           ← 测试（e2e 用 Playwright，unit 用 node --test）
├── package.json    ← version 3.15.58
└── docs/           ← 本文档所在
```

**启动链路**（实测跑通）：
- `npm start` → `build/bin/start.js` → 进入 `build/vite/` 跑 `dev-server.js`（Express + Vite middleware，监听 `127.0.0.1:5570`）
- `npm run app` → `build/bin/app.js` → `cross-env NODE_ENV=development electron -r dotenv/config src/app/app`
- 主进程启动后还会拉起两个内部 Express 服务：API 服务（日志里的 `server runs on 127.0.0.1 30975`）和 SSH 会话服务（`session server runs on 127.0.0.1 30976`），前端通过 WebSocket 与会话服务通信。

---

## 2. 六类核心文件（计划最关心的）

### 2.1 SSH 连接核心

| 关注点 | 真实路径 | 说明 |
|--------|----------|------|
| SSH 会话实现 | `src/app/server/session-ssh.js` | 基于 `@electerm/ssh2`，**含完整认证流程 + 2FA 识别** |
| **跳板机/hop 隧道** | `src/app/server/session-hop.js` | 动态 SOCKS5 隧道，支持多级 hop 链式；当前 VNC/RDP 在用，SSH 可复用 |
| SSH 隧道 | `src/app/server/ssh-tunnel.js` | 本地/远程端口转发 |
| SSH 算法配置 | `src/app/server/ssh2-alg.js` | 加密算法白名单 |
| known_hosts | `src/app/server/ssh-known-hosts.js` | 主机指纹管理 |
| SOCKS 代理 | `src/app/server/socks.js` | 通用 SOCKS 代理客户端 |
| ssh-config 解析 | `src/app/lib/ssh-config.js` | `~/.ssh/config` 解析 |

**关键发现（直接影响 Task 3 认证引擎、Task 5 长连接管家）**：
`session-ssh.js` 里已有 `isLikely2FAPrompts(prompts)`，按 `otp / totp / authenticator` 等关键词识别二次验证提示；认证顺序由 `getAuthOrder()` 决定，支持 `password / publickey / agent / keyboard-interactive / hostbased`。**短信验证码正是走 `keyboard-interactive`**——这是本项目"验证码只输一次"功能的核心挂钩点。

### 2.2 终端组件（输出清洗 / 命令执行挂钩点）

| 关注点 | 真实路径 | 说明 |
|--------|----------|------|
| 终端主组件 | `src/client/components/terminal/terminal.jsx` | xterm.js 封装；`onData`（用户输入）、`term.write`（远端输出）是清洗/诊断挂钩点 |
| 输入捕获 | `terminal.jsx:1045 onData` / `:1142 term.onData` | 自然语言→命令转换后从此处注入命令 |
| 命令追踪 | `src/client/components/terminal/command-tracker-addon.js` | 已有"当前命令行"追踪 addon，Task 1 输出清洗可复用 |
| 高亮/解析 addon | `src/client/components/terminal/highlight-addon.js` | 输出解析现成参考 |
| xterm 加载 | `src/client/components/terminal/xterm-loader.js` | xterm 及各 addon 的统一加载入口 |
| 后端终端 API | `src/app/server/terminal-api.js` | `createTerm / runCmd / resize` 等；Task 2 命令执行的后端入口 |
| 命令分发 | `src/app/server/dispatch-center.js` | WebSocket ↔ 会话总线，前端所有终端操作经此转发 |

### 2.3 AI 能力（已有较完整实现）

| 关注点 | 真实路径 | 说明 |
|--------|----------|------|
| AI 后端客户端 | `src/app/lib/ai.js` | axios + 流式（`streamingSessions`），OpenAI 兼容协议（`Authorization: Bearer`） |
| MCP 服务端 | `src/app/mcp/server/mcp.js`、`streamableHttp.js` | 已支持 MCP（streamable-http） |
| AI 前端组件 | `src/client/components/ai/` | `ai-chat.jsx` 对话、`ai-config.jsx` 配置、`ai-history.jsx` 历史、`agent.js` / `agent-tools.js` 已有 Agent 框架雏形 |
| AI 书签 | `src/client/components/bookmark-form/ai-bookmark-form.jsx` | |
| MCP store | `src/client/store/mcp-handler.js` | |

> 本项目 Task 8-10（验证码弹窗、AI 面板）可直接扩展 `components/ai/`，而非新建。

### 2.4 书签 / 凭据 / 认证

| 关注点 | 真实路径 | 说明 |
|--------|----------|------|
| 书签表单 | `src/client/components/bookmark-form/index.jsx`（+ `render-form.jsx`、`form-renderer.jsx`） | 书签（连接配置）主入口 |
| 书签 schema | `src/app/common/bookmark-zod-schemas.js`、`src/client/components/bookmark-form/bookmark-schema.js` | Zod 校验，**新增字段（如长连接策略）需同步改这里** |
| **跳板机 UI** | `src/client/components/bookmark-form/common/connection-hopping.jsx`、`connection-hopping-form.jsx` | hop 配置 UI 已有 |
| SSH 认证选择 | `bookmark-form/common/ssh-auth-selector.jsx`、`ssh-auth-type-selector.jsx`、`render-auth-ssh.jsx` | 认证方式选择 |
| 登录 UI | `src/client/components/auth/login.jsx` | 应用级登录 |
| 书签 store | `src/client/store/bookmark.js`、`bookmark-group.js` | |
| 配置默认值 | `src/app/common/default-setting.js`、`config-default.js` | |

### 2.5 数据库（计划里"nedb"的假设需更正）

| 关注点 | 真实路径 | 说明 |
|--------|----------|------|
| **DB 路由** | `src/app/lib/db.js` | **按 Node 版本分流：Node <22 用 nedb，Node ≥22 用 SQLite** |
| SQLite 实现 | `src/app/lib/sqlite.js` | Node 22.12 下**实际走这条**（启动日志 "ExperimentalWarning: SQLite" 即此） |
| NeDB 实现 | `src/app/lib/nedb.js` | 低版本 Node 回退 |
| 迁移 | `src/app/migrate/` | `index.js` + 各版本迁移脚本（`v1.x.x.js`），新增库结构改动需加迁移 |
| 书签表结构 | 经 `db.js → sqlite/nedb` 的统一 `dbAction` 接口 | |

> ⚠️ 计划文件多处写"nedb"，**实际运行时是 SQLite（Node 22 内置 `node:sqlite`）**。后续 ORM/查询代码须按 SQLite 适配。

### 2.6 凭据安全存储（与 CLAUDE.md 安全约束高度相关）

| 关注点 | 真实路径 | 说明 |
|--------|----------|------|
| 系统密钥链封装 | `src/app/lib/safe-storage.js` | 基于 Electron `safeStorage`：**Windows = DPAPI（绑定当前用户）/ macOS = Keychain / Linux = libsecret** |
| 存储主密钥 | `src/app/lib/storage-key.js` | `storage-key.enc`（DPAPI 加密） |
| 加密辅助 | `src/app/lib/enc.js`、`src/app/common/pass-enc.js` | DB 内敏感字段加密（`SAFE_PREFIX = 'v2:safe:'`） |

> ✅ **账号密码**已通过 DPAPI/Keychain 安全存储。本项目"验证码绝不落盘"的红线只需确保：验证码只存活在内存中的长连接会话里，不写 DB、不写日志。

### 2.7 IPC / 进程通信

| 关注点 | 真实路径 | 说明 |
|--------|----------|------|
| 主进程 IPC | `src/app/lib/ipc.js` | `ipcMain.handle('async', ...)` 等；主总线 |
| 同步 IPC | `src/app/lib/ipc-sync.js` | |
| WebSocket 总线 | `src/app/server/dispatch-center.js` + `ws-dec.js` | 渲染进程↔会话进程（带 token 校验 `tokenElecterm`） |
| 全局状态 | `src/app/lib/glob-state.js`、`src/app/server/global-state.js` | 进程内/跨进程共享状态 |
| 预加载 | `src/app/preload/` | contextBridge 注入 |

---

## 3. 与 11-Task 计划的对照（重要修正）

| 计划假设 | 实际情况 | 影响 |
|----------|----------|------|
| 数据库用 nedb | **Node 22 下用 SQLite** | Task 2/7 查询代码按 SQLite 写 |
| 需从零做跳板机连接 | **已有 `session-hop.js` 多级 hop 链** | Task 5 长连接管家基于它扩展，而非重写 |
| 需从零做 2FA 识别 | **`session-ssh.js` 已有 `isLikely2FAPrompts` + keyboard-interactive** | Task 3 认证引擎在此基础上加"缓存验证码+复用连接" |
| 需新建 AI 模块 | **已有 `lib/ai.js` + `components/ai/` + MCP server** | Task 8-10 扩展现有 AI 组件 |
| 需新建命令追踪 | **已有 `command-tracker-addon.js`** | Task 1 输出清洗复用 |
| 凭据存储方式 | DPAPI/Keychain（safeStorage） | 已满足安全约束，无需改造 |

---

## 4. 关键依赖（package.json 实测）

- `@electerm/ssh2` 1.19.0（SSH 协议）
- `node-pty` 1.1.0-beta34（本地终端 PTY）
- `@electerm/nedb` 2.0.0（低版本 Node 的 DB 回退）
- `electron` 41.2.0 / `react` 19.2.1 / `antd` 6.3.1
- `xterm` 系列（终端渲染）
- Node 内置 `node:sqlite`（主 DB，需 Node ≥ 22）

---

## 5. 开发约定备忘

- **主进程**：`src/app/`（CommonJS，`require`）
- **渲染进程**：`src/client/`（ESM，`import`，React hooks + antd）
- **前后端通信**：渲染进程 → IPC（`ipc.js`）→ 主进程；终端/会话 → WebSocket（`dispatch-center.js`）→ 会话进程
- **新增配置字段**：同步改 `bookmark-zod-schemas.js` + `bookmark-schema.js` + `default-setting.js` + 必要时加 `migrate/` 脚本
- **样式**：组件目录下 `.styl`（Stylus）
