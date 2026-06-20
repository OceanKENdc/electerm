// AI 诊断/辅助模式系统提示注入文本(纯函数,无副作用,可独立单测)。
//
// 两种"操作"模式(assist/diagnose 都走 runAgentLoop)共用堡垒机通用段落
// (agent.js 的 buildAgentSystemPrompt),区别仅在这两段额外注入的"工作方式"指引:
//   - diagnose:AI 按厂商 diagnoseGuide 自主只读排查,得出结论后向用户汇报
//   - assist :用户下指令,AI 解释 + 执行单步,不自主连续多步
//
// 注入什么不依赖 window/store(纯函数),agent.js 只负责把文本拼进 system prompt。
import { getVendorProfile } from './vendor-profiles.mjs'

// 未知/空厂商时的通用诊断指引(降级兜底,不依赖任何厂商,诊断模式照常可用)。
const GENERIC_DIAGNOSE_GUIDE = '诊断模式:你正在自主排查故障。先用只读命令收集信息(display version / show interface / cpu / memory / log 等),逐步定位,得出结论后向用户汇报。修改/高危命令仍需逐条确认。'

// 渲染 commonReadCommands(兼容旧数组结构与新分组对象结构)。
function renderCommandsByScene (profile) {
  const c = profile.commonReadCommands
  if (Array.isArray(c)) {
    return '常用只读命令:' + c.join(' / ')
  }
  const scenes = {
    query: '信息查询/定位',
    diagnose: '故障诊断',
    inspect: '日常巡检',
    config: '配置查看'
  }
  return Object.entries(scenes)
    .filter(([k]) => c[k]?.length)
    .map(([k, label]) => `- ${label}:${c[k].join(' / ')}`)
    .join('\n')
}

// 诊断模式系统提示注入文本。
//   已知厂商:注入该厂商 diagnoseGuide(排查思路)+ commonReadCommands(高频只读命令)。
//   未知/空厂商:注入通用只读指引,不抛错(诊断模式仍可用,只是没有厂商特定弹药)。
export function buildDiagnoseGuideText (vendorKey) {
  const profile = getVendorProfile(vendorKey)
  if (!profile) {
    return GENERIC_DIAGNOSE_GUIDE
  }
  return `诊断模式:你正在自主排查 ${profile.label} 设备故障。排查指引:${profile.diagnoseGuide}。可直接 run_device_command 执行的高频只读命令:${renderCommandsByScene(profile)}。按指引逐步排查,先只读收集信息得出初步判断,再向用户汇报结论与下一步建议;修改/高危命令仍需逐条确认。`
}

// 辅助模式系统提示注入文本:用户下指令,AI 解释 + 执行单步,不自主连续多步。
// 已知厂商时注入厂商命令库,让 AI 按设备类型选正确语法(如华为用 display、思科用 show)。
export function buildAssistGuideText (vendorKey) {
  const profile = getVendorProfile(vendorKey)
  const vendorSection = profile
    ? `\n当前设备厂商:${profile.label}。请使用该厂商正确语法执行命令(见下方分组)。${renderCommandsByScene(profile)}`
    : '\n(尚未登录设备或厂商未识别;登录后我会告诉你厂商与命令库。)'
  return '辅助模式工作方式:\n' +
    '1. 每执行一条命令前,用一句话说明你这一步想查什么/做什么。\n' +
    '2. 只读命令(查询/诊断/巡检)可连续执行,无需逐步确认;修改/高危命令会触发确认。\n' +
    '3. 查到关键信息后用一句话总结结论再继续。\n' +
    '不要用设备名缩写等碎片关键词反复搜索。' + vendorSection
}
