/**
 * migrate-defaults 单元测试
 * 运行: node --test test/unit/migrate-defaults.spec.mjs
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  migrateDefaults,
  LEGACY_DEFAULTS,
  NEW_DEFAULTS,
  NEW_THEME
} from '../../src/app/lib/migrate-defaults.js'

describe('migrateDefaults', () => {
  it('theme=default + 旧 AI 整套 + 空 key → 漂移到新主题 + qwen3', () => {
    const input = {
      theme: 'default',
      nameAI: '',
      baseURLAI: 'https://api.atlascloud.ai/v1',
      modelAI: 'deepseek-chat',
      roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
      apiPathAI: '/chat/completions',
      apiKeyAI: '',
      otherField: 'untouched'
    }
    const { userConfig, changed } = migrateDefaults(input)
    assert.equal(changed, true)
    assert.equal(userConfig.theme, NEW_THEME)
    assert.equal(userConfig.baseURLAI, NEW_DEFAULTS.baseURLAI)
    assert.equal(userConfig.modelAI, NEW_DEFAULTS.modelAI)
    assert.equal(userConfig.nameAI, NEW_DEFAULTS.nameAI)
    assert.equal(userConfig.roleAI, NEW_DEFAULTS.roleAI)
    assert.equal(userConfig.apiPathAI, NEW_DEFAULTS.apiPathAI)
    assert.equal(userConfig.apiKeyAI, NEW_DEFAULTS.apiKeyAI)
    assert.equal(userConfig.otherField, 'untouched')
    assert.equal(userConfig.defaultsMigrated, true) // 漂移后打标记
  })

  it('已漂移（defaultsMigrated=true）→ 直接跳过，changed:false（幂等）', () => {
    const input = {
      defaultsMigrated: true,
      theme: 'default', // 即便 theme 是旧默认，标记位在则跳过
      nameAI: '',
      baseURLAI: 'https://api.atlascloud.ai/v1',
      modelAI: 'deepseek-chat',
      roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
      apiPathAI: '/chat/completions',
      apiKeyAI: ''
    }
    const { userConfig, changed } = migrateDefaults(input)
    assert.equal(changed, false)
    assert.equal(userConfig.theme, 'default') // 原样不动
  })

  it('【回归】用户填过自己的 apiKeyAI + 其余 AI 字段是旧默认 → 保护私钥，AI 全不动', () => {
    const input = {
      theme: 'default',
      nameAI: '',
      baseURLAI: 'https://api.atlascloud.ai/v1',
      modelAI: 'deepseek-chat',
      roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
      apiPathAI: '/chat/completions',
      apiKeyAI: 'sk-user-real-key-xxx' // 用户自己的私钥
    }
    const { userConfig, changed } = migrateDefaults(input)
    assert.equal(userConfig.apiKeyAI, 'sk-user-real-key-xxx', '用户私钥必须保留')
    // 其余 AI 字段也不动（视为整套已自定义）
    assert.equal(userConfig.modelAI, 'deepseek-chat')
    assert.equal(userConfig.baseURLAI, 'https://api.atlascloud.ai/v1')
    // theme 仍漂移（与 AI 独立）
    assert.equal(userConfig.theme, NEW_THEME)
    assert.equal(changed, true)
    assert.equal(userConfig.defaultsMigrated, true)
  })

  it('theme=default 但 AI 改过 modelAI → 只漂移 theme，AI 不动', () => {
    const input = {
      theme: 'default',
      nameAI: '',
      baseURLAI: 'https://api.atlascloud.ai/v1',
      modelAI: 'gpt-4o', // 用户改过
      roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
      apiPathAI: '/chat/completions',
      apiKeyAI: ''
    }
    const { userConfig, changed } = migrateDefaults(input)
    assert.equal(changed, true)
    assert.equal(userConfig.theme, NEW_THEME)
    assert.equal(userConfig.modelAI, 'gpt-4o')
    assert.equal(userConfig.apiKeyAI, '')
  })

  it('用户 theme 自定义为别的 id → 不漂移 theme，AI 视情况漂移', () => {
    const input = {
      theme: 'monokai',
      nameAI: '',
      baseURLAI: 'https://api.atlascloud.ai/v1',
      modelAI: 'deepseek-chat',
      roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
      apiPathAI: '/chat/completions',
      apiKeyAI: ''
    }
    const { userConfig, changed } = migrateDefaults(input)
    assert.equal(changed, true) // AI 仍会被漂移
    assert.equal(userConfig.theme, 'monokai') // theme 不动
    assert.equal(userConfig.baseURLAI, NEW_DEFAULTS.baseURLAI)
  })

  it('【回归】防止 theme 循环漂移：漂移后用户主动选回 default，标记位拦截', () => {
    // 模拟：第一次漂移后 db 里 theme=3024day + defaultsMigrated=true，
    //       用户在 UI 手动选了内置 'default' 主题 → saveUserConfig 写回 theme='default'
    //       下次启动 getConfig 读到的就是 theme='default' + defaultsMigrated=true
    const input = {
      defaultsMigrated: true,
      theme: 'default', // 用户主动选回来的
      nameAI: NEW_DEFAULTS.nameAI,
      baseURLAI: NEW_DEFAULTS.baseURLAI,
      modelAI: NEW_DEFAULTS.modelAI
    }
    const { userConfig, changed } = migrateDefaults(input)
    assert.equal(changed, false, '标记位在，不该再漂移')
    assert.equal(userConfig.theme, 'default', '用户主动选的主题被尊重')
  })

  it('空对象 {} → 不漂移任何字段，changed:false', () => {
    const input = {}
    const { userConfig, changed } = migrateDefaults(input)
    // theme: undefined !== 'default' → 不漂移
    // apiKeyAI: undefined falsy → userHasOwnKey=false，
    //   但 5 个判定字段 undefined !== 旧默认具体值 → isLegacyAI=false → 不漂移
    assert.equal(changed, false)
    assert.equal(userConfig.defaultsMigrated, undefined)
  })

  it('已是新默认值（无标记位, apiKeyAI=TRIAL 即非空）→ userHasOwnKey 补 aiMode=custom', () => {
    // apiKeyAI 等于 TRIAL 值(非空) → userHasOwnKey=true → AI 不漂移
    // 但需补 aiMode='custom' 标记 → changed=true(需写回 db)
    const input = {
      theme: NEW_THEME,
      nameAI: NEW_DEFAULTS.nameAI,
      baseURLAI: NEW_DEFAULTS.baseURLAI,
      modelAI: NEW_DEFAULTS.modelAI,
      roleAI: NEW_DEFAULTS.roleAI,
      apiPathAI: NEW_DEFAULTS.apiPathAI,
      apiKeyAI: NEW_DEFAULTS.apiKeyAI
    }
    const { userConfig, changed } = migrateDefaults(input)
    // apiKeyAI 非空 → userHasOwnKey=true → 整套 AI 视为已自定义 → 不漂移 AI 字段
    // 但需补 aiMode='custom' 标记 → changed=true
    assert.equal(changed, true)
    assert.equal(userConfig.aiMode, 'custom')
    assert.equal(userConfig.theme, NEW_THEME)
    assert.equal(userConfig.baseURLAI, NEW_DEFAULTS.baseURLAI) // AI 字段值不变
  })

  it('LEGACY_DEFAULTS 快照值正确（防回归）', () => {
    assert.equal(LEGACY_DEFAULTS.theme, 'default')
    assert.equal(LEGACY_DEFAULTS.baseURLAI, 'https://api.atlascloud.ai/v1')
    assert.equal(LEGACY_DEFAULTS.modelAI, 'deepseek-chat')
    assert.equal(LEGACY_DEFAULTS.nameAI, '')
    assert.equal(LEGACY_DEFAULTS.apiPathAI, '/chat/completions')
    // apiKeyAI 不在 LEGACY 快照里（旧版根本没有该字段）
    assert.equal('apiKeyAI' in LEGACY_DEFAULTS, false)
  })
})
