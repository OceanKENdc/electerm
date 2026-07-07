/**
 * migrate-defaults — 一次性默认值漂移
 *
 * 老用户 db 里的 userConfig 持久化了旧内置默认值（theme:'default'、AI=atlascloud），
 * 合并时 userConfig 覆盖 defaultSetting，导致新默认（3024 Day / qwen3 体验）不可见。
 *
 * 此模块在 get-config.js 合并前介入：只漂移"仍等于旧内置默认"的字段，
 * 用户自定义过的绝不碰。漂移后写回 db，幂等（下次不再触发）。
 *
 * 绕开 src/app/migrate/ 的版本迁移（fork 版本号 1.0.4 < 上游 db 3.15.58，
 * compare 返回 1，doUpgrade 永不执行）。
 */

const {
  TRIAL_BASE_URL,
  TRIAL_MODEL,
  TRIAL_API_PATH,
  TRIAL_API_KEY,
  TRIAL_ROLE,
  TRIAL_NAME
} = require('../common/ai-trial-config')

/**
 * 旧内置默认值（56109ecd / 045c300d / ce15cc27 之前的 default-setting）
 * 用 git show 56109ecd:src/app/common/default-setting.js 取证
 */
const LEGACY_DEFAULTS = {
  theme: 'default',
  // AI 旧内置默认
  nameAI: '',
  baseURLAI: 'https://api.atlascloud.ai/v1',
  modelAI: 'deepseek-chat',
  roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
  apiPathAI: '/chat/completions'
  // 注意：apiKeyAI 旧默认是 ''（空字符串），不纳入判断——
  // 用户可能在旧版手填过 key 再清空，等于 '' 但不应误判为"旧默认 AI"
}

// 新内置默认值（与 default-setting.js / ai-trial-config.js 一致）
const NEW_DEFAULTS = {
  nameAI: TRIAL_NAME,
  baseURLAI: TRIAL_BASE_URL,
  modelAI: TRIAL_MODEL,
  roleAI: TRIAL_ROLE,
  apiPathAI: TRIAL_API_PATH,
  apiKeyAI: TRIAL_API_KEY
}

// AI 相关字段白名单（只漂移这 6 个 + theme，绝不碰其他字段）
const AI_FIELDS = ['nameAI', 'baseURLAI', 'modelAI', 'roleAI', 'apiPathAI', 'apiKeyAI']

/**
 * 漂移 userConfig 中的旧默认值到新默认值
 * @param {Object} userConfig - 从 db 读出的 userConfig（已删 _id 等元字段）
 * @returns {{ config: Object, changed: boolean }}
 */
function migrateDefaults (userConfig) {
  const patched = { ...userConfig }
  let changed = false

  // 1. 主题：仍等于旧内置默认 'default' → 漂移到 '3024day'
  if (patched.theme === LEGACY_DEFAULTS.theme) {
    patched.theme = '3024day'
    changed = true
  }

  // 2. AI：6 个字段中有 5 个（排除 apiKeyAI）全部等于旧内置默认 → 整套换成 qwen3 TRIAL
  //    apiKeyAI 旧默认是 ''，不纳入判断（见 LEGACY_DEFAULTS 注释）
  const aiJudgeFields = AI_FIELDS.filter(f => f !== 'apiKeyAI')
  const isLegacyAI = aiJudgeFields.every(k => patched[k] === LEGACY_DEFAULTS[k])
  if (isLegacyAI) {
    for (const k of AI_FIELDS) {
      if (patched[k] !== NEW_DEFAULTS[k]) {
        patched[k] = NEW_DEFAULTS[k]
        changed = true
      }
    }
  }

  return { config: patched, changed }
}

module.exports = { migrateDefaults, LEGACY_DEFAULTS, NEW_DEFAULTS }
