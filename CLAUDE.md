# CLAUDE.md

本文件为 Claude Code（claude.ai/code）在本仓库中工作提供指导。

> **语言要求（最高优先级）**：与用户的所有交流必须**全部使用中文**——包括解释、总结、提问、计划、进度汇报。代码、命令、标识符、文件路径、外部 API/库名保留原样（英文/原文），但围绕它们的说明文字一律用中文。代码注释按所在文件既有风格（多数为英文）保持一致，除非用户另有要求。

Electerm 是一个跨平台（Linux/macOS/Windows）的终端 / SSH / SFTP / telnet / serialport / RDP / VNC / Spice / FTP 客户端，基于 Electron 41 + React 19 构建，是一个带多进程后端的 Electron 桌面应用。

**本仓库是 fork**：`master` 跟随 electerm 上游，`dev` 分支做二次开发「AI 网络运维终端」（见下文「netops」节，是当前几乎所有提交的主题）。

更深入、逐文件的架构地图（涵盖 SSH 认证、2FA 识别、hop 跳板链、AI/MCP 内部实现），请阅读 **`docs/codebase-map.md`**——该文档持续更新，路径已核实，权威性高于猜测。

## 命令

前置条件（见 README 的「Dev」章节）：通过 nvm 安装 Node 24.x，安装前先执行 `npm config set legacy-peer-deps true`。

```bash
npm i

# 开发模式——需在两个终端分别运行（dev server 需要端口 5570）：
npm start          # build/bin/start.js → vite dev server（Express + Vite middleware），监听 127.0.0.1:5570
npm run app        # build/bin/app.js → cross-env NODE_ENV=development electron -r dotenv/config src/app/app

# Lint / 自动修复（standard，无分号风格——见 package.json 中的 "standard" 块）
npm run lint
npm run fix

# 生产构建流水线（clean → compile → prepare-file）；产物输出到 work/app/
npm run b

# 运行已构建的应用（electron work/app/app.js）
npm run t

# 打包安装包（需先 `npm run b`）；目标见 build/electron-builder.json
npm run pb
./node_modules/.bin/electron-builder --linux tar.gz   # 或 --linux deb/rpm/AppImage、--mac、--win
```

### 测试

E2E 使用 Playwright 1.28.1（默认不安装）。单元测试用 `node --test`（**不是 vitest**）。E2E 需要在 `.env` 中配置真实的 SSH 目标。

```bash
npm run b                              # 先构建（e2e 跑的是构建后的应用）
npm run prepare-test                   # 安装 playwright + @playwright/test
cp .sample.env .env                    # 然后填写 TEST_HOST / TEST_USER / TEST_PASS
npm test                               # 运行 test1（00*）+ test2（01*）；test3 额外跑 02* + unit-ci

# 单个 e2e 测试（必须 workers=1，测试之间非并行安全）：
./node_modules/.bin/playwright test test/e2e/005.basic-ssh.spec.js --workers=1

# 单个单元测试（两套；unit/ 任何地方可跑，unit-ci/ 在 CI 中跑）：
node --test test/unit/enc.spec.js
node --test test/unit-ci/<name>.spec.js
# netops 单测是 .spec.mjs，同样用 node --test，例如：
node --test test/unit/fortress-session.spec.mjs
node --test test/unit/command-gate.spec.mjs
```

E2e 测试套件按文件名前缀拆分为 `test1`（`00*`）/ `test2`（`01*`）/ `test3`（`02*` + unit-ci）。README 提到 e2e 可能仅在 macOS 上可用。

## 架构

### 三进程 Electron 模型

1. **主进程（Main process）**——`src/app/`（**CommonJS，`require`**）。入口：`src/app/app.js` → `lib/create-app.js`。负责窗口、菜单、IPC、deep link、单实例锁、数据库、AI 客户端、MCP server 和凭据存储。主进程内还会起一个本地 Express API 服务（随机端口，见 codebase-map）。
2. **会话服务器（Session server，子进程）**——由 `lib/init-server.js` 通过 `server/child-process.js` 拉起，入口 `server/server.js`（Express + `express-ws`），运行在另一个随机本地端口。持有所有在线的 terminal/sftp/transfer/SSH 连接，使渲染进程不会因网络 I/O 阻塞。
3. **渲染进程（Renderer）**——`src/client/`（**ESM，`import`**，React 19 + antd 6）。入口 `src/client/entry/electerm.jsx` → `components/main/index.jsx`。第二个入口 `src/client/entry/worker.js` 是一个专用 Web Worker，持有所有 WebSocket 连接。

### 通信层（务必搞清楚）

- **渲染进程 → 主进程**：`src/app/preload/preload.js` 中的 `contextBridge` 暴露出 `window.api`。异步调用走 `lib/ipc.js` 里的 `ipcMain.handle('async', ...)`；同步调用走 `lib/ipc-sync.js` 里的 `sendSync('sync-func')`。MCP 响应和 webview 鉴权使用专用 IPC 通道。
- **渲染进程 → 会话服务器**：**一律经由 Web Worker**。`src/client/common/ws.js`（`window.worker.postMessage`）→ `entry/worker.js`（持有裸 `WebSocket`）→ `server/dispatch-center.js`（服务端总线）。每条 WS 消息都按 `process.env.tokenElecterm` 校验 token（`dispatch-center.js#verify`）。请求/响应用 `window.wsFetch`（来自 `common/fetch-from-server.js`）；流式（终端输出、文件传输）用持久的 `Ws` 实例。
- **全局状态**：`src/app/lib/glob-state.js`（主进程）和 `server/global-state.js`（会话服务器）都是普通的单例键值存储，用于跨模块共享。

### 客户端状态——manate

`src/client/store/store.js` 定义了单个响应式 store（由 [`manate`](https://github.com/tylerlong/manate) 驱动），挂载为 `window.store`。功能通过 **mixin 扩展**组合——`store.js` 末尾为每个领域调用 `xxxExtend(Store)`（`bookmarkExtend`、`sessionExtend`、`tabExtend`、`settingExtend`、`widgetsExtend`、`mcpHandlerExtend`、`deviceSessionExtend` 等，`src/client/store/` 下每个文件对应一个）。**要新增 store 行为，就新建一个 `Store` mixin 文件并在 `store.js` 末尾注册**——不要去改不相关的 mixin。直接修改 `window.store` 的属性即可触发重渲染（没有 setState/reducer）。

为渲染进程注入的全局对象：`window.store`、`window.et`（运行时配置/标志）、`window.pre`（preload 暴露）、`window.worker`（WS worker）、`window.wsFetch`。

### 会话（每种连接类型一个类）

所有连接类型都位于 `src/app/server/session-*.js`，继承自 `TerminalBase`（`session-base.js`，`exports.TerminalBase`）：`session-ssh.js`、`session-sftp.js`、`session-telnet.js`、`session-serial.js`、`session-local.js`、`session-ftp.js`、`session-rdp.js`、`session-vnc.js`、`session-spice.js`。SSH 多跳/jump 链由 `session-hop.js` 单独处理（动态 SOCKS5）。`terminal-api.js` 向 WS 总线暴露 `createTerm` / `runCmd` / `resize`。终端前端是 `src/client/components/terminal/` 下的 xterm.js（`terminal.jsx`，外加 `command-tracker-addon.js` 和 `highlight-addon.js`）。

> **netops 复用点**：`session-ssh.js` 内已有 `isLikely2FAPrompts()`（按 otp/totp 关键词识别二次验证）与 `keyboard-interactive` 认证——短信验证码挂钩点。

### 数据库——按版本路由，不一定是 NeDB

`src/app/lib/db.js` 按 Node 版本选择后端：**Node ≥ 22 用内置 `node:sqlite`**（`lib/sqlite.js`，启动日志里的 "ExperimentalWarning: SQLite" 即此）；更低版本回退到 NeDB（`lib/nedb.js`）。两者暴露相同的 `dbAction` 接口。（**不是 better-sqlite3**——计划文档曾这么假设，已纠正。）敏感字段用 `src/app/lib/safe-storage.js` 加密（Electron `safeStorage` → Windows DPAPI / macOS Keychain / Linux libsecret）；加密值以 `v2:safe:` 为前缀（见 `lib/enc.js`、`common/pass-enc.js`）。

### 新增一个要持久化的配置/书签字段

一个会被保存的新字段，必须**同时**更新以下所有地方，否则会被剥离或校验失败：
- `src/app/common/bookmark-zod-schemas.js` 和 `src/client/components/bookmark-form/bookmark-schema.js`（Zod 校验，服务端 + 客户端）
- `src/app/common/default-setting.js` / `config-default.js`（默认值）
- 当改变已有数据的持久化结构时，在 `src/app/migrate/` 下加迁移脚本（`index.js` + 各版本 `v*.js`）

### AI / MCP（已实现）

AI 基于 axios、OpenAI 兼容协议并支持流式（`src/app/lib/ai.js`）；MCP 跑一个 streamable-HTTP server（`src/app/mcp/server/`）。渲染进程的 AI UI 在 `src/client/components/ai/`（chat、config、history、`agent.js`/`agent-tools.js`）。请扩展这些，而不是另起一套 AI 机制。

## 下游分叉：AI 网络运维终端（netops）— 当前主线工作

> 目标：让 AI 通过公司堡垒机（单点系统）半自动登录网络设备、执行运维命令、安全退出，解决堡垒机短信验证码反复输入的痛点。**下面的路径均已核实**，是真实落地情况。

### 堡垒机模型（理解一切 netops 代码的前提）

堡垒机是跑在**一条 SSH 连接内的文本菜单程序**（不是普通 shell）。状态机：

```
菜单态  `[用户名]请输入 :`  ──/keyword + Enter──▶  设备命令行态  ──q──▶  回菜单态
```

完整操作指南见 **`docs/skills/SKILL.md`**（单点系统：资源组导航 → IP/名称搜索 → SSH 自动登录 → 命令交互）。

### netops 模块（全在 `src/client/services/`，`.mjs` ESM，纯逻辑可单测）

| 文件 | 职责 | 关键导出 |
|------|------|---------|
| `fortress-session.mjs` | 堡垒机会话状态机 + 正则识别 | `FORTRESS_MENU_RE`、`SEARCH_RESULT_RE`、`DEVICE_PROMPT_RE`、`parseSearchResult`、`detectSessionState`、`detectPasswordPrompt`、`detectAndExtractDevicePrompt` |
| `device-output-handler.mjs` | 输出清洗（ANSI / 分页符 / 提示符） | `cleanOutput` |
| `vendor-profiles.mjs` | 厂商命令知识库（华为/思科H3C锐捷/中兴/山石/烽火贝尔） | `getVendorProfile` |
| `vendor-detector.mjs` | 从输出 / 连接识别厂商 | `detectVendor` |
| `command-gate.mjs` | 命令风险分级拦截 | `classifyCommand` → 🟢`read_only` / 🟡`modify` / 🔴`high_risk`（reload/reboot/shutdown 等） |
| `command-gate-adapter.mjs` | gate 与 agent 的适配层 | — |

### 驱动层：`src/client/store/device-session.js`（store mixin，已注册 `deviceSessionExtend`）

把上述服务组合成三个 MCP 工具方法，设备上下文动态挂在 **`tab.deviceSession`**：
- `mcpConnectDevice` — 半自动登录（搜索 → 唯一命中自动 Enter → 提示符核对 → 关分页）；多结果歧义时暂停让人手选
- `mcpRunDeviceCommand` — 设备上执行命令（gate 风险在 `agent.js` 层已拦截，此处只执行 + 清洗输出）
- `mcpDisconnectDevice` — 发 `q` 退出设备，重置上下文回菜单态

### 安全红线（netops 最高约束，违反即事故）

1. **验证码 / 密码绝不落盘**——不写 DB、不写日志、不进 `tab.deviceSession`（该对象是纯数据，刻意排除敏感值）
2. **登录后必须核对设备提示符名与目标**——不匹配立即 `q` 退出并中止，**绝不在错设备上执行命令**
3. **高危命令必须强确认**——`command-gate` 拦截 reload/reboot/shutdown/format/erase 等

### 与计划文档的差异（以代码为准）

`docs/ai-netops-plan.md` 是完整的 11-Task 实现计划（含每步代码/测试/commit 命令），但其文件路径是 **Task 1 摸底之前的推测**，与已落地实现不同——典型的：`bastion-tunnel` 实际叫 `fortress-session`、`output-cleaner` 实际叫 `device-output-handler`、计划里的独立 `verify-code-dialog` 弹窗并未新建（改为复用 Electerm 现有输入流程 + `detectPasswordPrompt` 拦截）、`vendor-commands.json` 实际是 `vendor-profiles.mjs`、`device-router` 实际并入了 `device-session` mixin。改 netops 时以本节和实际代码为准，不要照搬计划文档的路径。

## 约定

- **主进程 = CommonJS（`require`）；渲染进程 = ESM（`import`）**。不要混用。
- 样式用 **Stylus**（`.styl`），与组件同目录，不是单独的样式层，也**不是 less**。
- `standard` lint 配置在 `package.json` 中（`sourceType: module`、列出的 globals、忽略 `work`/`temp`/`dist`）。`work/` 目录是构建产物——**永不修改**。
- Vite 是位于 `build/vite/` 的**独立子工程**，有自己的 `package.json` 和依赖；`vite-build.js` 会 `cd` 进去执行。
- `run-idle`、`debounce`/`throttle`（lodash-es）和 `json-deep-copy` 是已有的工具——复用它们，不要引入新依赖。
- netops 服务层是 `.mjs`（ESM），与渲染进程一致；新增逻辑优先落成 `src/client/services/*.mjs` 纯函数 + `test/unit/*.spec.mjs` 单测。
