// thinking 策略 — 纯函数,无副作用,可独立单测。
// 决定本轮 LLM 调用是否开启 qwen3 thinking 模式,按操作复杂度兼容速度与推理强度。
import { getVendorProfile } from './vendor-profiles.mjs'

// assist 模式下判断"复杂"的关键词(用户 prompt 含这些 → 开思考)
const COMPLEX_KEYWORDS = /排查|诊断|为什么|故障|分析|定位|不通|丢包|宕机|down|环路|光功率|邻居/i

// 排除项:命令前缀匹配后,若下一 token 是已知非诊断子命令,则不视为 diagnose
const NON_DIAGNOSE_SUBS = ['brief', 'description', 'summary', 'status']

// 判断某命令是否属于当前厂商的 diagnose 场景(排查类命令,推理深度要求高)
export function isDiagnoseCommand (command, vendorKey) {
  const profile = getVendorProfile(vendorKey)
  if (!profile) return false
  const c = profile.commonReadCommands
  const cmds = Array.isArray(c) ? c : (c.diagnose || [])
  const cmdLower = String(command || '').toLowerCase().trim()
  return cmds.some(dc => {
    // 取命令前缀(去掉 |include 和 <占位符>,如 "display ospf peer" / "show ip ospf neighbor")
    const dcStr = String(dc)
    const base = dcStr.split('|')[0].split('<')[0].trim().toLowerCase()
    if (!base) return false
    if (!cmdLower.startsWith(base)) return false
    // 原始模板含 < 或 | 说明 base 仅是前缀,需要后续 token 才能归为诊断;
    // 原始模板是精确命令(无 < 无 |)则 base 精确匹配即可。
    const isPrefix = dcStr.includes('<') || dcStr.includes('|')
    if (isPrefix) {
      const rest = cmdLower.slice(base.length).trim()
      const nextToken = rest.split(/\s/)[0]
      if (!nextToken) return false
      if (NON_DIAGNOSE_SUBS.includes(nextToken)) return false
    }
    return true
  })
}

/**
 * 决定本轮 LLM 调用是否开启 thinking
 *
 * 策略:
 *   - force_on/force_off 兜底总开关优先
 *   - diagnose 模式全程开(多步自主排查,需深度推理)
 *   - ask 模式全程关(快问快答)
 *   - assist 智能判断:
 *       上一轮命令涉及修改/高危(危险) → 开
 *       上一轮命令属于厂商 diagnose 场景(排查类) → 开
 *       用户 prompt 含排查/故障等复杂关键词 → 开
 *       否则 → 关
 *
 * 时序说明:thinking 是 per-LLM-call,命令在 LLM 生成后才有;
 * 故用上一轮 gate.level / command 做反馈式调整(首轮靠 mode + prompt 关键词)。
 *
 * @param {object} opts
 * @param {string}  opts.mode          - ask/assist/diagnose
 * @param {string}  opts.setting       - thinkingModeAI: auto(默认)/force_on/force_off
 * @param {string|null} opts.lastGateLevel - 上一轮 toolCall 的 gate.level(read_only/modify/high_risk),首轮为 null
 * @param {string}  opts.promptText    - 用户原始 prompt(用于 assist 关键词判断)
 * @param {string|null} opts.lastCommand  - 上一轮执行的命令(用于 diagnose 场景判断)
 * @param {string|null} opts.vendorKey    - 当前厂商 key
 * @returns {boolean}
 */
export function decideThinking ({ mode, setting = 'auto', lastGateLevel = null, promptText = '', lastCommand = null, vendorKey = null } = {}) {
  // 1. 用户兜底总开关优先
  if (setting === 'force_on') return true
  if (setting === 'force_off') return false

  // 2. auto 策略:按模式粗分
  if (mode === 'diagnose') return true
  if (mode === 'ask') return false

  // 3. assist 智能判断
  if (lastGateLevel === 'modify' || lastGateLevel === 'high_risk') return true
  if (lastCommand && isDiagnoseCommand(lastCommand, vendorKey)) return true
  if (promptText && COMPLEX_KEYWORDS.test(promptText)) return true
  return false
}
