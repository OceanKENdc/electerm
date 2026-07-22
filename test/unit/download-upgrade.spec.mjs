import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

// runtime-constants.js switches the package.json path based on NODE_ENV —
// when it is not 'development', it looks for src/app/package.json which does
// not exist when running unit tests from source. Force development mode
// before requiring any source module.
const originalNodeEnv = process.env.NODE_ENV
process.env.NODE_ENV = 'development'

const require = createRequire(import.meta.url)
const { shouldDownload, isValidVersion } = require('../../src/app/server/download-upgrade.js')

before(() => {
  process.env.NODE_ENV = 'development'
})

after(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = originalNodeEnv
})

describe('download-upgrade.isValidVersion', () => {
  test('accepts plain x.y.z version', () => {
    assert.equal(isValidVersion('1.0.6'), true)
  })

  test('accepts v-prefixed version', () => {
    assert.equal(isValidVersion('v1.2.3'), true)
  })

  test('accepts version with surrounding whitespace', () => {
    assert.equal(isValidVersion('  1.0.6  '), true)
  })

  test('rejects proxy interception pages (html)', () => {
    assert.equal(isValidVersion('<html>blocked</html>'), false)
  })

  test('rejects empty string', () => {
    assert.equal(isValidVersion(''), false)
  })

  test('rejects undefined', () => {
    assert.equal(isValidVersion(undefined), false)
  })

  test('rejects non-string', () => {
    assert.equal(isValidVersion(null), false)
    assert.equal(isValidVersion(123), false)
    assert.equal(isValidVersion({}), false)
  })

  test('rejects pre-release / build metadata (only x.y.z)', () => {
    assert.equal(isValidVersion('1.0.0-beta'), false)
    assert.equal(isValidVersion('1.0.0+build.1'), false)
  })

  test('rejects two-segment version', () => {
    assert.equal(isValidVersion('1.0'), false)
  })

  test('rejects four-segment version', () => {
    assert.equal(isValidVersion('1.0.0.0'), false)
  })
})

describe('download-upgrade.shouldDownload version gate', () => {
  test('returns true when remote is strictly newer', () => {
    assert.equal(shouldDownload('1.0.6', '1.0.7'), true)
    assert.equal(shouldDownload('1.0.6', '1.1.0'), true)
    assert.equal(shouldDownload('1.0.6', '2.0.0'), true)
  })

  test('returns false when versions are equal (avoid same-version re-download)', () => {
    assert.equal(shouldDownload('1.0.6', '1.0.6'), false)
  })

  test('returns false when remote is older (prevent downgrade)', () => {
    assert.equal(shouldDownload('1.0.7', '1.0.6'), false)
    assert.equal(shouldDownload('2.0.0', '1.9.9'), false)
  })

  test('handles v-prefix on remote tag_name (GitHub convention)', () => {
    assert.equal(shouldDownload('1.0.6', 'v1.0.7'), true)
    assert.equal(shouldDownload('1.0.6', 'v1.0.6'), false)
    assert.equal(shouldDownload('1.0.7', 'v1.0.6'), false)
  })

  test('handles v-prefix on local version', () => {
    assert.equal(shouldDownload('v1.0.6', '1.0.7'), true)
  })

  test('handles v-prefix on both sides', () => {
    assert.equal(shouldDownload('v1.0.6', 'v1.0.7'), true)
    assert.equal(shouldDownload('v1.0.6', 'v1.0.6'), false)
  })

  test('conservatively falls through when remote version is invalid (proxy interception)', () => {
    // We do not want to silently block upgrades when the manifest endpoint
    // returns junk — preserve the original best-effort download behavior.
    assert.equal(shouldDownload('1.0.6', ''), true)
    assert.equal(shouldDownload('1.0.6', '<html>blocked</html>'), true)
    assert.equal(shouldDownload('1.0.6', undefined), true)
    assert.equal(shouldDownload('1.0.6', null), true)
  })

  test('conservatively falls through when local version is invalid', () => {
    // If we somehow cannot read the running version, fall through to download
    // rather than locking the user out of upgrades.
    assert.equal(shouldDownload('', '1.0.7'), true)
    assert.equal(shouldDownload(undefined, '1.0.7'), true)
    assert.equal(shouldDownload(null, '1.0.7'), true)
  })

  test('falls through when both versions are invalid', () => {
    assert.equal(shouldDownload('', ''), true)
    assert.equal(shouldDownload(undefined, undefined), true)
  })

  test('compares multi-digit segments numerically (not lexically)', () => {
    // Regression guard: a naive string compare would say '10.0.0' < '9.0.0'
    assert.equal(shouldDownload('9.0.0', '10.0.0'), true)
    assert.equal(shouldDownload('10.0.0', '9.0.0'), false)
  })
})
