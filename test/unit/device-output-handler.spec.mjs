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
    assert.ok(!out.includes('\x1b'))
    assert.ok(!/more/i.test(out))
    assert.ok(!/<NE40E>/.test(out))
    assert.ok(out.includes('CPU: 50%'))
  })

  test('cleanOutput 传 command 时按命令回显截断之前的历史', () => {
    // 真实场景:buffer 累积了登录 banner + 上一条命令(display version)的输出,
    // 本次执行 system-view,应只保留 system-view 回显之后的内容。
    const raw = [
      'Last login: Thu Jun 18 14:55:29 2026 from 133.58.27.38',
      '<NE40E>display version',
      'Huawei VRP Version 5.170',
      '<NE40E>system-view',
      'Enter system view, return user view with Ctrl+Z.'
    ].join('\n')
    const out = cleanOutput(raw, huaweiPrompt, 'system-view')
    assert.equal(out.includes('Last login'), false)
    assert.equal(out.includes('display version'), false)
    assert.equal(out.includes('Huawei VRP'), false)
    assert.equal(out.includes('Enter system view'), true)
  })

  test('cleanOutput 找不到命令回显时不截断(降级保留全部)', () => {
    const raw = '<NE40E>display version\nVRP line'
    const out = cleanOutput(raw, huaweiPrompt, 'reboot')
    assert.ok(out.includes('VRP line'))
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

  test('stripPrompt 思科系剥离命令回显前缀', () => {
    const ciscoPrompt = getVendorProfile('ciscoH3cRuijie').promptPatterns
    assert.equal(stripPrompt('Switch#show run', ciscoPrompt), 'show run')
    assert.equal(stripPrompt('Router(config)#show run', ciscoPrompt), 'show run')
  })

  test('stripPrompt 空 patterns 原样保留(仅去空行)', () => {
    const text = '<NE40E>display version\n1.0\n\n<NE40E>'
    assert.equal(stripPrompt(text, []), '<NE40E>display version\n1.0\n<NE40E>')
  })

  test('stripPrompt 已知局限:思科系正则会误剥 word> value 输出行(固有局限,见注释)', () => {
    // 已知局限:思科/山石/中兴/烽火用 ^[^>#\s]+> / ^[^>#\s]+# 作提示符正则,
    // 去掉行尾锚后,会匹配输出正文里 "word> value" / "word# value" 这样的行,
    // 把前缀误剥离。纯正则无法区分"提示符+命令回显"与"word>value 输出行",
    // 需结合命令追踪/上下文判断,不属于 Plan 1 纯逻辑层范畴。此处锁定行为以文档化。
    const ciscoPrompt = getVendorProfile('ciscoH3cRuijie').promptPatterns
    assert.equal(stripPrompt('CPU> 50%', ciscoPrompt), '50%')
  })
})
