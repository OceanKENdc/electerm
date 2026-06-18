import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { gateToolCall, GATE_LEVELS } from '../../src/client/services/command-gate-adapter.mjs'

describe('command-gate-adapter', () => {
  test('非命令类工具免过闸门(detect_vendor)', () => {
    const r = gateToolCall('detect_vendor', { prompt: '<NE40E>' })
    assert.equal(r.needsGate, false)
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
    assert.equal(r.command, null)
  })

  test('元信息工具免过闸门(list_tabs)', () => {
    const r = gateToolCall('list_tabs', {})
    assert.equal(r.needsGate, false)
  })

  test('未知工具名免过闸门(默认安全放行,交给 executeToolCall 报错)', () => {
    const r = gateToolCall('some_future_tool', { command: 'rm -rf /' })
    assert.equal(r.needsGate, false)
  })

  test('send_terminal_command 只读命令分类 read_only', () => {
    const r = gateToolCall('send_terminal_command', { command: 'ls -la' })
    assert.equal(r.needsGate, true)
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
    assert.equal(r.command, 'ls -la')
  })

  test('send_terminal_command 高危命令(reboot)分类 high_risk', () => {
    const r = gateToolCall('send_terminal_command', { command: 'reboot' })
    assert.equal(r.needsGate, true)
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('run_background_command 修改命令(save)分类 modify', () => {
    const r = gateToolCall('run_background_command', { command: 'save config' })
    assert.equal(r.needsGate, true)
    assert.equal(r.level, GATE_LEVELS.MODIFY)
  })

  test('run_device_command 预留提取器(Plan 3 用)', () => {
    const r = gateToolCall('run_device_command', { command: 'display version' })
    assert.equal(r.needsGate, true)
    assert.equal(r.command, 'display version')
  })

  test('命令为空放行(由工具自身报错)', () => {
    const r = gateToolCall('send_terminal_command', {})
    assert.equal(r.needsGate, false)
  })

  test('白名单命令分类 read_only', () => {
    const r = gateToolCall('send_terminal_command', { command: 'show version' }, { whitelist: ['show version'] })
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('严格度选项透传:save 在 strict 下升级 high_risk', () => {
    const r = gateToolCall('send_terminal_command', { command: 'save' }, { strictness: 'strict' })
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('reason 字段携带命中信息', () => {
    const r = gateToolCall('send_terminal_command', { command: 'reboot' })
    assert.ok(r.reason.includes('reboot'))
    assert.equal(r.matched, 'reboot')
  })
})
