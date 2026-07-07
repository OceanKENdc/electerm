import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isTrialConfig, TRIAL_BASE_URL, TRIAL_MODEL } from '../../src/client/common/ai-trial-config.js'

describe('isTrialConfig', () => {
  it('returns false for null/undefined', () => {
    assert.equal(isTrialConfig(null), false)
    assert.equal(isTrialConfig(undefined), false)
  })

  it('returns false for empty object', () => {
    assert.equal(isTrialConfig({}), false)
  })

  it('returns false when baseURLAI does not match', () => {
    assert.equal(isTrialConfig({
      baseURLAI: 'https://api.other.com/v1',
      modelAI: TRIAL_MODEL
    }), false)
  })

  it('returns false when modelAI does not match', () => {
    assert.equal(isTrialConfig({
      baseURLAI: TRIAL_BASE_URL,
      modelAI: 'other-model'
    }), false)
  })

  it('returns true when both baseURLAI and modelAI match trial values', () => {
    assert.equal(isTrialConfig({
      baseURLAI: TRIAL_BASE_URL,
      modelAI: TRIAL_MODEL
    }), true)
  })

  it('returns true with full trial config', () => {
    assert.equal(isTrialConfig({
      baseURLAI: TRIAL_BASE_URL,
      modelAI: TRIAL_MODEL,
      apiPathAI: '/chat/completions',
      apiKeyAI: 'some-key',
      roleAI: 'some role'
    }), true)
  })

  it('returns false when user has customized baseURLAI', () => {
    assert.equal(isTrialConfig({
      baseURLAI: 'https://my-custom-api.com/v1',
      modelAI: TRIAL_MODEL,
      apiPathAI: '/chat/completions'
    }), false)
  })
})
