import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { usernameClaimSchema } from '@blinkweb/shared'

describe('identity claim boundaries', () => {
  it('normalizes the value that becomes the username document ID', () => {
    const parsed = usernameClaimSchema.parse({ username: '  Alice_7 ' })
    assert.equal(parsed.username, 'alice_7')
  })

  it('rejects invalid values before a transaction can be attempted', () => {
    assert.equal(usernameClaimSchema.safeParse({ username: '12' }).success, false)
    assert.equal(usernameClaimSchema.safeParse({ username: 'admin' }).success, false)
    assert.equal(usernameClaimSchema.safeParse({ username: 'a' }).success, false)
  })
})
