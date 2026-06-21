const { enc, dec } = require('../../src/app/common/pass-enc')
const { test } = require('node:test')
const assert = require('node:assert')

test('enc/dec round trip', () => {
  const original = 'test@123.com:SecurePass!2023'
  const encrypted = enc(original)
  const decrypted = dec(encrypted)
  assert.strictEqual(decrypted, original)
})

test('enc handles non-string input', () => {
  const input = 12345
  const result = enc(input)
  assert.strictEqual(result, 12345)
})

test('dec handles non-string input', () => {
  const input = { obj: 'data' }
  const result = dec(input)
  assert.strictEqual(result, input)
})