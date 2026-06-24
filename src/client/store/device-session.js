// 设备会话 mixin:让 AI 通过堡垒机(单点系统)半自动登录网络设备、执行运维命令、安全退出。
//
// 堡垒机是跑在一条 SSH 连接内的文本菜单程序(见 docs/skills/SKILL.md):
//   菜单态 `[用户名]请输入 :`  →  搜索 `/keyword` + Enter  →  设备命令行态  →  `q` 回菜单
// 本 mixin 把这条状态机暴露为三个工具方法:
//   - mcpConnectDevice    半自动登录驱动(搜索→唯一命中自动 Enter→提示符核对→关分页)。多结果歧义时暂停让人手选。
//   - mcpRunDeviceCommand 设备上执行命令(Gate 在 agent.js 层已拦截,此处只执行 + 清洗输出)。
//   - mcpDisconnectDevice 发 q 退出设备,重置上下文回菜单态。
//
// 设备上下文挂在 tab.deviceSession(动态挂载,纯数据,不含密码/验证码)。
// 安全红线:登录后核对提示符名与目标,不匹配立即 q 退出并中止,绝不在错设备上执行命令。
import {
  parseSearchResult,
  parseSearchResultRow,
  detectAndExtractDevicePrompt,
  detectSessionState,
  detectPasswordPrompt,
  nameMatches
} from '../services/fortress-session.mjs'
import { detectVendor } from '../services/vendor-detector.mjs'
import { cleanOutput, detectCompletion } from '../services/device-output-handler.mjs'

// 结构化设备错误:errorCode 给 AI 机读决策,message 给人读,context 附加终端状态。
export function makeDeviceError (code, message, context = {}) {
  return Object.assign(new Error(message), {
    deviceError: { code, message, ...context }
  })
}

// 退出/初始时的空态(菜单态)。
export function createEmptyDeviceSession () {
  return {
    sessionState: 'fortress_menu',
    searchTarget: '',
    searchResult: { totalRows: 0, currentRow: 0, totalPages: 0, isUnique: false },
    deviceName: '',
    expectedName: '',
    resourceType: '',
    vendorKey: '',
    vendorLabel: '',
    promptPatterns: [],
    pager: '',
    deviceNameUnchecked: false,
    loginTimestamp: 0,
    lastCommandTimestamp: 0
  }
}

// 把 detectVendor 结果写进设备上下文(vendorKey/vendorLabel/promptPatterns/pager)。
function applyVendor (ds, vendor) {
  ds.vendorKey = vendor.vendorKey || ''
  if (vendor.profile) {
    ds.vendorLabel = vendor.profile.label || ''
    // 浅拷贝正则数组,避免响应式代理污染 vendor-profiles 模块级常量
    ds.promptPatterns = (vendor.profile.promptPatterns || []).slice()
    ds.pager = typeof vendor.profile.pager === 'string' ? vendor.profile.pager : ''
  }
}

export default Store => {
  // 半自动登录:搜索 → 唯一命中自动 Enter → 提示符核对 → 厂商识别 → 关分页。
  // 多结果 → needManualSelection(让用户手动选,不自动 Enter)。
  Store.prototype.mcpConnectDevice = async function (args) {
    const { store } = window
    const tabId = args.tabId || store.activeTabId
    if (!tabId) {
      throw new Error('No active terminal')
    }
    const tab = store.tabs.find(t => t.id === tabId)
    if (!tab) {
      throw new Error('Tab not found: ' + tabId)
    }
    const keyword = args.keyword
    if (!keyword) {
      throw new Error('connect_device 需要 keyword(设备 IP 或名称)')
    }

    if (tab.deviceSession && tab.deviceSession.sessionState === 'device_session') {
      throw new Error('已在设备会话,请先 disconnect_device 退出当前设备')
    }

    // L3: 入口前置探测——JS 对象可能是脏的(上次失败没退干净),核对终端真实态
    // 与上方"JS 知道在设备态则报错"互补:那条管"JS 知道",此处管"JS 不知道但终端其实在"
    if (!tab.deviceSession || tab.deviceSession.sessionState !== 'device_session') {
      const preStatus = store.mcpGetTerminalStatus({ tabId })
      const prePw = detectPasswordPrompt(preStatus.output)
      if (prePw.found) {
        throw makeDeviceError('need_password',
          '安全中止:当前终端处于改密/密码交互态,请人工处理后再 connect_device(AI 不会自动代填密码)',
          { passwordKind: prePw.kind })
      }
      if (detectSessionState(preStatus.output) === 'device_session') {
        // JS 空态但终端在设备态(上次失败没退干净)→ 先 q 退出对齐,绝不盲发 /keyword 到设备命令行
        store.mcpSendTerminalCommand({ command: 'q', tabId, inputOnly: false })
        await store.mcpWaitForTerminalIdle({ tabId, timeout: 8000, minWait: 2000, lines: 30 })
      }
    }

    // 挂初始上下文(后续全程操作代理对象,改动触发响应式)
    tab.deviceSession = createEmptyDeviceSession()
    const ds = tab.deviceSession
    ds.searchTarget = keyword

    // 发搜索 /keyword + 回车
    store.mcpSendTerminalCommand({ command: '/' + keyword, tabId, inputOnly: false })
    const searchIdle = await store.mcpWaitForTerminalIdle({ tabId, timeout: 10000, minWait: 1500, lines: 50 })
    const searchResult = parseSearchResult(searchIdle.output)
    ds.searchResult = searchResult

    if (searchResult.totalRows === 0) {
      throw makeDeviceError('search_no_match', '搜索 "' + keyword + '" 无匹配,请确认设备 IP/名称或当前资源组', { keyword })
    }

    // 多结果歧义 → 暂停,让人手动选(AI 不自动 Enter)
    if (!searchResult.isUnique) {
      return {
        success: false,
        needManualSelection: true,
        errorCode: 'need_manual_selection',
        totalRows: searchResult.totalRows,
        sessionState: 'fortress_menu',
        message: `搜索到 ${searchResult.totalRows} 条结果,无法自动确定唯一目标。请在终端用方向键选择目标设备并按 Enter 登录;登录成功后直接让我执行命令(我会自动恢复设备上下文)。`
      }
    }

    // 唯一命中:尽力解析资源名/类型(解析不出则用 args.deviceName 兜底,再不行留空走"未核对"分支)
    const row = parseSearchResultRow(searchIdle.output, keyword)
    let expectedName = ''
    if (row) {
      expectedName = row.resourceName
      ds.resourceType = row.resourceType
    }
    if (!expectedName) {
      expectedName = args.deviceName || ''
    }
    if (!ds.resourceType && args.resourceType) {
      ds.resourceType = args.resourceType
    }
    ds.expectedName = expectedName

    // Enter 登录(空命令 + 回车)
    store.mcpSendTerminalCommand({ command: '', tabId, inputOnly: false })
    // L5: handlePager=true → 若 banner 触发 --More--,自动发空格续读直到翻完
    const loginIdle = await store.mcpWaitForTerminalIdle({ tabId, timeout: 25000, minWait: 3000, lines: 300, handlePager: true })
    // L1: idle 可能因 4s debounce 提前返回(提示符还没进 buffer),补偿轮询直到提示符出现或真超时
    const { promptInfo: p1, output: l1Output } = await store.mcpWaitForDevicePrompt({ tabId, idleResult: loginIdle, timeout: 8000 })
    let promptInfo = p1
    let loginOutput = l1Output
    if (!promptInfo.found) {
      const status = store.mcpGetTerminalStatus({ tabId })
      if (status.hasPasswordPrompt) {
        throw makeDeviceError('need_password', '设备登录需要密码/验证码,请在终端手动输入完成登录', { hasPasswordPrompt: true })
      }
      // L2: 核对终端真实态。L1 补偿轮询已尽力,但提示符仍没进输出→区分"真未登录"vs"检测漏判"
      const state = detectSessionState(loginOutput)
      if (state === 'device_session') {
        // 终端确在设备态(检测漏判)→ 上下文恢复,不发 q(避免误退已登录设备)
        // L1 返回后终端可能又输出了提示符 → 读最新末 20 行快照再试 detectAndExtractDevicePrompt
        // (此前对 L1 旧 output 重跑是死代码:同一份输出,纯函数结果恒定,found 必为 false)
        loginOutput = store.mcpGetTerminalStatus({ tabId }).output
        // 红线:恢复路径同样过改密态拦截(用最新快照)
        const pwPrompt2 = detectPasswordPrompt(loginOutput)
        if (pwPrompt2.found) {
          tab.deviceSession = createEmptyDeviceSession()
          throw makeDeviceError('need_password', '安全中止:设备登录后处于改密/密码交互态,请人工处理后再 connect_device(AI 不会自动代填密码)', { passwordKind: pwPrompt2.kind })
        }
        const recovered = detectAndExtractDevicePrompt(loginOutput)
        if (recovered.found) {
          promptInfo = recovered // 赋值后 fallthrough 到设备名核对
        } else {
          throw makeDeviceError('prompt_not_detected',
            '已进入设备态但无法解析提示符(厂商形态可能未覆盖)。请在终端核对当前设备,或手动退出后重试。未自动发 q(避免误退已登录设备)。',
            { sessionState: 'device_session', connectionAlive: status.connectionAlive })
        }
      } else {
        // 真不是设备态 → 发 q 清理现场
        store.mcpSendTerminalCommand({ command: 'q', tabId, inputOnly: false })
        await store.mcpWaitForTerminalIdle({ tabId, timeout: 5000, minWait: 2000, lines: 20 })
        tab.deviceSession = createEmptyDeviceSession()
        throw makeDeviceError('prompt_not_detected', '未检测到设备命令行提示符,登录可能未成功(等待超时)。已发送 q 重置到堡垒机菜单态,可用相同设备名/IP 重试 1 次。', { connectionAlive: status.connectionAlive })
      }
    }

    // === 改密/二次密码/验证码态安全拦截(红线) ===
    // 即使检测到了设备提示符,若 buffer 末尾是改密/密码/验证码提示,说明设备实际处于
    // 非命令行交互态。此时绝不能继续——关分页命令、后续运维命令都会被当密码提交进改密框,
    // 有改错密码、锁死设备的风险。不自动发 q(改密态 q 也可能被当输入),直接重置上下文中止。
    const pwPrompt = detectPasswordPrompt(loginOutput)
    if (pwPrompt.found) {
      tab.deviceSession = createEmptyDeviceSession()
      const kindText = pwPrompt.kind === 'change_password'
        ? '修改密码'
        : pwPrompt.kind === 'verification'
          ? '输入验证码'
          : '输入二次密码'
      throw makeDeviceError('need_password',
        `安全中止:设备登录后要求${kindText}(终端处于非命令行交互态)。请人工在终端完成${kindText}后再重新 connect_device。AI 绝不自动代填密码(命令会被当密码提交,有改错密码/锁死设备风险)。`,
        { passwordKind: pwPrompt.kind }
      )
    }

    // === 设备名安全核对(红线) ===
    ds.deviceName = promptInfo.promptName
    if (expectedName) {
      // 期望名过短(<5字符):nameMatches 子串匹配过松易误伤同前缀设备 → 降级"未核对",
      // 让 AI 复述确认,不直接判登错(短名匹配可信度低,宁可问人也不要误退/误执行)
      if (expectedName.trim().length < 5) {
        ds.deviceNameUnchecked = true
      } else if (!nameMatches(expectedName, promptInfo.promptName)) {
        // 登错 → 立即 q 退出 + 重置 + 中止(绝不在错设备上执行命令)
        store.mcpSendTerminalCommand({ command: 'q', tabId, inputOnly: false })
        await store.mcpWaitForTerminalIdle({ tabId, timeout: 5000, minWait: 2000, lines: 20 })
        tab.deviceSession = createEmptyDeviceSession()
        throw makeDeviceError('device_mismatch',
          `安全中止:登录后设备提示符名为 "${promptInfo.promptName}",与目标 "${expectedName}" 不匹配,已自动退出(q)。请确认目标设备。`,
          { promptName: promptInfo.promptName, expectedName }
        )
      } else {
        ds.deviceNameUnchecked = false
      }
    } else {
      // 无期望名:只确认进入了设备提示符形态,名字未经严格核对 → AI 需向用户复述确认
      ds.deviceNameUnchecked = true
    }

    // 厂商识别(优先 resourceType,其次提示符形态+版本关键字)
    // versionOutput 取登录 idle 输出末段(含登录 banner/版本信息),增强识别准确率
    applyVendor(ds, detectVendor({
      resourceType: ds.resourceType || args.resourceType,
      prompt: promptInfo.rawPromptLine,
      versionOutput: loginOutput.slice(-500)
    }))

    ds.sessionState = 'device_session'
    ds.loginTimestamp = Date.now()

    // 关分页(登录后优先发,避免后续 --More-- 卡住 idle 检测)
    if (ds.pager) {
      store.mcpSendTerminalCommand({ command: ds.pager, tabId, inputOnly: false })
      await store.mcpWaitForTerminalIdle({ tabId, timeout: 8000, minWait: 1500, lines: 30 })
    }

    return {
      success: true,
      deviceName: ds.deviceName,
      vendorKey: ds.vendorKey,
      vendorLabel: ds.vendorLabel,
      deviceNameUnchecked: ds.deviceNameUnchecked,
      sessionState: 'device_session',
      message: ds.deviceNameUnchecked
        ? `已登录设备(提示符:${ds.deviceName})。⚠ 设备名未能严格核对,执行命令前请先向用户复述该设备名请其确认。${ds.vendorLabel ? '厂商:' + ds.vendorLabel : ''}`
        : `已登录设备 ${ds.deviceName}${ds.vendorLabel ? '(' + ds.vendorLabel + ')' : ''}`
    }
  }

  // L1: idle 时序补偿——mcpWaitForTerminalIdle 可能因 4s debounce 提前返回(提示符还没进 buffer),
  // 此方法做补偿轮询,直到提示符出现或真超时。不改 tab.jsx 全局 4s 阈值。
  Store.prototype.mcpWaitForDevicePrompt = async function ({ tabId, idleResult, timeout = 8000 }) {
    const { store } = window
    let promptInfo = detectAndExtractDevicePrompt(idleResult.output)
    if (promptInfo.found || idleResult.timedOut) {
      return { promptInfo, output: idleResult.output, waited: 0 }
    }
    // idle 提前返回但非真超时 → 短轮询等提示符真正进 buffer
    const start = Date.now()
    let output = idleResult.output
    while (Date.now() - start < timeout) {
      await new Promise(resolve => setTimeout(resolve, 400))
      const s = store.mcpGetTerminalStatus({ tabId }) // 只读末 20 行,无副作用
      output = s.output
      promptInfo = detectAndExtractDevicePrompt(s.output)
      if (promptInfo.found) {
        return { promptInfo, output, waited: Date.now() - start }
      }
    }
    return { promptInfo, output, waited: Date.now() - start }
  }

  // 在已登录设备上执行命令。Gate 在 agent.js 层已拦截分类,此处只执行 + 清洗输出。
  // 若无上下文但终端确在设备态(用户手动登录),自动回退检测并重建上下文。
  Store.prototype.mcpRunDeviceCommand = async function (args) {
    const { store } = window
    const tabId = args.tabId || store.activeTabId
    if (!tabId) {
      throw new Error('No active terminal')
    }
    const tab = store.tabs.find(t => t.id === tabId)
    if (!tab) {
      throw new Error('Tab not found: ' + tabId)
    }
    const command = args.command
    if (!command) {
      throw new Error('run_device_command 需要 command')
    }

    let ds = tab.deviceSession
    if (!ds || ds.sessionState !== 'device_session') {
      // 回退检测:探测终端当前态
      const status = store.mcpGetTerminalStatus({ tabId })
      // 改密态拦截:用户手动登录到改密态时,AI 恢复上下文同样会误判,先拦
      const pwPrompt = detectPasswordPrompt(status.output)
      if (pwPrompt.found) {
        throw makeDeviceError('need_password', '安全中止:当前终端处于改密/密码交互态,请人工处理后再操作(AI 不会自动代填密码)', { passwordKind: pwPrompt.kind })
      }
      const state = detectSessionState(status.output)
      if (state !== 'device_session') {
        throw makeDeviceError('prompt_not_detected', '当前不在设备命令行会话,请先 connect_device 登录设备', { currentState: state })
      }
      // 自动重建上下文(处理用户手动登录后 AI 恢复)
      const promptInfo = detectAndExtractDevicePrompt(status.output)
      tab.deviceSession = createEmptyDeviceSession()
      ds = tab.deviceSession
      ds.sessionState = 'device_session'
      ds.deviceName = promptInfo.promptName
      ds.deviceNameUnchecked = true
      applyVendor(ds, detectVendor({ prompt: promptInfo.rawPromptLine }))
      ds.loginTimestamp = Date.now()
    }

    store.mcpSendTerminalCommand({ command, tabId, inputOnly: false })
    ds.lastCommandTimestamp = Date.now()

    // L6: handlePager=true → 命令输出触发 --More-- 时自动续读;lines:300 与登录一致
    const idle = await store.mcpWaitForTerminalIdle({ tabId, timeout: 30000, lines: 300, handlePager: true })
    const cleaned = cleanOutput(idle.output, ds.promptPatterns, command)

    // L6: 超时时用 detectCompletion 区分"输出可能翻完"vs"卡在交互命令"
    // errorCode 保持 command_timeout(与 agent.js system prompt / SUGGESTED_ACTION 表对齐),
    // 用 outputComplete 字段承载 L6 区分意图(AI 据此决定是否采纳现有输出而非重试)
    const completion = idle.timedOut ? detectCompletion(idle.output, ds.promptPatterns) : null

    return {
      success: !idle.timedOut,
      output: cleaned,
      lineCount: idle.lineCount,
      timedOut: idle.timedOut,
      errorCode: idle.timedOut ? 'command_timeout' : null,
      outputComplete: idle.timedOut ? !!(completion && completion.completed) : null,
      deviceName: ds.deviceName,
      vendorKey: ds.vendorKey,
      deviceNameUnchecked: ds.deviceNameUnchecked,
      sessionState: 'device_session'
    }
  }

  // 退出设备:发 q(堡垒机约定,不用 exit/quit/logout),重置上下文回菜单态。
  Store.prototype.mcpDisconnectDevice = async function (args) {
    const { store } = window
    const tabId = args.tabId || store.activeTabId
    if (!tabId) {
      throw new Error('No active terminal')
    }
    const tab = store.tabs.find(t => t.id === tabId)
    if (!tab) {
      throw new Error('Tab not found: ' + tabId)
    }

    const ds = tab.deviceSession
    if (!ds || ds.sessionState !== 'device_session') {
      tab.deviceSession = createEmptyDeviceSession()
      return { success: true, message: '当前不在设备会话(设备上下文已重置)' }
    }

    const deviceName = ds.deviceName
    store.mcpSendTerminalCommand({ command: 'q', tabId, inputOnly: false })
    await store.mcpWaitForTerminalIdle({ tabId, timeout: 8000, minWait: 2000, lines: 30 })
    tab.deviceSession = createEmptyDeviceSession()
    return {
      success: true,
      message: `已退出设备 ${deviceName},返回堡垒机菜单(已发送 q)`
    }
  }
}
