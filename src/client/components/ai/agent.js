import { agentTools, executeToolCall } from './agent-tools'
import { gateToolCall } from '../../services/command-gate-adapter.mjs'
import { buildDiagnoseGuideText, buildAssistGuideText } from '../../services/agent-diagnose-prompt.mjs'
import { decideGateAction, GATE_ACTIONS } from '../../services/gate-policy.mjs'

const MAX_ITERATIONS = 150

// 从全局配置组装 Command Gate 选项。
// vendorKey 取自当前 tab 的设备会话上下文:登上网络设备后自动启用该厂商的危险词,
// 退出设备(回到堡垒机菜单)后 deviceSession 清空、vendorKey 回落为 null,Gate 回退全局词。
function buildGateOptions () {
  const cg = (window.store.config && window.store.config.commandGate) || {}
  const tab = window.store.currentTab
  const vendorKey = (tab && tab.deviceSession && tab.deviceSession.vendorKey) || null
  return {
    vendorKey,
    strictness: cg.strictness || 'standard',
    extraDangerVerbs: cg.dangerVerbs || [],
    whitelist: cg.whitelist || []
  }
}

function buildAgentSystemPrompt (config, mode = 'assist') {
  const lang = config.languageAI || window.store.getLangName()
  const baseRole = config.roleAI || 'You are a helpful assistant.'
  // 当前设备厂商(复用 Gate 的取法);未登录设备时为空,诊断指引降级为通用文本
  const vendorKey = buildGateOptions().vendorKey || ''
  // 操作模式(assist/diagnose)的"工作方式"指引,追加在通用段落之后;ask 走不到此 prompt
  let modeGuide = ''
  if (mode === 'diagnose') {
    modeGuide = buildDiagnoseGuideText(vendorKey)
  } else if (mode === 'assist') {
    modeGuide = buildAssistGuideText()
  }
  const modeSection = modeGuide ? `\n\n${modeGuide}` : ''
  return `${baseRole}

You are operating inside electerm, a terminal/SSH client. You have access to tools that let you:
- Run commands in terminal tabs and read their output
- Open new terminal tabs (local or SSH)
- Manage bookmarks (create, list, open connections)
- Switch between tabs
- Transfer files via SFTP (upload, download, list, read, delete remote files)

When the user asks you to perform terminal operations, use the available tools.
Always explain what you are doing before executing commands.
If a command produces errors, analyze the output and try to fix the issue.
Prefer using the active terminal unless the user specifies otherwise.
For SSH connections, prefer using open_tab to connect directly, or create a bookmark with add_bookmark and open it with open_bookmark if the user wants to save the connection.
For file transfers, use the sftp_upload and sftp_download tools. The tab must be an SSH/FTP connection with SFTP initialized.

堡垒机(单点系统)网络设备运维:
- 登录设备:用户说"登录 <IP/名称>"时,调用 connect_device(keyword=...)。它会自动搜索、唯一命中时登录、核对设备名、识别厂商、关闭分页;多结果时会暂停,提示用户手动选择。
- 执行命令:登上设备后用 run_device_command(command=...)。display/show 等只读命令自动放行;system-view/save 等修改命令会弹确认;reboot/shutdown 等高危命令需用户打勾并逐字输入完整命令确认。
- 退出设备:用 disconnect_device(发 q 返回菜单)。堡垒机下退出设备统一用 q,不要用 exit/quit/logout。
- 安全:若 connect_device 返回 deviceNameUnchecked=true(设备名未严格核对),执行任何命令前必须先向用户复述当前设备名请其确认。登错设备会自动 q 退出,届时停止操作并向用户说明。

Reply in ${lang} language.${modeSection}`
}

function updateChatEntry (chatEntry, updates) {
  const index = window.store.aiChatHistory.findIndex(i => i.id === chatEntry.id)
  if (index !== -1) {
    Object.assign(window.store.aiChatHistory[index], updates)
    window.store.aiChatHistory = [...window.store.aiChatHistory]
  }
}

async function callBackendAIchatWithTools (messages, config) {
  return window.pre.runGlobalAsync(
    'AIchatWithTools',
    messages,
    config.modelAI,
    config.baseURLAI,
    config.apiPathAI,
    config.apiKeyAI,
    config.proxyAI,
    agentTools
  )
}

export async function runAgentLoop (chatEntry, config, abortRef, setIsStreaming) {
  window.store.agentRunning = true
  try {
    const messages = [
      { role: 'system', content: buildAgentSystemPrompt(config, chatEntry.mode) },
      { role: 'user', content: chatEntry.prompt }
    ]
    const toolCallsLog = []
    let accumulatedContent = ''

    setIsStreaming(true)
    updateChatEntry(chatEntry, {
      toolCalls: [],
      response: ''
    })

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
      if (abortRef && abortRef.current) {
        setIsStreaming(false)
        updateChatEntry(chatEntry, {
          response: accumulatedContent + '\n\n*(Agent stopped by user)*'
        })
        return
      }

      const result = await callBackendAIchatWithTools(messages, config)

      if (result.error) {
        setIsStreaming(false)
        updateChatEntry(chatEntry, {
          response: accumulatedContent + `\n\n**Error:** ${result.error}`
        })
        return
      }

      const assistantMessage = result.message
      if (!assistantMessage) {
        setIsStreaming(false)
        updateChatEntry(chatEntry, {
          response: accumulatedContent || 'No response from AI.'
        })
        return
      }

      messages.push(assistantMessage)

      if (assistantMessage.content) {
        accumulatedContent += (accumulatedContent ? '\n\n' : '') + assistantMessage.content
        updateChatEntry(chatEntry, {
          response: accumulatedContent
        })
      }

      if (!assistantMessage.tool_calls || assistantMessage.tool_calls.length === 0) {
        setIsStreaming(false)
        updateChatEntry(chatEntry, {
          response: accumulatedContent
        })
        return
      }

      for (const toolCall of assistantMessage.tool_calls) {
        if (abortRef && abortRef.current) {
          setIsStreaming(false)
          updateChatEntry(chatEntry, {
            response: accumulatedContent + '\n\n*(Agent stopped by user)*'
          })
          return
        }

        let args
        try {
          args = JSON.parse(toolCall.function.arguments)
        } catch {
          args = {}
        }

        const toolEntry = {
          id: toolCall.id,
          name: toolCall.function.name,
          args,
          status: 'running',
          result: null
        }
        toolCallsLog.push(toolEntry)
        updateChatEntry(chatEntry, {
          toolCalls: [...toolCallsLog]
        })

        let toolResult
        try {
          // === Command Gate 决策(辅助=每步确认 / 诊断=只读放行 + 修改/高危拦截) ===
          // 决策矩阵抽到 gate-policy.mjs 纯函数(可单测);此处只按 action 执行。
          const gate = gateToolCall(toolCall.function.name, args, buildGateOptions())
          const decision = decideGateAction(chatEntry.mode, gate)

          if (decision.action === GATE_ACTIONS.BLOCK) {
            // 诊断模式禁止修改/高危:不执行,把拦截原因回灌给 AI(它会提示用户切辅助)
            toolEntry.status = 'rejected'
            toolResult = JSON.stringify({ skipped: true, message: decision.reason })
            toolEntry.result = toolResult
            updateChatEntry(chatEntry, {
              toolCalls: [...toolCallsLog]
            })
            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: toolResult
            })
            continue
          }

          if (decision.action === GATE_ACTIONS.CONFIRM) {
            // inline 确认:先写「待确认」态进工具卡(触发卡片自渲染确认 UI),再挂起等待用户确认/取消
            toolEntry.status = 'awaiting_confirm'
            toolEntry.gate = gate // 含 command/level/reason,供卡片渲染预览与风险说明
            updateChatEntry(chatEntry, {
              toolCalls: [...toolCallsLog]
            })

            const approved = await window.store.requestCommandConfirm(gate)

            toolEntry.gate = null // 确认已结束,收起确认 UI
            if (!approved) {
              // 用户取消:命令不执行,把「取消」回灌给 AI(AI 据此调整,不卡死)
              toolEntry.status = 'rejected' // 区别于 completed(橙色「已取消」,而非绿色对勾)
              toolResult = JSON.stringify({
                skipped: true,
                message: `用户取消了命令: ${gate.command}`
              })
              toolEntry.result = toolResult
              updateChatEntry(chatEntry, {
                toolCalls: [...toolCallsLog]
              })
              messages.push({
                role: 'tool',
                tool_call_id: toolCall.id,
                content: toolResult
              })
              continue
            }
            // approved:落回下方 executeToolCall,status 执行后置 completed
          }
          // === 执行工具(auto_run 或 approved 后) ===
          toolResult = await executeToolCall(toolCall.function.name, args)
          toolEntry.status = 'completed'
          toolEntry.result = toolResult
        } catch (err) {
          toolEntry.status = 'error'
          toolEntry.result = err.message
        }

        updateChatEntry(chatEntry, {
          toolCalls: [...toolCallsLog]
        })

        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: toolEntry.result
        })
      }
    }

    setIsStreaming(false)
    updateChatEntry(chatEntry, {
      response: accumulatedContent + '\n\n*(Agent reached maximum iterations)*'
    })
  } finally {
    window.store.agentRunning = false
  }
}
