import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

// runtime-constants.js switches the package.json path based on NODE_ENV —
// when it is not 'development', it looks for src/app/package.json which does
// not exist when running unit tests from source. Force development mode
// before requiring any source module.
process.env.NODE_ENV = 'development'

const require = createRequire(import.meta.url)
const { extractThinkTags } = require('../../src/app/lib/ai.js')

// Build the <think>...</think> tag pairs via concatenation so the test file
// cannot be accidentally mutated by any tool that strips angle-bracket tags.
const T_OPEN = '<' + 'think>'
const T_CLOSE = '<' + '/think>'

describe('extractThinkTags', () => {
  test('no  tag → reasoning empty, content unchanged', () => {
    const input = 'Hello, world!'
    const { reasoning, cleanContent } = extractThinkTags(input)
    assert.equal(reasoning, '')
    assert.equal(cleanContent, 'Hello, world!')
  })

  test('single  block → reasoning extracted, removed from content', () => {
    const input = 'let me think' + T_OPEN + 'inner reason' + T_CLOSE + 'answer is 42'
    // Reasoning content lives INSIDE the tag pair
    const { reasoning, cleanContent } = extractThinkTags(input)
    assert.equal(reasoning, 'inner reason')
    assert.equal(cleanContent, 'let me thinkanswer is 42')
  })

  test('multiple  blocks → concatenated with blank line', () => {
    const input = T_OPEN + 'one' + T_CLOSE + 'middle1' + T_OPEN + 'two' + T_CLOSE + 'middle2'
    const { reasoning, cleanContent } = extractThinkTags(input)
    assert.equal(reasoning, 'one\n\ntwo')
    assert.equal(cleanContent, 'middle1middle2')
  })

  test('non-string input → returned unchanged', () => {
    const { reasoning, cleanContent } = extractThinkTags(null)
    assert.equal(reasoning, '')
    assert.equal(cleanContent, null)
  })

  test('empty string → returns empty', () => {
    const { reasoning, cleanContent } = extractThinkTags('')
    assert.equal(reasoning, '')
    assert.equal(cleanContent, '')
  })

  test('content with "think" subword but not the tag → unchanged', () => {
    const input = 'I think this works' + T_CLOSE + 'normal' + T_OPEN
    // No matching open+close pair, so no extraction
    const { cleanContent } = extractThinkTags(input)
    // Note: the function only returns reasoning='' when no full match exists;
    // if a stray half-tag is present, it still skips extraction (the regex
    // requires a matched open-close pair).
    assert.equal(cleanContent, input)
  })
})
