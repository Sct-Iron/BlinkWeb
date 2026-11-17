import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { usernameClaimSchema } from '@blinkweb/shared'

describe('exact username search boundaries', () => {
  it('normalizes the exact document ID used for lookup', () => {
    assert.equal(usernameClaimSchema.parse({ username: '  Alice_7 ' }).username, 'alice_7')
  })

  it('rejects invalid values before a Firestore lookup', () => {
    assert.equal(usernameClaimSchema.safeParse({ username: 'alice smith' }).success, false)
    assert.equal(usernameClaimSchema.safeParse({ username: 'admin' }).success, false)
  })
})
