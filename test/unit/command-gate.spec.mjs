import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyCommand,
  GATE_LEVELS
} from '../../src/client/services/command-gate.mjs'

describe('command-gate', () => {
  test('只读命令 display 判为只读', () => {
    const r = classifyCommand('display interface brief', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('只读命令 ping 判为只读', () => {
    const r = classifyCommand('ping 10.0.0.1', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('思科 show 判为只读', () => {
    const r = classifyCommand('show version', 'ciscoH3cRuijie')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('display current-configuration 是只读(不误判为修改)', () => {
    const r = classifyCommand('display current-configuration', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('show running-config 判为只读(连字符边界,不误命中 config)', () => {
    const r = classifyCommand('show running-config', 'ciscoH3cRuijie')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('ping reboot-host 判为只读(参数中的危险词不误命中)', () => {
    const r = classifyCommand('ping reboot-host', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('shutdown 判为高危', () => {
    const r = classifyCommand('interface GigabitEthernet0/0/1\n shutdown', 'huawei')
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
    assert.ok(r.matched)
  })

  test('undo shutdown 判为高危(单词边界匹配 shutdown)', () => {
    const r = classifyCommand('undo shutdown', 'huawei')
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('reload 判为高危(跨厂商全局高危词)', () => {
    const r = classifyCommand('reload', 'ciscoH3cRuijie')
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('system-view 判为修改', () => {
    const r = classifyCommand('system-view', 'huawei', { strictness: 'standard' })
    assert.equal(r.level, GATE_LEVELS.MODIFY)
  })

  test('save 判为修改(标准模式)', () => {
    const r = classifyCommand('save', 'huawei', { strictness: 'standard' })
    assert.equal(r.level, GATE_LEVELS.MODIFY)
  })

  test('严格模式把 save 升级为高危', () => {
    const r = classifyCommand('save', 'huawei', { strictness: 'strict' })
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('白名单命令免确认判为只读', () => {
    const r = classifyCommand('save', 'huawei', { whitelist: ['save'] })
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('用户自定义高危词额外DangerVerbs生效', () => {
    const r = classifyCommand('my-custom-danger', 'huawei', { extraDangerVerbs: ['my-custom-danger'] })
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('未传厂商也能按全局高危词判定', () => {
    const r = classifyCommand('reboot', null)
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })

  test('返回结果含可读 reason', () => {
    const r = classifyCommand('shutdown', 'huawei')
    assert.ok(typeof r.reason === 'string' && r.reason.length > 0)
  })

  // === P1 补充:新增命令库中高频只读命令不应误判 ===

  test('display arp | include 1.2.3.4 判为只读', () => {
    const r = classifyCommand('display arp | include 1.2.3.4', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('display mac-address 判为只读', () => {
    const r = classifyCommand('display mac-address', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('display saved-configuration 判为只读', () => {
    const r = classifyCommand('display saved-configuration', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('display transceiver diagnosis 判为只读', () => {
    const r = classifyCommand('display transceiver diagnosis', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('show mac address-table 判为只读(思科)', () => {
    const r = classifyCommand('show mac address-table', 'ciscoH3cRuijie')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('show interfaces transceiver 判为只读(思科)', () => {
    const r = classifyCommand('show interfaces transceiver', 'ciscoH3cRuijie')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('display ospf peer 判为只读', () => {
    const r = classifyCommand('display ospf peer', 'huawei')
    assert.equal(r.level, GATE_LEVELS.READ_ONLY)
  })

  test('reboot 判为高危(全局)', () => {
    const r = classifyCommand('reboot', 'huawei')
    assert.equal(r.level, GATE_LEVELS.HIGH_RISK)
  })
})
