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

// 诊断模式系统提示注入文本。
//   已知厂商:注入该厂商 diagnoseGuide(排查思路)+ commonReadCommands(高频只读命令)。
//   未知/空厂商:注入通用只读指引,不抛错(诊断模式仍可用,只是没有厂商特定弹药)。
export function buildDiagnoseGuideText (vendorKey) {
  const profile = getVendorProfile(vendorKey)
  if (!profile) {
    return GENERIC_DIAGNOSE_GUIDE
  }
  return `诊断模式:你正在自主排查 ${profile.label} 设备故障。排查指引:${profile.diagnoseGuide}。可直接 run_device_command 执行的高频只读命令:${profile.commonReadCommands.join(' / ')}。按指引逐步排查,先只读收集信息得出初步判断,再向用户汇报结论与下一步建议;修改/高危命令仍需逐条确认。`
}

// 辅助模式系统提示注入文本:用户下指令,AI 解释 + 执行单步,不自主连续多步。
export function buildAssistGuideText () {
  return '辅助模式:用户给你具体指令,你先解释要做什么,再执行单步命令并展示结果,重要操作前确认。不要未经用户同意连续自主执行多步操作;每一步都先说明再动手。'
}
