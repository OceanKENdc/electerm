const axios = require('axios')
const { StringDecoder } = require('string_decoder')
const log = require('../common/log')
const defaultSettings = require('../common/config-default')
const { createProxyAgent } = require('./proxy-agent')

// 从 content 中提取 <think>...</think> 标签(兜底方案)。
// 返回 { reasoning, cleanContent };无标签时 reasoning=''、cleanContent 原样返回。
// 支持多个 think 块(全部拼接到 reasoning)。
function extractThinkTags (content) {
  if (typeof content !== 'string' || !content.includes('<think>')) {
    return { reasoning: '', cleanContent: content }
  }
  const blocks = [...content.matchAll(/<think>([\s\S]*?)<\/think>/g)]
  if (!blocks.length) {
    return { reasoning: '', cleanContent: content }
  }
  const reasoning = blocks.map(m => m[1].trim()).join('\n\n')
  const cleanContent = content.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  return { reasoning, cleanContent }
}

// Store for ongoing streaming sessions
const streamingSessions = new Map()

// Stop an ongoing streaming session
exports.stopStream = (sessionId) => {
  const session = streamingSessions.get(sessionId)
  if (!session) {
    return { error: 'Session not found' }
  }

  // Destroy the stream to stop receiving data
  if (session.stream && !session.stream.destroyed) {
    session.stream.destroy()
  }

  // Mark as completed (not an error, just stopped by user)
  session.completed = true
  session.stopped = true

  // Clean up
  streamingSessions.delete(sessionId)

  return { stopped: true }
}

// 提取 axios 错误的详细信息:优先返回上游响应体里的错误文案,
// 让"测试连接"等场景能看到中转站返回的具体原因(如 503 时的真实报错),
// 而不是只显示 axios 通用文案 "Request failed with status code N"。
function formatAIError (e) {
  const status = e?.response?.status
  const data = e?.response?.data
  let detail = ''
  if (typeof data === 'string') {
    detail = data
  } else if (data && typeof data === 'object') {
    const msg = data.error?.message || data.message || data.error
    detail = typeof msg === 'string' ? msg : (msg ? JSON.stringify(msg) : JSON.stringify(data))
  }
  if (detail && detail.length > 500) {
    detail = detail.slice(0, 500) + '...'
  }
  const base = status ? `HTTP ${status}` : (e?.message || 'Unknown error')
  return {
    error: detail ? `${base} - ${detail}` : base,
    status
  }
}

const createAIClient = (baseURL, apiKey, proxy) => {
  const config = {
    baseURL,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    }
  }

  // Add proxy agent if proxy is provided
  const agent = proxy ? createProxyAgent(proxy) : null
  if (agent) {
    config.httpsAgent = agent
    config.proxy = false // Disable default proxy behavior when using agent
  }

  return axios.create(config)
}

exports.AIchatWithTools = async (messages, model, baseURL, path, apiKey, proxy, tools, thinking) => {
  try {
    const client = createAIClient(baseURL, apiKey, proxy)
    const requestData = {
      model,
      messages,
      stream: false
    }
    if (tools && tools.length) {
      requestData.tools = tools
    }
    // qwen3 thinking 开关(vLLM 原生 chat_template_kwargs + 顶层兜底)
    if (thinking === true || thinking === false) {
      requestData.chat_template_kwargs = { enable_thinking: thinking }
      requestData.enable_thinking = thinking
    }
    const response = await client.post(path, requestData)
    const choice = response.data.choices[0]
    const message = choice.message || {}
    // 提取思考过程:优先 reasoning_content(vLLM 原生解析),兜底从 content 解析 <think> 标签
    let reasoning = message.reasoning_content || ''
    let finalContent = message.content || ''
    if (!reasoning) {
      const extracted = extractThinkTags(finalContent)
      reasoning = extracted.reasoning
      finalContent = extracted.cleanContent
    }
    return {
      message: { ...message, content: finalContent },
      reasoning
    }
  } catch (e) {
    log.error('AI chat with tools error', e)
    const { error } = formatAIError(e)
    return { error }
  }
}

exports.AIchat = async (
  prompt,
  model = defaultSettings.modelAI,
  role = defaultSettings.roleAI,
  baseURL = defaultSettings.baseURLAI,
  path = defaultSettings.apiPathAI,
  apiKey,
  proxy = defaultSettings.proxyAI,
  stream = true,
  thinking
) => {
  try {
    const client = createAIClient(baseURL, apiKey, proxy)

    // Determine if we should use streaming based on the prompt content
    // Command suggestions should not use streaming for quick response
    const isCommandSuggestion = prompt.includes('give me max 5 command suggestions')
    const useStream = stream && !isCommandSuggestion

    const requestData = {
      model,
      messages: [
        {
          role: 'system',
          content: role
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      stream: useStream
    }

    // qwen3 thinking 开关(vLLM 原生 chat_template_kwargs + 顶层兜底)
    if (thinking === true || thinking === false) {
      requestData.chat_template_kwargs = { enable_thinking: thinking }
      requestData.enable_thinking = thinking
    }

    if (useStream) {
      // For streaming responses, initiate streaming and return session info
      const response = await client.post(path, requestData, {
        responseType: 'stream'
      })

      const sessionId = Date.now().toString() + Math.random().toString(36).substr(2, 9)
      const sessionData = {
        stream: response.data,
        content: '',
        reasoning: '',
        completed: false,
        error: null
      }

      streamingSessions.set(sessionId, sessionData)

      // Start processing the stream
      processStream(sessionId, sessionData)

      return {
        sessionId,
        isStream: true,
        hasMore: true,
        content: ''
      }
    } else {
      // For non-streaming responses (command suggestions and when stream=false)
      const response = await client.post(path, requestData)
      const message = response.data.choices[0].message || {}
      // 提取思考过程:兜底从 content 解析 <think> 标签
      let reasoning = message.reasoning_content || ''
      let finalContent = message.content || ''
      if (!reasoning) {
        const extracted = extractThinkTags(finalContent)
        reasoning = extracted.reasoning
        finalContent = extracted.cleanContent
      }
      return {
        response: finalContent,
        reasoning,
        isStream: false
      }
    }
  } catch (e) {
    log.error('AI chat error')
    log.error(e)
    const { error, status } = formatAIError(e)
    return {
      error,
      status,
      stack: process.env.NODE_ENV === 'development' ? e.stack : undefined
    }
  }
}

// Function to get the current state of a streaming session
exports.getStreamContent = (sessionId) => {
  const session = streamingSessions.get(sessionId)
  if (!session) {
    return {
      error: 'Session not found'
    }
  }

  const result = {
    content: session.content,
    reasoning: session.reasoning,
    hasMore: !session.completed,
    isStream: true
  }

  if (session.error) {
    result.error = session.error
  }

  // Clean up completed sessions
  if (session.completed || session.error) {
    streamingSessions.delete(sessionId)
  }

  return result
}

// Process streaming data
function processStream (sessionId, sessionData) {
  let buffer = ''
  const decoder = new StringDecoder('utf8')

  const processLines = (shouldFlush = false) => {
    const lines = buffer.split('\n')
    buffer = shouldFlush ? '' : lines.pop()
    const linesToProcess = shouldFlush ? lines.filter(Boolean).concat(buffer ? [buffer] : []) : lines

    for (const line of linesToProcess) {
      if (line.trim() === '') continue
      if (line.trim() === 'data: [DONE]') {
        sessionData.completed = true
        return
      }

      if (line.startsWith('data: ')) {
        try {
          const data = JSON.parse(line.slice(6))
          if (data.choices && data.choices[0] && data.choices[0].delta) {
            const delta = data.choices[0].delta
            if (delta.content) {
              // 流式兜底:若 content 含 <think> 标签(后端未解析 reasoning_content),剥离并转存
              const extracted = extractThinkTags(delta.content)
              if (extracted.reasoning) {
                sessionData.reasoning += extracted.reasoning
              }
              sessionData.content += extracted.cleanContent
            }
            // qwen3 thinking:reasoning_content 累加(vLLM 流式返回 delta.reasoning_content)
            if (delta.reasoning_content) {
              sessionData.reasoning += delta.reasoning_content
            }
          }
        } catch (e) {
          log.error('Error parsing stream data:', e)
        }
      }
    }
  }

  sessionData.stream.on('data', (chunk) => {
    buffer += decoder.write(chunk)
    processLines()
  })

  sessionData.stream.on('end', () => {
    buffer += decoder.end()
    processLines(true)
    sessionData.completed = true
  })

  sessionData.stream.on('error', (error) => {
    sessionData.error = error.message
    sessionData.completed = true
  })
}

// Exported for unit testing
exports.extractThinkTags = extractThinkTags
