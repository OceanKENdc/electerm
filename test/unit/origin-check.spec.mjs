import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { isAllowedOrigin } from '../../src/app/server/origin-check.js'

describe('isAllowedOrigin (WS CSRF defense-in-depth)', () => {
  test('allows loopback dev/packaged origins', () => {
    assert.equal(isAllowedOrigin('http://127.0.0.1:5570'), true)
    assert.equal(isAllowedOrigin('http://localhost:5570'), true)
    assert.equal(isAllowedOrigin('http://127.0.0.1:5571'), true)
  })

  test('allows Electron packaged renderer (file:// / null)', () => {
    assert.equal(isAllowedOrigin('file://'), true)
    assert.equal(isAllowedOrigin('null'), true)
  })

  test('rejects the substring-bypass attack that .includes() would accept', () => {
    // The whole point: origin.includes('127.0.0.1') is TRUE here. Must reject.
    assert.equal(isAllowedOrigin('http://127.0.0.1.evil.com'), false)
    assert.equal(isAllowedOrigin('http://localhost.attacker.example'), false)
    assert.equal(isAllowedOrigin('http://evil.127.0.0.1.nip.io'), false)
  })

  test('rejects external origins', () => {
    assert.equal(isAllowedOrigin('https://attacker.example'), false)
    assert.equal(isAllowedOrigin('http://192.168.1.5:5570'), false)
    assert.equal(isAllowedOrigin('http://[::1]:5570'), false)
  })

  test('rejects unparseable garbage rather than trusting it', () => {
    assert.equal(isAllowedOrigin('not a url'), false)
    assert.equal(isAllowedOrigin('://broken'), false)
  })

  test('undefined/empty origin is allowed by the caller guard (returns truthy path)', () => {
    // verify() only calls isAllowedOrigin when `origin` is truthy, so undefined
    // never reaches here; document that an empty string parses to false.
    assert.equal(isAllowedOrigin(''), false)
  })
})
