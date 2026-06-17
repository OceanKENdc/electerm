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

  test('华为元数据结构完整', () => {
    const p = getVendorProfile('huawei')
    assert.equal(p.label, '华为')
    assert.ok(Array.isArray(p.detect.resourceTypes))
    assert.ok(p.detect.resourceTypes.includes('NE40E'))
    assert.ok(p.detect.resourceTypes.includes('MA5680T'))
    assert.ok(Array.isArray(p.promptPatterns) && p.promptPatterns.length >= 2)
    assert.ok(typeof p.pager === 'string' && p.pager.length > 0)
    assert.ok(Array.isArray(p.dangerVerbs) && p.dangerVerbs.includes('shutdown'))
    assert.ok(Array.isArray(p.commonReadCommands) && p.commonReadCommands.includes('display version'))
    assert.ok(typeof p.diagnoseGuide === 'string' && p.diagnoseGuide.length > 0)
  })

  test('BAS/OLT 专属命令在华为只读命令中', () => {
    const p = getVendorProfile('huawei')
    assert.ok(p.commonReadCommands.some(c => c.includes('ont') || c.includes('access-user')))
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
})
