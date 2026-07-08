/**
 * migrate-defaults — 一次性默认值漂移
 *
 * 老用户 db 里的 userConfig 持久化了旧内置默认值（theme:'default'、AI=atlascloud），
 * 合并时 userConfig 覆盖 defaultSetting，导致新默认（3024 Day / qwen3 体验）不可见。
 *
 * 此模块在 get-config.js 合并前介入：只漂移"仍等于旧内置默认"的字段，
 * 用户自定义过的绝不碰。漂移后写回 db 并打 defaultsMigrated 标记，幂等且防循环。
 *
 * 绕开 src/app/migrate/ 的版本迁移：fork 版本号 1.0.x 锁定低于上游 db 版本 3.15.58，
 * versionShouldUpgrade = compare(dbVersion, packVersion) < 0 恒为 false，
 * doUpgrade 永不执行，故任何 v*.js 迁移脚本对 fork 用户都是死代码。
 */

const defaultSetting = require('../common/config-default')

/**
 * 旧内置默认值快照（56109ecd / 045c300d / ce15cc27 之前的 default-setting）
 * 这些值无法从任何现存文件派生，只能靠 git show 56109ecd:src/app/common/default-setting.js 取证。
 * 老用户 db 里持久化的就是这套值。
 */
const LEGACY_DEFAULTS = {
  theme: 'default',
  nameAI: '',
  baseURLAI: 'https://api.atlascloud.ai/v1',
  modelAI: 'deepseek-chat',
  roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
  apiPathAI: '/chat/completions'
  // 注意：apiKeyAI 不在此快照里——旧版 default-setting 根本没有该字段，
  // 老用户 db 里要么没有该键、要么是空字符串（旧默认），要么是用户自己填的 key。
}

// 新内置默认值（直接从 config-default 派生，单一真相源，未来改默认值自动同步）
const NEW_THEME = defaultSetting.theme
const NEW_DEFAULTS = {
  nameAI: defaultSetting.nameAI,
  baseURLAI: defaultSetting.baseURLAI,
  modelAI: defaultSetting.modelAI,
  roleAI: defaultSetting.roleAI,
  apiPathAI: defaultSetting.apiPathAI,
  apiKeyAI: defaultSetting.apiKeyAI
}

// AI 相关字段白名单（只漂移这 6 个 + theme，绝不碰其他字段）
const AI_FIELDS = Object.keys(NEW_DEFAULTS)

/**
 * 漂移 userConfig 中的旧默认值到新默认值
 * @param {Object} userConfig - 从 db 读出的 userConfig（已删 _id 等元字段）
 * @returns {{ userConfig: Object, changed: boolean }}
 *  - userConfig: 漂移后的 userConfig（未合并 defaultSetting，命名明确避免与最终 config 混淆）
 *  - changed: 是否发生漂移（true 时调用方需写回 db）
 */
function migrateDefaults (userConfig) {
  const patched = { ...userConfig }
  let changed = false

  // 已漂移过 → 直接跳过。
  // 关键作用：防止用户漂移后又手动选回旧默认（如主动选 'default' 主题）被反复改回。
  if (patched.defaultsMigrated) {
    return { userConfig: patched, changed }
  }

  // 1. 主题：仍等于旧内置默认 'default' → 漂移到当前内置默认主题
  if (patched.theme === LEGACY_DEFAULTS.theme) {
    patched.theme = NEW_THEME
    changed = true
  }

  // 2. AI：用户填过自己的 apiKeyAI → 视为已自定义整套 AI，一个字段都不碰
  //    （判断与写入范围必须一致，否则会覆盖用户私钥——code review CONFIRMED bug）
  //    否则若 5 个判定字段（排除 apiKeyAI）全等于旧内置默认 → 整套换成新内置默认
  const userHasOwnKey = !!patched.apiKeyAI
  if (!userHasOwnKey) {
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
  }

  // 只在实际发生漂移时打标记（避免对全新用户 / 已是新默认的用户做无谓 db 写）。
  // 标记一旦写入，下次启动直接命中顶部 return，彻底幂等。
  if (changed) {
    patched.defaultsMigrated = true
  }

  // 3. 给漂移后的用户补上 aiMode 标记（新增 UI 模式字段，老用户 db 里没有）
  //    - 漂移了 AI（= 内置默认）→ aiMode='trial'
  //    - 用户自定义过 AI（userHasOwnKey 且没漂移）→ aiMode='custom'
  //    - 全新用户/已是新默认但没标记 → 不打 aiMode，让 config-default 的默认值 'trial' 生效
  if (!patched.aiMode) {
    if (userHasOwnKey) {
      patched.aiMode = 'custom'
      changed = true // 补标记也需要写回 db
    } else if (changed) {
      // AI 被漂移到内置默认 → trial
      patched.aiMode = 'trial'
    }
  }

  return { userConfig: patched, changed }
}

module.exports = { migrateDefaults, LEGACY_DEFAULTS, NEW_DEFAULTS, NEW_THEME }
