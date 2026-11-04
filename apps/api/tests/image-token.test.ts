import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hashImageToken, issueImageToken, matchesImageToken } from '../src/image-token.ts'

describe('image tokens', () => {
  it('issues a random token and a non-reversible hash', async () => {
    const first = await issueImageToken()
    const second = await issueImageToken()

    assert.equal(first.token.length > 20, true)
    assert.equal(first.tokenHash.length > 20, true)
    assert.notEqual(first.token, second.token)
    assert.notEqual(first.token, first.tokenHash)
    assert.equal(await matchesImageToken(first.token, first.tokenHash), true)
    assert.equal(await matchesImageToken(second.token, first.tokenHash), false)
  })

  it('produces a stable hash for storage lookup', async () => {
    assert.equal(await hashImageToken('token-1'), await hashImageToken('token-1'))
    assert.notEqual(await hashImageToken('token-1'), await hashImageToken('token-2'))
  })
})
