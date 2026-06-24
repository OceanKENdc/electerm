import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FORTRESS_MENU_RE,
  SEARCH_RESULT_RE,
  DEVICE_PROMPT_RE,
  DEVICE_PROMPT_POLLUTED_RE,
  parseSearchResult,
  parseSearchResultRow,
  detectAndExtractDevicePrompt,
  detectSessionState,
  detectPasswordPrompt,
  nameMatches
} from '../../src/client/services/fortress-session.mjs'
import { hasMorePrompt } from '../../src/client/services/device-output-handler.mjs'

describe('fortress-session', () => {
  describe('正则常量', () => {
    test('FORTRESS_MENU_RE 匹配菜单提示符 [蔡旭]请输入 :', () => {
      assert.equal(FORTRESS_MENU_RE.test('[蔡旭]请输入 :'), true)
    })

    test('FORTRESS_MENU_RE 不匹配设备提示符', () => {
      assert.equal(FORTRESS_MENU_RE.test('<NE40E>'), false)
    })

    test('SEARCH_RESULT_RE 提取唯一命中状态栏', () => {
      const m = SEARCH_RESULT_RE.exec('共 1 行 1/1')
      assert.ok(m)
      assert.equal(m[1], '1')
    })

    test('SEARCH_RESULT_RE 提取多条状态栏三个数字', () => {
      const m = SEARCH_RESULT_RE.exec('共 3659 行 1/175')
      assert.equal(m[1], '3659')
      assert.equal(m[2], '1')
      assert.equal(m[3], '175')
    })

    test('DEVICE_PROMPT_RE 匹配 <> 形态(组1)', () => {
      const m = DEVICE_PROMPT_RE.exec('<NE40E-02>')
      assert.equal(m[1], 'NE40E-02')
    })

    test('DEVICE_PROMPT_RE 匹配 [] 形态(组2)', () => {
      const m = DEVICE_PROMPT_RE.exec('[HUAWEI]')
      assert.equal(m[2], 'HUAWEI')
    })

    test('DEVICE_PROMPT_RE 匹配 name# 形态(组3)', () => {
      const m = DEVICE_PROMPT_RE.exec('SG-6000#')
      assert.equal(m[3], 'SG-6000')
    })

    test('DEVICE_PROMPT_RE 不匹配菜单提示符整行', () => {
      assert.equal(DEVICE_PROMPT_RE.test('[蔡旭]请输入 :'), false)
    })
  })

  describe('parseSearchResult', () => {
    test('唯一命中 isUnique=true', () => {
      const r = parseSearchResult('共 1 行 1/1')
      assert.equal(r.totalRows, 1)
      assert.equal(r.isUnique, true)
      assert.equal(r.currentRow, 1)
      assert.equal(r.totalPages, 1)
    })

    test('多条命中 isUnique=false', () => {
      const r = parseSearchResult('共 5 行 1/3')
      assert.equal(r.totalRows, 5)
      assert.equal(r.isUnique, false)
    })

    test('无状态栏 totalRows=0', () => {
      const r = parseSearchResult('foo bar baz')
      assert.equal(r.totalRows, 0)
      assert.equal(r.isUnique, false)
    })

    test('带 ANSI 转义也能解析(stripAnsi 生效)', () => {
      const r = parseSearchResult('\x1b[32m共 1 行 1/1\x1b[0m')
      assert.equal(r.totalRows, 1)
      assert.equal(r.isUnique, true)
    })
  })

  describe('parseSearchResultRow', () => {
    const table = [
      '智能网管IP    原始IP         资源名称                          资源类型',
      '133.58.62.2  133.58.62.2   YAQJ-3F-D03-DCGW-NE40E-02.CT     NE40E'
    ].join('\n')

    test('命中行解析出 资源名称/资源类型', () => {
      const r = parseSearchResultRow(table, '133.58.62.2')
      assert.equal(r.resourceName, 'YAQJ-3F-D03-DCGW-NE40E-02.CT')
      assert.equal(r.resourceType, 'NE40E')
    })

    test('找不到含 keyword 的行 返回 null(降级)', () => {
      assert.equal(parseSearchResultRow(table, '999.999.999.999'), null)
    })

    test('空 keyword 返回 null', () => {
      assert.equal(parseSearchResultRow(table, ''), null)
    })

    test('关键词大小写与表格不一致时仍命中(大小写无关)', () => {
      // 真实场景:用户输入小写设备名,堡垒机表格里是大写
      const tableCaseMismatch = [
        '智能网管IP    原始IP         资源名称                          资源类型',
        '133.58.62.2  133.58.62.2   SC-YAQJ-QJJ5F-DSW-3.MAN.9306     S9306'
      ].join('\n')
      const r = parseSearchResultRow(tableCaseMismatch, 'sc-yaqj-qjj5f-dsw-3.man.9306')
      assert.equal(r.resourceName, 'SC-YAQJ-QJJ5F-DSW-3.MAN.9306')
      assert.equal(r.resourceType, 'S9306')
    })
  })

  describe('detectAndExtractDevicePrompt', () => {
    test('<设备名> 华为用户视图 → found/vendorHint=huawei', () => {
      const r = detectAndExtractDevicePrompt('xxx\n<YAQJ-3F-D03-DCGW-NE40E-02.CT>')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'YAQJ-3F-D03-DCGW-NE40E-02.CT')
      assert.equal(r.vendorHint, 'huawei')
    })

    test('[HUAWEI] 华为系统视图 → found/vendorHint=huawei', () => {
      const r = detectAndExtractDevicePrompt('[HUAWEI]')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'HUAWEI')
      assert.equal(r.vendorHint, 'huawei')
    })

    test('SG-6000# name# 形态 → vendorHint=null', () => {
      const r = detectAndExtractDevicePrompt('SG-6000#')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'SG-6000')
      assert.equal(r.vendorHint, null)
    })

    test('菜单提示符 → found=false', () => {
      const r = detectAndExtractDevicePrompt('[蔡旭]请输入 :')
      assert.equal(r.found, false)
    })

    test('多行含提示符时取最后一条(最近的)', () => {
      const r = detectAndExtractDevicePrompt('<old>\nsome output\n<new>')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'new')
    })
  })

  describe('detectSessionState', () => {
    test('菜单提示符 → fortress_menu', () => {
      assert.equal(detectSessionState('xxx\n[蔡旭]请输入 :'), 'fortress_menu')
    })

    test('设备提示符 → device_session', () => {
      assert.equal(detectSessionState('xxx\n<NE40E>'), 'device_session')
    })

    test('空输入 → unknown', () => {
      assert.equal(detectSessionState(''), 'unknown')
    })

    test('无特征文本 → unknown', () => {
      assert.equal(detectSessionState('foo bar baz'), 'unknown')
    })
  })

  describe('detectPasswordPrompt', () => {
    test('改密流程"请输入原密码"→ change_password', () => {
      const buf = 'Last login: Thu Jun 18 14:55:52 2026 from 133.58.27.38\nInfo: The max number of VTY users is 10\n请输入原密码 :'
      const r = detectPasswordPrompt(buf)
      assert.equal(r.found, true)
      assert.equal(r.kind, 'change_password')
    })

    test('改密"请输入新密码"→ change_password', () => {
      const r = detectPasswordPrompt('Logining remote host...\n请输入新密码 :')
      assert.equal(r.found, true)
      assert.equal(r.kind, 'change_password')
    })

    test('改密"请再输入新密码"→ change_password', () => {
      const r = detectPasswordPrompt('请再输入新密码 :')
      assert.equal(r.found, true)
      assert.equal(r.kind, 'change_password')
    })

    test('真实验收场景:登录过渡 + 改密提示 → change_password', () => {
      const buf = [
        'Info: The max number of VTY users is 10, and the number',
        'of current VTY users on line is 0.Connection closed by foreign host.',
        '请输入原密码 : ********************************************',
        '请输入新密码 :'
      ].join('\n')
      const r = detectPasswordPrompt(buf)
      assert.equal(r.found, true)
      assert.equal(r.kind, 'change_password')
    })

    test('二次密码 Password: 在末行 → password', () => {
      const r = detectPasswordPrompt('some output\nPassword:')
      assert.equal(r.found, true)
      assert.equal(r.kind, 'password')
    })

    test('验证码 → verification', () => {
      const r = detectPasswordPrompt('请输入短信验证码 : 1234')
      assert.equal(r.found, true)
      assert.equal(r.kind, 'verification')
    })

    test('正常设备命令行态(末尾提示符)→ found=false(不误伤)', () => {
      const buf = 'Info: logged in\n<NE40E>'
      assert.equal(detectPasswordPrompt(buf).found, false)
    })

    test('正文含 password 字样但末行是提示符 → 不误伤', () => {
      const buf = 'snmp community password public\n<NE40E>'
      assert.equal(detectPasswordPrompt(buf).found, false)
    })
  })

  describe('DEVICE_PROMPT_POLLUTED_RE(污染行后备正则)', () => {
    test('<设备名>纯净行匹配(组1)', () => {
      const m = DEVICE_PROMPT_POLLUTED_RE.exec('<SC-YA-YCQQJJ-SR-1.MAN.NE40E>')
      assert.ok(m)
      assert.equal(m[1], 'SC-YA-YCQQJJ-SR-1.MAN.NE40E')
    })

    test('<设备名>+尾随内容(组1+组2)', () => {
      const m = DEVICE_PROMPT_POLLUTED_RE.exec('<SC-YA-YCQQJJ-SR-1.MAN.NE40E>/show clock')
      assert.ok(m)
      assert.equal(m[1], 'SC-YA-YCQQJJ-SR-1.MAN.NE40E')
      assert.equal(m[2], '/show clock')
    })

    test('[name]+尾随内容(组3+组4)', () => {
      const m = DEVICE_PROMPT_POLLUTED_RE.exec('[HUAWEI]some extra')
      assert.ok(m)
      assert.equal(m[3], 'HUAWEI')
      assert.equal(m[4], 'some extra')
    })

    test('name#+尾随内容(组5 name / 组6 分隔符 / 组7 尾随)', () => {
      const m = DEVICE_PROMPT_POLLUTED_RE.exec('SG-6000#show version')
      assert.ok(m)
      assert.equal(m[5], 'SG-6000')
      assert.equal(m[6], '#')
      assert.equal(m[7], 'show version')
    })

    test('菜单提示符 [蔡旭]请输入 : 不匹配(中文 name 被收紧到 [A-Za-z0-9._-]{3,} 排除)', () => {
      assert.equal(DEVICE_PROMPT_POLLUTED_RE.test('[蔡旭]请输入 :'), false)
    })

    test('短 name(<2字符)不匹配', () => {
      assert.equal(DEVICE_PROMPT_POLLUTED_RE.test('<AB>'), false)
      assert.equal(DEVICE_PROMPT_POLLUTED_RE.test('AB#'), false)
    })
  })

  describe('detectAndExtractDevicePrompt — NE40E 长名 + 污染 + banner(补 commit 8dd4d21b 遗漏)', () => {
    test('NE40E 长名 SC-YA-YCQQJJ-SR-1.MAN.NE40E 纯净行', () => {
      const r = detectAndExtractDevicePrompt('<SC-YA-YCQQJJ-SR-1.MAN.NE40E>')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'SC-YA-YCQQJJ-SR-1.MAN.NE40E')
      assert.equal(r.vendorHint, 'huawei')
      assert.equal(r.polluted, false)
    })

    test('NE40E 长名 + 回显污染 <设备名>/show clock', () => {
      const r = detectAndExtractDevicePrompt('<SC-YA-YCQQJJ-SR-1.MAN.NE40E>/show clock')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'SC-YA-YCQQJJ-SR-1.MAN.NE40E')
      assert.equal(r.polluted, true)
      assert.equal(r.pollutedTail, '/show clock')
      // #8: 污染轮 rawPromptLine 已纯净化(尾随丢弃),传 detectVendor 时 ^...$ 锚定可命中
      assert.equal(r.rawPromptLine, '<SC-YA-YCQQJJ-SR-1.MAN.NE40E>')
    })

    test('name# 形态污染:rawPromptLine 纯净化为 name#(尾随进 pollutedTail)', () => {
      const r = detectAndExtractDevicePrompt('SG-6000#show version')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'SG-6000')
      assert.equal(r.polluted, true)
      assert.equal(r.pollutedTail, 'show version')
      assert.equal(r.rawPromptLine, 'SG-6000#')
    })

    test('真实雪崩场景:设备名被当命令打入后的回显', () => {
      const buf = '<SC-YA-YCQQJJ-SR-1.MAN.NE40E>/SC-YA-YCQQJJ-SR-1.MAN.NE40E\n                             ^\nError: Unrecognized command found at \'^\' position.\n<SC-YA-YCQQJJ-SR-1.MAN.NE40E>'
      const r = detectAndExtractDevicePrompt(buf)
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'SC-YA-YCQQJJ-SR-1.MAN.NE40E')
      assert.equal(r.polluted, false) // 末行是纯净提示符,严格轮先命中
    })

    test('banner 共存:VTY 信息 + 提示符', () => {
      const buf = 'Last login: Mon Jun 22 15:15:17 2026 from 133.58.27.38\nLogining remote host... Press Ctrl+C to end when no respond for long time\n\nInfo: The max number of VTY users is 20, and the number\nof current VTY users on line is 1.\nThe current login time is 2026-06-23 13:09:33+08:00.\n<SC-YA-YCQQJJ-SR-1.MAN.NE40E>'
      const r = detectAndExtractDevicePrompt(buf)
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'SC-YA-YCQQJJ-SR-1.MAN.NE40E')
    })

    test('分页符 + 提示符同一行:均不命中(两者都在同一行,提示符非行首)', () => {
      // --More-- 与提示符粘在同一行 → 严格轮(要求纯 <...>整行)和污染轮(要求 <...> 行首)均不命中
      // 这是已知局限:真实场景 L5 handlePager 会先翻完 --More--,提示符随后独占新行
      const r = detectAndExtractDevicePrompt('  ---- More ----        <SC-YA-YCQQJJ-SR-1.MAN.NE40E>')
      assert.equal(r.found, false)
    })

    test('分页符独立行 + 下一行提示符:严格轮命中', () => {
      // --More-- 独占一行,提示符独占下一行 → 严格轮命中
      const r = detectAndExtractDevicePrompt('  ---- More ----\n<SC-YA-YCQQJJ-SR-1.MAN.NE40E>')
      assert.equal(r.found, true)
      assert.equal(r.promptName, 'SC-YA-YCQQJJ-SR-1.MAN.NE40E')
      assert.equal(r.polluted, false)
    })

    test('菜单态不被污染轮误判', () => {
      const r = detectAndExtractDevicePrompt('[蔡旭]请输入 :')
      assert.equal(r.found, false)
    })
  })

  describe('detectSessionState — 三态覆盖(L2/L3 依赖)', () => {
    test('设备态:真实 NE40E banner + 提示符', () => {
      const buf = 'Last login: Mon Jun 22 15:15:17 2026 from 133.58.27.38\nInfo: The max number of VTY users is 10\n<SC-YA-YCQQJJ-SR-1.MAN.NE40E>'
      assert.equal(detectSessionState(buf), 'device_session')
    })

    test('菜单态:真实堡垒机菜单', () => {
      assert.equal(detectSessionState('[蔡旭]请输入 :'), 'fortress_menu')
    })

    test('unknown:banner 中段无提示符', () => {
      assert.equal(detectSessionState('Info: The max number of VTY users is 10'), 'unknown')
    })

    test('菜单态优先于设备态:同时出现时(登录过渡期残留)', () => {
      assert.equal(detectSessionState('<NE40E>\n[蔡旭]请输入 :'), 'fortress_menu')
    })
  })

  describe('hasMorePrompt(L5 分页检测)', () => {
    test('--More-- 标准', () => {
      assert.equal(hasMorePrompt('  ---- More ----'), true)
    })

    test('--More-- + 提示符共存', () => {
      assert.equal(hasMorePrompt('  ---- More ----        <NE40E>'), true)
    })

    test('More (小写)', () => {
      assert.equal(hasMorePrompt('  ---- more ----'), true)
    })

    test('普通输出不误伤', () => {
      assert.equal(hasMorePrompt('Info: logged in'), false)
    })

    test('null/undefined 安全', () => {
      assert.equal(hasMorePrompt(null), false)
      assert.equal(hasMorePrompt(undefined), false)
    })
  })

  describe('nameMatches(设备名安全核对)', () => {
    test('完全相等 → true', () => {
      assert.equal(nameMatches('NE40E-02', 'NE40E-02'), true)
    })

    test('大小写无关相等 → true', () => {
      assert.equal(nameMatches('ne40e', 'NE40E'), true)
    })

    test('提示符是资源名子串(- 分隔后缀)→ true', () => {
      // 资源名 NE40E,提示符 NE40E-02.CT:NE40E 在开头,后跟 -(非字母数字边界)
      assert.equal(nameMatches('NE40E', 'NE40E-02.CT'), true)
    })

    test('资源名是提示符子串(- 分隔前缀)→ true', () => {
      // 提示符 DCGW-NE40E,资源名 NE40E:NE40E 前是 -(边界)
      assert.equal(nameMatches('DCGW-NE40E', 'NE40E'), true)
    })

    test('较短一方 <5 字符 → false(过松,应由调用方降级)', () => {
      assert.equal(nameMatches('NE40', 'NE40-02'), false)
      assert.equal(nameMatches('AB', 'ABCDEF'), false)
    })

    test('粘连(分隔符是字母数字)→ false:NE40E vs NE40E2', () => {
      // NE40E 在 NE40E2 中 idx=0,但后跟 '2'(字母数字)非边界 → 判不匹配
      assert.equal(nameMatches('NE40E', 'NE40E2'), false)
    })

    test('完全不相干 → false', () => {
      assert.equal(nameMatches('NE40E', 'S9306'), false)
    })

    test('空值安全 → false', () => {
      assert.equal(nameMatches('', 'NE40E'), false)
      assert.equal(nameMatches('NE40E', ''), false)
      assert.equal(nameMatches(null, undefined), false)
    })

    test('已知局限:同前缀 token 以 - 分隔无法区分 → true(NE40E vs NE40E-BACKUP)', () => {
      // 纯文本启发式无法区分同系列设备,这是设计接受的限制(由调用方短名降级兜底)
      assert.equal(nameMatches('NE40E', 'NE40E-BACKUP'), true)
    })
  })
})
