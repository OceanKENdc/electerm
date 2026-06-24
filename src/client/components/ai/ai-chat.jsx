import { useState, useCallback, useEffect } from 'react'
import { Flex, Input, Popconfirm, Segmented, Button } from 'antd'
import TabSelect from '../footer/tab-select'
import AiChatHistory from './ai-chat-history'
import uid from '../../common/uid'
import { pick } from 'lodash-es'
import {
  SettingOutlined,
  UnorderedListOutlined
} from '@ant-design/icons'
import {
  aiConfigWikiLink,
  aiChatModeLsKey
} from '../../common/constants'
import { getItem, setItem } from '../../common/safe-local-storage.js'
import { normalizeMode, isAgentMode, layer1ValueOf, layer2ValueOf } from './ai-mode.mjs'
import HelpIcon from '../common/help-icon'
import { refsStatic } from '../common/ref'
import './ai.styl'

const { TextArea } = Input
const MAX_HISTORY = 100

export default function AIChat (props) {
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState(() => normalizeMode(getItem(aiChatModeLsKey)))
  const isAgent = isAgentMode(mode)
  const submitDisabled = isAgent && props.agentRunning

  function handlePromptChange (e) {
    setPrompt(e.target.value)
  }

  function handleLayer1Change (val) {
    let m
    if (val === '操作') {
      m = isAgentMode(mode) ? mode : 'assist'
    } else {
      m = 'ask'
    }
    setItem(aiChatModeLsKey, m)
    setMode(m)
  }

  function handleLayer2Change (val) {
    const m = val === '诊断' ? 'diagnose' : 'assist'
    setItem(aiChatModeLsKey, m)
    setMode(m)
  }

  const handleSubmit = useCallback(function () {
    if (window.store.aiConfigMissing()) {
      window.store.toggleAIConfig()
    }
    if (!prompt.trim()) return

    const chatId = uid()
    const chatEntry = {
      prompt,
      response: '',
      isStreaming: false,
      pending: true,
      sessionId: null,
      mode,
      toolCalls: [],
      ...pick(props.config, [
        'nameAI',
        'modelAI',
        'roleAI',
        'baseURLAI',
        'apiPathAI',
        'apiKeyAI',
        'proxyAI',
        'languageAI'
      ]),
      timestamp: Date.now(),
      id: chatId
    }

    window.store.aiChatHistory.push(chatEntry)
    setPrompt('')

    if (window.store.aiChatHistory.length > MAX_HISTORY) {
      window.store.aiChatHistory.splice(MAX_HISTORY)
    }
  }, [prompt, mode])

  function renderHistory () {
    return (
      <AiChatHistory
        history={props.aiChatHistory}
      />
    )
  }

  function toggleConfig () {
    window.store.toggleAIConfig()
  }

  function clearHistory () {
    window.store.aiChatHistory = []
  }

  function renderTabSelect () {
    if (isAgent) {
      return null
    }
    return (
      <TabSelect
        selectedTabIds={props.selectedTabIds}
        tabs={props.tabs}
        activeTabId={props.activeTabId}
      />
    )
  }

  useEffect(() => {
    refsStatic.add('AIChat', {
      setPrompt,
      handleSubmit
    })
    if (props.rightPanelTab === 'ai' && window.store.aiConfigMissing()) {
      window.store.toggleAIConfig()
    }
    return () => {
      refsStatic.remove('AIChat')
    }
  }, [handleSubmit])

  if (props.rightPanelTab !== 'ai') {
    return null
  }

  const handleKeyPress = (e) => {
    if (!e.shiftKey) {
      e.preventDefault()
      if (!submitDisabled) {
        handleSubmit()
      }
    }
  }

  return (
    <Flex vertical className='ai-chat-container'>
      <Flex className='ai-chat-header' justify='space-between' align='center'>
        <span className='ai-chat-title'>AI Chat</span>
        <Flex align='center'>
          <SettingOutlined
            onClick={toggleConfig}
            className='pointer icon-hover mg1r'
          />
          <Popconfirm
            title={window.translate('clear') + ' AI ' + window.translate('history') + '?'}
            okText={window.translate('ok')}
            cancelText={window.translate('cancel')}
            onConfirm={clearHistory}
          >
            <UnorderedListOutlined
              className='pointer clear-ai-icon icon-hover mg1r'
              title='Clear AI chat history'
            />
          </Popconfirm>
          <HelpIcon link={aiConfigWikiLink} />
        </Flex>
      </Flex>

      <Flex className='ai-chat-history' flex='auto'>
        {renderHistory()}
      </Flex>

      <Flex vertical className='ai-chat-input'>
        <TextArea
          value={prompt}
          onChange={handlePromptChange}
          onPressEnter={handleKeyPress}
          placeholder='Enter your prompt here'
          autoSize={{ minRows: 2, maxRows: 8 }}
          className='ai-chat-textarea'
        />
        <Flex className='ai-chat-toolbar' justify='space-between' align='center'>
          <Flex align='center'>
            <Segmented
              options={['问答', '操作']}
              value={layer1ValueOf(mode)}
              onChange={handleLayer1Change}
              size='small'
            />
            {isAgent && (
              <Segmented
                options={['辅助', '诊断']}
                value={layer2ValueOf(mode)}
                onChange={handleLayer2Change}
                size='small'
                className='mg1l'
              />
            )}
            {renderTabSelect()}
          </Flex>
          <Button
            type='primary'
            size='small'
            onClick={handleSubmit}
            disabled={submitDisabled}
          >
            发送
          </Button>
        </Flex>
      </Flex>
    </Flex>
  )
}
