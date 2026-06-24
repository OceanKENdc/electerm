// 堡垒机会话解析(纯函数,无副作用,可独立单测)。
//
// 堡垒机(单点系统)是跑在一条 SSH 连接内的文本菜单程序(见 docs/skills/SKILL.md):
//   - 菜单态:底部状态栏 `[用户名]请输入 :` + 设备表 + `共 N 行 X/Y`
//   - 设备态:登录后设备命令行提示符(华为 <> / [],或 name# / name>)
// 本模块只做"看一眼输出判断当前在哪一态 / 解析关键信息",不碰终端、不碰 store。
// 解析逻辑刻意脆弱容忍——失败一律返回 null / 降级态,调用方据此走安全分支(如登错即 q 退出)。
import { stripAnsi } from './device-output-handler.mjs'

// 菜单态提示符:[蔡旭]请输入 :  (英文方括号 + 用户名 + "请输入" + 英文冒号,冒号前可有空格)
export const FORTRESS_MENU_RE = /\[\S+\]\s*请输入\s*:/

// 搜索结果状态栏:共 3659 行 1/175  →  组1=命中行数 组2=当前位置 组3=总条数
export const SEARCH_RESULT_RE = /共\s*(\d+)\s*行\s*(\d+)\s*\/\s*(\d+)/

// 设备命令行提示符全局形态:<name> / [name] / name# / name>  (覆盖所有厂商)
//   组1/组2(<> / [])仅华为用;组3(name# / name>)山石/思科/中兴/烽火共用,无法仅凭形态区分厂商。
//   注意:严格版要求提示符独占整行(^...$),供 detectSessionState 使用以避免误伤含 >/# 的普通输出。
export const DEVICE_PROMPT_RE = /^<([^>]+)>$|^\[([^\]]+)\]$|^([^\s>#]+)[#>]$/

// 污染行后备正则(仅 detectAndExtractDevicePrompt 用,绝不用于 detectSessionState——否则 [蔡旭]请输入 :
// 等菜单态也会被组5/组6匹配)。name 收紧到 [A-Za-z0-9._-]{3,}(排除中文/特殊符号/短误伤)。
// 组1<name>组2尾随 | 组3[name]组4尾随 | 组5 name 组6 分隔符(#/>) 组7 尾随。
// 把分隔符单独成组:污染轮据此重构出"纯净提示符" rawPromptLine,尾随内容只进 pollutedTail
// (下游 detectVendor 用 ^...$ 锚定 promptPatterns,带尾随会失配 → 厂商识别退化)。
export const DEVICE_PROMPT_POLLUTED_RE =
  /^<([A-Za-z0-9._-]{3,})>([^\n]*)$|^\[([A-Za-z0-9._-]{3,})\]([^\n]*)$|^([A-Za-z0-9._-]{3,})([#>])([^\n]*)$/

// 解析搜索结果状态栏 → { totalRows, currentRow, totalPages, isUnique }
//   无状态栏 → totalRows=0(调用方据此判断"无匹配")。
//   isUnique = totalRows===1(唯一命中时 AI 可自动 Enter 登录)。
export function parseSearchResult (raw) {
  const m = SEARCH_RESULT_RE.exec(stripAnsi(raw))
  if (!m) {
    return { totalRows: 0, currentRow: 0, totalPages: 0, isUnique: false }
  }
  const totalRows = parseInt(m[1], 10)
  return {
    totalRows,
    currentRow: parseInt(m[2], 10),
    totalPages: parseInt(m[3], 10),
    isUnique: totalRows === 1
  }
}

// 尽力解析搜索结果表格里含 keyword 的那一行 → { resourceName, resourceType } 或 null(降级)。
//   期望列序:[智能网管IP, 原始IP, 资源名称, 资源类型, 备注?]
//   curses 表格列用多空格对齐;解析脆弱,列数不足 4 或找不到含 keyword 的行 → 返回 null,调用方降级。
export function parseSearchResultRow (raw, keyword) {
  if (!keyword) {
    return null
  }
  const cleaned = stripAnsi(raw)
  const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean)
  // 找包含 keyword 的行(大小写无关:用户常输小写设备名/关键字,表格里是大写)
  const kw = keyword.toLowerCase()
  const hit = lines.find(l => l.toLowerCase().includes(kw))
  if (!hit) {
    return null
  }
  // 按两个以上连续空格切列
  const cols = hit.split(/\s{2,}/).map(c => c.trim()).filter(Boolean)
  // 严格验证列数必须大于等于4，否则返回null
  if (cols.length < 4) {
    return null
  }
  // 严格验证IP列格式(至少包含数字和点)
  const ipPattern = /^\d+\.\d+\.\d+\.\d+$/
  if (!ipPattern.test(cols[0])) {
    return null
  }
  // 严格验证原始IP列格式(同上)
  if (!ipPattern.test(cols[1])) {
    return null
  }
  return {
    resourceName: cols[2] || '',
    resourceType: cols[3] || ''
  }
}

// 从后往前找首条命中设备提示符形态的行 → { found, promptName, rawPromptLine, vendorHint, polluted, pollutedTail }。
//   vendorHint:<> / [] 形态 → 'huawei'(华为特有);name# / name> 形态 → null(形态无法定厂商)。
//   两轮匹配:第一轮严格独占行(优先,供 detectSessionState 同语义);第二轮污染兜底(只扫末 3 行,
//   name 字符集收紧,容忍回显粘连如 <设备名>/show clock)。污染轮绝不用于 detectSessionState。
export function detectAndExtractDevicePrompt (raw) {
  const lines = stripAnsi(raw).split('\n').map(l => l.trim()).filter(Boolean)
  // 第一轮:严格独占行(原有逻辑)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    const m = DEVICE_PROMPT_RE.exec(line)
    if (m) {
      const promptName = m[1] || m[2] || m[3] || ''
      const vendorHint = (m[1] || m[2]) ? 'huawei' : null
      return { found: true, promptName, rawPromptLine: line, vendorHint, polluted: false, pollutedTail: '' }
    }
  }
  // 第二轮:污染行兜底(只扫末 3 行,降低普通输出误伤概率)
  const tailLines = lines.slice(-3)
  for (let i = tailLines.length - 1; i >= 0; i--) {
    const line = tailLines[i]
    const m = DEVICE_PROMPT_POLLUTED_RE.exec(line)
    if (m) {
      const promptName = m[1] || m[3] || m[5] || ''
      const tail = m[2] || m[4] || m[7] || ''
      const vendorHint = (m[1] || m[3]) ? 'huawei' : null
      // 纯净化 rawPromptLine:只保留提示符本体(<name> / [name] / name#),尾随内容丢弃。
      // 污染行如 <设备名>/show clock 原样传入 detectVendor 会因 ^...$ 锚定失配 → 厂商退化 null。
      const rawPromptLine = m[1] ? '<' + m[1] + '>' : m[3] ? '[' + m[3] + ']' : m[5] + m[6]
      return { found: true, promptName, rawPromptLine, vendorHint, polluted: true, pollutedTail: tail }
    }
  }
  return { found: false, promptName: '', rawPromptLine: '', vendorHint: null, polluted: false, pollutedTail: '' }
}

// 判断当前处于堡垒机会话的哪一态。
//   末几行命中菜单提示符 → 'fortress_menu'(覆盖退出设备回菜单场景)
//   任一行命中设备提示符 → 'device_session'
//   否则 → 'unknown'
//   菜单态优先于设备态:同时出现时(如登录过渡期残留)以菜单为准,避免误判。
export function detectSessionState (raw) {
  const cleaned = stripAnsi(raw)
  const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean)
  if (!lines.length) {
    return 'unknown'
  }
  const tail = lines.slice(-5).join('\n')
  if (FORTRESS_MENU_RE.test(tail)) {
    return 'fortress_menu'
  }
  if (lines.some(l => DEVICE_PROMPT_RE.test(l))) {
    return 'device_session'
  }
  return 'unknown'
}

// === 改密/二次密码/验证码交互态检测 ===
// 交互式提示必出现在光标附近(末尾几行),只看 tail 能避开命令输出正文里偶现的
// password/token 字样误伤。
const PASSWORD_TAIL_LINES = 8

// 改密流程(最危险:命令会被当密码提交 → 改错密码/锁死设备)。优先级最高。
const CHANGE_PASSWORD_RE = /请(输入|再输入)(原|新)密码|原密码|新密码|[Oo]riginal\s+[Pp]assword|[Oo]ld\s+[Pp]assword|[Nn]ew\s+[Pp]assword|[Rr]e-?[Ee]nter|[Cc]onfirm\s+[Pp]assword|[Pp]assword\s+[Cc]hange/
// 二次密码登录(交互提示必在末行)。
const PASSWORD_LOGIN_RE = /[Pp]assword\s*[:：]|口令\s*[:：]|密码\s*[:：]/
// 验证码 / 动态口令。
const VERIFICATION_RE = /验证码|动态(密码|口令)|[Vv]erification\s*[Cc]ode|[Cc]aptcha/

// 检测 buffer 是否处于改密 / 二次密码 / 验证码交互态 → { found, kind }。
//   found=false = 正常(末尾是命令行提示符或无密码特征,可继续操作)。
//   kind: 'change_password'(改密) | 'verification'(验证码) | 'password'(二次密码登录)。
//   安全用途:connect_device 登录后若命中 → 立即中止,绝不发关分页/后续命令
//   (否则命令会被当密码提交进改密框,有改错密码、锁死设备的风险)。
export function detectPasswordPrompt (raw) {
  const cleaned = stripAnsi(String(raw == null ? '' : raw))
  const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean)
  if (!lines.length) {
    return { found: false, kind: '' }
  }
  const tail = lines.slice(-PASSWORD_TAIL_LINES).join('\n')
  if (CHANGE_PASSWORD_RE.test(tail)) {
    return { found: true, kind: 'change_password' }
  }
  if (VERIFICATION_RE.test(tail)) {
    return { found: true, kind: 'verification' }
  }
  // 二次密码登录:交互提示必在最后一行,只看末行以降低误伤。
  if (PASSWORD_LOGIN_RE.test(lines[lines.length - 1])) {
    return { found: true, kind: 'password' }
  }
  return { found: false, kind: '' }
}

// 设备名核对(安全红线):期望名 expectedName 与实际提示符 promptName 是否匹配。
//   规则:大小写无关完全相等,或「较短一方 ≥ 5 字符 且 为另一方以非字母数字为边界的子串」。
//   边界要求:shorter 在 longer 中出现处的前后字符须为非字母数字(或字符串首/尾),
//   用以区分 'NE40E' vs 'NE40E2'(粘连,分隔符是数字 → 不匹配→判登错)这类情形。
//   已知局限:纯文本启发式无法区分同系列前缀 token 设备(如 NE40E vs NE40E-BACKUP,
//   两者以 '-' 分隔,会判匹配)——调用方对过短期望名应另行降级(见 device-session.js)。
export function nameMatches (expected, actual) {
  const a = String(expected == null ? '' : expected).trim().toUpperCase()
  const b = String(actual == null ? '' : actual).trim().toUpperCase()
  if (!a || !b) {
    return false
  }
  if (a === b) {
    return true
  }
  const shorter = a.length <= b.length ? a : b
  const longer = a.length <= b.length ? b : a
  // 较短一方 < 5 字符:子串匹配过松易误伤同前缀设备,直接判不匹配(由调用方决定降级或中止)
  if (shorter.length < 5) {
    return false
  }
  const idx = longer.indexOf(shorter)
  if (idx === -1) {
    return false
  }
  // 边界:shorter 前后字符须非字母数字(或位于 longer 首尾)
  const before = idx > 0 ? longer[idx - 1] : ''
  const afterChar = (idx + shorter.length) < longer.length ? longer[idx + shorter.length] : ''
  const isBoundary = ch => ch === '' || !/[A-Z0-9]/.test(ch)
  return isBoundary(before) && isBoundary(afterChar)
}
