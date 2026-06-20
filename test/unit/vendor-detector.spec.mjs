import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  detectVendor,
  isDevicePrompt
} from '../../src/client/services/vendor-detector.mjs'

describe('vendor-detector', () => {
  test('优先级1:书签 vendor 字段直接命中', () => {
    const r = detectVendor({ vendor: 'huawei' })
    assert.equal(r.vendorKey, 'huawei')
    assert.equal(r.source, 'bookmark')
    assert.ok(r.profile)
  })

  test('优先级2:资源类型 NE40E 命中华为', () => {
    const r = detectVendor({ resourceType: 'NE40E' })
    assert.equal(r.vendorKey, 'huawei')
    assert.equal(r.source, 'resourceType')
  })

  test('优先级2:资源类型 CE6800 命中华为(新增 CE 系列)', () => {
    const r = detectVendor({ resourceType: 'CE6800' })
    assert.equal(r.vendorKey, 'huawei')
    assert.equal(r.source, 'resourceType')
  })

  test('优先级2:资源类型 S5731 命中华为(新增 S5731)', () => {
    const r = detectVendor({ resourceType: 'S5731' })
    assert.equal(r.vendorKey, 'huawei')
  })

  test('优先级2:资源类型 C9300 命中思科(新增)', () => {
    const r = detectVendor({ resourceType: 'C9300' })
    assert.equal(r.vendorKey, 'ciscoH3cRuijie')
  })

  test('优先级2:资源类型 SG-6000-X6 命中山石(子串匹配)', () => {
    const r = detectVendor({ resourceType: 'SG-6000-X6' })
    assert.equal(r.vendorKey, 'hillstone')
  })

  test('优先级3:版本输出关键字命中华为', () => {
    const r = detectVendor({ versionOutput: 'Huawei Versatile Routing Platform Software VRP' })
    assert.equal(r.vendorKey, 'huawei')
    assert.equal(r.source, 'versionOutput')
  })

  test('优先级3:提示符关键字命中', () => {
    const r = detectVendor({ prompt: 'Ruijie#' })
    assert.equal(r.vendorKey, 'ciscoH3cRuijie')
  })

  test('优先级3:纯提示符形态 <NE40E> 命中华为(无厂商名关键字,靠形态正则兜底)', () => {
    const r = detectVendor({ prompt: '<NE40E>' })
    assert.equal(r.vendorKey, 'huawei')
  })

  test('优先级3:纯提示符形态 [HUAWEI] 系统视图命中华为', () => {
    const r = detectVendor({ prompt: '[HUAWEI]' })
    assert.equal(r.vendorKey, 'huawei')
  })

  test('书签字段优先于资源类型', () => {
    const r = detectVendor({ vendor: 'zte', resourceType: 'NE40E' })
    assert.equal(r.vendorKey, 'zte')
    assert.equal(r.source, 'bookmark')
  })

  test('全部无法识别返回 unknown', () => {
    const r = detectVendor({ resourceType: 'XXXX', prompt: 'foo' })
    assert.equal(r.vendorKey, null)
    assert.equal(r.source, 'unknown')
  })

  test('isDevicePrompt:华为用户视图提示符', () => {
    assert.equal(isDevicePrompt('<YAQJ-NE40E-02>', 'huawei'), true)
    assert.equal(isDevicePrompt('[YAQJ-NE40E-02]', 'huawei'), true)
  })

  test('isDevicePrompt:山石提示符', () => {
    assert.equal(isDevicePrompt('hillstone-fw#', 'hillstone'), true)
  })

  test('isDevicePrompt:未知厂商返回 false', () => {
    assert.equal(isDevicePrompt('<foo>', 'unknown'), false)
  })
})
