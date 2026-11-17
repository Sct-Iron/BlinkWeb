import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { friendRequestId } from '../src/features/auth/friendIds.ts'

describe('friend relationship boundaries', () => {
  it('uses a deterministic directed request ID', () => {
    assert.equal(friendRequestId('user-a', 'user-b'), 'user-a_user-b')
    assert.notEqual(friendRequestId('user-a', 'user-b'), friendRequestId('user-b', 'user-a'))
  })
})
