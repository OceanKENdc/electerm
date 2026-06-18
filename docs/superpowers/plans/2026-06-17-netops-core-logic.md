# AI 网络运维终端 — Plan 1:核心纯逻辑层

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现四个无副作用的纯逻辑模块(厂商元数据、厂商识别、命令闸门分类、设备输出处理),配 `node --test` 单测,作为后续所有 UI / agent 工具集成 / 堡垒机路由的地基。

**Architecture:** 全部是纯函数(无 DOM、无 Electron、无网络 I/O),放在 `src/client/services/*.mjs`。用 `.mjs` 扩展是因为项目 `package.json` 非 `type:module`——`.js` 会被 Node 当 CommonJS(无法 `import` ESM),而 `.mjs` 无论 Node 还是 Vite 都按 ESM 处理,既能被渲染进程 `import`,也能被 `node --test` 直接测。测试放 `test/unit/*.spec.mjs`,用 `node:test` + `node:assert/strict`(与 `test/unit-ci/` 风格一致)。

**Tech Stack:** Node.js 22 原生 `node --test` 测试运行器、`node:assert/strict`、ES Modules(`.mjs`)。无新增依赖。

> **Commit 约定:** 本计划所有 `git commit` 末尾追加 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。当前分支为 `dev`,直接在 `dev` 上提交即可。

---

## File Structure

| 文件 | 职责 |
|------|------|
| `src/client/services/vendor-profiles.mjs` | 厂商元数据(单一来源):提示符正则、分页关闭命令、危险动词、常用只读命令、诊断指引 |
| `src/client/services/vendor-detector.mjs` | 厂商识别:三来源(书签字段 / 资源类型 / 提示符+版本关键字)+ 提示符判定 |
| `src/client/services/command-gate.mjs` | 命令三层分类(只读 / 修改 / 高危):危险动词匹配 + 严格度档位 + 白名单 |
| `src/client/services/device-output-handler.mjs` | 输出清洗(stripAnsi/stripPager/stripPrompt)、分页检测、命令完成检测 |
| `test/unit/vendor-profiles.spec.mjs` | vendor-profiles 单测 |
| `test/unit/vendor-detector.spec.mjs` | vendor-detector 单测 |
| `test/unit/command-gate.spec.mjs` | command-gate 单测 |
| `test/unit/device-output-handler.spec.mjs` | device-output-handler 单测 |

依赖顺序:`vendor-profiles`(无依赖)→ `vendor-detector` / `command-gate` / `device-output-handler`(都依赖 vendor-profiles)。按 Task 1→4 顺序实现。

---

## Task 1: 厂商元数据 vendor-profiles

**Files:**
- Create: `src/client/services/vendor-profiles.mjs`
- Test: `test/unit/vendor-profiles.spec.mjs`

- [ ] **Step 1: 写失败测试**

Create `test/unit/vendor-profiles.spec.mjs`:

```js
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  vendorProfiles,
  getVendorProfile,
  listVendorKeys
} from '../../src/client/services/vendor-profiles.mjs'

describe('vendor-profiles', () => {
  test('包含全部 5 家厂商', () => {
    const keys = listVendorKeys()
    assert.ok(keys.includes('huawei'))
    assert.ok(keys.includes('hillstone'))
    assert.ok(keys.includes('ciscoH3cRuijie'))
    assert.ok(keys.includes('zte'))
    assert.ok(keys.includes('fhBell'))
    assert.equal(keys.length, 5)
  })

  test('华为元数据结构完整', () => {
    const p = getVendorProfile('huawei')
    assert.equal(p.label, '华为')
    assert.ok(Array.isArray(p.detect.resourceTypes))
    assert.ok(p.detect.resourceTypes.includes('NE40E'))
    assert.ok(p.detect.resourceTypes.includes('MA5680T'))
    assert.ok(Array.isArray(p.promptPatterns) && p.promptPatterns.length >= 2)
    assert.ok(typeof p.pager === 'string' && p.pager.length > 0)
    assert.ok(Array.isArray(p.dangerVerbs) && p.dangerVerbs.includes('shutdown'))
    assert.ok(Array.isArray(p.commonReadCommands) && p.commonReadCommands.includes('display version'))
    assert.ok(typeof p.diagnoseGuide === 'string' && p.diagnoseGuide.length > 0)
  })

  test('BAS/OLT 专属命令在华为只读命令中', () => {
    const p = getVendorProfile('huawei')
    assert.ok(p.commonReadCommands.some(c => c.includes('ont') || c.includes('access-user')))
  })

  test('每个厂商都包含 7 个必需字段', () => {
    const required = ['label', 'detect', 'promptPatterns', 'pager', 'dangerVerbs', 'commonReadCommands', 'diagnoseGuide']
    for (const key of listVendorKeys()) {
      const p = vendorProfiles[key]
      for (const field of required) {
        assert.ok(p[field] !== undefined, `${key} 缺少字段 ${field}`)
      }
    }
  })

  test('getVendorProfile 未知厂商返回 null', () => {
    assert.equal(getVendorProfile('unknown'), null)
    assert.equal(getVendorProfile(), null)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test test/unit/vendor-profiles.spec.mjs`
Expected: FAIL —— `Cannot find module '../../src/client/services/vendor-profiles.mjs'`

- [ ] **Step 3: 写实现**

Create `src/client/services/vendor-profiles.mjs`:

```js
// 厂商元数据 — 单一来源,被 vendor-detector / command-gate / device-output-handler / AI 系统提示共享
// 不穷举命令表;commonReadCommands 只列高频只读命令,具体命令靠 AI + diagnoseGuide

export const vendorProfiles = {
  huawei: {
    label: '华为',
    detect: {
      resourceTypes: ['NE40E', 'MA5680T', 'MA5683T', 'MA5608T', 'MA5800', 'AR', 'S5700'],
      promptKeywords: ['Huawei', 'VRP', 'Versatile Routing Platform']
    },
    promptPatterns: [/^<[^>]+>$/, /^\[[^\]]+\]$/], // <> 用户视图 / [] 系统视图
    pager: 'screen-length 0 temporary',
    dangerVerbs: ['shutdown', 'undo', 'reset', 'reboot', 'clear', 'force', 'delete', 'format'],
    commonReadCommands: [
      'display version', 'display current-configuration', 'display ip interface brief',
      'display interface brief', 'display device', 'display logbuffer',
      'display cpu-usage', 'display memory-usage', 'display alarm all',
      'display ont info', 'display access-user'
    ],
    diagnoseGuide: '排查思路:display cpu-usage / memory / alarm all → display interface brief → display logbuffer'
  },
  hillstone: {
    label: '山石',
    detect: {
      resourceTypes: ['SG-6000', 'SG6000'],
      promptKeywords: ['Hillstone', 'StoneOS']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/],
    pager: 'page off',
    dangerVerbs: ['shutdown', 'no', 'clear', 'reboot', 'delete', 'exec', 'format'],
    commonReadCommands: [
      'show version', 'show running-config', 'show interface',
      'show cpu', 'show memory', 'show session', 'show logging'
    ],
    diagnoseGuide: '排查思路:show cpu / memory / session → show interface → show logging'
  },
  ciscoH3cRuijie: {
    label: '思科/H3C/锐捷',
    detect: {
      resourceTypes: ['CISCO', 'H3C', 'WS-C', 'S55', 'S57', 'RG-'],
      promptKeywords: ['Cisco', 'H3C', 'Ruijie', 'IOS']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/],
    pager: 'terminal length 0',
    dangerVerbs: ['shutdown', 'no', 'reload', 'clear', 'erase', 'delete', 'write'],
    commonReadCommands: [
      'show version', 'show running-config', 'show ip interface brief',
      'show interface', 'show processes cpu', 'show log'
    ],
    diagnoseGuide: '排查思路:show processes cpu / memory → show interface → show log'
  },
  zte: {
    label: '中兴',
    detect: {
      resourceTypes: ['ZXR10', 'ZTE', 'C300', 'C320', 'C350'],
      promptKeywords: ['ZTE', 'ZXR10']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/],
    pager: 'terminal length 0',
    dangerVerbs: ['shutdown', 'no', 'reboot', 'clear', 'delete', 'reset'],
    commonReadCommands: [
      'show version', 'show running-config', 'show interface',
      'show card', 'show cpu', 'show ont info'
    ],
    diagnoseGuide: '排查思路:show cpu / card → show interface → show log'
  },
  fhBell: {
    label: '烽火/贝尔/瑞斯康达',
    detect: {
      resourceTypes: ['AN5516', 'FH', 'Alcatel', 'Raisecom', 'SmartAX'],
      promptKeywords: ['Fiberhome', 'Alcatel', 'Raisecom', '烽火']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/, /^\([^)]+\)$/],
    pager: 'terminal page-break disable',
    dangerVerbs: ['shutdown', 'no', 'reboot', 'clear', 'delete', 'reset', 'format'],
    commonReadCommands: [
      'show version', 'show running-config', 'show interface',
      'show card', 'show cpu', 'show ont info'
    ],
    diagnoseGuide: '排查思路:show card / cpu → show interface → show log'
  }
}

export function getVendorProfile (vendorKey) {
  return vendorProfiles[vendorKey] || null
}

export function listVendorKeys () {
  return Object.keys(vendorProfiles)
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test test/unit/vendor-profiles.spec.mjs`
Expected: PASS(`# pass 5`)

- [ ] **Step 5: 提交**

```bash
git add src/client/services/vendor-profiles.mjs test/unit/vendor-profiles.spec.mjs
git commit -m "feat(netops): 厂商元数据 vendor-profiles 单一来源 + 单测"
```

---

## Task 2: 厂商识别 vendor-detector

**Files:**
- Create: `src/client/services/vendor-detector.mjs`
- Test: `test/unit/vendor-detector.spec.mjs`

- [ ] **Step 1: 写失败测试**

Create `test/unit/vendor-detector.spec.mjs`:

```js
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  detectVendor,
  isDevicePrompt
} from '../../src/client/services/vendor-detector.mjs'

describe('vendor-detector', () => {
  test('优先级1:书签 vendor 字段直接命中', () => {
    const r = detectVendor({ vendor: 'huawei' })
    assert.equal(r.vendorKey, 'huawei')
    assert.equal(r.source, 'bookmark')
    assert.ok(r.profile)
  })

  test('优先级2:资源类型 NE40E 命中华为', () => {
    const r = detectVendor({ resourceType: 'NE40E' })
    assert.equal(r.vendorKey, 'huawei')
    assert.equal(r.source, 'resourceType')
  })

  test('优先级2:资源类型 SG-6000-X6 命中山石(子串匹配)', () => {
    const r = detectVendor({ resourceType: 'SG-6000-X6' })
    assert.equal(r.vendorKey, 'hillstone')
  })

  test('优先级3:版本输出关键字命中华为', () => {
    const r = detectVendor({ versionOutput: 'Huawei Versatile Routing Platform Software VRP' })
    assert.equal(r.vendorKey, 'huawei')
    assert.equal(r.source, 'versionOutput')
  })

  test('优先级3:提示符关键字命中', () => {
    const r = detectVendor({ prompt: 'Ruijie#' })
    assert.equal(r.vendorKey, 'ciscoH3cRuijie')
  })

  test('书签字段优先于资源类型', () => {
    const r = detectVendor({ vendor: 'zte', resourceType: 'NE40E' })
    assert.equal(r.vendorKey, 'zte')
    assert.equal(r.source, 'bookmark')
  })

  test('全部无法识别返回 unknown', () => {
    const r = detectVendor({ resourceType: 'XXXX', prompt: 'foo' })
    assert.equal(r.vendorKey, null)
    assert.equal(r.source, 'unknown')
  })

  test('isDevicePrompt:华为用户视图提示符', () => {
    assert.equal(isDevicePrompt('<YAQJ-NE40E-02>', 'huawei'), true)
    assert.equal(isDevicePrompt('[YAQJ-NE40E-02]', 'huawei'), true)
  })

  test('isDevicePrompt:山石提示符', () => {
    assert.equal(isDevicePrompt('hillstone-fw#', 'hillstone'), true)
  })

  test('isDevicePrompt:未知厂商返回 false', () => {
    assert.equal(isDevicePrompt('<foo>', 'unknown'), false)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test test/unit/vendor-detector.spec.mjs`
Expected: FAIL —— `Cannot find module '../../src/client/services/vendor-detector.mjs'`

- [ ] **Step 3: 写实现**

Create `src/client/services/vendor-detector.mjs`:

```js
import { vendorProfiles, listVendorKeys } from './vendor-profiles.mjs'

// 厂商识别优先级:1.书签 vendor 字段  2.单点系统资源类型  3.提示符+版本关键字
export function detectVendor ({ vendor, resourceType, prompt, versionOutput } = {}) {
  // 1. 直接指定
  if (vendor && vendorProfiles[vendor]) {
    return { vendorKey: vendor, source: 'bookmark', profile: vendorProfiles[vendor] }
  }
  // 2. 资源类型匹配(最优自动信号,登录前即可得到)
  if (resourceType) {
    const hit = matchResourceType(resourceType)
    if (hit) {
      return { vendorKey: hit, source: 'resourceType', profile: vendorProfiles[hit] }
    }
  }
  // 3. 提示符 + 版本关键字
  if (prompt || versionOutput) {
    const hit = matchKeywords(prompt, versionOutput)
    if (hit) {
      return { vendorKey: hit, source: 'versionOutput', profile: vendorProfiles[hit] }
    }
  }
  return { vendorKey: null, source: 'unknown', profile: null }
}

function matchResourceType (resourceType) {
  const rt = String(resourceType).toUpperCase()
  for (const key of listVendorKeys()) {
    const types = vendorProfiles[key].detect.resourceTypes || []
    if (types.some(t => rt.includes(String(t).toUpperCase()))) {
      return key
    }
  }
  return null
}

function matchKeywords (prompt, versionOutput) {
  const text = [prompt, versionOutput].filter(Boolean).join('\n')
  for (const key of listVendorKeys()) {
    const kws = vendorProfiles[key].detect.promptKeywords || []
    if (kws.some(k => text.includes(k))) {
      return key
    }
  }
  return null
}

// 判断某文本是否是某厂商的设备提示符(用于命令完成检测 / 登录校验)
export function isDevicePrompt (text, vendorKey) {
  const profile = vendorProfiles[vendorKey]
  if (!profile) {
    return false
  }
  const trimmed = String(text || '').trim()
  return profile.promptPatterns.some(re => re.test(trimmed))
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test test/unit/vendor-detector.spec.mjs`
Expected: PASS(`# pass 10`)

- [ ] **Step 5: 提交**

```bash
git add src/client/services/vendor-detector.mjs test/unit/vendor-detector.spec.mjs
git commit -m "feat(netops): 厂商识别 vendor-detector(三来源)+ 单测"
```

---

## Task 3: 命令闸门 command-gate

**Files:**
- Create: `src/client/services/command-gate.mjs`
- Test: `test/unit/command-gate.spec.mjs`

- [ ] **Step 1: 写失败测试**

Create `test/unit/command-gate.spec.mjs`:

```js
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyCommand,
  GATE_LEVELS
} from '../../src/client/services/command-gate.mjs'

describe('command-gate', () => {
  test('只读命令 display 判为只读', () => {
    const r = classifyCommand('display interface brief', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('只读命令 ping 判为只读', () => {
    const r = classifyCommand('ping 10.0.0.1', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('思科 show 判为只读', () => {
    const r = classifyCommand('show version', 'ciscoH3cRuijie')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('display current-configuration 是只读(不误判为修改)', () => {
    // configuration 含 config 子串,必须用双侧词边界避免误命中修改词 config
    const r = classifyCommand('display current-configuration', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('shutdown 判为高危', () => {
    const r = classifyCommand('interface GigabitEthernet0/0/1\n shutdown', 'huawei')
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
    assert.ok(r.matched)
  })

  test('undo shutdown 判为高危(单词边界匹配 shutdown)', () => {
    const r = classifyCommand('undo shutdown', 'huawei')
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('reload 判为高危(跨厂商全局高危词)', () => {
    const r = classifyCommand('reload', 'ciscoH3cRuijie')
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('system-view 判为修改', () => {
    const r = classifyCommand('system-view', 'huawei', { strictness: 'standard' })
    assert.equal(r.level, GATE_LEVELS.MODIFY)
  })

  test('save 判为修改(标准模式)', () => {
    const r = classifyCommand('save', 'huawei', { strictness: 'standard' })
    assert.equal(r.level, GATE_LEVELS.MODIFY)
  })

  test('严格模式把 save 升级为高危', () => {
    const r = classifyCommand('save', 'huawei', { strictness: 'strict' })
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('白名单命令免确认判为只读', () => {
    const r = classifyCommand('save', 'huawei', { whitelist: ['save'] })
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('用户自定义高危词额外DangerVerbs生效', () => {
    const r = classifyCommand('my-custom-danger', 'huawei', { extraDangerVerbs: ['my-custom-danger'] })
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('未传厂商也能按全局高危词判定', () => {
    const r = classifyCommand('reboot', null)
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('返回结果含可读 reason', () => {
    const r = classifyCommand('shutdown', 'huawei')
    assert.ok(typeof r.reason === 'string' && r.reason.length > 0)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test test/unit/command-gate.spec.mjs`
Expected: FAIL —— `Cannot find module '../../src/client/services/command-gate.mjs'`

- [ ] **Step 3: 写实现**

Create `src/client/services/command-gate.mjs`:

```js
import { getVendorProfile } from './vendor-profiles.mjs'

export const GATE_LEVELS = {
  READ_ONLY: 'read_only',   // 🟢 自动执行
  MODIFY: 'modify',         // 🟡 修改风险确认
  HIGH_RISK: 'high_risk'    // 🔴 高危强确认
}

// 跨厂商全局高危动词
const GLOBAL_HIGH_RISK = ['reload', 'reboot', 'shutdown', 'format', 'erase', 'restore', 'force']
// 跨厂商全局修改类动词
const GLOBAL_MODIFY = ['system-view', 'save', 'config', 'set', 'commit', 'copy', 'write']
// 严格模式下升级为高危的修改词
const STRICT_ESCALATE = ['save', 'system-view']

export function classifyCommand (command, vendorKey, options = {}) {
  const {
    strictness = 'standard',
    extraDangerVerbs = [],
    whitelist = []
  } = options
  const cmd = String(command || '').trim()
  const cmdLower = cmd.toLowerCase()

  // 白名单优先(整命令匹配,忽略大小写)
  if (whitelist.some(w => cmdLower === String(w).toLowerCase())) {
    return { level: GATE_LEVELS.READ_ONLY, reason: '命令在白名单中,免确认', matched: null }
  }

  const profile = getVendorProfile(vendorKey)
  const dangerVerbs = collectDangerVerbs(profile, extraDangerVerbs)
  const modifyVerbs = GLOBAL_MODIFY

  // 高危匹配
  const highHit = dangerVerbs.find(v => matchVerb(cmdLower, v))
  if (highHit) {
    return { level: GATE_LEVELS.HIGH_RISK, reason: `命中高危动词: ${highHit}`, matched: highHit }
  }

  // 修改匹配
  const modHit = modifyVerbs.find(v => matchVerb(cmdLower, v))
  if (modHit) {
    if (strictness === 'strict' && STRICT_ESCALATE.includes(modHit)) {
      return { level: GATE_LEVELS.HIGH_RISK, reason: `严格模式升级为高危: ${modHit}`, matched: modHit }
    }
    return { level: GATE_LEVELS.MODIFY, reason: `命中修改动词: ${modHit}`, matched: modHit }
  }

  // 默认只读
  return { level: GATE_LEVELS.READ_ONLY, reason: '默认只读', matched: null }
}

function collectDangerVerbs (profile, extra) {
  const set = new Set(GLOBAL_HIGH_RISK.map(v => v.toLowerCase()))
  if (profile?.dangerVerbs) {
    profile.dangerVerbs.forEach(v => set.add(v.toLowerCase()))
  }
  extra.forEach(v => set.add(String(v).toLowerCase()))
  return [...set]
}

// 双侧单词边界匹配:"undo shutdown" 命中 shutdown,但
// "display current-configuration" 不会误命中修改词 config(configuration 的 config 后无词边界)
function matchVerb (cmdLower, verb) {
  const v = String(verb).toLowerCase()
  const re = new RegExp(`\\b${escapeRegExp(v)}\\b`)
  return re.test(cmdLower)
}

function escapeRegExp (s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test test/unit/command-gate.spec.mjs`
Expected: PASS(`# pass 14`)

- [ ] **Step 5: 提交**

```bash
git add src/client/services/command-gate.mjs test/unit/command-gate.spec.mjs
git commit -m "feat(netops): 命令闸门 command-gate 三层分类 + 单测"
```

---

## Task 4: 设备输出处理 device-output-handler

**Files:**
- Create: `src/client/services/device-output-handler.mjs`
- Test: `test/unit/device-output-handler.spec.mjs`

- [ ] **Step 1: 写失败测试**

Create `test/unit/device-output-handler.spec.mjs`:

```js
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  stripAnsi,
  stripPager,
  stripPrompt,
  cleanOutput,
  hasMorePrompt,
  detectCompletion,
  paginationDisableCommand
} from '../../src/client/services/device-output-handler.mjs'
import { getVendorProfile } from '../../src/client/services/vendor-profiles.mjs'

const huaweiPrompt = getVendorProfile('huawei').promptPatterns

describe('device-output-handler', () => {
  test('stripAnsi 去除 ANSI 转义序列', () => {
    const dirty = '\x1b[32mOK\x1b[0m\r\n'
    assert.equal(stripAnsi(dirty), 'OK\n')
  })

  test('stripPager 去除 --More-- 分页提示', () => {
    const paged = 'line1\n  ---- More ----\nline2'
    const out = stripPager(paged)
    assert.ok(!/more/i.test(out))
    assert.ok(out.includes('line1'))
    assert.ok(out.includes('line2'))
  })

  test('hasMorePrompt 检测分页', () => {
    assert.equal(hasMorePrompt('foo\n -- More --'), true)
    assert.equal(hasMorePrompt('no pager here'), false)
  })

  test('stripPrompt 去除提示符行', () => {
    const text = '<NE40E>display version\n1.0\n<NE40E>'
    const out = stripPrompt(text, huaweiPrompt)
    assert.ok(!/<NE40E>/.test(out))
    assert.ok(out.includes('1.0'))
    assert.ok(out.includes('display version'))
  })

  test('cleanOutput 完整清洗管道', () => {
    const raw = '\x1b[32m<NE40E>\x1b[0mdisplay cpu-usage\nCPU: 50%\n ---- More ---- \n<NE40E>'
    const out = cleanOutput(raw, huaweiPrompt)
    assert.ok(!/\x1b/.test(out))
    assert.ok(!/more/i.test(out))
    assert.ok(!/<NE40E>/.test(out))
    assert.ok(out.includes('CPU: 50%'))
  })

  test('detectCompletion 检测到提示符=完成', () => {
    const text = 'CPU: 50%\n<NE40E>'
    const r = detectCompletion(text, huaweiPrompt)
    assert.equal(r.completed, true)
    assert.equal(r.prompt, '<NE40E>')
  })

  test('detectCompletion 无提示符=未完成', () => {
    const r = detectCompletion('CPU: 50%', huaweiPrompt)
    assert.equal(r.completed, false)
    assert.equal(r.prompt, null)
  })

  test('paginationDisableCommand 返回华为关分页命令', () => {
    const cmd = paginationDisableCommand(getVendorProfile('huawei'))
    assert.equal(cmd, 'screen-length 0 temporary')
  })

  test('paginationDisableCommand 思科 terminal length 0', () => {
    const cmd = paginationDisableCommand(getVendorProfile('ciscoH3cRuijie'))
    assert.equal(cmd, 'terminal length 0')
  })

  test('paginationDisableCommand 无 profile 返回 null', () => {
    assert.equal(paginationDisableCommand(null), null)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test test/unit/device-output-handler.spec.mjs`
Expected: FAIL —— `Cannot find module '../../src/client/services/device-output-handler.mjs'`

- [ ] **Step 3: 写实现**

Create `src/client/services/device-output-handler.mjs`:

```js
// ANSI 转义 + \r:CSI 序列、单字符转义、回车
const ANSI_RE = /\x1b\[[0-9;?]*[ -\/]*[A-Za-z]|\x1b[\]()][0-9;]*[A-Za-z]|\x1b[=>]|\r/g

// --More-- / ---- More ---- 等分页提示(含尾部提示符)
const PAGER_RE = /[\s]*-{2,}\s*[Mm]ore\s*-{2,}[\s\S]*?(?=\n|$)/g

export function stripAnsi (text) {
  return String(text == null ? '' : text).replace(ANSI_RE, '')
}

export function stripPager (text) {
  return String(text == null ? '' : text).replace(PAGER_RE, '')
}

export function hasMorePrompt (text) {
  return /-{2,}\s*[Mm]ore\s*-{2,}/.test(String(text == null ? '' : text))
}

// 去掉命中提示符正则的行(命令回显保留)
export function stripPrompt (text, promptPatterns = []) {
  const lines = String(text == null ? '' : text).split('\n')
  const filtered = lines.filter(line => {
    const trimmed = line.trim()
    if (!trimmed) {
      return false // 去掉纯空行
    }
    return !promptPatterns.some(re => re.test(trimmed))
  })
  return filtered.join('\n').trim()
}

// 完整清洗管道:stripAnsi → stripPager → stripPrompt
export function cleanOutput (text, promptPatterns = []) {
  return stripPrompt(stripPager(stripAnsi(text)), promptPatterns)
}

// 命令完成检测:设备提示符再次出现即完成
export function detectCompletion (text, promptPatterns = []) {
  const cleaned = stripAnsi(text)
  const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean)
  const promptLines = lines.filter(l => promptPatterns.some(re => re.test(l)))
  return {
    completed: promptLines.length > 0,
    prompt: promptLines[promptLines.length - 1] || null
  }
}

// 取厂商的关分页命令(进入设备后优先发,避免 --More--)
export function paginationDisableCommand (profile) {
  if (!profile || typeof profile.pager !== 'string') {
    return null
  }
  return profile.pager
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test test/unit/device-output-handler.spec.mjs`
Expected: PASS(`# pass 10`)

- [ ] **Step 5: 提交**

```bash
git add src/client/services/device-output-handler.mjs test/unit/device-output-handler.spec.mjs
git commit -m "feat(netops): 设备输出处理 device-output-handler(清洗/分页/完成检测)+ 单测"
```

---

## 收尾:全量回归

- [ ] **Step 1: 一次跑全部四个单测文件**

Run: `node --test test/unit/vendor-profiles.spec.mjs test/unit/vendor-detector.spec.mjs test/unit/command-gate.spec.mjs test/unit/device-output-handler.spec.mjs`
Expected: 全部 PASS(合计约 39 个用例)

- [ ] **Step 2: lint 通过**

Run: `npm run lint`
Expected: 无新增报错(`.mjs` 若被 standard 忽略则正常;若有 `.mjs` 报错,在 `package.json` 的 standard 配置 `*.mjs` 时不强制,本计划不引入 lint 失败)

- [ ] **Step 3: 确认提交干净**

Run: `git status --short`
Expected: 无未提交的 `src/client/services/` 或 `test/unit/*.spec.mjs` 改动

---

## 本计划产出

- 4 个纯逻辑模块(厂商元数据 / 识别 / 命令闸门 / 输出处理),合计约 38 个单测全绿。
- 这是后续 Plan 2(agent 工具集成 + Command Gate 确认弹窗 UI)、Plan 3(堡垒机设备路由 + `run_device_command`)、Plan 4(验证码检测)、Plan 5(双模式 UI + agent 编排)的共享地基。

> **说明:** 本计划只覆盖设计文档(spec)第 4.2 / 4.3 / 4.4 节的**纯逻辑部分**。UI 组件、agent 工具挂载、终端 I/O 集成、配置字段 schema 同步在后续计划。

---

## 已知后续项(待修复)

Plan 1 最终整体审查发现,均为低频 / 不影响地基稳定性,记录留待后续 Plan 迭代时修复。**不属于 Plan 2 范围,可在任意后续阶段顺手处理。**

### F1. vendor-detector 短型号代码子串误命中(Important)

- **文件:** `src/client/services/vendor-detector.mjs` — `matchResourceType`(`rt.includes(token)` 纯子串匹配)
- **问题:** 华为含 `'AR'`、烽火含 `'FH'` 这种 2 字符 token,理论上会命中任何含该子串的资源类型字符串(如 `'STAR-xxx'` 含 `AR`)。
- **影响:** 厂商识别优先级 2(资源类型)可能在极端情况下误判;但优先级 1(书签字段)有纠正机会,且运营商 4A 资源类型字段多为结构化设备型号,实际冲突概率低。
- **建议修法:** 真实接入单点系统、看到实际资源类型字段格式后,改用精确匹配 / `startsWith` / 对 ≤3 字符短 token 加边界约束,并补对应锁定测试。

### F2. vendor-detector 的 source 字段语义不精确(Minor)

- **文件:** `src/client/services/vendor-detector.mjs` — `matchKeywords`
- **问题:** 通过 `prompt` 参数命中关键字时,返回的 `source` 仍是 `'versionOutput'`,无法区分命中来自提示符还是版本输出。
- **影响:** 不影响识别正确性(`vendorKey` / `profile` 正确),仅 `source` 语义不精确,给调试 / 日志追踪带来困惑。
- **建议修法:** `matchKeywords` 区分返回 `'prompt'` vs `'versionOutput'`,或文档注明 `'versionOutput'` 涵盖两者。
