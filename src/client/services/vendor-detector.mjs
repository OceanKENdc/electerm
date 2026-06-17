import { vendorProfiles, listVendorKeys } from './vendor-profiles.mjs'

// 厂商识别优先级:1.书签 vendor 字段  2.单点系统资源类型  3.提示符+版本关键字
export function detectVendor ({ vendor, resourceType, prompt, versionOutput } = {}) {
  // 1. 直接指定
  if (vendor && vendorProfiles[vendor]) {
    return { vendorKey: vendor, source: 'bookmark', profile: vendorProfiles[vendor] }
  }
  // 2. 资源类型匹配(最优自动信号,登录前即可得到)
  if (resourceType) {
    const hit = matchResourceType(resourceType)
    if (hit) {
      return { vendorKey: hit, source: 'resourceType', profile: vendorProfiles[hit] }
    }
  }
  // 3. 提示符 + 版本关键字
  if (prompt || versionOutput) {
    const hit = matchKeywords(prompt, versionOutput)
    if (hit) {
      return { vendorKey: hit, source: 'versionOutput', profile: vendorProfiles[hit] }
    }
  }
  return { vendorKey: null, source: 'unknown', profile: null }
}

function matchResourceType (resourceType) {
  const rt = String(resourceType).toUpperCase()
  for (const key of listVendorKeys()) {
    const types = vendorProfiles[key].detect.resourceTypes || []
    if (types.some(t => rt.includes(String(t).toUpperCase()))) {
      return key
    }
  }
  return null
}

function matchKeywords (prompt, versionOutput) {
  const text = [prompt, versionOutput].filter(Boolean).join('\n')
  for (const key of listVendorKeys()) {
    const kws = vendorProfiles[key].detect.promptKeywords || []
    if (kws.some(k => text.includes(k))) {
      return key
    }
  }
  return null
}

// 判断某文本是否是某厂商的设备提示符(用于命令完成检测 / 登录校验)
export function isDevicePrompt (text, vendorKey) {
  const profile = vendorProfiles[vendorKey]
  if (!profile) {
    return false
  }
  const trimmed = String(text || '').trim()
  return profile.promptPatterns.some(re => re.test(trimmed))
}
