import { describe, test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

// runtime-constants.js switches the package.json path based on NODE_ENV —
// when it is not 'development', it looks for src/app/package.json which does
// not exist when running unit tests from source. Force development mode
// before requiring any source module.
process.env.NODE_ENV = 'development'

// dispatch-center.js captures `process.env.tokenElecterm` into a module-local
// constant at load time. We must set it BEFORE the require() so the captured
// value matches our test token.
const TEST_TOKEN = 'test-token-1234'
const originalToken = process.env.tokenElecterm
const originalRequireAuth = process.env.requireAuth
process.env.tokenElecterm = TEST_TOKEN
delete process.env.requireAuth

const require = createRequire(import.meta.url)
const { verify } = require('../../src/app/server/dispatch-center.js')

after(() => {
  if (originalToken === undefined) delete process.env.tokenElecterm
  else process.env.tokenElecterm = originalToken
  if (originalRequireAuth === undefined) delete process.env.requireAuth
  else process.env.requireAuth = originalRequireAuth
})

function makeReq ({ token, origin } = {}) {
  return {
    query: token === undefined ? {} : { token },
    headers: origin === undefined ? {} : { origin }
  }
}

describe('dispatch-center.verify token gate', () => {
  test('throws when token is missing', () => {
    assert.throws(() => verify(makeReq({})), /not valid request/)
  })

  test('throws when token does not match', () => {
    assert.throws(() => verify(makeReq({ token: 'wrong' })), /not valid request/)
  })

  test('passes when token matches and no origin header present', () => {
    assert.doesNotThrow(() => verify(makeReq({ token: 'test-token-1234' })))
  })
})

describe('dispatch-center.verify origin CSRF defense-in-depth', () => {
  test('rejects loopback-substring-bypass attacker origin', () => {
    // The whole point: substring-match (origin.includes('127.0.0.1')) would
    // accept 'http://127.0.0.1.evil.com' — must be rejected.
    assert.throws(
      () => verify(makeReq({ token: 'test-token-1234', origin: 'http://127.0.0.1.evil.com' })),
      /invalid origin/
    )
  })

  test('allows loopback dev origin (post-token)', () => {
    assert.doesNotThrow(() =>
      verify(makeReq({ token: 'test-token-1234', origin: 'http://127.0.0.1:5570' }))
    )
  })

  test('allows packaged renderer (file://)', () => {
    assert.doesNotThrow(() =>
      verify(makeReq({ token: 'test-token-1234', origin: 'file://' }))
    )
  })

  test('rejects external origin even with valid token', () => {
    assert.throws(
      () => verify(makeReq({ token: 'test-token-1234', origin: 'https://attacker.example' })),
      /invalid origin/
    )
  })
})
