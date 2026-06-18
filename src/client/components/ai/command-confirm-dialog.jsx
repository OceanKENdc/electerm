import { useState, useEffect } from 'react'
import { Input, Checkbox } from 'antd'
import Modal from '../common/modal'
import { auto } from 'manate/react'
import { GATE_LEVELS } from '../../services/command-gate.mjs'

// 命令确认弹窗:监听 store.pendingCommandConfirm。
// - modify(🟡):警告"修改操作,可能影响业务" + 确认/取消
// - high_risk(🔴):红框 + AI 风险说明 + "我了解风险"打勾 + 逐字输入完整命令才点亮确认
// read_only 不弹(agent 层已直放)。
export default auto(function CommandConfirmDialog ({ store }) {
  const { pendingCommandConfirm: pending } = store
  const [acknowledged, setAcknowledged] = useState(false)
  const [typed, setTyped] = useState('')

  // 每次新的确认请求到来,重置本地输入态
  useEffect(() => {
    if (pending) {
      setAcknowledged(false)
      setTyped('')
    }
  }, [pending])

  if (!pending) {
    return null
  }

  const { command, level, reason } = pending
  const isHighRisk = level === GATE_LEVELS.HIGH_RISK
  // 高危:必须打勾 + 逐字输入完整命令 才允许确认(防误点 / 防盲目同意)
  const canConfirm = isHighRisk ? (acknowledged && typed === command) : true

  function handleConfirm () {
    if (!canConfirm) {
      return
    }
    window.store.resolveCommandConfirm()
  }

  function handleCancel () {
    window.store.rejectCommandConfirm()
  }

  return (
    <Modal
      open
      onCancel={handleCancel}
      footer={null}
      title={isHighRisk ? '⚠ 高危命令确认' : '修改命令确认'}
      width='600px'
      destroyOnClose
      className={`command-confirm-dialog ${isHighRisk ? 'high-risk' : 'modify'}`}
    >
      <div className='cmd-preview'>
        <div className='cmd-label'>即将执行的命令:</div>
        <pre className='cmd-text'>{command}</pre>
      </div>
      {reason && (
        <div className='cmd-reason'>
          <span className='reason-label'>风险说明:</span>{reason}
        </div>
      )}
      {isHighRisk
        ? (
          <div className='high-risk-controls'>
            <div className='warn-line'>
              这是高危操作,可能导致设备重启、配置丢失或业务中断。请确认你完全了解后果。
            </div>
            <Checkbox
              checked={acknowledged}
              onChange={e => setAcknowledged(e.target.checked)}
            >
              我了解此操作的风险
            </Checkbox>
            <div className='type-confirm'>
              <div className='type-label'>为确认,请逐字输入上面的命令:</div>
              <Input
                value={typed}
                onChange={e => setTyped(e.target.value)}
                placeholder={command}
              />
            </div>
          </div>
          )
        : (
          <div className='modify-warn'>这是修改操作,可能影响业务。确认执行?</div>
          )}
      <div className='cmd-actions'>
        <button className='cmd-cancel' onClick={handleCancel}>取消</button>
        <button
          className={`cmd-confirm ${isHighRisk ? 'danger' : 'warning'}`}
          onClick={handleConfirm}
          disabled={!canConfirm}
        >
          确认执行
        </button>
      </div>
    </Modal>
  )
})
