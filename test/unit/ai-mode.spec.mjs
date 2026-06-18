import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MODES,
  normalizeMode,
  isAgentMode,
  isDiagnoseMode,
  layer1ValueOf,
  layer2ValueOf
} from '../../src/client/components/ai/ai-mode.mjs'

describe('ai-mode', () => {
  describe('MODES 常量', () => {
    test('三态字符串常量', () => {
      assert.equal(MODES.ASK, 'ask')
      assert.equal(MODES.ASSIST, 'assist')
      assert.equal(MODES.DIAGNOSE, 'diagnose')
    })
  })

  describe('normalizeMode(向后兼容 + 非法值兜底)', () => {
    test('旧值 agent 归一为 assist(Plan 5 前的 Agent 模式)', () => {
      assert.equal(normalizeMode('agent'), 'assist')
    })

    test('三态合法值原样返回', () => {
      assert.equal(normalizeMode('ask'), 'ask')
      assert.equal(normalizeMode('assist'), 'assist')
      assert.equal(normalizeMode('diagnose'), 'diagnose')
    })

    test('空串默认 ask', () => {
      assert.equal(normalizeMode(''), 'ask')
    })

    test('null 默认 ask', () => {
      assert.equal(normalizeMode(null), 'ask')
    })

    test('undefined 默认 ask', () => {
      assert.equal(normalizeMode(undefined), 'ask')
    })

    test('非法字符串默认 ask', () => {
      assert.equal(normalizeMode('garbage'), 'ask')
    })
  })

  describe('isAgentMode(碰终端模式)', () => {
    test('assist/diagnose 都是 agent 模式(都走 runAgentLoop)', () => {
      assert.equal(isAgentMode('assist'), true)
      assert.equal(isAgentMode('diagnose'), true)
    })

    test('ask 不是 agent 模式(走纯对话)', () => {
      assert.equal(isAgentMode('ask'), false)
    })
  })

  describe('isDiagnoseMode', () => {
    test('diagnose 是诊断模式', () => {
      assert.equal(isDiagnoseMode('diagnose'), true)
    })

    test('ask/assist 不是诊断模式', () => {
      assert.equal(isDiagnoseMode('ask'), false)
      assert.equal(isDiagnoseMode('assist'), false)
    })
  })

  describe('layer1ValueOf(第一层:问答 / 操作)', () => {
    test('ask → 问答', () => {
      assert.equal(layer1ValueOf('ask'), '问答')
    })

    test('assist/diagnose → 操作', () => {
      assert.equal(layer1ValueOf('assist'), '操作')
      assert.equal(layer1ValueOf('diagnose'), '操作')
    })
  })

  describe('layer2ValueOf(第二层:辅助 / 诊断,问答时为 null)', () => {
    test('assist → 辅助', () => {
      assert.equal(layer2ValueOf('assist'), '辅助')
    })

    test('diagnose → 诊断', () => {
      assert.equal(layer2ValueOf('diagnose'), '诊断')
    })

    test('ask → null(问答时第二层不显示)', () => {
      assert.equal(layer2ValueOf('ask'), null)
    })
  })
})
