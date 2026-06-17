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

// 危险词边界匹配:用 negative lookbehind/lookahead 排除 word 字符和连字符,比 \b 更严格。
// 网络设备命令含大量连字符(running-config / startup-config / reboot-host),
// 而 \b 在连字符处会触发,导致误命中。本规则确保:
//  - "show running-config" 不误命中修改词 config(前面是 -)
//  - "display current-configuration" 不误命中 config(后面接字母)
//  - "ping reboot-host" 不误命中 reboot(后面是 -)
//  - "undo shutdown" / "shutdown" 等正常命中
function matchVerb (cmdLower, verb) {
  const v = String(verb).toLowerCase()
  const re = new RegExp(`(?<![\\w-])${escapeRegExp(v)}(?![\\w-])`)
  return re.test(cmdLower)
}

function escapeRegExp (s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
