// AI 聊天模式纯函数(无副作用,可独立单测)。
//
// chatEntry.mode 三态(Plan 5 由两态 'ask'|'agent' 扩展而来):
//   'ask'      问答   — 纯对话,不碰终端(startRequest)
//   'assist'   辅助   — 用户下指令,AI 解释 + 执行单步命令(runAgentLoop)
//   'diagnose' 诊断   — AI 按厂商 diagnoseGuide 自主只读排查(runAgentLoop)
// assist/diagnose 都走 runAgentLoop(都有工具),区别仅在系统提示风格。
//
// UI 用两层开关呈现,避免原 Ask/Agent 标签含义模糊:
//   第一层「问答 / 操作」—— 决定要不要碰终端(ask vs assist/diagnose)
//   第二层「辅助 / 诊断」—— 仅"操作"时显示,决定碰终端时的工作方式
// localStorage 持久化旧值 'agent'(Plan 5 前的 Agent 模式)归一为 'assist'。

export const MODES = {
  ASK: 'ask',
  ASSIST: 'assist',
  DIAGNOSE: 'diagnose'
}

const VALID_MODES = new Set([MODES.ASK, MODES.ASSIST, MODES.DIAGNOSE])

// localStorage 存的值 → 规范 mode。
//   旧 'agent'(Plan 5 前的 Agent 模式) → 'assist'
//   三态合法值 → 原样
//   其它(空 / null / 非法)→ 'ask'(默认问答)
export function normalizeMode (stored) {
  if (stored === 'agent') {
    return MODES.ASSIST
  }
  if (typeof stored === 'string' && VALID_MODES.has(stored)) {
    return stored
  }
  return MODES.ASK
}

// 是否"碰终端"模式(assist/diagnose 走 runAgentLoop;ask 走纯对话 startRequest)。
export function isAgentMode (mode) {
  return mode === MODES.ASSIST || mode === MODES.DIAGNOSE
}

export function isDiagnoseMode (mode) {
  return mode === MODES.DIAGNOSE
}

// 第一层开关当前选中值:'问答' | '操作'。
export function layer1ValueOf (mode) {
  return isAgentMode(mode) ? '操作' : '问答'
}

// 第二层开关当前选中值:'辅助' | '诊断' | null(问答时第二层不显示)。
export function layer2ValueOf (mode) {
  if (mode === MODES.DIAGNOSE) {
    return '诊断'
  }
  if (mode === MODES.ASSIST) {
    return '辅助'
  }
  return null
}
