import { useState, useEffect } from 'react'
import { Tag, Input, Checkbox } from 'antd'
import {
  CaretDownOutlined,
  CaretRightOutlined,
  LoadingOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  WarningOutlined,
  StopOutlined,
  CodeOutlined,
  DatabaseOutlined
} from '@ant-design/icons'
import { GATE_LEVELS } from '../../services/command-gate.mjs'

const toolIcons = {
  send_terminal_command: CodeOutlined,
  get_terminal_output: CodeOutlined,
  open_local_terminal: CodeOutlined,
  list_tabs: CodeOutlined,
  get_active_tab: CodeOutlined,
  switch_tab: CodeOutlined,
  list_bookmarks: DatabaseOutlined,
  open_bookmark: DatabaseOutlined,
  add_bookmark: DatabaseOutlined
}

function formatResult (result) {
  if (!result) return ''
  try {
    const parsed = JSON.parse(result)
    if (parsed.output) return parsed.output
    return JSON.stringify(parsed, null, 2)
  } catch {
    return result
  }
}

// 状态 → Tag 文本 / 颜色。inline 确认新增 awaiting_confirm(待确认)/rejected(已取消)。
const STATUS_TAG = {
  running: { label: '执行中', color: 'processing' },
  awaiting_confirm: { label: '待确认', color: 'warning' },
  completed: { label: '完成', color: 'success' },
  rejected: { label: '已取消', color: 'warning' },
  error: { label: '失败', color: 'error' }
}

export default function AgentToolCallCard ({ toolCall }) {
  // 待确认态也默认展开,确保用户看到确认 UI
  const [expanded, setExpanded] = useState(
    toolCall.status === 'running' || toolCall.status === 'awaiting_confirm'
  )
  const [acknowledged, setAcknowledged] = useState(false)
  const [typed, setTyped] = useState('')
  const { name, args, status, result } = toolCall
  const Icon = toolIcons[name] || CodeOutlined

  // 每次进入待确认态重置本地输入(防上一次高危确认的打勾/输入残留)
  useEffect(() => {
    if (status === 'awaiting_confirm') {
      setAcknowledged(false)
      setTyped('')
    }
  }, [status])

  function renderStatus () {
    if (status === 'running') {
      return <LoadingOutlined className='agent-tool-status-running' />
    }
    if (status === 'awaiting_confirm') {
      return <WarningOutlined className='agent-tool-status-awaiting' />
    }
    if (status === 'completed') {
      return <CheckCircleOutlined className='agent-tool-status-completed' />
    }
    if (status === 'rejected') {
      return <StopOutlined className='agent-tool-status-rejected' />
    }
    return <CloseCircleOutlined className='agent-tool-status-error' />
  }

  function renderTag () {
    const t = STATUS_TAG[status] || { label: status, color: 'default' }
    return (
      <Tag color={t.color} className='agent-tool-tag'>
        {t.label}
      </Tag>
    )
  }

  // inline 确认 UI:仅待确认态且挂了 gate 时渲染。逻辑迁移自 command-confirm-dialog.jsx。
  // 高危🔴仍需「打勾 + 逐字输入完整命令」才点亮确认(安全红线不削弱,只是位置从弹窗移到这张卡)。
  function renderConfirmUI () {
    if (status !== 'awaiting_confirm' || !toolCall.gate) {
      return null
    }
    const { command, level, reason } = toolCall.gate
    const isHighRisk = level === GATE_LEVELS.HIGH_RISK
    const isModify = level === GATE_LEVELS.MODIFY
    const canConfirm = isHighRisk ? (acknowledged && typed === command) : true
    return (
      <div className={`cmd-confirm-inline ${isHighRisk ? 'high-risk' : isModify ? 'modify' : 'read-only'}`}>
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
          : isModify
            ? (
              <div className='modify-warn'>这是修改操作,可能影响业务。确认执行?</div>
              )
            : (
              <div className='read-only-hint'>这是只读命令,无风险。确认执行?</div>
              )}
        <div className='cmd-actions'>
          <button className='cmd-cancel' onClick={() => window.store.rejectCommandConfirm()}>取消</button>
          <button
            className={`cmd-confirm ${isHighRisk ? 'danger' : 'warning'}`}
            onClick={() => window.store.resolveCommandConfirm()}
            disabled={!canConfirm}
          >
            确认执行
          </button>
        </div>
      </div>
    )
  }

  // 待确认时锁定展开:点击 header 不收起,强制用户看到确认 UI
  const lockExpanded = status === 'awaiting_confirm'

  return (
    <div className={`agent-tool-call-card agent-tool-${status}`}>
      <div
        className='agent-tool-header pointer'
        onClick={() => {
          if (!lockExpanded) {
            setExpanded(!expanded)
          }
        }}
      >
        {expanded ? <CaretDownOutlined /> : <CaretRightOutlined />}
        <Icon className='mg1l' />
        <span className='mg1l agent-tool-name'>{name}</span>
        {renderTag()}
        {renderStatus()}
      </div>
      {(expanded || lockExpanded) && (
        <div className='agent-tool-detail'>
          {args && Object.keys(args).length > 0 && (
            <div className='agent-tool-args'>
              <div className='agent-tool-label'>Arguments:</div>
              <pre className='agent-tool-pre'>{JSON.stringify(args, null, 2)}</pre>
            </div>
          )}
          {renderConfirmUI()}
          {result && (
            <div className='agent-tool-result'>
              <div className='agent-tool-label'>Result:</div>
              <pre className='agent-tool-pre'>{formatResult(result)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
