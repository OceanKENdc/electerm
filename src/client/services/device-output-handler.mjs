// ANSI 转义 + \r:CSI 序列、单字符转义、回车
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[A-Za-z]|\x1b[\]()][0-9;]*[A-Za-z]|\x1b[=>]|\r/g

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

// 去掉提示符行(纯提示符丢弃,提示符+命令回显则去掉前缀保留命令)
export function stripPrompt (text, promptPatterns = []) {
  const lines = String(text == null ? '' : text).split('\n')
  const filtered = lines.map(line => {
    const trimmed = line.trim()
    if (!trimmed) {
      return null // 去掉纯空行
    }
    // 先用原始正则检测整行是否为纯提示符
    const isPrompt = promptPatterns.some(re => re.test(trimmed))
    if (isPrompt) {
      return null // 纯提示符行丢弃
    }
    // 再用去尾部锚定的正则提取行首提示符前缀,保留命令回显
    for (const re of promptPatterns) {
      const prefixRe = new RegExp(re.source.replace(/\$$/, ''))
      const m = trimmed.match(prefixRe)
      if (m) {
        return trimmed.slice(m[0].length).trim() || null
      }
    }
    return trimmed
  }).filter(l => l != null)
  return filtered.join('\n').trim()
}

// 按本次命令回显截断:从后往前找"命令回显行"(trim 后等于 command),丢弃它之前的
// buffer 历史(终端 buffer 会累积登录 banner + 上一条命令的残留输出,只保留本次命令之后)。
// 找不到回显行 → 不截断(降级,原样返回,避免误丢有效输出)。
function truncateToCommand (text, command) {
  if (!command) {
    return text
  }
  const lines = text.split('\n')
  const cmd = command.trim()
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim() === cmd) {
      return lines.slice(i + 1).join('\n')
    }
  }
  return text
}

// 完整清洗管道:stripAnsi → stripPager → stripPrompt → 按本次命令截断历史
export function cleanOutput (text, promptPatterns = [], command = '') {
  const cleaned = stripPrompt(stripPager(stripAnsi(text)), promptPatterns)
  return truncateToCommand(cleaned, command)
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
