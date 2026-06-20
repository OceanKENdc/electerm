import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDiagnoseGuideText,
  buildAssistGuideText
} from '../../src/client/services/agent-diagnose-prompt.mjs'

describe('agent-diagnose-prompt', () => {
  describe('buildDiagnoseGuideText(已知厂商)', () => {
    test('huawei 含厂商名「华为」', () => {
      assert.match(buildDiagnoseGuideText('huawei'), /华为/)
    })

    test('huawei 含诊断排查思路命令 display cpu-usage', () => {
      assert.match(buildDiagnoseGuideText('huawei'), /display cpu-usage/)
    })

    test('huawei 含高频只读命令 display version', () => {
      assert.match(buildDiagnoseGuideText('huawei'), /display version/)
    })

    test('huawei 含新命令 mac-address(扩充后)', () => {
      assert.match(buildDiagnoseGuideText('huawei'), /mac-address/)
    })

    test('huawei 声明修改/高危仍需逐条确认', () => {
      assert.match(buildDiagnoseGuideText('huawei'), /逐条确认/)
    })

    test('huawei 场景化诊断树含「端口」', () => {
      assert.match(buildDiagnoseGuideText('huawei'), /端口/)
    })

    test('ciscoH3cRuijie 含 show processes cpu', () => {
      assert.match(buildDiagnoseGuideText('ciscoH3cRuijie'), /show processes cpu/)
    })

    test('ciscoH3cRuijie 含厂商标签', () => {
      assert.match(buildDiagnoseGuideText('ciscoH3cRuijie'), /思科/)
    })

    test('ciscoH3cRuijie 含 mac address-table', () => {
      assert.match(buildDiagnoseGuideText('ciscoH3cRuijie'), /mac address-table/)
    })

    test('zte 含厂商名「中兴」', () => {
      assert.match(buildDiagnoseGuideText('zte'), /中兴/)
    })
  })

  describe('buildDiagnoseGuideText(未知/空厂商)降级不抛错', () => {
    test('未知 vendorKey 不抛错', () => {
      assert.doesNotThrow(() => buildDiagnoseGuideText('unknownVendor'))
    })

    test('未知 vendorKey 返回通用只读指引(含 display/show)', () => {
      assert.match(buildDiagnoseGuideText('unknownVendor'), /display|show/)
    })

    test('空串降级为诊断模式指引', () => {
      assert.match(buildDiagnoseGuideText(''), /诊断模式/)
    })

    test('null 降级为诊断模式指引', () => {
      assert.match(buildDiagnoseGuideText(null), /诊断模式/)
    })

    test('undefined 降级为诊断模式指引', () => {
      assert.match(buildDiagnoseGuideText(undefined), /诊断模式/)
    })

    test('未知厂商仍声明修改/高危逐条确认', () => {
      assert.match(buildDiagnoseGuideText('xxx'), /逐条确认/)
    })
  })

  describe('buildAssistGuideText(辅助模式工作方式+厂商注入)', () => {
    test('声明辅助模式', () => {
      assert.match(buildAssistGuideText(), /辅助模式/)
    })

    test('每命令前说明意图', () => {
      assert.match(buildAssistGuideText(), /每执行一条命令前/)
    })

    test('未知厂商时含降级提示', () => {
      assert.match(buildAssistGuideText(), /尚未登录设备/)
    })

    test('huawei 厂商注入含 display 命令', () => {
      const text = buildAssistGuideText('huawei')
      assert.match(text, /华为/)
      assert.match(text, /display mac-address/)
    })

    test('ciscoH3cRuijie 厂商注入含 show 命令', () => {
      const text = buildAssistGuideText('ciscoH3cRuijie')
      assert.match(text, /思科/)
      assert.match(text, /show mac address-table/)
    })

    test('zte 厂商注入含 show arp', () => {
      const text = buildAssistGuideText('zte')
      assert.match(text, /中兴/)
      assert.match(text, /show arp/)
    })

    test('山石保持旧结构(数组)仍可渲染', () => {
      const text = buildAssistGuideText('hillstone')
      assert.match(text, /山石/)
      assert.match(text, /show version/)
    })
  })
})
