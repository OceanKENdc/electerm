import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FORTRESS_MENU_RE,
  SEARCH_RESULT_RE,
  DEVICE_PROMPT_RE,
  parseSearchResult,
  parseSearchResultRow,
  detectAndExtractDevicePrompt,
  detectSessionState
} from '../../src/client/services/fortress-session.mjs'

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
})
