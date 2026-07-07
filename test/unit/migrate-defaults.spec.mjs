/**
 * migrate-defaults 单元测试
 * 运行: node --test test/unit/migrate-defaults.spec.mjs
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { migrateDefaults, LEGACY_DEFAULTS, NEW_DEFAULTS } from '../../src/app/lib/migrate-defaults.js'

describe('migrateDefaults', () => {
  it('theme=default + 旧 AI 整套 → 漂移到 3024day + qwen3', () => {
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
    const { config, changed } = migrateDefaults(input)
    assert.equal(changed, true)
    assert.equal(config.theme, '3024day')
    assert.equal(config.baseURLAI, NEW_DEFAULTS.baseURLAI)
    assert.equal(config.modelAI, NEW_DEFAULTS.modelAI)
    assert.equal(config.nameAI, NEW_DEFAULTS.nameAI)
    assert.equal(config.roleAI, NEW_DEFAULTS.roleAI)
    assert.equal(config.apiPathAI, NEW_DEFAULTS.apiPathAI)
    assert.equal(config.apiKeyAI, NEW_DEFAULTS.apiKeyAI)
    assert.equal(config.otherField, 'untouched')
  })

  it('已漂移 / 已自定义 = changed:false（幂等）', () => {
    const input = {
      theme: '3024day',
      baseURLAI: NEW_DEFAULTS.baseURLAI,
      modelAI: NEW_DEFAULTS.modelAI,
      nameAI: NEW_DEFAULTS.nameAI,
      roleAI: NEW_DEFAULTS.roleAI,
      apiPathAI: NEW_DEFAULTS.apiPathAI,
      apiKeyAI: NEW_DEFAULTS.apiKeyAI
    }
    const { config, changed } = migrateDefaults(input)
    assert.equal(changed, false)
    assert.equal(config.theme, '3024day')
  })

  it('theme=default 但 AI 改过 → 只漂移 theme，AI 不动', () => {
    const input = {
      theme: 'default',
      nameAI: '',
      baseURLAI: 'https://api.atlascloud.ai/v1',
      modelAI: 'gpt-4o',  // 用户改过
      roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
      apiPathAI: '/chat/completions',
      apiKeyAI: 'sk-user-key'
    }
    const { config, changed } = migrateDefaults(input)
    assert.equal(changed, true)
    assert.equal(config.theme, '3024day')
    // AI 不漂移
    assert.equal(config.modelAI, 'gpt-4o')
    assert.equal(config.apiKeyAI, 'sk-user-key')
  })

  it('用户 theme 自定义为别的 id → 不漂移', () => {
    const input = {
      theme: 'monokai',
      nameAI: '',
      baseURLAI: 'https://api.atlascloud.ai/v1',
      modelAI: 'deepseek-chat',
      roleAI: '终端专家,提供不同系统下命令,简要解释用法,用markdown格式',
      apiPathAI: '/chat/completions',
      apiKeyAI: ''
    }
    const { config, changed } = migrateDefaults(input)
    assert.equal(changed, true) // AI 仍会被漂移
    assert.equal(config.theme, 'monokai') // theme 不动
    assert.equal(config.baseURLAI, NEW_DEFAULTS.baseURLAI) // AI 漂移
  })

  it('空对象 {} → 漂移 theme（undefined !== "default" 所以不动）和 AI（undefined 匹配 LEGACY）', () => {
    const input = {}
    const { config, changed } = migrateDefaults(input)
    // theme: undefined !== 'default' → 不漂移
    // AI: undefined === undefined（LEGACY 里各字段值）→ 漂移
    // nameAI: undefined === '' → false，所以 AI 不漂移
    assert.equal(changed, false)
  })

  it('LEGACY_DEFAULTS 值正确', () => {
    assert.equal(LEGACY_DEFAULTS.theme, 'default')
    assert.equal(LEGACY_DEFAULTS.baseURLAI, 'https://api.atlascloud.ai/v1')
    assert.equal(LEGACY_DEFAULTS.modelAI, 'deepseek-chat')
  })
})
