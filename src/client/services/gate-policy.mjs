// 模式 × 命令风险等级 → 放行/确认/拦截 的纯决策函数。
//
// 把「辅助模式每步确认、诊断模式只读放行 + 修改/高危拦截」从 system prompt 的
// 软建议变成硬规则,让两个操作模式的差异肉眼可见、不依赖 AI 自觉:
//   - assist (辅助):所有过 Gate 的命令(含只读)都需 inline 确认 —— 用户手把手盯每一步。
//   - diagnose(诊断):只读命令自动连续跑;修改/高危命令直接拦截(诊断只查不改)。
//   - 非 Gate 工具(非命令类,如 list_tabs):一律 auto_run。
//   - ask / 未知模式:保守起见也走 confirm(防御性兜底;ask 理论上不进 agent loop)。
//
// 纯函数,无副作用,可独立单测。agent.js 只负责按返回的 action 执行。
import { GATE_LEVELS } from './command-gate.mjs'

export const GATE_ACTIONS = {
  AUTO_RUN: 'auto_run', // 直接执行(诊断模式只读 / 非 Gate 工具)
  CONFIRM: 'confirm', // 弹 inline 确认(辅助模式所有命令 / ask 保守兜底)
  BLOCK: 'block' // 直接拒绝不执行(诊断模式修改/高危)
}

function levelLabel (level) {
  if (level === GATE_LEVELS.HIGH_RISK) return '高危'
  if (level === GATE_LEVELS.MODIFY) return '修改'
  return '只读'
}

// 返回 { action } 或 { action: BLOCK, reason }。
//   mode: 'ask' | 'assist' | 'diagnose'
//   gate: gateToolCall 的返回,{ needsGate, level, command, reason, ... }
export function decideGateAction (mode, gate) {
  if (!gate || !gate.needsGate) {
    return { action: GATE_ACTIONS.AUTO_RUN }
  }

  if (mode === 'diagnose') {
    if (gate.level === GATE_LEVELS.READ_ONLY) {
      return { action: GATE_ACTIONS.AUTO_RUN }
    }
    return {
      action: GATE_ACTIONS.BLOCK,
      reason: `诊断模式为只读排查,禁止执行${levelLabel(gate.level)}命令「${gate.command}」。如需修改,请切换到「辅助」模式。`
    }
  }

  // assist 及其他模式(含 ask 兜底):所有命令都确认,保守最安全
  return { action: GATE_ACTIONS.CONFIRM }
}
