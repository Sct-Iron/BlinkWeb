import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseBearerToken, verifyFirebaseIdToken } from '../src/auth.ts'

describe('authentication helpers', () => {
  it('extracts a bearer token case-insensitively', () => {
    assert.equal(parseBearerToken('bearer token-value'), 'token-value')
  })

  it('rejects missing or malformed authorization headers', () => {
    assert.equal(parseBearerToken(null), null)
    assert.equal(parseBearerToken('Basic token-value'), null)
    assert.equal(parseBearerToken('Bearer'), null)
  })

  it('rejects a malformed JWT before requesting Firebase certificates', async () => {
    const originalFetch = globalThis.fetch
    let fetchCalled = false

    globalThis.fetch = async () => {
      fetchCalled = true
      throw new Error('fetch should not be called')
    }

    try {
      await assert.rejects(verifyFirebaseIdToken('not-a-jwt', 'blink-web-a7cb6'))
      assert.equal(fetchCalled, false)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
