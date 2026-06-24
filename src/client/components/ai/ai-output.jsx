import { useRef, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import { PrismLight as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash'
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import yaml from 'react-syntax-highlighter/dist/esm/languages/prism/yaml'
import { copy } from '../../common/clipboard'
import Link from '../common/external-link'
import { Tag } from 'antd'
import { CopyOutlined, PlayCircleOutlined, RobotOutlined } from '@ant-design/icons'
import getBrand from './get-brand'

// 按需注册运维常用语言(替代全量 Prism 注册表,显著减小主 chunk 体积)。
// 未注册语言会回落为纯文本(可接受:终端命令以 bash/python/json/yaml 为主)。
;[['bash', bash], ['python', python], ['json', json], ['yaml', yaml]]
  .forEach(([k, m]) => SyntaxHighlighter.registerLanguage(k, m))

// 代码块样式提为模块级常量,避免流式热路径每次 render 新建对象。
const CODE_BLOCK_STYLE = { borderRadius: '0 0 6px 6px', margin: 0, fontSize: 13, maxHeight: 400, overflow: 'auto' }

const e = window.translate

export default function AIOutput ({ item }) {
  const outputRef = useRef(null)
  const {
    response,
    baseURLAI,
    nameAI,
    modelAI
  } = item

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight
    }
  }, [response])

  if (!response) {
    return null
  }

  const { brand, brandUrl } = getBrand(baseURLAI)

  const renderCode = (props) => {
    const { node, className = '', children, ...rest } = props
    const code = String(children).replace(/\n$/, '')
    const inline = !className.includes('language-')
    if (inline) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      )
    }

    const lang = className.replace('language-', '') || 'text'

    const copyToClipboard = () => {
      copy(code)
    }

    const runInTerminal = () => {
      const filteredCode = code
        .split('\n')
        .map(line => line.trim())
        .filter(line => {
          if (!line) return false
          if (line.startsWith('#')) return false
          return true
        })
        .join('\n')

      if (filteredCode) {
        window.store.runCommandInTerminal(filteredCode)
      }
    }

    return (
      <div className='code-block'>
        <div className='code-block-header'>
          <span className='code-block-lang'>{lang}</span>
          <div className='code-block-actions'>
            <CopyOutlined
              className='code-action-icon pointer iblock'
              onClick={copyToClipboard}
              title={e('copy')}
            />
            <PlayCircleOutlined
              className='code-action-icon pointer mg1l iblock'
              onClick={runInTerminal}
              title='Run in terminal'
            />
          </div>
        </div>
        <SyntaxHighlighter
          language={lang}
          style={oneDark}
          customStyle={CODE_BLOCK_STYLE}
          wrapLongLines
        >
          {code}
        </SyntaxHighlighter>
      </div>
    )
  }

  function renderBrand () {
    if (!brand) {
      return null
    }
    const nameLabel = nameAI || modelAI
    const label = nameLabel ? `${brand}:${nameLabel}` : brand
    return (
      <div className='pd1y'>
        <Link to={brandUrl}>
          <Tag>{label}</Tag>
        </Link>
      </div>
    )
  }

  const mdProps = {
    children: response,
    components: {
      code: renderCode
    }
  }

  return (
    <div className='chat-message msg-ai'>
      <RobotOutlined className='msg-ai-icon' />
      <div className='msg-ai-content' ref={outputRef}>
        {renderBrand()}
        <ReactMarkdown {...mdProps} />
      </div>
    </div>
  )
}
