import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  decideThinking,
  isDiagnoseCommand
} from '../../src/client/services/thinking-policy.mjs'

describe('thinking-policy', () => {
  describe('decideThinking', () => {
    // force_on/force_off 兜底
    test('force_on 任何模式都 true', () => {
      assert.equal(decideThinking({ mode: 'ask', setting: 'force_on' }), true)
      assert.equal(decideThinking({ mode: 'assist', setting: 'force_on' }), true)
      assert.equal(decideThinking({ mode: 'diagnose', setting: 'force_on' }), true)
    })

    test('force_off 任何模式都 false', () => {
      assert.equal(decideThinking({ mode: 'ask', setting: 'force_off' }), false)
      assert.equal(decideThinking({ mode: 'assist', setting: 'force_off' }), false)
      assert.equal(decideThinking({ mode: 'diagnose', setting: 'force_off' }), false)
    })

    // auto 策略:模式粗分
    test('auto + diagnose → true', () => {
      assert.equal(decideThinking({ mode: 'diagnose' }), true)
    })

    test('auto + ask → false', () => {
      assert.equal(decideThinking({ mode: 'ask' }), false)
    })

    test('auto + assist 无额外信号 → false(简单查询)', () => {
      assert.equal(decideThinking({ mode: 'assist' }), false)
    })

    // assist 智能:gate.level
    test('auto + assist + lastGateLevel=modify → true', () => {
      assert.equal(decideThinking({ mode: 'assist', lastGateLevel: 'modify' }), true)
    })

    test('auto + assist + lastGateLevel=high_risk → true', () => {
      assert.equal(decideThinking({ mode: 'assist', lastGateLevel: 'high_risk' }), true)
    })

    test('auto + assist + lastGateLevel=read_only + 无关键词 → false', () => {
      assert.equal(decideThinking({ mode: 'assist', lastGateLevel: 'read_only' }), false)
    })

    // assist 智能:prompt 关键词
    test('auto + assist + prompt 含「排查」 → true', () => {
      assert.equal(decideThinking({ mode: 'assist', promptText: '帮我排查这台设备的端口故障' }), true)
    })

    test('auto + assist + prompt 含「诊断」 → true', () => {
      assert.equal(decideThinking({ mode: 'assist', promptText: '诊断一下这个接口为什么丢包' }), true)
    })

    test('auto + assist + prompt 不含复杂关键词 → false', () => {
      assert.equal(decideThinking({ mode: 'assist', promptText: '查一下这个设备的版本' }), false)
    })

    // assist 智能:命令场景
    test('auto + assist + lastCommand=display logbuffer + vendorKey=huawei → true(diagnose 场景)', () => {
      assert.equal(decideThinking({
        mode: 'assist', lastCommand: 'display logbuffer', vendorKey: 'huawei'
      }), true)
    })

    test('auto + assist + lastCommand=display ospf peer + vendorKey=huawei → true', () => {
      assert.equal(decideThinking({
        mode: 'assist', lastCommand: 'display ospf peer', vendorKey: 'huawei'
      }), true)
    })

    test('auto + assist + lastCommand=display version + vendorKey=huawei → false(inspect 场景)', () => {
      assert.equal(decideThinking({
        mode: 'assist', lastCommand: 'display version', vendorKey: 'huawei'
      }), false)
    })

    test('auto + assist + lastCommand=show version + vendorKey=ciscoH3cRuijie → false', () => {
      assert.equal(decideThinking({
        mode: 'assist', lastCommand: 'show version', vendorKey: 'ciscoH3cRuijie'
      }), false)
    })

    test('auto + assist + lastCommand=show logging + vendorKey=ciscoH3cRuijie → true', () => {
      assert.equal(decideThinking({
        mode: 'assist', lastCommand: 'show logging', vendorKey: 'ciscoH3cRuijie'
      }), true)
    })

    // 默认值
    test('无参数 → false', () => {
      assert.equal(decideThinking(), false)
    })

    test('unknown mode → false', () => {
      assert.equal(decideThinking({ mode: 'xxx' }), false)
    })
  })

  describe('isDiagnoseCommand', () => {
    test('display ospf peer + huawei → true', () => {
      assert.equal(isDiagnoseCommand('display ospf peer', 'huawei'), true)
    })

    test('display version + huawei → false(inspect)', () => {
      assert.equal(isDiagnoseCommand('display version', 'huawei'), false)
    })

    test('show logging + ciscoH3cRuijie → true', () => {
      assert.equal(isDiagnoseCommand('show logging', 'ciscoH3cRuijie'), true)
    })

    test('show version + ciscoH3cRuijie → false', () => {
      assert.equal(isDiagnoseCommand('show version', 'ciscoH3cRuijie'), false)
    })

    test('display transceiver diagnosis + huawei → true', () => {
      assert.equal(isDiagnoseCommand('display transceiver diagnosis', 'huawei'), true)
    })

    // #4 修复:前缀归一过宽排除项(NON_DIAGNOSE_SUBS)
    test('display interface brief + huawei → false(query 子命令,非诊断)', () => {
      assert.equal(isDiagnoseCommand('display interface brief', 'huawei'), false)
    })

    test('display interface description + huawei → false(非诊断子命令)', () => {
      assert.equal(isDiagnoseCommand('display interface description', 'huawei'), false)
    })

    test('display interface GE0/0/1 + huawei → true(具体接口,诊断场景)', () => {
      assert.equal(isDiagnoseCommand('display interface GE0/0/1', 'huawei'), true)
    })

    test('display interface + huawei → false(无后续 token,不归为诊断)', () => {
      assert.equal(isDiagnoseCommand('display interface', 'huawei'), false)
    })

    test('null command → false', () => {
      assert.equal(isDiagnoseCommand(null, 'huawei'), false)
    })

    test('unknown vendor → false', () => {
      assert.equal(isDiagnoseCommand('display logbuffer', 'unknown_vendor'), false)
    })

    test('hillstone(旧数组结构) + show logging → true', () => {
      // hillstone commonReadCommands 是数组,全部命令视为 diagnose 场景
      assert.equal(isDiagnoseCommand('show logging', 'hillstone'), true)
    })
  })
})
