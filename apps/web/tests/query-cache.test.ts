import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../src/app/queryClient.ts'

describe('server-state cache keys', () => {
  it('isolates private cache entries by authenticated user', () => {
    const client = new QueryClient()
    client.setQueryData(queryKeys.inbox('alice'), { items: ['alice-private'] })

    assert.deepEqual(client.getQueryData(queryKeys.inbox('alice')), { items: ['alice-private'] })
    assert.equal(client.getQueryData(queryKeys.inbox('bob')), undefined)
    client.clear()
  })

  it('uses distinct domain keys for profile, avatar, Stories, and Inbox', () => {
    const uid = 'user-1'
    const keys = [queryKeys.profile(uid), queryKeys.avatar(uid), queryKeys.stories(uid), queryKeys.inbox(uid)]
    assert.equal(new Set(keys.map((key) => JSON.stringify(key))).size, keys.length)
  })
})
