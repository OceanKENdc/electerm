# AI 网络运维终端 — 设计文档(Design Spec)

> **日期**:2026-06-17
> **状态**:设计已确认,待实现计划
> **关联文档**:`docs/codebase-map.md`(架构摸底,路径权威)、`docs/skills/SKILL.md`(单点系统操作指南)、`docs/ai-netops-plan.md`(早期 11-Task 计划,仅作对照)
> **二次开发基线**:Electerm 3.15.58 / Electron 41 / React 19 / Node 22(走 `node:sqlite`)

---

## 1. 目标与范围

### 1.1 目标
让运维人员用自然语言驱动 Electerm,完成「连堡垒机 → 选设备 → 执行诊断命令 → 解读输出 → 定位故障」的闭环。环境是**运营商 4A 类单点系统(堡垒机)**:通过账号密码 + 验证码登录后,在一个基于文本终端的设备管理平台里**搜索并 SSH 登录**到各厂商网络设备(华为 / 中兴 / 烽火·贝尔·瑞斯康达 / 思科·H3C·锐捷),执行运维命令。

### 1.2 两种使用模式(均需实现)

| 模式 | 执行权 | 命令执行 | 适用 |
|------|--------|----------|------|
| **辅助模式**(人主导) | 100% 在用户 | AI 给「建议命令卡片」,用户点「执行」 | 不确定排查方向、要掌控每一步 |
| **Agent 模式**(AI 自主) | AI 自动 + 写操作停下确认 | AI 自主多步诊断,跑完输出结构化结论 | 已知大概方向,让 AI 一路查到定位 |

### 1.3 故障覆盖范围(Phase 1 全覆盖)
链路/端口物理层、二三层连通性/路由、宽带接入/用户侧(BAS/OLT 专属)、设备自身健康(CPU/内存/告警/日志)。

### 1.4 范围划分

**Phase 1(MVP — 做完即可真用起来)**
1. 验证码检测 + 弹窗(登录前提)
2. Command Gate 命令闸门(三层分类 + 确认弹窗)
3. Device Output Handler(清洗 + 分页 + 完成检测)+ `run_device_command` 工具
4. Vendor Detector 厂商识别 + 厂商元数据知识库
5. Bastion Device Router 堡垒机设备路由(搜 + 选 + 校验 + 退出)
6. 双模式 UI + agent 编排

**Phase 2(增强)**
- 本地设备清单管理 UI、诊断知识库可视化编辑、诊断报告导出、agent 多设备批量诊断。

**明确不做(YAGNI)**
- 长连接心跳/自动重连(用户确认连接长时间不掉线)。
- 独立的 `command-runner` / `output-cleaner` 巨型模块(并入现有 agent 工具增强)。
- 完整的 `auth-interactor` 多阶段状态机(验证码只在首次登录,无需状态机)。
- 穷举所有厂商命令表(厂商太杂,靠 AI 原生 CLI 知识 + 单一厂商元数据,不穷举)。

---

## 2. 安全红线(贯穿全程,任何模式不可绕过)

| 红线 | 实现要求 |
|------|----------|
| **验证码绝不落盘** | 验证码只存活在内存(渲染进程弹窗 → 注入后丢弃),不写 DB、不写日志、不上报遥测 |
| **凭据走系统钥匙串** | 账号密码用 Electerm 现有 `safeStorage`(Windows DPAPI / macOS Keychain / Linux libsecret),加密前缀 `v2:safe:`(已有,无需改造) |
| **日志禁记敏感值** | 所有日志输出(终端工具日志、agent 工具调用记录)必须脱敏:验证码、密码、token 不入库、不打印 |
| **Command Gate 永不绕过** | 写操作在辅助模式(用户点执行)和 agent 模式(AI 自动)下都必须过闸门;agent 模式不能跳过确认 |
| **登错设备即中止** | 设备路由登录后提示符校验失败 → 自动 `q` 退出 + 中止,绝不在错误设备上执行命令 |

---

## 3. 架构总览

### 3.1 原则:复用为主,增量补网运能力
Electerm 已有**成熟的 agent 框架**(`runAgentLoop`、24 个 agent 工具、OpenAI 兼容流式)和**成熟的 SSH/2FA/hop 能力**。本设计**不另起底层**,所有网运能力以以下三种形态落地:

1. **渲染进程纯逻辑 service**(放 `src/client/services/`,不依赖 DOM/Electron,可 `node --test` 单测)—— 分类规则、正则、解析、校验
2. **新增 agent 工具**(挂到 `agent-tools.js` 的 `executeToolCall` → `store.mcpXXX`)
3. **扩展现有 UI**(`components/ai/`)和现有 agent 编排(`agent.js`)

### 3.2 进程职责(沿用 Electerm 三进程模型)
- **主进程** `src/app/`(CommonJS):`session-ssh.js` 持有 SSH 连接与 keyboard-interactive 认证(case a 2FA 挂钩点);`lib/ai.js` 跑 AI 流式调用。
- **会话服务器**(子进程):所有 terminal/sftp 连接。渲染进程一律经 Web Worker + WebSocket 访问(现有路径,不改)。
- **渲染进程** `src/client/`(ESM):新增网运 service、UI、agent 工具逻辑。终端输出流经 `terminal.jsx` → `command-tracker-addon.js`(验证码文本检测的挂钩点)。

### 3.3 数据流

**辅助模式(人机交替)**:
```
用户输入问题
  → AI 单轮回复 → 输出「建议命令卡片」(命令 + 用途,不走 tool_call 自动执行)
  → 用户点「执行」
  → 命令过 Command Gate(写操作弹确认)→ executeToolCall 执行
  → 输出清洗(Device Output Handler)→ 回灌给 AI
  → AI 解读 + 标异常 + 下一条建议 → 循环
```

**Agent 模式(自主循环)**:
```
用户输入诊断目标
  → runAgentLoop 自主调用 bastion_search_device / bastion_login_device / run_device_command 等
  → 每条命令过 Command Gate(🟢直接 / 🟡弹修改确认 / 🔴弹高危确认)
  → 确认弹窗 await Promise,卡住循环等用户
  → 跑完输出结构化结论:故障定位 / 证据 / 建议(写操作只建议不执行)
```

---

## 4. 模块设计

### 4.1 验证码检测与弹窗(登录前提 — Phase 1)

**职责**:打通"SSH 账号密码登录成功 → 堡垒机终端提示验证码 → 输入验证码 → 进入系统主界面"这一关,确保能登录使用。

**两种情况(用户的实际场景是情况 b)**:

- **情况 a — SSH 握手阶段 2FA**(兼容兜底,非主路径)
  复用 `src/app/server/session-ssh.js` 已有的 `isLikely2FAPrompts(prompts)` + keyboard-interactive 认证流程。若需要从终端输入升级为 UI 弹窗,在 `session-ssh.js` 的 keyboard-interactive 回调里通过现有 WS/IPC 通知渲染进程弹窗收集,再注入。**主路径不依赖此情况**,仅保证兼容。

- **情况 b — 登录成功后的终端文本提示(主路径,用户实际场景)**
  SSH 账号密码认证通过后,堡垒机 shell 在终端打印验证码提示(如 `请输入验证码:`),用户输入验证码 + 回车进入主界面。
  - **检测点**:渲染进程终端输出流。复用 `command-tracker-addon.js` 机制或新增 `auth-prompt-addon`,按可配正则匹配验证码提示文本(默认关键词:`验证码` / `verification code` / `otp` / `动态密码`)。
  - **收集**:检测到提示 → 弹 antd Modal(密码输入框,不回显),验证码**只存内存**。
  - **注入**:用户提交 → 通过现有 `send_terminal_command` 路径发送验证码 + 回车。
  - **容错**:有限重试(验证码错误可重新输入,默认 3 次)、超时报错不卡死、用户可取消。

**接入点**:
- 检测:`src/client/components/terminal/auth-prompt-addon.js`(新增 xterm addon)或扩展 `command-tracker-addon.js`
- UI:`src/client/components/auth-prompt-dialog/index.jsx`(新增,antd Modal)+ `.styl`
- 注入:复用 `store.mcpSendTerminalCommand`
- 配置:验证码提示正则存设置项(`default-setting.js`)

---

### 4.2 Command Gate 命令闸门(Phase 1)

**职责**:命令执行前的强制分类与确认闸门。任何模式、任何执行路径(辅助模式的用户点执行、agent 模式的 AI 自动发)都必过。

**三层分类**:

| 级别 | 触发 | 行为 |
|------|------|------|
| 🟢 **只读** | `show` / `display` / `ping` / `tracert` / 查看日志类 | 自动执行,不打扰 |
| 🟡 **修改** | `system-view` / `save` / 改配置类 | 弹「修改风险确认」:明确提示「这是修改操作,可能影响业务」+ 命令可编辑 + 确认按钮 |
| 🔴 **高危** | `reload` / `shutdown` / `clear` / 关接口 / 改路由类 | 弹「高危确认」:红色框 + AI 给出风险说明 + 「我了解风险」勾选框 + **必须手动完整敲入命令本身**才能确认(GitHub 删除式强确认) |

**两层分类机制**:
1. **规则层(主)**:按厂商的危险动词表(`dangerVerbs`,来自第 4.4 节厂商元数据)做关键词匹配。命中 → 直接定级。
2. **AI fallback(辅)**:规则层未识别的命令,调用 AI 做一次轻量分类(只读/修改/高危),返回定级。仅未识别时触发,降低成本。

**设置项**:
- 严格度三档:`strict`(更多词判高危)/ `standard`(默认)/ `loose`(更多词判只读)
- 自定义危险动词表(用户可加自家高危词)
- 命令白名单(用户明确放行的命令,免确认)

**接入点**:
- 纯逻辑:`src/client/services/command-gate.js`(导出 `classifyCommand(command, vendorProfile, options)` → `{ level, reason }`)
- 拦截点:`agent-tools.js` 的 `executeToolCall`,在 `send_terminal_command` 与 `run_device_command` case 执行前包一层:若非 🟢,弹 `command-confirm-dialog` → `await Promise`(用户确认/编辑/拒绝)→ 放行或中止
- UI:`src/client/components/command-confirm-dialog/index.jsx`(antd Modal,按级别渲染三种形态)+ `.styl`
- 设置:`default-setting.js` 加 `commandGate.strictness / dangerVerbs / whitelist`

---

### 4.3 Device Output Handler 设备输出处理(Phase 1)

**职责**:让"在设备上跑命令、拿干净输出、知道命令何时跑完"对 agent 透明可靠。解决网络设备特有的分页(`--More--`)、ANSI 污染、提示符判定。

**三个子问题**:

1. **分页处理**
   - 主动:进入设备后优先发**关闭分页命令**(华为 VRP `screen-length 0 temporary`;思科 `terminal length 0`;中兴/烽火/H3C 各自等价命令,见厂商元数据 `pager` 字段)。
   - 被动兜底:输出中出现 `--More--` 时自动发空格继续,直到拿全。

2. **输出清洗管道**(纯函数,`stripXxx` 顺序固定):
   ```
   原始输出 → stripAnsi(去 ANSI 转义) → stripPager(去 --More-- 痕迹) → stripPrompt(去掉命令回显与提示符) → 干净输出
   ```

3. **命令完成检测**(知道何时该停等输出)
   - 主信号:设备提示符(`<>` / `[]` 等,按厂商元数据 `promptPatterns`)再次出现 → 命令完成。
   - 兜底:超时(默认可配,如 30s)→ 视为完成或报超时。

**新工具 `run_device_command`**(区别于通用 `send_terminal_command`):
- 参数:`{ command, tabId? }`
- 行为:过 Command Gate → 关分页(首次)→ 发命令 → 处理 `--More--` → 等提示符/超时 → 清洗 → 返回干净输出
- 它替代 agent 在设备场景下的 `send_terminal_command`,提供"完整可靠取输出"语义

**接入点**:
- 纯逻辑:`src/client/services/device-output-handler.js`(导出 `stripAnsi` / `stripPager` / `stripPrompt` / `cleanOutput` / `detectCompletion` / `paginationDisableCommand(vendorProfile)`)
- 工具:新增 `run_device_command`,挂 `agent-tools.js`
- 底层终端操作复用 `store.mcpSendTerminalCommand` / `store.mcpGetTerminalOutput` / `store.mcpWaitForTerminalIdle`

---

### 4.4 Vendor Detector 厂商识别 + 诊断知识库(Phase 1)

**职责**:知道当前设备是什么厂商,提供单一来源的厂商元数据,喂给 Command Gate(危险动词)、Device Output Handler(提示符/分页命令)、AI 系统提示(常用命令/诊断指引)。**不穷举命令表**,靠 AI + 元数据。

**厂商识别优先级**(高→低):
1. **书签 `vendor` 字段**(用户在书签里指定,最可靠)
2. **单点系统「资源类型」字段**(NE40E → 华为 VRP;SG-6000 → 山石 StoneOS;`MA5680T` → 华为 OLT;`.CT` 后缀 → 电信网元等)—— **最优自动信号**,比登录后跑命令还早,在设备列表解析时即可得到
3. **提示符模式 + 版本关键字**(登录后 `display version` / `show version` 输出里的关键字兜底)

**厂商元数据结构(单一来源,所有模块共享)**:
```js
// vendor-profiles.js
{
  huawei: {
    label: '华为',
    detect: { resourceTypes: ['NE40E', 'MA5680T', 'MA5800'], promptKeywords: ['Huawei', 'VRP'] },
    promptPatterns: [/^<[^>]+>$/, /^\[[^\]]+\]$/],     // <> 用户视图 / [] 系统视图
    pager: 'screen-length 0 temporary',
    dangerVerbs: ['shutdown', 'undo', 'reset', 'reboot', 'clear', ...],
    commonReadCommands: ['display version', 'display interface brief', 'display cpu-usage', ...],
    diagnoseGuide: '排查思路:display cpu-usage / memory / alarm all → display interface brief → display logbuffer'  // 喂给 AI 的诊断思路
  },
  zte: { ... }, fhBell: { ... }, ciscoH3cRuijie: { ... }, hillstone: { ... }
}
```
- 内置 `docs/skills/SKILL.md` 里已出现的映射(华为、山石),并预留扩展位覆盖 Q3 的全部厂商。
- BAS/OLT 专属诊断命令覆盖(如 OLT 的 `display ont info`、BAS 的 `display access-user`)。
- 用户可扩展「自家知识库」(`netops-knowledge.js`),Phase 2 提供可视化编辑。

**接入点**:
- 纯逻辑:`src/client/services/vendor-profiles.js`(元数据)、`vendor-detector.js`(导出 `detectVendor({ bookmark, resourceType, prompt, versionOutput })`)、`netops-knowledge.js`(用户扩展知识)
- 工具:新增 `detect_vendor`(`{ tabId? }`),返回识别结果 + 注入系统提示
- AI 注入:扩展 `agent.js` 的 `buildAgentSystemPrompt(config)`,把当前 tab 的厂商元数据(`commonReadCommands` / `dangerVerbs` / `diagnoseGuide`)+ 用户知识库拼进 system prompt
- 书签字段:`bookmark-zod-schemas.js` + `bookmark-form/bookmark-schema.js` + `default-setting.js` 同步加 `vendor` 字段

---

### 4.5 Bastion Device Router 堡垒机设备路由(Phase 1)

**职责**:agent 在已登录的单点系统(堡垒机)会话里,搜索设备、SSH 登录、进入设备 CLI、退出回主界面。针对用户实际的**搜索型**单点系统(不是菜单树型)。

**核心流程模板**(针对用户的单点系统):
```
T(回全部,可选,确保不卡在某资源组)
  → /搜索词(IP 或名称)        ← 模糊搜索;支持 \精确搜索
  → 等列表刷新 → 解析状态栏 "共 N 行"
  → 核对结果(N=1 最理想;N>1 列候选二次定位;N=0 报错换词)
  → Enter 登录
  → 【硬安全校验】等提示符出现,校验 提示符设备名 == 资源名称
       不一致 → 自动 q 退出 + 中止(第 2 节红线)
  → 进入设备 CLI → 后续 run_device_command 在这台跑
```

**退出/切换**:
- 退出设备回主界面:**输入 `q`**(单点系统特有,不是 exit/quit/logout)
- 切换设备:`q` 回主界面 → 再搜下一台

**设备清单来源**:
- **默认走系统搜索**(系统本身即 3659 台设备清单,不强制用户维护本地清单)
- 解析设备表格(智能网管IP / 原始IP / 资源名称 / 资源类型 / 备注),正则可配
- 资源类型字段**反哺第 4.4 节厂商识别**

**agent 工具(定稿)**:
| 工具 | 参数 | 行为 |
|------|------|------|
| `bastion_search_device` | `{ keyword, exact? }` | 发 `/keyword`(或 `\keyword`)→ 解析设备列表 → 返回匹配行 |
| `bastion_login_device` | `{ ip \| name \| index }` | 高亮定位 + Enter + **提示符校验** → 进设备 CLI |
| `bastion_back_to_list` | `{}` | 发 `q` 回主界面 |
| `bastion_switch_resource_group`(可选) | `{ name }` | Tab 切换资源组 |

**可配置性(为何保留骨架)**:
搜索前缀(`/` `\`)、退出键(`q`)、提示符正则、登录动作(`Enter`)、状态栏行数正则(`共 (\d+) 行`)做成堡垒机书签里的**「单点系统操作配置」**字段。用户的系统是这套配置的默认实例;换别的堡垒机改配置不改代码。

**接入点**:
- 纯逻辑:`src/client/services/bastion-device-router.js`(导出 `parseDeviceTable` / `buildSearchCommand` / `verifyDevicePrompt` / `buildExitCommand` 等)
- 工具:上述 4 个,挂 `agent-tools.js`
- 配置:堡垒机书签加「单点系统操作配置」字段(`bookmark-zod-schemas.js` + `bookmark-schema.js` + `default-setting.js`)

---

### 4.6 双模式 UI + agent 编排(Phase 1)

**职责**:两种模式的上层 UI 与编排。复用 `components/ai/ai-chat.jsx` 对话面板与 `runAgentLoop`。

**辅助模式(不走 tool_call 自动执行)**:
- AI 回复中输出**结构化「建议命令卡片」**(命令 + 用途说明),前端渲染为 `command-card` 组件(带「执行」按钮)
- 用户点「执行」→ 命令过 Command Gate → 执行 → 输出清洗 → **回灌给 AI** → AI 解读标异常 + 下一条建议
- 执行权 100% 在用户,AI 不自动跑任何命令

**Agent 模式(复用 runAgentLoop)**:
- 直接跑现有 `runAgentLoop`(MAX_ITERATIONS=150、可 `abortRef` 中止)
- AI 自主调 `bastion_*` / `run_device_command` / `detect_vendor` 等工具
- Command Gate 嵌进 `executeToolCall`:🟢 直接执行 / 🟡 弹修改确认 / 🔴 弹高危确认;确认弹窗 `await Promise` 卡住循环,用户点了再走
- 跑完**强制输出结构化结论**:
  - **故障定位**:哪台设备 / 什么故障
  - **证据**:跑过的关键命令 + 输出摘要
  - **建议**:下一步排查或修复方案(**写操作只建议,绝不自动执行**)

**Command Gate 是两种模式共用底层**:
- 辅助模式:用户点「执行」那一刻过 Gate
- Agent 模式:AI 自动发命令时过 Gate

**接入点**:
- UI 复用:`components/ai/ai-chat.jsx`、`toolCallsLog` 展示、`agent.js`、`agent-tools.js`
- UI 新增:`command-card/`(辅助模式卡片)、`command-confirm-dialog/`(第 4.2 节)、`diagnosis-result/`(结论卡片),均 antd + `.styl`
- 模式切换:AI mixin 加 `aiMode`(`'assist' | 'agent'`),UI 加切换控件
- 编排扩展:`agent.js` 加辅助模式建议逻辑 + agent 模式结论格式;`buildAgentSystemPrompt` 注入厂商知识
- store:扩展 AI 相关 mixin(或新建 `src/client/store/ai-netops.js`)

---

## 5. 错误处理

| 阶段 | 异常 | 兜底 |
|------|------|------|
| 登录 | 验证码超时/输错 | 弹窗超时 + 有限重试(默认 3 次),超限报错不卡死 |
| 登录 | 单点系统登录卡住 | 复用 SKILL.md 的 `Ctrl+C` 取消 |
| 登录 | SSH 连接失败 | 复用 Electerm 现有 SSH 错误提示 |
| 路由 | 搜索 0 结果 | 报错"未找到设备,换关键词或查资源组",不瞎选 |
| 路由 | 搜索多结果 | 列候选让 AI/用户二次确认,不盲选 |
| 路由 | **提示符校验失败** | 自动 `q` 退出 + 中止(第 2 节红线) |
| 路由 | 登录等提示符超时 | `Ctrl+C` + 报错 |
| 命令 | 命令卡死/无响应 | 超时(可配)+ `Ctrl+C` |
| 命令 | 输出乱码/编码异常 | 清洗管道报"输出异常",不喂脏数据给 AI |
| 命令 | `--More--` 分页卡住 | Device Output Handler 自动发空格继续 |
| AI | agent 死循环 | `MAX_ITERATIONS=150` 兜底(现有) |
| AI | 用户中止 | `abortRef`(现有) |
| 会话 | 终端意外断开 | agent 检测到终端状态异常 → 报错中止,不盲发命令 |

---

## 6. 测试策略

按 CLAUDE.md:**单元测试用 `node --test`(不是 Vitest);E2E 用 Playwright(需真实 SSH 目标)**。

**纯逻辑单测(放 `test/unit/`,`node --test` 直接跑,不依赖 Electron/DOM)** —— YAGNI 后最该测的面:
- `command-gate.spec.js`:三层分类、危险动词匹配、AI fallback、严格度档位
- `device-output-handler.spec.js`:ANSI/prompt/pager 清洗、`--More--`、完成检测、分页关闭命令选择
- `vendor-detector.spec.js` + `vendor-profiles.spec.js`:三种识别来源、资源类型→厂商映射、元数据完整性
- `bastion-device-router.spec.js`:设备表格解析、搜索词构造、提示符校验(含失败→中止)、退出流程
- `netops-knowledge.spec.js`:知识库结构

**E2E(放 `test/e2e/`,需真实环境)**:端到端"连堡垒机 → 选设备 → AI 诊断",需在 `.env` 配真实 `TEST_HOST` 等,受环境限制 Phase 1 先保证单测覆盖。

**手动验收清单**:
- [ ] 辅助模式:输问题 → 给卡片 → 执行 → 解读,闭环跑通
- [ ] Agent 模式:自动登录 + 搜索 + 诊断 + 结构化结论
- [ ] 只读命令自动执行;🟡 修改弹修改确认;🔴 高危弹红框 + 打勾 + 手敲命令
- [ ] 登错设备(提示符不符)自动 `q` 退出 + 中止
- [ ] 验证码只首次、输错可重试、超时不卡死
- [ ] 验证码不落盘(检查 DB / 日志无残留)

---

## 7. 落地节奏

**Phase 1(MVP — 做完即可真用起来)**:第 4.1~4.6 节全部六个模块。

**Phase 2(增强)**:本地设备清单管理 UI、诊断知识库可视化编辑、诊断报告导出、agent 多设备批量诊断。

**明确不做**:长连接心跳/重连、独立巨型模块、完整 auth 状态机、穷举厂商命令表(见 1.4)。

---

## 8. 风险点(诚实告知)

1. **堡垒机表格解析脆**:各家设备列表格式不同(编号/表格行/树形),正则可能漏。对策:正则可配 + agent 兜底"看输出"。
2. **设备提示符形态多样**:不止 `<>`/`[]`。对策:提示符正则可配,Phase 1 先内置用户文档里的 `<>`/`[]` 两种。
3. **AI 命令可能给错**:尤其小众设备。Command Gate **不校验命令对错**(只校验危险度),命令正确性靠 AI + 知识库 + 辅助模式下用户把关。
4. **首次配置成本**:堡垒机操作配置、厂商映射需人工核对一次。对策:内置 `docs/skills/SKILL.md` 的默认值(华为/山石映射、`q` 退出、`/` 搜索等),开箱即用,按需微调。

---

## 9. 接入点清单(文件级)

### 9.1 新增 — 渲染进程纯逻辑 service(`src/client/services/`)
- `command-gate.js` — 命令三层分类
- `device-output-handler.js` — 输出清洗 / 分页 / 完成检测
- `vendor-profiles.js` — 厂商元数据(单一来源)
- `vendor-detector.js` — 厂商识别(三来源)
- `netops-knowledge.js` — 用户可扩展知识库
- `bastion-device-router.js` — 单点系统设备路由(解析 / 校验 / 退出)

### 9.2 新增 — UI 组件(`src/client/components/`)
- `auth-prompt-dialog/`(`index.jsx` + `.styl`)— 验证码弹窗
- `command-confirm-dialog/`(`index.jsx` + `.styl`)— 命令确认(三种形态)
- `command-card/`(`index.jsx` + `.styl`)— 辅助模式命令卡片
- `diagnosis-result/`(`index.jsx` + `.styl`)— agent 结论卡片
- `terminal/auth-prompt-addon.js` — 终端验证码文本检测(或扩展 `command-tracker-addon.js`)

### 9.3 扩展 — 现有文件
- `src/client/components/ai/agent.js`:辅助模式建议逻辑、agent 结论格式、`buildAgentSystemPrompt` 注入厂商知识
- `src/client/components/ai/agent-tools.js`:`executeToolCall` 接 Command Gate;新增工具 `run_device_command` / `detect_vendor` / `bastion_search_device` / `bastion_login_device` / `bastion_back_to_list` / `bastion_switch_resource_group`
- `src/client/components/ai/ai-chat.jsx`:集成模式切换控件、命令卡片、结论卡片渲染

### 9.4 配置字段同步(新增持久化字段,三处必改)
- `src/app/common/bookmark-zod-schemas.js` + `src/client/components/bookmark-form/bookmark-schema.js`:加 `vendor` 字段、堡垒机「单点系统操作配置」字段
- `src/app/common/default-setting.js` / `config-default.js`:默认值(含验证码提示正则、Command Gate 严格度/危险词/白名单、单点系统操作默认配置)
- `src/app/migrate/`:若改变已有数据持久化结构,加迁移脚本

### 9.5 测试(`test/unit/`)
- `command-gate.spec.js`、`device-output-handler.spec.js`、`vendor-detector.spec.js`、`vendor-profiles.spec.js`、`bastion-device-router.spec.js`、`netops-knowledge.spec.js`

---

## 10. 数据模型与配置字段(草)

### 10.1 堡垒机书签新增「单点系统操作配置」
```js
bastionConfig: {
  searchPrefix: '/',          // 模糊搜索前缀
  exactPrefix: '\\',          // 精确搜索前缀
  exitKey: 'q',               // 退出设备键
  loginKey: 'Enter',          // 登录动作
  promptPattern: '^<(.+)>$',  // 设备提示符正则(校验资源名)
  statusLinePattern: '共 (\\d+) 行'  // 结果行数正则
}
```

### 10.2 Command Gate 设置
```js
commandGate: {
  strictness: 'standard',     // strict | standard | loose
  dangerVerbs: [],            // 用户自定义高危词(叠加厂商默认)
  whitelist: []               // 免确认命令
}
```

### 10.3 厂商元数据(见 4.4,内置于 `vendor-profiles.js`)
关键键:`label` / `detect` / `promptPatterns` / `pager` / `dangerVerbs` / `commonReadCommands` / `diagnoseGuide`。

---

## 附:与早期 11-Task 计划(`docs/ai-netops-plan.md`)的差异

| 早期假设 | 本设计修正 |
|----------|-----------|
| 单测用 Vitest | 用 `node --test` |
| 样式用 Less | 用 Stylus(`.styl`) |
| DB 用 better-sqlite3 | 用 Node 22 内置 `node:sqlite`(经 `lib/db.js` 路由) |
| SSH 逻辑在渲染进程 | 终端 I/O 经 Web Worker + WebSocket → 会话服务器;渲染进程只放纯逻辑 |
| 从零做 agent / 2FA / hop | 复用现有 `runAgentLoop` / `isLikely2FAPrompts` / `session-hop.js` |
| 独立 command-runner / output-cleaner / auth-interactor / bastion-tunnel 巨型模块 | 并入现有工具增强 + 纯逻辑 service;砍心跳/重连 |
| 穷举厂商命令表 | 靠 AI + 单一厂商元数据 |
