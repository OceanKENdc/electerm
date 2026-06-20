import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  vendorProfiles,
  getVendorProfile,
  listVendorKeys
} from '../../src/client/services/vendor-profiles.mjs'

describe('vendor-profiles', () => {
  test('包含全部 5 家厂商', () => {
    const keys = listVendorKeys()
    assert.ok(keys.includes('huawei'))
    assert.ok(keys.includes('hillstone'))
    assert.ok(keys.includes('ciscoH3cRuijie'))
    assert.ok(keys.includes('zte'))
    assert.ok(keys.includes('fhBell'))
    assert.equal(keys.length, 5)
  })

  test('华为元数据结构完整(新分组结构)', () => {
    const p = getVendorProfile('huawei')
    assert.equal(p.label, '华为')
    assert.ok(Array.isArray(p.detect.resourceTypes))
    assert.ok(p.detect.resourceTypes.includes('NE40E'))
    assert.ok(p.detect.resourceTypes.includes('MA5680T'))
    assert.ok(p.detect.resourceTypes.includes('CE6'), '华为应含 CE6 数据中心系列')
    assert.ok(p.detect.resourceTypes.includes('NE40'), '华为应含 NE40')
    assert.ok(p.detect.resourceTypes.includes('AR2200'), '华为应含 AR2200')
    assert.ok(Array.isArray(p.promptPatterns) && p.promptPatterns.length >= 2)
    assert.ok(typeof p.pager === 'string' && p.pager.length > 0)
    assert.ok(Array.isArray(p.dangerVerbs) && p.dangerVerbs.includes('shutdown'))
    assert.ok(typeof p.diagnoseGuide === 'string' && p.diagnoseGuide.length > 0)
  })

  test('华为 commonReadCommands 是分组对象且含四场景', () => {
    const c = getVendorProfile('huawei').commonReadCommands
    assert.ok(typeof c === 'object' && !Array.isArray(c), '应为分组对象而非数组')
    assert.ok(Array.isArray(c.query) && c.query.length > 0)
    assert.ok(Array.isArray(c.diagnose) && c.diagnose.length > 0)
    assert.ok(Array.isArray(c.inspect) && c.inspect.length > 0)
    assert.ok(Array.isArray(c.config) && c.config.length > 0)
  })

  test('华为含 MAC/ARP/接口等一线排查命令', () => {
    const c = getVendorProfile('huawei').commonReadCommands
    const all = [...c.query, ...c.diagnose, ...c.inspect]
    assert.ok(all.some(cmd => cmd.includes('mac-address')), '应含 mac-address')
    assert.ok(all.some(cmd => cmd.includes('arp')), '应含 arp')
    assert.ok(all.some(cmd => cmd.includes('transceiver')), '应含 transceiver')
    assert.ok(all.some(cmd => cmd.includes('interface brief')), '应含 interface brief')
  })

  test('思科/H3C/锐捷 commonReadCommands 是分组对象', () => {
    const c = getVendorProfile('ciscoH3cRuijie').commonReadCommands
    assert.ok(typeof c === 'object' && !Array.isArray(c))
    assert.ok(c.query.some(cmd => cmd.includes('mac address-table')), '应含 mac address-table')
    assert.ok(c.query.some(cmd => cmd.includes('arp')), '应含 arp')
    assert.ok(c.diagnose.some(cmd => cmd.includes('transceiver')), '应含 transceiver')
  })

  test('中兴 commonReadCommands 是分组对象', () => {
    const c = getVendorProfile('zte').commonReadCommands
    assert.ok(typeof c === 'object' && !Array.isArray(c))
    assert.ok(c.query.some(cmd => cmd.includes('arp')), '应含 arp')
  })

  test('山石/烽火/贝尔 commonReadCommands 保持数组结构(兼容)', () => {
    assert.ok(Array.isArray(getVendorProfile('hillstone').commonReadCommands))
    assert.ok(Array.isArray(getVendorProfile('fhBell').commonReadCommands))
  })

  test('每个厂商都包含 7 个必需字段', () => {
    const required = ['label', 'detect', 'promptPatterns', 'pager', 'dangerVerbs', 'commonReadCommands', 'diagnoseGuide']
    for (const key of listVendorKeys()) {
      const p = vendorProfiles[key]
      for (const field of required) {
        assert.ok(p[field] !== undefined, `${key} 缺少字段 ${field}`)
      }
    }
  })

  test('getVendorProfile 未知厂商返回 null', () => {
    assert.equal(getVendorProfile('unknown'), null)
    assert.equal(getVendorProfile(), null)
  })

  test('思科 resourceTypes 含 C9300/Catalyst(新增)', () => {
    const rt = getVendorProfile('ciscoH3cRuijie').detect.resourceTypes
    assert.ok(rt.includes('C9300'))
    assert.ok(rt.includes('Catalyst'))
  })
})
