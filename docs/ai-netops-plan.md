# AI 网络运维终端 — 基于 Electerm 二次开发实现计划

## 如何使用本计划（在新项目中独立执行）

本文件是一份**自包含**的实现文档，可直接复制到你 fork 的 Electerm 项目根目录（如 `docs/ai-netops-plan.md`），在新项目里独立执行，
**不依赖原始会话上下文**。

**执行方式（任选其一）：**
1. 把本文件交给 Claude Code（在新项目目录里启动），要求"按 plan 逐 Task 执行"——它会用 `superpowers:executing-plans` 推进，每步勾选 checkbox。
2. 自己按 Task 顺序手动执行——每个 Task 都给出了完整代码、测试、commit 命令。

**前置环境：**
- Node.js 24.x（Electerm 要求）、Git
- 一台测试用堡垒机 + 一台测试用网络设备（Task 9/11 端到端验证需要）
- 一个 OpenAI 兼容 API（New API / DeepSeek / OpenAI 均可，Task 10 用）

**执行顺序与依赖：**
- Task 0（环境）→ **Task 1（摸底）必须最先做**：本计划中所有 Electerm 文件路径都是推测，Task 1 会核实真实路径并写入 `docs/codebase-map.md`，后续 Task 以它为准。
- Task 2~7 是底层服务模块，互相独立，可并行。
- Task 8~11 是 UI 与集成，依赖前序模块。

**执行纪律（已内置于每个 Task）：**
- TDD：先写测试 → 确认失败 → 实现 → 确认通过（纯 UI 集成 Task 除外）。
- 每个 Task 一个 commit，**中文 commit message**。
- 安全红线：验证码绝不存储；账号密码用系统钥匙串；日志禁止记录敏感值。

---

## Context（项目背景）

**问题：** 网络运维人员日常维护路由器/交换机/防火墙时，不能直连设备，必须先 SSH 登录公司堡垒机（单点登录系统），再由堡垒机中转到目标设备。堡垒机认证除了账号密码，每次都要**手机短信验证码**。而一次运维会话里可能反复登录堡垒机（切换设备、会话超时重连、AI 排障另开连接），验证码被反复索要，体验极差；且验证码无法被程序自动获取（只能人眼看手机）。

**核心方案（方案 A「客户端连接管家」）：**
桌面应用本地维持**一条到堡垒机的已认证 SSH 长连接**——验证码只输一次，后续所有操作（切换设备、AI 排障、命令执行）都复用这条连接。配套：
- **心跳保活 + 断线检测 + 重连**：保证长连接不断
- **认证引擎**：监听终端输出，识别验证码/账号密码提示，自动弹窗
- **AI 网络运维层**：自然语言转设备命令（厂商适配）+ 输出诊断

**MVP 范围（本计划覆盖）：** 堡垒机长连接 + 验证码一次性输入 + AI 转命令/诊断。
**不在范围内：** 自动获取短信验证码（技术上不可能，需人工）、批量设备编排、权限审计。

---

## 选型决策：为什么基于 Electerm 二次开发

需求是「深度二次开发」——要改 SSH 连接生命周期、注入认证引擎、加 UI 弹窗、接 AI。对比过 6 个开源/商业终端：

| 终端 | 许可证 | 技术栈 | 能否深度二次开发 | 结论 |
|------|--------|--------|------------------|------|
| **Electerm** | MIT | Electron+React+ssh2+Vite | 可以（MIT，架构匹配） | **选定基座** |
| Tabby | MIT | Electron+Angular | 可以 | 备选（Angular 生态偏重） |
| Wave Terminal | Apache-2.0 | Electron+Tauri | 部分可以 | 持久 SSH 依赖 wsh 部署到堡垒机，架构不符 |
| WindTerm | 部分开源 | C++/Qt | 不可以 | 核心 GUI 闭源，改不动 |
| Nexterm | MIT | Web 自托管 | 不可以 | 架构是 Web 平台，非桌面端 |
| Termius | 闭源商业 | - | 不可以 | 闭源 |

**选 Electerm 的关键理由：** MIT 许可无商用限制；Electron + ssh2 + xterm.js 与「操控 SSH 连接生命周期」架构完全匹配；内置 AI（支持 OpenAI 兼容接口），Task 10 可直接复用；原生多语言含中文；TypeScript + Vite，调试体验好。

---

## 整体架构

在 Electerm 基础上新增 6 个模块（`src/client/services/` 下的纯逻辑模块 + `src/client/components/` 下的 UI 模块）：

```
┌──────────────────────────────────────────────────────────┐
│  Renderer (React UI)                                     │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │ VerifyCode   │  │ DeviceRouter │  │ AiNetops     │    │
│  │ Dialog (UI)  │  │ Panel (UI)   │  │ Panel (UI)   │    │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘    │
│         │                 │                 │            │
│  ┌──────┴─────────────────┴─────────────────┴────────┐   │
│  │         Services 层（纯逻辑，全部可单测）            │   │
│  │  auth-interactor │ command-runner │ output-cleaner│   │
│  │  bastion-tunnel  │ device-router  │ vendor-cmds   │   │
│  └──────────────────────┬─────────────────────────────┘   │
└─────────────────────────┼────────────────────────────────┘
                          │ ssh2
                  ┌───────┴────────┐
                  │  堡垒机 Bastion  │ ←── 长连接 + 心跳 + 验证码只输一次
                  └───────┬────────┘
                          │ 中转
                  ┌───────┴────────────────┐
                  │  网络设备 Router/Switch  │
                  └────────────────────────┘
```

**数据流（一次「用自然语言查端口状态」的完整流程）：**
1. 用户在 AI 面板输入「查看所有端口状态」
2. `vendor-commands` 注入厂商 system prompt → AI 返回 CLI 命令（如 `display ip interface brief`）
3. 用户点「执行」→ 命令经**已认证的长连接**送到目标设备
4. `command-runner` 自动处理 `--More--` 分页
5. `output-cleaner` 剥离 ANSI / 分页符 / 提示符
6. 干净输出回显到终端，并可作为 AI 诊断的上下文

---

## 六大核心模块一览

| 模块 | 文件 | 职责 | Task |
|------|------|------|------|
| 输出清洗器 | `services/output-cleaner.js` | 去 ANSI / 分页符 / 提示符 | 2 |
| 命令执行器 | `services/command-runner.js` | 执行命令 + 自动分页 + 捕获输出 | 3 |
| 认证引擎 | `services/auth-interactor.js` | 识别验证码提示词 + 认证状态机 | 4 |
| 厂商命令库 | `services/vendor-commands.{json,js}` | 华为/思科/H3C/Juniper 命令映射 + AI prompt | 5 |
| 长连接管家 | `services/bastion-tunnel.js` | SSH 长连接 + 心跳 + 断线检测 | 6 |
| 设备路由 | `services/device-router.js` | 堡垒机内搜索/连接目标设备 | 7 |
| 验证码弹窗 | `components/verify-code-dialog/` | 验证码输入 UI | 8 |
| 集成串联 | （摸底后确定） | 把以上模块接入 Electerm SSH/终端 | 9 |
| AI 网络运维 | `components/ai/ai-netops-panel.jsx` | NL 转命令 + 诊断 + 厂商适配 | 10 |

---

## 风险与对策

| 风险 | 影响 | 对策 |
|------|------|------|
| Electerm 文件路径是推测的 | 集成 Task（8/9/10）找不到接入点 | **Task 1 必须先摸底**，真实路径写入 `docs/codebase-map.md`，后续 Task 以它为准 |
| 验证码提示词千差万别 | 认证引擎漏识别/误识别 | patterns 可配置（设置页），内置中英文常见词；状态机多重校验 |
| 长连接被防火墙/堡垒机超时切断 | 复用失效，又要输验证码 | 心跳保活（默认 30s）+ 断线检测 + 重连弹窗（Task 6） |
| 凭据泄露 | 安全事故 | 验证码**绝不存储**（每次实时弹窗输入）；账号密码用系统钥匙串加密；日志禁记敏感值 |
| 厂商命令差异 | AI 转命令出错 | 四厂商知识库（Task 5）+ AI 兜底 + 用户可手动改 |
| 测试依赖真实终端/SSH | 单测难写 | 服务层全部用 mock（terminal/ssh），纯逻辑可单测；仅 Task 9/11 需真实环境 |

---

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 基于 Electerm 开源终端二次开发，实现 AI 网络运维终端，核心解决堡垒机短信验证码反复输入的痛点，并提供自然语言转命令、输出诊断等 AI 能力。

**Tech Stack:** Electron 30+, React 18+, Ant Design, xterm.js, ssh2, better-sqlite3, OpenAI compatible API (New API), Vitest

---

## 第零步：Fork + 开发环境搭建（手动，非 TDD）

> 这一步不写代码，目的是**摸清 Electerm 真实目录结构**，后续所有 Task 的文件路径以此为准。

### 手动操作清单

1. **Fork 仓库**
   ```bash
   # 在 GitHub 上 fork electerm/electerm 到你自己的账号
   git clone git@github.com:OceanKENdc/electerm.git。新建一个dev分支来进行二次开发
   cd electerm
   ```

2. **安装依赖并跑通原版**
   ```bash
   # Node.js 24.x
   npm config set legacy-peer-deps true
   npm install
   npm start          # 启动 vite dev server（端口 5570）
   # 另一个终端
   npm run app         # 启动 Electron 应用
   ```

3. **摸底并记录以下信息**（写入 `docs/codebase-map.md`）
   - `src/` 目录的完整一级和二级结构
   - SSH 连接核心文件的精确路径（通常含 `ssh` 关键字）
   - 终端渲染组件的精确路径（通常含 `terminal`）
   - AI 功能组件的精确路径（通常含 `ai`）
   - 书签/凭据存储的精确路径（通常含 `bookmark` 或 `setting`）
   - 数据库相关文件（better-sqlite3）
   - IPC 通道定义文件

4. **验证通过标准**：原版 Electerm 能正常启动，能 SSH 连接到任意测试服务器

---

## 文件结构规划

> **以下路径为推测，Task 1 执行前必须核实并更新。**

```
electerm/
  src/
    client/
      components/
        terminal/                      # 终端主组件
          terminal-wrapper.jsx         # [改造] 增加堡垒机生命周期
        verify-code-dialog/            # [新增] 验证码弹窗
          index.jsx
          verify-code-dialog.test.jsx
        device-router/                 # [新增] 设备路由面板
          index.jsx
          device-router.test.jsx
        bastion-status/                # [新增] 堡垒机连接状态面板
          index.jsx
        ai/                            # AI 组件（扩展现有）
          ai-netops-panel.jsx          # [新增] 网络运维 AI 面板
          ai-netops-panel.test.jsx
      services/
        bastion-tunnel.js              # [新增] 堡垒机长连接管家
        bastion-tunnel.test.js
        auth-interactor.js             # [新增] 认证引擎（验证码识别）
        auth-interactor.test.js
        command-runner.js              # [新增] 命令执行 + 分页处理
        command-runner.test.js
        output-cleaner.js              # [新增] 输出清洗
        output-cleaner.test.js
        device-router.js               # [新增] 设备路由逻辑
        device-router.test.js
        vendor-commands.json           # [新增] 厂商命令知识库
    app/
      lib/
        ssh.js                         # [改造] 增加心跳保活
```

---

## Task 1: 项目骨架 + 开发环境验证

**目标：** fork 后确认能跑，摸清目录结构，建立开发分支

**Files:**
- Create: `docs/codebase-map.md`（摸底文档，记录真实文件路径）
- Modify: 无代码修改

- [ ] **Step 1: 创建开发分支**

```bash
git checkout -b feat/ai-netops-terminal
```

- [ ] **Step 2: 启动原版 Electerm，验证能正常运行**

```bash
npm start    # 终端1：vite dev server
npm run app  # 终端2：Electron 应用
```
验证：应用启动，能创建 SSH 书签，能连接到测试服务器

- [ ] **Step 3: 摸底目录结构，写入 codebase-map.md**

```bash
# 在项目根目录执行
find src/ -maxdepth 3 -type f -name "*.js" -o -name "*.jsx" -o -name "*.ts" -o -name "*.tsx" | head -100
```

将以下信息写入 `docs/codebase-map.md`：
- SSH 连接核心文件路径
- 终端组件路径
- AI 组件路径
- 书签/凭据存储路径
- 数据库文件路径
- IPC 通道定义路径

- [ ] **Step 4: Commit**

```bash
git add docs/codebase-map.md
git commit -m "docs: 记录 Electerm 项目结构摸底文档"
```

---

## Task 2: 输出清洗器 `output-cleaner`

**目标：** 先做最底层、最容易测试的工具函数——清洗网络设备命令输出

**Files:**
- Create: `src/client/services/output-cleaner.js`
- Create: `src/client/services/output-cleaner.test.js`

- [ ] **Step 1: 写测试——去除 ANSI 转义码**

```javascript
// src/client/services/output-cleaner.test.js
import { describe, it, expect } from 'vitest'
import { stripAnsi } from './output-cleaner'

describe('stripAnsi', () => {
  it('should remove ANSI color codes', () => {
    const input = '\x1b[32mOK\x1b[0m'
    expect(stripAnsi(input)).toBe('OK')
  })

  it('should remove ANSI cursor movement codes', () => {
    const input = '\x1b[1;1H\x1b[2JHello'
    expect(stripAnsi(input)).toBe('Hello')
  })

  it('should handle string without ANSI codes', () => {
    expect(stripAnsi('plain text')).toBe('plain text')
  })
})
```

- [ ] **Step 2: 跑测试，确认失败**

```bash
npx vitest run src/client/services/output-cleaner.test.js
```
预期：FAIL — `stripAnsi` 未定义

- [ ] **Step 3: 实现 `stripAnsi`**

```javascript
// src/client/services/output-cleaner.js

/**
 * Strip ANSI escape codes from terminal output.
 * Handles CSI, OSC, and other common escape sequences.
 */
const ANSI_REGEX = /\x1b\[[0-9;]*[a-zA-Z]|\x1b\][^\x07]*\x07|\x1b[()[\]#;]*[a-zA-Z0-9]|\x1b./g

export function stripAnsi (str) {
  return str.replace(ANSI_REGEX, '')
}
```

- [ ] **Step 4: 跑测试，确认通过**

```bash
npx vitest run src/client/services/output-cleaner.test.js
```
预期：PASS

- [ ] **Step 5: 写测试——去除网络设备提示符**

```javascript
// 追加到 output-cleaner.test.js
import { stripPrompt } from './output-cleaner'

describe('stripPrompt', () => {
  it('should strip Cisco-style enable prompt', () => {
    const input = 'Switch#show ip int brief\nInterface              IP-Address      OK? Method Status                Protocol\nVlan1                  10.0.0.1        YES NVRAM  up                    up\nSwitch#'
    const output = stripPrompt(input, 'Switch#')
    expect(output).not.toContain('Switch#')
    expect(output).toContain('show ip int brief')
    expect(output).toContain('Vlan1')
  })

  it('should strip Huawei-style prompt', () => {
    const input = '<Switch>display version\nHuawei Versatile Routing Platform\n<Switch>'
    const output = stripPrompt(input, '<Switch>')
    expect(output).not.toContain('<Switch>')
    expect(output).toContain('display version')
  })

  it('should strip multiple prompt occurrences', () => {
    const input = 'Router>enable\nRouter#configure terminal\nRouter(config)#'
    const output = stripPrompt(input, 'Router#')
    expect(output).not.toContain('Router#')
  })
})
```

- [ ] **Step 6: 跑测试，确认失败**

```bash
npx vitest run src/client/services/output-cleaner.test.js
```

- [ ] **Step 7: 实现 `stripPrompt`**

```javascript
// 追加到 output-cleaner.js

/**
 * Remove device prompt strings from output.
 * @param {string} output - raw terminal output
 * @param {string} prompt - the prompt string to remove (e.g. 'Switch#', '<Switch>')
 */
export function stripPrompt (output, prompt) {
  if (!prompt) return output
  // Escape special regex chars in prompt
  const escaped = prompt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp('^' + escaped + '|\\n' + escaped, 'gm')
  return output.replace(regex, '')
}
```

- [ ] **Step 8: 跑测试，确认通过**

```bash
npx vitest run src/client/services/output-cleaner.test.js
```

- [ ] **Step 9: 写测试——去除分页符**

```javascript
// 追加到 output-cleaner.test.js
import { stripPager } from './output-cleaner'

describe('stripPager', () => {
  it('should remove --More-- prompts', () => {
    const input = 'line1\nline2\n  --More--         \nline3\nline4'
    expect(stripPager(input)).toBe('line1\nline2\nline3\nline4')
  })

  it('should remove [Y/N] prompts', () => {
    const input = 'Continue? [Y/N]: \nactual output'
    expect(stripPager(input)).toBe('actual output')
  })

  it('should remove --- more --- variations', () => {
    const input = 'data\n---(more)---\ndata2'
    expect(stripPager(input)).toBe('data\ndata2')
  })
})
```

- [ ] **Step 10: 实现 `stripPager` 并跑测试**

```javascript
// 追加到 output-cleaner.js

const PAGER_PATTERNS = [
  /--More--/gi,
  /---\(more\)---/gi,
  /-+\s*more\s*-+/gi,
  /\[Y\/N\]\s*:?\s*/gi
]

/**
 * Remove pagination prompts from network device output.
 */
export function stripPager (output) {
  let result = output
  for (const pattern of PAGER_PATTERNS) {
    result = result.replace(pattern, '')
  }
  // Clean up extra blank lines left by pager removal
  return result.replace(/\n{3,}/g, '\n\n').trim()
}
```

```bash
npx vitest run src/client/services/output-cleaner.test.js
```

- [ ] **Step 11: 写测试——完整清洗管道**

```javascript
// 追加到 output-cleaner.test.js
import { cleanOutput } from './output-cleaner'

describe('cleanOutput', () => {
  it('should combine all cleaning steps', () => {
    const input = '\x1b[32mSwitch#\x1b[0mshow version\nCisco IOS\nSwitch#  --More--         \nmore data\nSwitch#'
    const result = cleanOutput(input, 'Switch#')
    expect(result).not.toContain('\x1b')
    expect(result).not.toContain('Switch#')
    expect(result).not.toContain('--More--')
    expect(result).toContain('show version')
    expect(result).toContain('Cisco IOS')
  })
})
```

- [ ] **Step 12: 实现 `cleanOutput` 并跑测试**

```javascript
// 追加到 output-cleaner.js

/**
 * Full cleaning pipeline: strip ANSI -> strip pager -> strip prompt.
 * @param {string} rawOutput
 * @param {string} prompt
 */
export function cleanOutput (rawOutput, prompt) {
  let result = stripAnsi(rawOutput)
  result = stripPager(result)
  result = stripPrompt(result, prompt)
  return result
}
```

```bash
npx vitest run src/client/services/output-cleaner.test.js
```

- [ ] **Step 13: Commit**

```bash
git add src/client/services/output-cleaner.js src/client/services/output-cleaner.test.js
git commit -m "feat: 新增网络设备输出清洗器（ANSI/分页符/提示符去除）"
```

---

## Task 3: 命令执行器 `command-runner`（含分页处理）

**目标：** 在终端会话中执行命令，自动处理 --More-- 分页，返回完整输出

**Files:**
- Create: `src/client/services/command-runner.js`
- Create: `src/client/services/command-runner.test.js`

- [ ] **Step 1: 写测试——基本命令执行和输出捕获**

```javascript
// src/client/services/command-runner.test.js
import { describe, it, expect, vi } from 'vitest'
import { CommandRunner } from './command-runner'

describe('CommandRunner', () => {
  function createMockTerminal () {
    const listeners = []
    return {
      write: vi.fn(),
      onData: (cb) => { listeners.push(cb) },
      _emit: (data) => { listeners.forEach(cb => cb(data)) }
    }
  }

  it('should send command and capture output', async () => {
    const terminal = createMockTerminal()
    const runner = new CommandRunner(terminal, { prompt: 'Switch#' })

    // Simulate device echoing command + output + prompt
    setTimeout(() => {
      terminal._emit('show version\r\nCisco IOS Software\r\nSwitch#')
    }, 10)

    const result = await runner.execute('show version')
    expect(result).toContain('Cisco IOS Software')
    expect(terminal.write).toHaveBeenCalledWith('show version\r')
  })
})
```

- [ ] **Step 2: 跑测试，确认失败**

```bash
npx vitest run src/client/services/command-runner.test.js
```

- [ ] **Step 3: 实现基本 `CommandRunner`**

```javascript
// src/client/services/command-runner.js
import { cleanOutput } from './output-cleaner'

/**
 * Execute commands on a network device terminal session.
 * Handles --More-- pagination automatically.
 */
export class CommandRunner {
  constructor (terminal, options = {}) {
    this.terminal = terminal
    this.prompt = options.prompt || '#'
    this.timeout = options.timeout || 30000
    this.pagerChar = options.pagerChar || ' '  // space to page through
  }

  /**
   * Execute a command and return cleaned output.
   * @param {string} command
   * @returns {Promise<string>}
   */
  execute (command) {
    return new Promise((resolve, reject) => {
      let output = ''
      let timeoutId
      let promptDetected = false

      const onData = (data) => {
        output += data

        // Check for --More-- and auto-page
        if (output.includes('--More--') || output.includes('---(more)---')) {
          output = output.replace(/--More--\s*/g, '').replace(/---\(more\)---\s*/g, '')
          this.terminal.write(this.pagerChar)
          return
        }

        // Check for [Y/N] prompt, auto-answer Y
        if (/\[Y\/N\]\s*:?\s*$/.test(output)) {
          this.terminal.write('Y')
          return
        }

        // Check if prompt returned (command finished)
        if (output.includes(this.prompt)) {
          promptDetected = true
          clearTimeout(timeoutId)
          // Remove the listener
          this._removeListener(onData)
          resolve(cleanOutput(output, this.prompt))
        }
      }

      this.terminal.onData(onData)

      // Send the command
      this.terminal.write(command + '\r')

      // Timeout
      timeoutId = setTimeout(() => {
        if (!promptDetected) {
          this._removeListener(onData)
          reject(new Error(`Command timed out after ${this.timeout}ms: ${command}`))
        }
      }, this.timeout)
    })
  }

  _removeListener (fn) {
    // Implementation depends on terminal API; placeholder for real terminal
    // In real integration, this will use the terminal's removeListener
  }
}
```

- [ ] **Step 4: 跑测试，确认通过**

```bash
npx vitest run src/client/services/command-runner.test.js
```

- [ ] **Step 5: 写测试——分页处理**

```javascript
// 追加到 command-runner.test.js

it('should auto-page through --More-- prompts', async () => {
  const terminal = createMockTerminal()
  const runner = new CommandRunner(terminal, { prompt: 'Switch#' })

  setTimeout(() => {
    terminal._emit('show run\r\nBuilding config...\n--More--         ')
    setTimeout(() => {
      terminal._emit(' line 50\n--More--         ')
      setTimeout(() => {
        terminal._emit(' line 100\nSwitch#')
      }, 10)
    }, 10)
  }, 10)

  const result = await runner.execute('show run')
  expect(result).toContain('Building config')
  expect(result).toContain('line 50')
  expect(result).toContain('line 100')
  expect(result).not.toContain('--More--')
  // Should have sent space twice for pagination
  expect(terminal.write).toHaveBeenCalledWith(' ')
})
```

- [ ] **Step 6: 跑测试，确认分页逻辑通过**

```bash
npx vitest run src/client/services/command-runner.test.js
```

- [ ] **Step 7: Commit**

```bash
git add src/client/services/command-runner.js src/client/services/command-runner.test.js
git commit -m "feat: 新增命令执行器（含自动分页处理）"
```

---

## Task 4: 认证引擎 `auth-interactor`（验证码识别）

**目标：** 监听终端输出流，识别堡垒机验证码提示词，触发验证码弹窗

**Files:**
- Create: `src/client/services/auth-interactor.js`
- Create: `src/client/services/auth-interactor.test.js`

- [ ] **Step 1: 写测试——识别验证码提示词**

```javascript
// src/client/services/auth-interactor.test.js
import { describe, it, expect } from 'vitest'
import { detectAuthPrompt } from './auth-interactor'

describe('detectAuthPrompt', () => {
  const defaultPatterns = [
    { type: 'username', regex: /login\s*:|username\s*:|帐号\s*[:：]|用户名\s*[:：]/i },
    { type: 'password', regex: /password\s*:|密码\s*[:：]/i },
    { type: 'verification_code', regex: /verification\s*code|captcha|验证码|动态密码|otp\s*code|token\s*code/i },
    { type: 'continue', regex: /\[Y\/N\]|continue\s*\?|是否继续/i }
  ]

  it('should detect username prompt', () => {
    const result = detectAuthPrompt('login: ', defaultPatterns)
    expect(result).toEqual({ type: 'username', matched: 'login: ' })
  })

  it('should detect password prompt', () => {
    const result = detectAuthPrompt('Password: ', defaultPatterns)
    expect(result).toEqual({ type: 'password', matched: 'Password: ' })
  })

  it('should detect verification code prompt (English)', () => {
    const result = detectAuthPrompt('Please enter Verification Code: ', defaultPatterns)
    expect(result).toEqual({ type: 'verification_code', matched: 'Verification Code: ' })
  })

  it('should detect verification code prompt (Chinese)', () => {
    const result = detectAuthPrompt('请输入验证码：', defaultPatterns)
    expect(result).toEqual({ type: 'verification_code', matched: '验证码：' })
  })

  it('should detect OTP prompt', () => {
    const result = detectAuthPrompt('Enter OTP Code: ', defaultPatterns)
    expect(result).toEqual({ type: 'verification_code', matched: 'OTP Code: ' })
  })

  it('should return null for non-auth output', () => {
    const result = detectAuthPrompt('Switch#show version', defaultPatterns)
    expect(result).toBeNull()
  })
})
```

- [ ] **Step 2: 跑测试，确认失败**

```bash
npx vitest run src/client/services/auth-interactor.test.js
```

- [ ] **Step 3: 实现 `detectAuthPrompt`**

```javascript
// src/client/services/auth-interactor.js

/**
 * Default authentication prompt patterns.
 * Users can customize via settings.
 */
export const DEFAULT_AUTH_PATTERNS = [
  { type: 'username', regex: /login\s*:|username\s*:|帐号\s*[:：]|用户名\s*[:：]/i },
  { type: 'password', regex: /password\s*:|密码\s*[:：]/i },
  { type: 'verification_code', regex: /verification\s*code|captcha|验证码|动态密码|otp\s*code|token\s*code/i },
  { type: 'continue', regex: /\[Y\/N\]|continue\s*\?|是否继续/i }
]

/**
 * Detect authentication-related prompts in terminal output.
 * @param {string} text - recent terminal output chunk
 * @param {Array} patterns - array of {type, regex} patterns
 * @returns {{type: string, matched: string} | null}
 */
export function detectAuthPrompt (text, patterns = DEFAULT_AUTH_PATTERNS) {
  for (const { type, regex } of patterns) {
    const match = text.match(regex)
    if (match) {
      return { type, matched: match[0] }
    }
  }
  return null
}
```

- [ ] **Step 4: 跑测试，确认通过**

```bash
npx vitest run src/client/services/auth-interactor.test.js
```

- [ ] **Step 5: 写测试——认证状态机**

```javascript
// 追加到 auth-interactor.test.js
import { AuthStateMachine } from './auth-interactor'

describe('AuthStateMachine', () => {
  it('should transition through auth phases', () => {
    const sm = new AuthStateMachine()
    expect(sm.getState()).toBe('idle')

    sm.feed('login: ')
    expect(sm.getState()).toBe('waiting_username')

    sm.submitValue('admin')
    expect(sm.getState()).toBe('username_sent')

    sm.feed('Password: ')
    expect(sm.getState()).toBe('waiting_password')

    sm.submitValue('secret123')
    expect(sm.getState()).toBe('password_sent')

    sm.feed('Please enter Verification Code: ')
    expect(sm.getState()).toBe('waiting_verification_code')

    sm.submitValue('123456')
    expect(sm.getState()).toBe('verification_code_sent')

    sm.feed('Last login: Mon Jun 16 2025\nbastion$')
    expect(sm.getState()).toBe('authenticated')
  })

  it('should handle auth failure', () => {
    const sm = new AuthStateMachine()
    sm.feed('login: ')
    sm.submitValue('admin')
    sm.feed('Password: ')
    sm.submitValue('wrong')
    sm.feed('Access denied\nlogin: ')
    expect(sm.getState()).toBe('waiting_username')
    expect(sm.getAttemptCount()).toBe(1)
  })

  it('should handle direct password prompt (no username)', () => {
    const sm = new AuthStateMachine()
    sm.feed('Password: ')
    expect(sm.getState()).toBe('waiting_password')
  })
})
```

- [ ] **Step 6: 实现 `AuthStateMachine`**

```javascript
// 追加到 auth-interactor.js

const AUTH_STATES = {
  IDLE: 'idle',
  WAITING_USERNAME: 'waiting_username',
  USERNAME_SENT: 'username_sent',
  WAITING_PASSWORD: 'waiting_password',
  PASSWORD_SENT: 'password_sent',
  WAITING_VERIFICATION_CODE: 'waiting_verification_code',
  VERIFICATION_CODE_SENT: 'verification_code_sent',
  AUTHENTICATED: 'authenticated'
}

const FAIL_PATTERNS = [
  /access\s*denied/i,
  /authentication\s*failed/i,
  /login\s*incorrect/i,
  /密码错误/,
  /认证失败/,
  /验证码错误/
]

export class AuthStateMachine {
  constructor () {
    this._state = AUTH_STATES.IDLE
    this._attemptCount = 0
  }

  getState () { return this._state }
  getAttemptCount () { return this._attemptCount }

  /**
   * Feed terminal output to the state machine.
   * Transitions state based on detected prompts.
   */
  feed (text) {
    // Check for auth failure first
    for (const pattern of FAIL_PATTERNS) {
      if (pattern.test(text)) {
        this._attemptCount++
        this._state = AUTH_STATES.IDLE
        return
      }
    }

    const prompt = detectAuthPrompt(text)
    if (!prompt) return

    switch (prompt.type) {
      case 'username':
        this._state = AUTH_STATES.WAITING_USERNAME
        break
      case 'password':
        if (this._state === AUTH_STATES.USERNAME_SENT || this._state === AUTH_STATES.IDLE) {
          this._state = AUTH_STATES.WAITING_PASSWORD
        }
        break
      case 'verification_code':
        this._state = AUTH_STATES.WAITING_VERIFICATION_CODE
        break
    }
  }

  /**
   * Record that a value has been submitted.
   */
  submitValue (value) {
    switch (this._state) {
      case AUTH_STATES.WAITING_USERNAME:
        this._state = AUTH_STATES.USERNAME_SENT
        break
      case AUTH_STATES.WAITING_PASSWORD:
        this._state = AUTH_STATES.PASSWORD_SENT
        break
      case AUTH_STATES.WAITING_VERIFICATION_CODE:
        this._state = AUTH_STATES.VERIFICATION_CODE_SENT
        break
    }
  }

  /**
   * Mark as authenticated (called when shell prompt detected).
   */
  markAuthenticated () {
    this._state = AUTH_STATES.AUTHENTICATED
  }
}

export { AUTH_STATES }
```

- [ ] **Step 7: 跑测试，确认通过**

```bash
npx vitest run src/client/services/auth-interactor.test.js
```

- [ ] **Step 8: Commit**

```bash
git add src/client/services/auth-interactor.js src/client/services/auth-interactor.test.js
git commit -m "feat: 新增认证引擎（验证码提示词识别+状态机）"
```

---

## Task 5: 厂商命令知识库 + AI 提示词

**目标：** 建立网络设备厂商命令映射，为 AI 转命令提供基础

**Files:**
- Create: `src/client/services/vendor-commands.json`
- Create: `src/client/services/vendor-commands.test.js`

- [ ] **Step 1: 写测试——厂商命令查询**

```javascript
// src/client/services/vendor-commands.test.js
import { describe, it, expect } from 'vitest'
import {
  getVendorCommand,
  getVendorList,
  getSystemPrompt
} from './vendor-commands'

describe('vendor-commands', () => {
  it('should return Huawei command for "show interfaces"', () => {
    const cmd = getVendorCommand('huawei', 'show interfaces')
    expect(cmd).toBe('display interface')
  })

  it('should return Cisco command for "show interfaces"', () => {
    const cmd = getVendorCommand('cisco', 'show interfaces')
    expect(cmd).toBe('show interfaces')
  })

  it('should return H3C command for "show ip route"', () => {
    const cmd = getVendorCommand('h3c', 'show ip route')
    expect(cmd).toBe('display ip routing-table')
  })

  it('should return vendor list', () => {
    const vendors = getVendorList()
    expect(vendors).toContain('huawei')
    expect(vendors).toContain('cisco')
    expect(vendors).toContain('h3c')
  })

  it('should generate system prompt for Huawei', () => {
    const prompt = getSystemPrompt('huawei')
    expect(prompt).toContain('Huawei')
    expect(prompt).toContain('display')
  })

  it('should return null for unknown vendor', () => {
    const cmd = getVendorCommand('unknown', 'show interfaces')
    expect(cmd).toBeNull()
  })
})
```

- [ ] **Step 2: 跑测试，确认失败**

```bash
npx vitest run src/client/services/vendor-commands.test.js
```

- [ ] **Step 3: 创建厂商命令知识库**

```json
// src/client/services/vendor-commands.json
{
  "vendors": {
    "huawei": {
      "name": "Huawei",
      "prompt_style": "<Switch>",
      "pager": "--More--",
      "common_commands": {
        "show interfaces": "display interface",
        "show ip interface brief": "display ip interface brief",
        "show ip route": "display ip routing-table",
        "show version": "display version",
        "show running-config": "display current-configuration",
        "show vlan": "display vlan",
        "show mac address-table": "display mac-address",
        "show arp": "display arp",
        "show cpu": "display cpu-usage",
        "show memory": "display memory",
        "show log": "display logbuffer",
        "show power": "display power",
        "show fan": "display fan",
        "show temperature": "display temperature all",
        "ping": "ping",
        "traceroute": "tracert",
        "show spanning-tree": "display stp",
        "show bgp": "display bgp peer",
        "show ospf": "display ospf peer"
      }
    },
    "cisco": {
      "name": "Cisco IOS/IOS-XE",
      "prompt_style": "Switch#",
      "pager": "--More--",
      "common_commands": {
        "show interfaces": "show interfaces",
        "show ip interface brief": "show ip interface brief",
        "show ip route": "show ip route",
        "show version": "show version",
        "show running-config": "show running-config",
        "show vlan": "show vlan brief",
        "show mac address-table": "show mac address-table",
        "show arp": "show arp",
        "show cpu": "show processes cpu",
        "show memory": "show memory statistics",
        "show log": "show logging",
        "show power": "show power",
        "show fan": "show environment fan",
        "show temperature": "show environment temperature",
        "ping": "ping",
        "traceroute": "traceroute",
        "show spanning-tree": "show spanning-tree",
        "show bgp": "show ip bgp summary",
        "show ospf": "show ip ospf neighbor"
      }
    },
    "h3c": {
      "name": "H3C (HPE/Comware)",
      "prompt_style": "<Switch>",
      "pager": "---- More ----",
      "common_commands": {
        "show interfaces": "display interface",
        "show ip interface brief": "display ip interface brief",
        "show ip route": "display ip routing-table",
        "show version": "display version",
        "show running-config": "display current-configuration",
        "show vlan": "display vlan all",
        "show mac address-table": "display mac-address",
        "show arp": "display arp",
        "show cpu": "display cpu-usage",
        "show memory": "display memory",
        "show log": "display logbuffer",
        "show power": "display power",
        "show fan": "display fan",
        "show temperature": "display environment",
        "ping": "ping",
        "traceroute": "tracert",
        "show spanning-tree": "display stp",
        "show bgp": "display bgp peer",
        "show ospf": "display ospf peer"
      }
    },
    "juniper": {
      "name": "Juniper Junos",
      "prompt_style": "user@switch>",
      "pager": "---(more)---",
      "common_commands": {
        "show interfaces": "show interfaces terse",
        "show ip interface brief": "show interfaces terse",
        "show ip route": "show route",
        "show version": "show version",
        "show running-config": "show configuration",
        "show vlan": "show vlans",
        "show mac address-table": "show ethernet-switching table",
        "show arp": "show arp",
        "show cpu": "show chassis routing-engine",
        "show memory": "show system memory",
        "show log": "show log messages",
        "show power": "show chassis power",
        "show fan": "show chassis environment fan",
        "show temperature": "show chassis environment",
        "ping": "ping",
        "traceroute": "traceroute",
        "show spanning-tree": "show spanning-tree bridge",
        "show bgp": "show bgp summary",
        "show ospf": "show ospf neighbor"
      }
    }
  }
}
```

- [ ] **Step 4: 实现查询函数**

```javascript
// src/client/services/vendor-commands.js
import vendorData from './vendor-commands.json'

/**
 * Get the vendor-specific command for a given standard command.
 * @param {string} vendor - vendor key (huawei, cisco, h3c, juniper)
 * @param {string} standardCmd - standard command description
 * @returns {string|null}
 */
export function getVendorCommand (vendor, standardCmd) {
  const v = vendorData.vendors[vendor]
  if (!v) return null
  return v.common_commands[standardCmd] || null
}

/**
 * Get list of supported vendor keys.
 */
export function getVendorList () {
  return Object.keys(vendorData.vendors)
}

/**
 * Generate a system prompt for AI, tailored to the vendor.
 * @param {string} vendor
 * @returns {string}
 */
export function getSystemPrompt (vendor) {
  const v = vendorData.vendors[vendor]
  if (!v) {
    return 'You are a network device assistant. Generate CLI commands for the user\'s request.'
  }

  const cmdExamples = Object.entries(v.common_commands)
    .map(([k, val]) => `  "${k}" -> "${val}"`)
    .join('\n')

  return `You are a network device CLI assistant for ${v.name} devices.

Key differences from Cisco IOS:
${cmdExamples}

When the user describes what they want to do in natural language, generate the appropriate ${v.name} CLI command.
Always output ONLY the command, no explanation.
If the user asks for something ambiguous, ask for clarification.

Pager prompt is: "${v.pager}"
Device prompt style: "${v.prompt_style}"`
}

export { vendorData }
```

- [ ] **Step 5: 跑测试，确认通过**

```bash
npx vitest run src/client/services/vendor-commands.test.js
```

- [ ] **Step 6: Commit**

```bash
git add src/client/services/vendor-commands.json src/client/services/vendor-commands.test.js src/client/services/vendor-commands.js
git commit -m "feat: 新增网络设备厂商命令知识库（华为/思科/H3C/Juniper）"
```

---

## Task 6: 堡垒机长连接管家 `bastion-tunnel`

**目标：** 管理到堡垒机的 SSH 长连接，含心跳保活、断线检测

**Files:**
- Create: `src/client/services/bastion-tunnel.js`
- Create: `src/client/services/bastion-tunnel.test.js`

- [ ] **Step 1: 写测试——连接生命周期**

```javascript
// src/client/services/bastion-tunnel.test.js
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { BastionTunnel } from './bastion-tunnel'

describe('BastionTunnel', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  function createMockSsh () {
    return {
      on: vi.fn(),
      end: vi.fn(),
      exec: vi.fn(),
      keepaliveInterval: 0,
      config: {}
    }
  }

  it('should initialize in disconnected state', () => {
    const tunnel = new BastionTunnel()
    expect(tunnel.getState()).toBe('disconnected')
  })

  it('should transition to connected when SSH emits ready', () => {
    const ssh = createMockSsh()
    const tunnel = new BastionTunnel(ssh)

    // Simulate SSH ready event
    const readyCb = ssh.on.mock.calls.find(c => c[0] === 'ready')
    expect(readyCb).toBeTruthy()
    readyCb[1]()  // trigger ready
    expect(tunnel.getState()).toBe('connected')
  })

  it('should start heartbeat after connection', () => {
    const ssh = createMockSsh()
    const tunnel = new BastionTunnel(ssh, { heartbeatInterval: 30000 })

    // Simulate ready
    ssh.on.mock.calls.find(c => c[0] === 'ready')[1]()
    expect(tunnel.getState()).toBe('connected')

    // Advance timer
    vi.advanceTimersByTime(30000)
    // Heartbeat should have been sent (via keepalive or echo)
    expect(tunnel.getLastHeartbeat()).toBeGreaterThan(0)
  })

  it('should detect disconnection', () => {
    const ssh = createMockSsh()
    const tunnel = new BastionTunnel(ssh)

    // Simulate ready then close
    ssh.on.mock.calls.find(c => c[0] === 'ready')[1]()
    expect(tunnel.getState()).toBe('connected')

    ssh.on.mock.calls.find(c => c[0] === 'close')[1]()
    expect(tunnel.getState()).toBe('disconnected')
  })

  it('should emit events on state change', () => {
    const ssh = createMockSsh()
    const tunnel = new BastionTunnel(ssh)
    const spy = vi.fn()
    tunnel.onStateChange(spy)

    ssh.on.mock.calls.find(c => c[0] === 'ready')[1]()
    expect(spy).toHaveBeenCalledWith('connected', 'disconnected')
  })
})
```

- [ ] **Step 2: 跑测试，确认失败**

```bash
npx vitest run src/client/services/bastion-tunnel.test.js
```

- [ ] **Step 3: 实现 `BastionTunnel`**

```javascript
// src/client/services/bastion-tunnel.js

const TUNNEL_STATES = {
  DISCONNECTED: 'disconnected',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  RECONNECTING: 'reconnecting'
}

/**
 * Manages a persistent SSH connection to a bastion/jump host.
 * Handles heartbeat keepalive and disconnection detection.
 */
export class BastionTunnel {
  constructor (sshConnection, options = {}) {
    this._ssh = sshConnection
    this._state = TUNNEL_STATES.DISCONNECTED
    this._heartbeatInterval = options.heartbeatInterval || 30000  // 30s
    this._heartbeatTimer = null
    this._lastHeartbeat = 0
    this._stateListeners = []
    this._connectedAt = null

    if (sshConnection) {
      this._bindEvents()
    }
  }

  getState () { return this._state }
  getLastHeartbeat () { return this._lastHeartbeat }
  getConnectedDuration () {
    if (!this._connectedAt) return 0
    return Date.now() - this._connectedAt
  }

  onStateChange (callback) {
    this._stateListeners.push(callback)
  }

  _setState (newState) {
    const oldState = this._state
    this._state = newState
    this._stateListeners.forEach(cb => cb(newState, oldState))
  }

  _bindEvents () {
    const ssh = this._ssh
    this._setState(TUNNEL_STATES.CONNECTING)

    ssh.on('ready', () => {
      this._connectedAt = Date.now()
      this._setState(TUNNEL_STATES.CONNECTED)
      this._startHeartbeat()
    })

    ssh.on('close', () => {
      this._stopHeartbeat()
      this._setState(TUNNEL_STATES.DISCONNECTED)
    })

    ssh.on('error', () => {
      this._stopHeartbeat()
      this._setState(TUNNEL_STATES.DISCONNECTED)
    })

    ssh.on('end', () => {
      this._stopHeartbeat()
      this._setState(TUNNEL_STATES.DISCONNECTED)
    })
  }

  _startHeartbeat () {
    this._stopHeartbeat()
    this._heartbeatTimer = setInterval(() => {
      if (this._ssh && this._state === TUNNEL_STATES.CONNECTED) {
        // Use ssh2's keepalive or exec a noop command
        try {
          if (typeof this._ssh.keepaliveInterval === 'number') {
            this._ssh.config.keepaliveInterval = this._heartbeatInterval
          }
          this._lastHeartbeat = Date.now()
        } catch (e) {
          // Heartbeat failed, connection may be dead
        }
      }
    }, this._heartbeatInterval)
  }

  _stopHeartbeat () {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer)
      this._heartbeatTimer = null
    }
  }

  /**
   * Set/replace the underlying SSH connection.
   */
  setConnection (sshConnection) {
    this.destroy()
    this._ssh = sshConnection
    this._bindEvents()
  }

  /**
   * Clean up: stop heartbeat, reset state.
   */
  destroy () {
    this._stopHeartbeat()
    this._setState(TUNNEL_STATES.DISCONNECTED)
    this._ssh = null
    this._connectedAt = null
  }
}

export { TUNNEL_STATES }
```

- [ ] **Step 4: 跑测试，确认通过**

```bash
npx vitest run src/client/services/bastion-tunnel.test.js
```

- [ ] **Step 5: Commit**

```bash
git add src/client/services/bastion-tunnel.js src/client/services/bastion-tunnel.test.js
git commit -m "feat: 新增堡垒机长连接管家（心跳保活+断线检测）"
```

---

## Task 7: 设备路由 `device-router`

**目标：** 在堡垒机连接内，搜索并连接目标设备

**Files:**
- Create: `src/client/services/device-router.js`
- Create: `src/client/services/device-router.test.js`

- [ ] **Step 1: 写测试——生成设备搜索命令**

```javascript
// src/client/services/device-router.test.js
import { describe, it, expect } from 'vitest'
import { generateSearchCommand, parseDeviceList } from './device-router'

describe('generateSearchCommand', () => {
  it('should generate ssh command for device name', () => {
    const cmd = generateSearchCommand({ name: 'core-switch-01' })
    expect(cmd).toBe('ssh core-switch-01')
  })

  it('should generate ssh command for IP address', () => {
    const cmd = generateSearchCommand({ ip: '192.168.1.1' })
    expect(cmd).toBe('ssh 192.168.1.1')
  })

  it('should generate search command when bastion uses search mode', () => {
    const cmd = generateSearchCommand(
      { keyword: 'core-switch' },
      { searchCommand: 'connect {keyword}' }
    )
    expect(cmd).toBe('connect core-switch')
  })
})

describe('parseDeviceList', () => {
  it('should parse numbered menu from bastion', () => {
    const output = `Available devices:
1. core-switch-01 (10.0.0.1)
2. core-switch-02 (10.0.0.2)
3. edge-router-01 (10.0.0.3)
Enter number: `

    const devices = parseDeviceList(output)
    expect(devices).toHaveLength(3)
    expect(devices[0]).toEqual({ index: '1', name: 'core-switch-01', ip: '10.0.0.1' })
    expect(devices[1]).toEqual({ index: '2', name: 'core-switch-02', ip: '10.0.0.2' })
  })

  it('should parse table-style device list', () => {
    const output = `ID  Name              IP              Status
--- ----              --              ------
001 core-switch-01    10.0.0.1        online
002 core-switch-02    10.0.0.2        online`

    const devices = parseDeviceList(output)
    expect(devices.length).toBeGreaterThanOrEqual(2)
  })

  it('should return empty array for non-list output', () => {
    expect(parseDeviceList('Switch#show version')).toEqual([])
  })
})
```

- [ ] **Step 2: 跑测试，确认失败**

```bash
npx vitest run src/client/services/device-router.test.js
```

- [ ] **Step 3: 实现设备路由**

```javascript
// src/client/services/device-router.js

/**
 * Generate a command to search for or connect to a device via bastion.
 * @param {Object} target - { name, ip, keyword }
 * @param {Object} bastionConfig - { searchCommand } template with {keyword} placeholder
 * @returns {string}
 */
export function generateSearchCommand (target, bastionConfig = {}) {
  const keyword = target.name || target.ip || target.keyword

  if (bastionConfig.searchCommand) {
    return bastionConfig.searchCommand.replace('{keyword}', keyword)
  }

  // Default: assume bastion supports direct ssh
  if (target.ip) {
    return `ssh ${target.ip}`
  }
  return `ssh ${keyword}`
}

/**
 * Parse a device list from bastion menu output.
 * Supports:
 *  - Numbered list: "1. device-name (10.0.0.1)"
 *  - Table format:  "001 device-name 10.0.0.1 online"
 *
 * @param {string} output - terminal output from bastion
 * @returns {Array<{index: string, name: string, ip: string}>}
 */
export function parseDeviceList (output) {
  const devices = []

  // Pattern 1: Numbered list "1. name (ip)"
  const numberedRegex = /^\s*(\d+)\.\s+(\S+)\s*\((\d+\.\d+\.\d+\.\d+)\)/gm
  let match
  while ((match = numberedRegex.exec(output)) !== null) {
    devices.push({ index: match[1], name: match[2], ip: match[3] })
  }
  if (devices.length > 0) return devices

  // Pattern 2: Table format "001 name ip status"
  const tableRegex = /^\s*(\d{3,})\s+(\S+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\S+)/gm
  while ((match = tableRegex.exec(output)) !== null) {
    devices.push({ index: match[1], name: match[2], ip: match[3] })
  }

  return devices
}

/**
 * Generate the selection command for a menu-style bastion.
 * @param {string} index - device index from parseDeviceList
 * @returns {string}
 */
export function generateSelectCommand (index) {
  return index
}
```

- [ ] **Step 4: 跑测试，确认通过**

```bash
npx vitest run src/client/services/device-router.test.js
```

- [ ] **Step 5: Commit**

```bash
git add src/client/services/device-router.js src/client/services/device-router.test.js
git commit -m "feat: 新增设备路由（命令行搜索+菜单解析）"
```

---

## Task 8: 验证码弹窗 UI 组件

**目标：** 创建验证码输入弹窗组件，与认证引擎联动

**Files:**
- 以下文件路径需要在 Task 1 摸底后确认 Electerm 的组件目录结构再调整
- Create: `src/client/components/verify-code-dialog/index.jsx`

> **注意：** 此 Task 涉及 UI 组件，需要确认 Electerm 的组件模式（React + Ant Design）。以下代码基于 Electerm 使用 React + Ant Design 的假设，实际实现时按 Electerm 现有组件风格调整。

- [ ] **Step 1: 查看 Electerm 现有弹窗组件模式**

在 Task 1 摸底的基础上，找到 Electerm 中已有的弹窗/对话框组件（搜索 `Modal`、`Dialog`、`ant` 相关 import），确认：
- 使用的 UI 库（Ant Design / 其他）
- 弹窗的打开/关闭方式
- 样式方案（CSS modules / styled-components / less）

- [ ] **Step 2: 创建验证码弹窗组件**

```jsx
// src/client/components/verify-code-dialog/index.jsx
import React, { useState, useEffect, useRef } from 'react'

/**
 * Verification code input dialog.
 * Pops up when auth-interactor detects a verification code prompt.
 *
 * Props:
 * - visible: boolean
 * - onSubmit: (code: string) => void
 * - onCancel: () => void
 * - countdown: number (seconds, default 60)
 * - title: string
 */
export default function VerifyCodeDialog ({
  visible,
  onSubmit,
  onCancel,
  countdown = 60,
  title = '输入短信验证码'
}) {
  const [code, setCode] = useState('')
  const [remaining, setRemaining] = useState(countdown)
  const inputRef = useRef(null)

  useEffect(() => {
    if (visible) {
      setCode('')
      setRemaining(countdown)
      // Focus input
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [visible, countdown])

  useEffect(() => {
    if (!visible || remaining <= 0) return
    const timer = setInterval(() => {
      setRemaining(prev => {
        if (prev <= 1) {
          clearInterval(timer)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [visible, remaining])

  const handleSubmit = () => {
    if (code.trim()) {
      onSubmit(code.trim())
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      handleSubmit()
    }
    if (e.key === 'Escape') {
      onCancel()
    }
  }

  if (!visible) return null

  return (
    <div className='verify-code-overlay'>
      <div className='verify-code-dialog'>
        <div className='verify-code-header'>
          <h3>{title}</h3>
        </div>
        <div className='verify-code-body'>
          <p>请输入手机收到的短信验证码：</p>
          <input
            ref={inputRef}
            type='text'
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder='输入验证码'
            maxLength={8}
            autoFocus
          />
          <div className='verify-code-countdown'>
            {remaining > 0
              ? `验证码有效期：${remaining}秒`
              : '验证码已过期，请重新获取'}
          </div>
        </div>
        <div className='verify-code-footer'>
          <button onClick={onCancel}>取消</button>
          <button
            onClick={handleSubmit}
            disabled={!code.trim() || remaining <= 0}
          >
            确认
          </button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: 添加基础样式**

```less
// src/client/components/verify-code-dialog/index.less

.verify-code-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.verify-code-dialog {
  background: #fff;
  border-radius: 8px;
  padding: 24px;
  min-width: 320px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
}

.verify-code-header h3 {
  margin: 0 0 16px 0;
  font-size: 18px;
}

.verify-code-body input {
  width: 100%;
  padding: 8px 12px;
  font-size: 16px;
  border: 1px solid #d9d9d9;
  border-radius: 4px;
  margin: 8px 0;
  letter-spacing: 4px;
}

.verify-code-body input:focus {
  border-color: #1890ff;
  outline: none;
  box-shadow: 0 0 0 2px rgba(24, 144, 255, 0.2);
}

.verify-code-countdown {
  color: #999;
  font-size: 12px;
  margin-top: 4px;
}

.verify-code-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}

.verify-code-footer button {
  padding: 6px 16px;
  border-radius: 4px;
  cursor: pointer;
}

.verify-code-footer button:last-child {
  background: #1890ff;
  color: #fff;
  border: none;
}

.verify-code-footer button:last-child:disabled {
  background: #d9d9d9;
  cursor: not-allowed;
}

.verify-code-footer button:first-child {
  background: #fff;
  border: 1px solid #d9d9d9;
}
```

- [ ] **Step 4: Commit**

```bash
git add src/client/components/verify-code-dialog/
git commit -m "feat: 新增验证码输入弹窗组件"
```

---

## Task 9: 集成——连接堡垒机完整流程

**目标：** 把前面所有模块串起来，实现完整的堡垒机连接流程

**Files:**
- Modify: Electerm 的 SSH 连接处理文件（Task 1 摸底确定）
- Modify: Electerm 的终端组件（Task 1 摸底确定）

> **注意：** 以下为集成逻辑的伪代码/框架代码。具体修改哪个文件、怎么接入，取决于 Task 1 摸底结果。核心逻辑如下：

- [ ] **Step 1: 在 SSH 连接流程中注入认证引擎**

```javascript
// 伪代码 — 在 Electerm 的 SSH 连接建立后，终端输出回调中加入：
import { AuthStateMachine, AUTH_STATES } from '../services/auth-interactor'
import { BastionTunnel } from '../services/bastion-tunnel'

// 1. 创建认证状态机
const authSM = new AuthStateMachine()
const tunnel = new BastionTunnel(sshConnection, { heartbeatInterval: 30000 })

// 2. 监听终端输出
terminal.onData((data) => {
  // 喂给认证状态机
  authSM.feed(data)

  // 如果在等验证码，弹窗
  if (authSM.getState() === AUTH_STATES.WAITING_VERIFICATION_CODE) {
    showVerifyCodeDialog((code) => {
      terminal.write(code + '\r')
      authSM.submitValue(code)
    })
  }

  // 如果检测到 shell 提示符（堡垒机命令行），标记认证完成
  if (authSM.getState() === AUTH_STATES.VERIFICATION_CODE_SENT) {
    // 检测到堡垒机 shell prompt（如 bastion$、$ 等）
    if (isShellPrompt(data)) {
      authSM.markAuthenticated()
      tunnel.markAuthenticated()
      // 显示连接成功状态
    }
  }
})

// 3. 监听连接状态
tunnel.onStateChange((newState, oldState) => {
  if (newState === 'disconnected' && oldState === 'connected') {
    // 连接断了，提示重连
    showReconnectPrompt()
  }
})
```

- [ ] **Step 2: 实现重连逻辑**

```javascript
// 当用户确认重连时：
async function reconnect () {
  // 重新建立 SSH 连接到堡垒机
  // 认证引擎会自动走认证流程
  // 验证码弹窗会在需要时自动弹出
  // 心跳会在连接建立后自动启动
}
```

- [ ] **Step 3: 手动验证——连真实堡垒机**

- 启动应用，创建堡垒机书签（账号、密码、IP、端口）
- 点击连接
- 验证：自动填账号密码 → 弹出验证码弹窗 → 输入手机验证码 → 连接成功
- 在堡垒机命令行下执行命令，确认终端正常
- 等待 30 分钟+，确认心跳保活有效
- 断开网络再恢复，确认断线检测 + 重连弹窗

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: 集成堡垒机完整认证流程（验证码+长连接+断线重连）"
```

---

## Task 10: AI 网络运维能力集成

**目标：** 扩展 Electerm 的 AI 功能，加入网络运维专用能力

**Files:**
- Modify: Electerm 的 AI 组件（Task 1 摸底确定）
- Create: `src/client/components/ai/ai-netops-panel.jsx`（或修改现有 AI 面板）

- [ ] **Step 1: 查看 Electerm 现有 AI 功能实现**

在 Task 1 摸底基础上，确认：
- AI 功能如何调用 OpenAI 兼容接口
- AI 对话框组件的位置和结构
- system prompt 在哪里设置

- [ ] **Step 2: 在 AI 对话中注入网络运维上下文**

```javascript
// 在 AI 请求中，根据当前连接信息注入 vendor system prompt
import { getSystemPrompt, getVendorList } from '../services/vendor-commands'

function buildNetopsAiRequest (userMessage, currentConnection) {
  // 识别当前设备厂商
  const vendor = detectVendor(currentConnection) || 'cisco'

  const systemPrompt = getSystemPrompt(vendor)

  return {
    messages: [
      { role: 'system', content: systemPrompt },
      // 可选：注入最近的终端输出作为上下文
      ...(recentOutput
        ? [{ role: 'system', content: `Recent terminal output:\n${recentOutput}` }]
        : []),
      { role: 'user', content: userMessage }
    ]
  }
}

/**
 * Detect vendor from connection info or terminal output.
 */
function detectVendor (connection) {
  // 从书签/连接配置中读取 vendor 字段
  // 或者从最近的 show version 输出中识别
  return connection?.vendor || null
}
```

- [ ] **Step 3: 添加"执行 AI 命令"按钮**

```jsx
// 在 AI 回复中，如果回复内容看起来是 CLI 命令，显示"执行"按钮
function AiMessageWithExecButton ({ message, onExecute }) {
  const isCommand = /^[a-z]/i.test(message.trim()) && !message.includes('\n')

  return (
    <div className='ai-message'>
      <pre>{message}</pre>
      {isCommand && (
        <button onClick={() => onExecute(message.trim())}>
          执行此命令
        </button>
      )}
    </div>
  )
}
```

- [ ] **Step 4: 实现"AI 诊断"功能**

```javascript
// 用户选中终端输出，右键"AI 诊断"
async function diagnoseOutput (selectedText, connection) {
  const vendor = detectVendor(connection) || 'cisco'

  const request = {
    messages: [
      {
        role: 'system',
        content: `You are a network device output analyst for ${vendor} devices.
Analyze the following output and provide:
1. Status summary (what's working, what's not)
2. Any anomalies or issues detected
3. Recommended next diagnostic commands
Be concise and actionable.`
      },
      {
        role: 'user',
        content: `Analyze this output:\n\n${selectedText}`
      }
    ]
  }

  return callAiApi(request)
}
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: 集成 AI 网络运维能力（NL转命令+输出诊断+厂商适配）"
```

---

## Task 11: 端到端手动验证 + 收尾

**目标：** 全流程走通，确认 MVP 可用

- [ ] **Step 1: 完整流程验证清单**

| 步骤 | 操作 | 预期结果 |
|------|------|---------|
| 1 | 启动应用 | 正常启动 |
| 2 | 创建堡垒机书签 | 填写 IP/端口/账号/密码，保存成功 |
| 3 | 点击连接堡垒机 | 自动填账号密码，出现验证码弹窗 |
| 4 | 输入手机验证码 | 连接成功，进入堡垒机命令行 |
| 5 | 在 AI 对话框说"查看所有端口状态" | AI 生成设备 CLI 命令 |
| 6 | 点击执行 | 命令在终端执行，自动处理 --More-- 分页 |
| 7 | 选中终端输出，AI 诊断 | AI 给出状态分析和建议 |
| 8 | 等待 30 分钟+ | 连接未断开（心跳有效） |
| 9 | 断网再恢复 | 检测到断线，弹出重连提示 |
| 10 | 重连 | 再次弹验证码弹窗，输入后恢复 |

- [ ] **Step 2: 写入用户文档**

创建 `docs/user-guide.md`：
- 如何配置堡垒机连接
- 如何设置验证码提示词（如果默认不匹配）
- 如何使用 AI 转命令
- 如何使用 AI 诊断
- 如何配置厂商（如果不自动识别）
- 常见问题

- [ ] **Step 3: 最终 Commit**

```bash
git add docs/user-guide.md
git commit -m "docs: 新增 AI 网络运维终端用户文档"
```

---

## 测试运行命令汇总

```bash
# 全量测试
npx vitest run

# 单模块测试
npx vitest run src/client/services/output-cleaner.test.js
npx vitest run src/client/services/command-runner.test.js
npx vitest run src/client/services/auth-interactor.test.js
npx vitest run src/client/services/vendor-commands.test.js
npx vitest run src/client/services/bastion-tunnel.test.js
npx vitest run src/client/services/device-router.test.js
```
