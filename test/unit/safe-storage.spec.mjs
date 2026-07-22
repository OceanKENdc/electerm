import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { safeEncrypt, safeDecrypt } = require('../../src/app/lib/safe-storage.js')

describe('safe-storage fallback behavior', () => {
  test('safeEncrypt returns input unchanged when safeStorage unavailable', () => {
    // In plain Node (no Electron), safeStorage is unavailable, so the
    // function must gracefully pass-through the input string.
    const input = 'my-secret-token'
    const result = safeEncrypt(input)
    assert.equal(result, input)
  })

  test('safeDecrypt returns input unchanged when value lacks SAFE_PREFIX', () => {
    // A plain string without the v2:safe: prefix should pass through unchanged,
    // allowing legacy / plaintext values to coexist.
    const input = 'legacy-plain-value'
    const result = safeDecrypt(input)
    assert.equal(result, input)
  })

  test('safeEncrypt preserves SAFE_PREFIX-less round-trip when safeStorage is unavailable', () => {
    // Without safeStorage, encrypt is a no-op, so decrypt must also be a no-op
    // even though the prefix is absent. This guarantees legacy migration is safe.
    const input = 'something'
    assert.equal(safeDecrypt(safeEncrypt(input)), input)
  })

  test('safeDecrypt on a SAFE_PREFIX-prefixed value without safeStorage falls back to input', () => {
    // Manually constructed prefixed value (would have been base64 of encrypted
    // buffer in real usage). Without safeStorage, decrypt cannot recover the
    // plaintext; it returns the input unchanged as a graceful fallback.
    const input = 'v2:safe:' + Buffer.from('not-really-encrypted').toString('base64')
    const result = safeDecrypt(input)
    assert.equal(result, input)
  })

  test('safeEncrypt returns input unchanged for empty string', () => {
    assert.equal(safeEncrypt(''), '')
  })

  test('safeEncrypt returns input unchanged for non-string input', () => {
    const obj = { foo: 'bar' }
    assert.equal(safeEncrypt(obj), obj)
  })

  test('safeDecrypt returns input unchanged for non-string input', () => {
    const num = 12345
    assert.equal(safeDecrypt(num), num)
  })

  test('safeDecrypt returns null unchanged for null input', () => {
    assert.equal(safeDecrypt(null), null)
  })
})
