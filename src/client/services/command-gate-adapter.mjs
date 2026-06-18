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
