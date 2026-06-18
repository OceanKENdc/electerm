// Command Gate 确认机制:agent 执行命令类工具时,修改/高危命令弹窗等待用户确认。
//
// pendingCommandConfirm = { command, level, reason, matched, resolve } | null
//   - requestCommandConfirm(gateResult) → Promise<boolean>  true=确认执行 / false=取消
//   - resolveCommandConfirm()  用户确认 → resolve(true) + 清空 pending
//   - rejectCommandConfirm()   用户取消 → resolve(false) + 清空 pending
//
// 注意:取消用 resolve(false) 而非 reject(),避免 agent 循环里出现未捕获的 Promise rejection。
import { exclude } from 'manate'

export default Store => {
  Store.prototype.requestCommandConfirm = function (gateResult) {
    return new Promise(resolve => {
      window.store.pendingCommandConfirm = exclude({
        command: gateResult.command,
        level: gateResult.level,
        reason: gateResult.reason,
        matched: gateResult.matched,
        resolve
      })
    })
  }

  Store.prototype.resolveCommandConfirm = function () {
    const pending = window.store.pendingCommandConfirm
    if (pending) {
      pending.resolve(true)
      window.store.pendingCommandConfirm = null
    }
  }

  Store.prototype.rejectCommandConfirm = function () {
    const pending = window.store.pendingCommandConfirm
    if (pending) {
      pending.resolve(false)
      window.store.pendingCommandConfirm = null
    }
  }
}
