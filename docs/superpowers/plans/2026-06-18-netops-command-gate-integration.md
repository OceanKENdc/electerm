# AI 网络运维终端 — Plan 2:Command Gate 集成 + 确认弹窗 UI 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: 用 superpowers:subagent-driven-development(推荐)或 superpowers:executing-plans 逐 task 实现。步骤用 checkbox(`- [ ]`)语法跟踪。

**Goal:** 把 Plan 1 的 Command Gate 纯逻辑接入 AI agent 执行链路——AI 每次要执行命令类工具时,先过 Gate 三层分类,只读直放、修改弹黄确认、高危弹红框(手敲完整命令 + 打勾)。建立这套安全闸门机制 + 确认弹窗 UI,并用 `detect_vendor` 工具验证框架端到端。

**Architecture:**
- 新增纯逻辑 `command-gate-adapter.mjs`:从 toolCall 提取命令字符串 + 判断是否过 Gate + 返回分类结果。命令类工具(`send_terminal_command` / `run_background_command`,预留 `run_device_command`)过 Gate,其余直放。
- 新增 store mixin `command-gate.js` + 状态 `pendingCommandConfirm`:命令确认的 Promise 机制(agent 循环 `await` 卡住,等用户操作弹窗后 resolve)。
- 新增 UI `command-confirm-dialog`:监听 `pendingCommandConfirm`,双形态渲染(🟡 修改 / 🔴 高危)。高危需"打勾 + 逐字输入完整命令"才点亮确认。
- `agent.js` 的 toolCall 循环:`executeToolCall` 前先 `gateToolCall()`,非 read_only 则 `await requestCommandConfirm()`,取消则把"用户取消"回灌给 AI。
- `agent-tools.js` 加 `detect_vendor` 工具(薄封装 `vendor-detector`),验证 agent 框架能挂新工具且只读工具不过 Gate。

**Tech Stack:** Node `node:test`(纯逻辑单测)、React 19 + antd 6 + Stylus(UI)、manate store mixin、ESM `.mjs`(纯逻辑)/`.js`(渲染进程,经 Vite)。

**前置依赖:** Plan 1 已完成(commit 链 a53c6982→1af9b247→72a405c9→1c744719→5e02572d),`command-gate.mjs` / `vendor-detector.mjs` / `vendor-profiles.mjs` 就绪。

---

## 安全约束(贯穿全 Plan,不可违反)

- 🔴 高危命令:红框 + AI 风险说明 + "我了解风险"复选框 + **手动逐字输入完整命令**匹配才点亮确认。
- 🟡 修改命令:明确警告"这是修改操作,可能影响业务" + 确认/取消。
- 用户取消 = 命令不执行,把"用户取消了命令: xxx"作为 tool 结果回灌给 AI(AI 据此调整,不卡死循环)。
- 验证码 / 凭据不在本 Plan 范围(Plan 4 / 现有 safeStorage)。

---

## File Structure(文件清单 + 职责)

**新增:**

| 文件 | 职责 | 类型 |
|------|------|------|
| `src/client/services/command-gate-adapter.mjs` | 从 toolCall 提取命令 + 判断过 Gate + 返回分类(`gateToolCall`)。命令类工具→提取器映射在此 | 纯逻辑 `.mjs`,可单测 |
| `src/client/store/command-gate.js` | store mixin:`requestCommandConfirm` / `resolveCommandConfirm` / `rejectCommandConfirm`。Promise 机制 | 渲染进程 store mixin |
| `src/client/components/ai/command-confirm-dialog.jsx` | 确认弹窗 UI(🟡/🔴 双形态),监听 `pendingCommandConfirm` | React 组件 |
| `src/client/components/ai/command-confirm-dialog.styl` | 弹窗样式 | Stylus |
| `test/unit/command-gate-adapter.spec.mjs` | adapter 单测 | `node --test` |

**修改:**

| 文件 | 改动 |
|------|------|
| `src/app/common/config-default.js` | 加 `commandGate: { strictness, dangerVerbs, whitelist }` 默认值 |
| `src/client/store/init-state.js` | 加 `pendingCommandConfirm: null` |
| `src/client/store/store.js` | import + 注册 `commandGateExtend` |
| `src/client/components/ai/agent.js` | toolCall 循环插 Gate 拦截;import adapter |
| `src/client/components/ai/agent-tools.js` | 加 `detect_vendor` 工具定义 + executeToolCall case |
| `src/client/components/main/main.jsx` | 挂载 `<CommandConfirmDialog store={store} />` |

**测试边界:**
- 单测(`node --test`,纯逻辑):`command-gate-adapter.mjs`(覆盖各 toolCall → 分类)。
- 手动验收(React UI + agent 集成):弹窗双形态、Gate 端到端拦截、`detect_vendor` 端到端。验收清单见文末。

---

## Task 1:command-gate-adapter 纯逻辑 + 单测

**Files:**
- Create: `src/client/services/command-gate-adapter.mjs`
- Test: `test/unit/command-gate-adapter.spec.mjs`

- [ ] **Step 1: 写失败测试**

创建 `test/unit/command-gate-adapter.spec.mjs`:

```js
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { gateToolCall, GATE_LEVELS } from '../../src/client/services/command-gate-adapter.mjs'

describe('command-gate-adapter', () => {
  test('非命令类工具免过闸门(detect_vendor)', () => {
    const r = gateToolCall('detect_vendor', { prompt: '<NE40E>' })
    assert.equal(r.needsGate, false)
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
    assert.equal(r.command, null)
  })

  test('元信息工具免过闸门(list_tabs)', () => {
    const r = gateToolCall('list_tabs', {})
    assert.equal(r.needsGate, false)
  })

  test('未知工具名免过闸门(默认安全放行,交给 executeToolCall 报错)', () => {
    const r = gateToolCall('some_future_tool', { command: 'rm -rf /' })
    assert.equal(r.needsGate, false)
  })

  test('send_terminal_command 只读命令分类 read_only', () => {
    const r = gateToolCall('send_terminal_command', { command: 'ls -la' })
    assert.equal(r.needsGate, true)
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
    assert.equal(r.command, 'ls -la')
  })

  test('send_terminal_command 高危命令(reboot)分类 high_risk', () => {
    const r = gateToolCall('send_terminal_command', { command: 'reboot' })
    assert.equal(r.needsGate, true)
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('run_background_command 修改命令(save)分类 modify', () => {
    const r = gateToolCall('run_background_command', { command: 'save config' })
    assert.equal(r.needsGate, true)
    assert.equal(r.level, GATE_LEVELS.MODIFY)
  })

  test('run_device_command 预留提取器(Plan 3 用)', () => {
    const r = gateToolCall('run_device_command', { command: 'display version' })
    assert.equal(r.needsGate, true)
    assert.equal(r.command, 'display version')
  })

  test('命令为空放行(由工具自身报错)', () => {
    const r = gateToolCall('send_terminal_command', {})
    assert.equal(r.needsGate, false)
  })

  test('白名单命令分类 read_only', () => {
    const r = gateToolCall('send_terminal_command', { command: 'show version' }, { whitelist: ['show version'] })
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('严格度选项透传:save 在 strict 下升级 high_risk', () => {
    const r = gateToolCall('send_terminal_command', { command: 'save' }, { strictness: 'strict' })
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('reason 字段携带命中信息', () => {
    const r = gateToolCall('send_terminal_command', { command: 'reboot' })
    assert.ok(r.reason.includes('reboot'))
    assert.equal(r.matched, 'reboot')
  })
})
```

- [ ] **Step 2: 跑测试看失败**

```bash
node --test test/unit/command-gate-adapter.spec.mjs
```
Expected: FAIL(`Cannot find module '...command-gate-adapter.mjs'`)

- [ ] **Step 3: 写 adapter 实现**

创建 `src/client/services/command-gate-adapter.mjs`:

```js
import { classifyCommand, GATE_LEVELS } from './command-gate.mjs'

// 命令类工具 → 从 args 提取命令字符串的提取器。
// 命令类工具过 Command Gate;其余工具(detect_vendor / list_tabs 等)直接放行。
// run_device_command 为 Plan 3 预留(届时接入堡垒机设备路由)。
const COMMAND_EXTRACTORS = {
  send_terminal_command: args => args.command,
  run_background_command: args => args.command,
  run_device_command: args => args.command
}

// 判断一个 toolCall 是否需要过 Gate,以及过 Gate 后的分类结果。
// options: { vendorKey?, strictness?, extraDangerVerbs?, whitelist? }
export function gateToolCall (toolName, args = {}, options = {}) {
  const extractor = COMMAND_EXTRACTORS[toolName]

  // 非命令类工具:不过 Gate,直接放行
  if (!extractor) {
    return {
      needsGate: false,
      command: null,
      level: GATE_LEVELS.READ_ONLY,
      reason: '非命令类工具,免过闸门',
      matched: null
    }
  }

  const command = String(extractor(args) ?? '')

  // 命令为空:无法分类,放行(由工具自身报"无命令")
  if (!command.trim()) {
    return {
      needsGate: false,
      command: '',
      level: GATE_LEVELS.READ_ONLY,
      reason: '命令为空,免过闸门',
      matched: null
    }
  }

  // 命令类工具:过 Gate 三层分类
  const {
    vendorKey,
    strictness = 'standard',
    extraDangerVerbs = [],
    whitelist = []
  } = options
  const result = classifyCommand(command, vendorKey, { strictness, extraDangerVerbs, whitelist })
  return {
    needsGate: true,
    command,
    level: result.level,
    reason: result.reason,
    matched: result.matched
  }
}

export { GATE_LEVELS }
```

- [ ] **Step 4: 跑测试看通过**

```bash
node --test test/unit/command-gate-adapter.spec.mjs
```
Expected: PASS(11 tests)

- [ ] **Step 5: lint**

```bash
npm run lint
```
Expected: 无新增违规(若有,跑 `npm run fix`)

- [ ] **Step 6: 提交**

```bash
git add src/client/services/command-gate-adapter.mjs test/unit/command-gate-adapter.spec.mjs
git commit -m "feat(netops): command-gate-adapter 工具适配层 + 单测"
```

---

## Task 2:commandGate 配置默认值

**Files:**
- Modify: `src/app/common/config-default.js`

- [ ] **Step 1: 加 commandGate 默认值**

在 `src/app/common/config-default.js` 中,找到已有的 `syncSetting: { ... }` 嵌套对象块(约第 14-19 行),在其**后面**新增 `commandGate` 块:

```js
  syncSetting: {
    lastUpdateTime: Date.now(),
    autoSync: false,
    autoSyncInterval: 0,
    autoSyncDirection: 'upload'
  },
  commandGate: {
    strictness: 'standard',   // 'strict' | 'standard' | 'loose'
    dangerVerbs: [],          // 用户自定义高危动词(叠加厂商/全局默认)
    whitelist: []             // 免确认命令(整命令精确匹配,忽略大小写)
  },
```

- [ ] **Step 2: lint**

```bash
npm run lint
```
Expected: 无新增违规

- [ ] **Step 3: 提交**

```bash
git add src/app/common/config-default.js
git commit -m "feat(netops): commandGate 配置默认值(strictness/dangerVerbs/whitelist)"
```

---

## Task 3:store 命令确认机制 mixin

**Files:**
- Create: `src/client/store/command-gate.js`
- Modify: `src/client/store/init-state.js:90`(agentRunning 后加字段)
- Modify: `src/client/store/store.js`(import + 注册)

- [ ] **Step 1: 新建 mixin**

创建 `src/client/store/command-gate.js`:

```js
// Command Gate 确认机制:agent 执行命令类工具时,修改/高危命令弹窗等待用户确认。
//
// pendingCommandConfirm = { command, level, reason, matched, resolve } | null
//   - requestCommandConfirm(gateResult) → Promise<boolean>  true=确认执行 / false=取消
//   - resolveCommandConfirm()  用户确认 → resolve(true) + 清空 pending
//   - rejectCommandConfirm()   用户取消 → resolve(false) + 清空 pending
//
// 注意:取消用 resolve(false) 而非 reject(),避免 agent 循环里出现未捕获的 Promise rejection。
export default Store => {
  Store.prototype.requestCommandConfirm = function (gateResult) {
    return new Promise(resolve => {
      window.store.pendingCommandConfirm = {
        command: gateResult.command,
        level: gateResult.level,
        reason: gateResult.reason,
        matched: gateResult.matched,
        resolve
      }
    })
  }

  Store.prototype.resolveCommandConfirm = function () {
    const pending = window.store.pendingCommandConfirm
    if (pending) {
      pending.resolve(true)
      window.store.pendingCommandConfirm = null
    }
  }

  Store.prototype.rejectCommandConfirm = function () {
    const pending = window.store.pendingCommandConfirm
    if (pending) {
      pending.resolve(false)
      window.store.pendingCommandConfirm = null
    }
  }
}
```

- [ ] **Step 2: init-state 加字段**

在 `src/client/store/init-state.js` 第 90 行 `agentRunning: false,` 后面加一行:

```js
    agentRunning: false,
    pendingCommandConfirm: null,
```

- [ ] **Step 3: store.js 注册 mixin**

在 `src/client/store/store.js` 顶部 import 区(第 29 行 `import mcpHandlerExtend from './mcp-handler'` 附近)加:

```js
import commandGateExtend from './command-gate'
```

在文件底部注册区(第 311 行 `workspaceExtend(Store)` 后)加:

```js
workspaceExtend(Store)
commandGateExtend(Store)
```

- [ ] **Step 4: lint**

```bash
npm run lint
```
Expected: 无新增违规

- [ ] **Step 5: 提交**

```bash
git add src/client/store/command-gate.js src/client/store/init-state.js src/client/store/store.js
git commit -m "feat(netops): store 命令确认机制 mixin(requestCommandConfirm/resolve/reject)"
```

---

## Task 4:command-confirm-dialog 确认弹窗 UI

**Files:**
- Create: `src/client/components/ai/command-confirm-dialog.jsx`
- Create: `src/client/components/ai/command-confirm-dialog.styl`

> 文案暂用中文硬编码(网络运维终端为中文运营商场景),国际化留后续。组件结构参考 `ai-config-modal.jsx`(store 布尔/对象控制 + 自定义 `../common/modal` + `auto()` 包装)。

- [ ] **Step 1: 确认 antd 组件 import 风格**

读 `src/client/components/auth/login.jsx` 顶部,确认 `Input` / `Checkbox` 的 import 写法(预期 `import { Input, Checkbox } from 'antd'`)。若项目有封装则跟随。

- [ ] **Step 2: 写组件 jsx**

创建 `src/client/components/ai/command-confirm-dialog.jsx`:

```jsx
import { useState, useEffect } from 'react'
import { Input, Checkbox } from 'antd'
import Modal from '../common/modal'
import { auto } from 'manate/react'
import { GATE_LEVELS } from '../../services/command-gate.mjs'

// 命令确认弹窗:监听 store.pendingCommandConfirm。
// - modify(🟡):警告"修改操作,可能影响业务" + 确认/取消
// - high_risk(🔴):红框 + AI 风险说明 + "我了解风险"打勾 + 逐字输入完整命令才点亮确认
// read_only 不弹(agent 层已直放)。
export default auto(function CommandConfirmDialog ({ store }) {
  const { pendingCommandConfirm: pending } = store
  const [acknowledged, setAcknowledged] = useState(false)
  const [typed, setTyped] = useState('')

  // 每次新的确认请求到来,重置本地输入态
  useEffect(() => {
    if (pending) {
      setAcknowledged(false)
      setTyped('')
    }
  }, [pending])

  if (!pending) {
    return null
  }

  const { command, level, reason } = pending
  const isHighRisk = level === GATE_LEVELS.HIGH_RISK
  // 高危:必须打勾 + 逐字输入完整命令 才允许确认(防误点 / 防盲目同意)
  const canConfirm = isHighRisk ? (acknowledged && typed === command) : true

  function handleConfirm () {
    if (!canConfirm) {
      return
    }
    window.store.resolveCommandConfirm()
  }

  function handleCancel () {
    window.store.rejectCommandConfirm()
  }

  return (
    <Modal
      open
      onCancel={handleCancel}
      footer={null}
      title={isHighRisk ? '⚠ 高危命令确认' : '修改命令确认'}
      width='600px'
      destroyOnClose
      className={`command-confirm-dialog ${isHighRisk ? 'high-risk' : 'modify'}`}
    >
      <div className='cmd-preview'>
        <div className='cmd-label'>即将执行的命令:</div>
        <pre className='cmd-text'>{command}</pre>
      </div>
      {reason && (
        <div className='cmd-reason'>
          <span className='reason-label'>风险说明:</span>{reason}
        </div>
      )}
      {isHighRisk ? (
        <div className='high-risk-controls'>
          <div className='warn-line'>
            这是高危操作,可能导致设备重启、配置丢失或业务中断。请确认你完全了解后果。
          </div>
          <Checkbox
            checked={acknowledged}
            onChange={e => setAcknowledged(e.target.checked)}
          >
            我了解此操作的风险
          </Checkbox>
          <div className='type-confirm'>
            <div className='type-label'>为确认,请逐字输入上面的命令:</div>
            <Input
              value={typed}
              onChange={e => setTyped(e.target.value)}
              placeholder={command}
            />
          </div>
        </div>
      ) : (
        <div className='modify-warn'>这是修改操作,可能影响业务。确认执行?</div>
      )}
      <div className='cmd-actions'>
        <button className='cmd-cancel' onClick={handleCancel}>取消</button>
        <button
          className={`cmd-confirm ${isHighRisk ? 'danger' : 'warning'}`}
          onClick={handleConfirm}
          disabled={!canConfirm}
        >
          确认执行
        </button>
      </div>
    </Modal>
  )
})
```

- [ ] **Step 3: 写样式 styl**

创建 `src/client/components/ai/command-confirm-dialog.styl`:

```styl
.command-confirm-dialog
  .cmd-preview
    margin-bottom 16px
    .cmd-label
      color var(--text)
      margin-bottom 8px
    .cmd-text
      background var(--main-darker)
      color var(--primary)
      padding 12px
      border-radius 4px
      font-family monospace
      white-space pre-wrap
      word-break break-all
      margin 0
  .cmd-reason
    margin-bottom 16px
    padding 8px 12px
    background var(--main)
    border-radius 4px
    .reason-label
      font-weight bold
      margin-right 8px
  &.high-risk
    .cmd-text
      color #ff4d4f
    .high-risk-controls
      .warn-line
        color #ff4d4f
        margin-bottom 12px
      .type-confirm
        margin-top 12px
        .type-label
          margin-bottom 8px
  &.modify
    .modify-warn
      color #faad14
      margin-bottom 16px
  .cmd-actions
    display flex
    justify-content flex-end
    gap 12px
    margin-top 16px
    button
      padding 6px 16px
      border-radius 4px
      cursor pointer
      border none
      &.cmd-cancel
        background var(--main-darker)
        color var(--text)
      &.cmd-confirm.warning
        background #faad14
        color #fff
        &:disabled
          opacity 0.5
          cursor not-allowed
      &.cmd-confirm.danger
        background #ff4d4f
        color #fff
        &:disabled
          opacity 0.5
          cursor not-allowed
```

- [ ] **Step 4: lint**

```bash
npm run lint
```
Expected: 无新增违规

- [ ] **Step 5: 提交**

```bash
git add src/client/components/ai/command-confirm-dialog.jsx src/client/components/ai/command-confirm-dialog.styl
git commit -m "feat(netops): command-confirm-dialog 确认弹窗 UI(修改/高危双形态)"
```

---

## Task 5:detect_vendor agent 工具

**Files:**
- Modify: `src/client/components/ai/agent-tools.js`(顶部 import + agentTools 数组 + executeToolCall case)

> 验证 agent 框架能挂新工具,且只读工具(detect_vendor)不过 Gate(adapter 无提取器 → needsGate=false)。

- [ ] **Step 1: 顶部 import detectVendor**

在 `src/client/components/ai/agent-tools.js` 顶部(第 2 行 `import { bookmarkSchemas } from '../../common/bookmark-schemas'` 后)加:

```js
import { detectVendor } from '../../services/vendor-detector.mjs'
```

- [ ] **Step 2: agentTools 数组加工具定义**

在 `agentTools` 数组末尾(最后一个工具 `cancel_background_task` 的对象 `}` 之后,数组结束 `]` 之前)加:

```js
  ,
  {
    type: 'function',
    function: {
      name: 'detect_vendor',
      description: '识别当前网络设备的厂商(华为/中兴/烽火贝尔瑞斯康达/思科H3C锐捷等)。传入设备终端提示符(如 "<NE40E>")或 display version / show version 的输出文本,返回识别到的厂商 key、label、命中来源。只读,不执行任何命令。用于后续命令的厂商适配与风险判断。',
      parameters: {
        type: 'object',
        properties: {
          prompt: {
            type: 'string',
            description: '设备终端提示符文本(如 "<NE40E>"、"Switch#")。可选。'
          },
          versionOutput: {
            type: 'string',
            description: 'display version / show version 命令的输出文本。可选。prompt 与 versionOutput 至少传一个。'
          }
        }
      }
    }
  }
```

- [ ] **Step 3: executeToolCall 加 case**

在 `executeToolCall` 的 switch 中(`default` 分支前)加:

```js
    case 'detect_vendor':
      return JSON.stringify(detectVendor(args))
```

- [ ] **Step 4: lint**

```bash
npm run lint
```
Expected: 无新增违规

- [ ] **Step 5: 提交**

```bash
git add src/client/components/ai/agent-tools.js
git commit -m "feat(netops): detect_vendor agent 工具(厂商识别薄封装)"
```

---

## Task 6:agent 执行链路接入 Command Gate 拦截

**Files:**
- Modify: `src/client/components/ai/agent.js`(顶部 import + toolCall 循环 + buildGateOptions 辅助函数)

> 这是 Plan 2 的集成点:把 adapter(Task 1)+ store 确认机制(Task 3)串进 agent 循环。Gate 配置从 `window.store.config.commandGate` 读;`vendorKey` 暂不传(用全局危险词,Plan 3 接堡垒机后补)。

- [ ] **Step 1: 顶部 import adapter**

在 `src/client/components/ai/agent.js` 第 1 行 `import { agentTools, executeToolCall } from './agent-tools'` 后加:

```js
import { gateToolCall, GATE_LEVELS } from '../../services/command-gate-adapter.mjs'
```

- [ ] **Step 2: 加 buildGateOptions 辅助函数**

在 `buildAgentSystemPrompt` 函数**之前**(第 5 行 `function buildAgentSystemPrompt` 之前)加:

```js
// 从全局配置组装 Command Gate 选项。
// vendorKey 暂不注入(Plan 2 阶段无堡垒机登录上下文),Gate 用全局危险词;
// Plan 3 接堡垒机后,把 detect_vendor 缓存的 vendorKey 注入此处即可启用厂商特定危险词。
function buildGateOptions () {
  const cg = (window.store.config && window.store.config.commandGate) || {}
  return {
    strictness: cg.strictness || 'standard',
    extraDangerVerbs: cg.dangerVerbs || [],
    whitelist: cg.whitelist || []
  }
}
```

- [ ] **Step 3: 改 toolCall 循环,插入 Gate 拦截**

把 `runAgentLoop` 里第 137-156 行的整段(toolResult try/catch + 末尾 updateChatEntry + messages.push)替换为下面这段(注意:取消走 completed + skipped 消息,非 error;统一在末尾 push):

原代码(替换前):
```js
        let toolResult
        try {
          toolResult = await executeToolCall(toolCall.function.name, args)
          toolEntry.status = 'completed'
          toolEntry.result = toolResult
        } catch (err) {
          toolEntry.status = 'error'
          toolEntry.result = err.message
        }

        updateChatEntry(chatEntry, {
          toolCalls: [...toolCallsLog]
        })

        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: toolEntry.result
        })
```

替换为:
```js
        let toolResult
        try {
          // === Command Gate 拦截(仅对命令类工具生效) ===
          const gate = gateToolCall(toolCall.function.name, args, buildGateOptions())
          if (gate.needsGate && gate.level !== GATE_LEVELS.READ_ONLY) {
            const approved = await window.store.requestCommandConfirm(gate)
            if (!approved) {
              // 用户取消:命令不执行,把"取消"回灌给 AI(AI 据此调整,不卡死)
              toolEntry.status = 'completed'
              toolResult = JSON.stringify({
                skipped: true,
                message: `用户取消了命令: ${gate.command}`
              })
              toolEntry.result = toolResult
              updateChatEntry(chatEntry, {
                toolCalls: [...toolCallsLog]
              })
              messages.push({
                role: 'tool',
                tool_call_id: toolCall.id,
                content: toolResult
              })
              continue
            }
          }
          // === 执行工具 ===
          toolResult = await executeToolCall(toolCall.function.name, args)
          toolEntry.status = 'completed'
          toolEntry.result = toolResult
        } catch (err) {
          toolEntry.status = 'error'
          toolEntry.result = err.message
        }

        updateChatEntry(chatEntry, {
          toolCalls: [...toolCallsLog]
        })

        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: toolEntry.result
        })
```

- [ ] **Step 4: lint**

```bash
npm run lint
```
Expected: 无新增违规

- [ ] **Step 5: 提交**

```bash
git add src/client/components/ai/agent.js
git commit -m "feat(netops): agent 执行链路接入 Command Gate 拦截"
```

---

## Task 7:挂载确认弹窗 + 收尾

**Files:**
- Modify: `src/client/components/main/main.jsx`

- [ ] **Step 1: main.jsx import 弹窗组件**

在 `src/client/components/main/main.jsx` 顶部 import 区(第 30 行 `import AIConfigModal from '../ai/ai-config-modal'` 附近)加:

```js
import CommandConfirmDialog from '../ai/command-confirm-dialog'
```

- [ ] **Step 2: 挂载弹窗**

在 JSX 树中(第 302 行 `<AIConfigModal store={store} />` 后)加:

```jsx
        <AIConfigModal store={store} />
        <CommandConfirmDialog store={store} />
```

- [ ] **Step 3: 全量 lint + 单测**

```bash
npm run lint
node --test test/unit/command-gate-adapter.spec.mjs
node --test test/unit/command-gate.spec.mjs test/unit/device-output-handler.spec.mjs test/unit/vendor-detector.spec.mjs test/unit/vendor-profiles.spec.mjs
```
Expected: lint 无违规;全部单测 PASS(Plan 1 + Plan 2 adapter)

- [ ] **Step 4: 提交**

```bash
git add src/client/components/main/main.jsx
git commit -m "feat(netops): 挂载命令确认弹窗 + Plan 2 收尾"
```

---

## 收尾:手动验收清单(需启动应用 `npm start` + `npm run app`)

Plan 2 的 UI / 集成部分靠手动验收(spec 第 6 节),在真实应用里验证:

- [ ] **A. detect_vendor 端到端**:在 agent 模式问"识别这台设备厂商",AI 调 `detect_vendor({ prompt: '<NE40E>' })`,工具卡片显示 completed,结果含 `vendorKey: 'huawei'`,**不弹确认**(只读)。
- [ ] **B. 只读命令直放**:AI 调 `send_terminal_command({ command: 'ls' })`,**不弹确认**,直接执行。
- [ ] **C. 🟡 修改确认**:AI 调 `send_terminal_command({ command: 'save config' })`,弹"修改命令确认"黄框 + 警告"这是修改操作,可能影响业务"。
  - 点"取消" → 命令不执行,tool 结果为"用户取消了命令: save config",AI 收到后不再重试。
  - 重试 → 点"确认执行" → 命令执行。
- [ ] **D. 🔴 高危确认**:AI 调 `send_terminal_command({ command: 'reboot' })`,弹红框 + 风险说明"命中高危动词: reboot"。
  - "确认执行"按钮初始**禁用**。
  - 勾"我了解风险" + 逐字输入 `reboot` → 按钮点亮 → 点确认 → 执行。
  - 输入错一个字(如 `reboo`)→ 按钮保持禁用。
  - 点"取消" → 命令不执行。
- [ ] **E. Gate 配置生效**:在 AI Config 里改 `commandGate.whitelist = ['show version']`(或通过配置),AI 调 `show version` 不弹确认。
- [ ] **F. agent 循环不卡死**:D 中取消后,AI 继续对话不挂起;中止按钮(abortRef)仍有效。

---

## 本计划产出

- 1 个纯逻辑 service(`command-gate-adapter.mjs`)+ 单测(11 测试)
- 1 个 store mixin(`command-gate.js`)+ 配置默认值 + init-state 字段 + 注册
- 1 个 UI 组件(`command-confirm-dialog` jsx + styl)
- 1 个 agent 工具(`detect_vendor`)
- agent 执行链路 Gate 拦截集成 + 弹窗挂载
- **能力**:**AI 自主执行命令时的安全闸门闭环**(只读自动 / 修改确认 / 高危强确认 + 手敲命令),+ 厂商识别工具。这是 Plan 3(堡垒机路由 + run_device_command)、Plan 4(验证码)、Plan 5(双模式 UI + agent 编排)的安全地基。

---

## 已知后续项(Plan 2 不做,留后续 Plan)

- **vendorKey 动态注入**:Plan 2 的 `buildGateOptions()` 不传 `vendorKey`,Gate 只用全局危险词。Plan 3 接堡垒机后,把 `detect_vendor` 缓存的 `vendorKey` 注入,启用厂商特定危险词(华为 `undo`、思科 `write erase` 等)。文件:`src/client/components/ai/agent.js#buildGateOptions`。
- **取消命令的 UI 状态**:当前取消以 `completed + { skipped: true }` 呈现,卡片显示 completed。Plan 5 可给 `agent-tool-call-card.jsx` 加 `cancelled` 状态(灰色 + "已取消")优化观感。
- **辅助模式过 Gate**:Plan 2 只在 agent 模式(`runAgentLoop`)接 Gate。辅助模式"用户点执行按钮过 Gate"留 Plan 5(双模式 UI)。
- **bastionConfig / vendor 书签字段**:Plan 3 随堡垒机设备路由一起加(`bookmark-zod-schemas.js` + `bookmark-schema.js` + `default-setting.js`)。
- **`run_device_command` 实装**:adapter 已预留提取器(Plan 1 总结),Plan 3 实装工具本体(设备命令下发 + 输出清洗 + 完成检测)。
- **确认框内嵌到 AI 对话流(用户验收反馈)**:Plan 2 的命令确认是**顶层全局 Modal 浮层**(`command-confirm-dialog.jsx`),会盖住聊天区、打断对话流。用户建议改成**内联确认**——确认 UI(命令预览 + 风险说明 + 高危的打勾/逐字输入 + 确认/取消)作为那条命令工具卡片的一部分,就地渲染在 AI 回复流里(类似 ChatGPT/现代 agent 交互)。**实现要点**:(1) `store/command-gate.js` 把"待确认"挂到具体 toolCall 上,而非全局 `pendingCommandConfirm`;(2) AI 聊天渲染里 toolCall 卡片在 pending 态渲染内联确认 UI,确认后转完成态;(3) 处理"卡片滚出视口 → 用户看不到会卡住"——加自动滚动到确认卡片 + 视觉高亮;(4) 废弃/移除 `CommandConfirmDialog` Modal。**排到 Plan 5**(和双模式 UI、辅助模式过 Gate、取消态 UI 一起重构聊天渲染,避免改两遍)。
- **SFTP 写操作过 Gate(final review 发现的 gap)**:当前 Gate 的 `COMMAND_EXTRACTORS` 只覆盖终端命令类工具(`send_terminal_command` / `run_background_command` / `run_device_command`),`sftp_del`(远程文件删除)是破坏性写操作却免过 Gate,AI 可不经确认删远程文件。根因:SFTP 操作没有"命令字符串",现有按动词分类的机制不适用,需新增"按工具名判高危"维度(如 `HIGH_RISK_TOOLS = { sftp_del }`)。**建议 Plan 3 或 Plan 5 补**:在 adapter 加工具名维度的判别,或随辅助模式统一写操作确认一并处理。文件:`src/client/services/command-gate-adapter.mjs`。
