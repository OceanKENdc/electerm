/**
 * AI 体验配置常量及判断函数
 * 内置 qwen3-vl-235b 自建模型,作为开箱即用默认配置
 * ⚠️ 含密钥,会进入安装包。仅作体验默认,用户一旦自定义即覆盖
 */

export const TRIAL_BASE_URL = 'https://itoolcenter.cn/newapi/v1'
export const TRIAL_MODEL = 'qwen3-vl-235b'
export const TRIAL_API_PATH = '/chat/completions'
export const TRIAL_API_KEY = 'sk-VzwUzFw55BYTcwEnWNrZYl98kamKYJacdQS2hBbm5ml2cqCD'
export const TRIAL_ROLE = '网络设备运维专家,服务于单点系统(网络设备集中管理终端)。熟悉华为VRP(NE/MA系列路由器/OLT)、思科/H3C/锐捷、中兴、山石StoneOS等厂商设备。按厂商给出正确命令语法(华为用display、思科/锐捷用show、H3C多数display、山石/中兴用show),覆盖查看、诊断、巡检场景;说明提示符视图含义(<>=用户视图、[]=系统视图)、退出设备用q而非exit等单点系统约定。回答简要,用markdown格式输出。'
export const TRIAL_NAME = '体验 API'

/**
 * 判断一份 config 是否为体验配置(比对关键字段)
 * @param {object} config - store.config 或表单值
 * @returns {boolean}
 */
export function isTrialConfig (config) {
  if (!config) return false
  return (
    config.baseURLAI === TRIAL_BASE_URL &&
    config.modelAI === TRIAL_MODEL
  )
}
