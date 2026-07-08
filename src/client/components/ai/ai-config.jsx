import {
  Form,
  Input,
  Button,
  AutoComplete,
  Alert,
  Space
} from 'antd'
import { useEffect, useState, useMemo, useRef } from 'react'
import AiCache from './ai-cache'
import Password from '../common/password'
import AiHistory, { addHistoryItem } from './ai-history'
import message from '../common/message'
import { isTrialConfig, TRIAL_BASE_URL, TRIAL_MODEL, TRIAL_API_PATH, TRIAL_API_KEY, TRIAL_ROLE, TRIAL_NAME } from '../../common/ai-trial-config'

const STORAGE_KEY_CONFIG = 'ai_config_history'
const EVENT_NAME_CONFIG = 'ai-config-history-update'

const e = window.translate
const defaultRoles = [
  {
    value: 'Terminal expert, provide commands for different OS, explain usage briefly, use markdown format'
  },
  {
    value: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式'
  }
]

const proxyOptions = [
  { value: 'socks5://127.0.0.1:1080' },
  { value: 'http://127.0.0.1:8080' },
  { value: 'https://proxy.example.com:3128' }
]

export default function AIConfigForm ({ initialValues, onSubmit, showAIConfig }) {
  const [form] = Form.useForm()
  const [testing, setTesting] = useState(false)

  // 显式模式标记优先；老数据无 aiMode 时用 isTrialConfig 兜底推断一次
  const aiMode = initialValues?.aiMode
  const isCustom = aiMode
    ? aiMode === 'custom'
    : !isTrialConfig(initialValues)
  const [customMode, setCustomMode] = useState(isCustom)

  // 跟踪本次会话是否刚切换了模式，避免 useEffect 用旧 initialValues 覆盖
  const modeSwitchedRef = useRef(false)

  // initialValues 稳定化：只在内容真的变化时才 setFieldsValue
  const stableInit = useMemo(
    () => initialValues,
    // stableInit 只在 initialValues 内容变化时才更新
    [JSON.stringify(initialValues)]
  )
  useEffect(() => {
    if (stableInit && !modeSwitchedRef.current) {
      form.setFieldsValue(stableInit)
    }
    modeSwitchedRef.current = false
  }, [stableInit, form])

  function filter () {
    return true
  }

  const handleSubmit = async (values) => {
    // 显式写入模式标记，保存后持久化到 db，重开必正确显示对应视图
    onSubmit({ ...values, aiMode: customMode ? 'custom' : 'trial' })
    addHistoryItem(STORAGE_KEY_CONFIG, values, EVENT_NAME_CONFIG)
  }

  const handleTest = async () => {
    try {
      // trial 视图下 <Form> 未渲染、Field 未注册,validateFields 返回空对象,
      // 故体验模式直接用内置 trial 常量测试,自定义模式才走表单校验取值
      const values = customMode
        ? await form.validateFields()
        : {
            modelAI: TRIAL_MODEL,
            roleAI: TRIAL_ROLE,
            baseURLAI: TRIAL_BASE_URL,
            apiPathAI: TRIAL_API_PATH,
            apiKeyAI: TRIAL_API_KEY,
            proxyAI: ''
          }
      setTesting(true)
      const res = await window.pre.runGlobalAsync(
        'AIchat',
        'Hi',
        values.modelAI,
        values.roleAI,
        values.baseURLAI,
        values.apiPathAI,
        values.apiKeyAI,
        values.proxyAI,
        false
      )
      if (res && res.error) {
        message.error(res.error)
      } else if (res && res.response) {
        message.success('AI config works!')
      } else {
        message.error('Unexpected response from AI API')
      }
    } catch (e) {
      if (e.message) {
        message.error(e.message)
      }
    } finally {
      setTesting(false)
    }
  }

  function handleSelectHistory (item) {
    if (item && typeof item === 'object') {
      form.setFieldsValue(item)
      // 历史项的 aiMode 优先；无 aiMode 时按值推断
      const histMode = item.aiMode
        ? item.aiMode === 'custom'
        : !isTrialConfig(item)
      setCustomMode(histMode)
      modeSwitchedRef.current = true
    }
  }

  function renderHistoryItem (item) {
    if (!item || typeof item !== 'object') return { label: 'Unknown', title: 'Unknown' }
    const name = item.nameAI || ''
    const model = item.modelAI || 'Default Model'
    const rolePrefix = item.roleAI ? item.roleAI.substring(0, 15) + '...' : ''
    const label = name || `[${model}] ${rolePrefix}`
    const title = name
      ? `${name}\nModel: ${item.modelAI}\nURL: ${item.baseURLAI}`
      : `Model: ${item.modelAI}\nRole: ${item.roleAI}\nURL: ${item.baseURLAI}`
    return { label, title }
  }

  function renderApiUrlLabel () {
    return 'API URL'
  }

  function handleSwitchToCustom () {
    setCustomMode(true)
    modeSwitchedRef.current = true
    // Form 尚未渲染(之前是 trial 视图没有 Form),需等下一帧
    setTimeout(() => {
      form.resetFields()
      form.setFieldsValue({
        nameAI: '',
        baseURLAI: '',
        modelAI: '',
        apiPathAI: '/chat/completions',
        apiKeyAI: '',
        roleAI: '',
        proxyAI: ''
      })
    }, 0)
  }

  async function handleSwitchToTrial () {
    const trialValues = {
      nameAI: TRIAL_NAME,
      baseURLAI: TRIAL_BASE_URL,
      modelAI: TRIAL_MODEL,
      apiPathAI: TRIAL_API_PATH,
      apiKeyAI: TRIAL_API_KEY,
      roleAI: TRIAL_ROLE,
      proxyAI: ''
    }
    setCustomMode(false)
    modeSwitchedRef.current = true
    form.setFieldsValue(trialValues)
    // 走 handleSubmit:保存到 store 并写入历史,后续可从历史恢复自定义配置
    await handleSubmit(trialValues)
  }

  if (!showAIConfig) {
    return null
  }
  const isTrial = !customMode
  const defaultLangs = window.store.getLangNames().map(l => ({ value: l }))
  return (
    <>
      {isTrial
        ? (
          <div className='pd2'>
            <Alert
              title='当前使用内置体验 API,可直接使用 AI 功能'
              type='info'
              className='mg2y'
            />
            <div className='mg2y'>
              <div className='mg1y'>
                <strong>模型：</strong>{TRIAL_MODEL}
              </div>
              <div className='mg1y'>
                <strong>提示词：</strong>{TRIAL_ROLE}
              </div>
            </div>
            <Space className='mg1y'>
              <Button type='primary' onClick={handleSwitchToCustom}>
                切换为自定义配置
              </Button>
              <Button loading={testing} onClick={handleTest}>
                {e('testConnection')}
              </Button>
            </Space>
          </div>
          )
        : (
          <Form
            form={form}
            onFinish={handleSubmit}
            initialValues={initialValues}
            layout='vertical'
            className='ai-config-form'
          >
            <Form.Item
              label='Name'
              name='nameAI'
            >
              <Input
                placeholder='e.g. DeepSeek Relay, Local Ollama (optional)'
              />
            </Form.Item>
            <Form.Item label={renderApiUrlLabel()} required>
              <Space.Compact className='width-100'>
                <Form.Item
                  label='API URL'
                  name='baseURLAI'
                  noStyle
                  rules={[
                    { required: true, message: 'Please input or select API provider URL!' },
                    { type: 'url', message: 'Please enter a valid URL!' }
                  ]}
                >
                  <Input
                    placeholder='Enter API provider URL'
                    style={{ width: '75%' }}
                  />
                </Form.Item>
                <Form.Item
                  label='API PATH'
                  name='apiPathAI'
                  rules={[
                    { required: true, message: 'Please input API PATH' }
                  ]}
                  noStyle
                >
                  <Input
                    placeholder='/chat/completions'
                    style={{ width: '25%' }}
                  />
                </Form.Item>
              </Space.Compact>
            </Form.Item>
            <Form.Item
              label={e('modelAi')}
              name='modelAI'
              rules={[{ required: true, message: 'Please input or select a model!' }]}
            >
              <Input
                placeholder='Enter or select AI model'
              />
            </Form.Item>

            <Form.Item
              label='API Key'
              name='apiKeyAI'
            >
              <Password placeholder='Enter your API key' />
            </Form.Item>

            <Form.Item
              label={e('roleAI')}
              name='roleAI'
              rules={[{ required: true, message: 'Please input the AI role!' }]}
            >
              <AutoComplete options={defaultRoles} placement='topLeft'>
                <Input.TextArea
                  placeholder='Enter AI role/system prompt'
                  rows={1}
                />
              </AutoComplete>
            </Form.Item>

            <Form.Item
              label={e('language')}
              name='languageAI'
              rules={[{ required: true, message: 'Please input language' }]}
            >
              <AutoComplete options={defaultLangs} placement='topLeft'>
                <Input
                  placeholder={e('language')}
                />
              </AutoComplete>
            </Form.Item>

            <Form.Item
              label={e('proxy')}
              name='proxyAI'
              tooltip='Proxy for AI API requests (e.g., socks5://127.0.0.1:1080)'
            >
              <AutoComplete
                options={proxyOptions}
                filterOption={filter}
                allowClear
              >
                <Input placeholder='Enter proxy URL (optional)' />
              </AutoComplete>
            </Form.Item>

            <Form.Item>
              <Space>
                <Button type='primary' htmlType='submit'>
                  {e('save')}
                </Button>
                <Button
                  loading={testing}
                  onClick={handleTest}
                >
                  {e('testConnection')}
                </Button>
                <Button onClick={handleSwitchToTrial}>
                  切换回体验配置
                </Button>
              </Space>
            </Form.Item>
          </Form>
          )}
      <AiHistory
        storageKey={STORAGE_KEY_CONFIG}
        eventName={EVENT_NAME_CONFIG}
        onSelect={handleSelectHistory}
        renderItem={renderHistoryItem}
      />
      <AiCache />
    </>
  )
}
