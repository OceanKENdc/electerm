import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { decideGateAction, GATE_ACTIONS } from '../../src/client/services/gate-policy.mjs'
import { GATE_LEVELS } from '../../src/client/services/command-gate.mjs'

// 三种风险等级的 gate 样本(模拟 gateToolCall 的返回结构)
const readOnly = { needsGate: true, level: GATE_LEVELS.READ_ONLY, command: 'display version', reason: '' }
const modify = { needsGate: true, level: GATE_LEVELS.MODIFY, command: 'system-view', reason: '进入配置模式' }
const highRisk = { needsGate: true, level: GATE_LEVELS.HIGH_RISK, command: 'reboot', reason: '重启设备' }

describe('gate-policy decideGateAction', () => {
  describe('不需要 Gate 的工具(非命令 / needsGate=false)', () => {
    test('needsGate=false → auto_run', () => {
      assert.equal(decideGateAction('assist', { needsGate: false }).action, GATE_ACTIONS.AUTO_RUN)
    })

    test('gate=null → auto_run', () => {
      assert.equal(decideGateAction('assist', null).action, GATE_ACTIONS.AUTO_RUN)
    })

    test('gate=undefined → auto_run', () => {
      assert.equal(decideGateAction('assist', undefined).action, GATE_ACTIONS.AUTO_RUN)
    })
  })

  describe('辅助模式:所有命令都确认(含只读,手把手)', () => {
    test('assist + read_only → confirm', () => {
      assert.equal(decideGateAction('assist', readOnly).action, GATE_ACTIONS.CONFIRM)
    })

    test('assist + modify → confirm', () => {
      assert.equal(decideGateAction('assist', modify).action, GATE_ACTIONS.CONFIRM)
    })

    test('assist + high_risk → confirm', () => {
      assert.equal(decideGateAction('assist', highRisk).action, GATE_ACTIONS.CONFIRM)
    })
  })

  describe('诊断模式:只读放行,修改/高危拦截', () => {
    test('diagnose + read_only → auto_run', () => {
      assert.equal(decideGateAction('diagnose', readOnly).action, GATE_ACTIONS.AUTO_RUN)
    })

    test('diagnose + modify → block', () => {
      assert.equal(decideGateAction('diagnose', modify).action, GATE_ACTIONS.BLOCK)
    })

    test('diagnose + high_risk → block', () => {
      assert.equal(decideGateAction('diagnose', highRisk).action, GATE_ACTIONS.BLOCK)
    })

    test('block 携带 reason 且含命令名 system-view', () => {
      assert.match(decideGateAction('diagnose', modify).reason, /system-view/)
    })

    test('block reason 引导用户切换到辅助模式', () => {
      assert.match(decideGateAction('diagnose', modify).reason, /辅助/)
    })

    test('block reason 对高危命令标「高危」', () => {
      assert.match(decideGateAction('diagnose', highRisk).reason, /高危/)
    })

    test('block reason 对修改命令标「修改」', () => {
      assert.match(decideGateAction('diagnose', modify).reason, /修改/)
    })
  })

  describe('未知/ask 模式保守确认(防御性兜底)', () => {
    test('ask + modify → confirm(保守)', () => {
      assert.equal(decideGateAction('ask', modify).action, GATE_ACTIONS.CONFIRM)
    })

    test('未知模式 + high_risk → confirm(保守)', () => {
      assert.equal(decideGateAction('garbage', highRisk).action, GATE_ACTIONS.CONFIRM)
    })
  })
})
