import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { queryKeys, storiesFeedGcTime, storiesFeedStaleTime } from '../src/app/queryClient.ts'

describe('server-state cache keys', () => {
  it('isolates private cache entries by authenticated user', () => {
    const client = new QueryClient()
    client.setQueryData(queryKeys.inbox('alice'), { items: ['alice-private'] })
    client.setQueryData(queryKeys.conversation('alice', 'bob'), { items: ['alice-and-bob-private'] })

    assert.deepEqual(client.getQueryData(queryKeys.inbox('alice')), { items: ['alice-private'] })
    assert.equal(client.getQueryData(queryKeys.inbox('bob')), undefined)
    assert.deepEqual(client.getQueryData(queryKeys.conversation('alice', 'bob')), { items: ['alice-and-bob-private'] })
    assert.equal(client.getQueryData(queryKeys.conversation('bob', 'alice')), undefined)
    client.clear()
  })

  it('uses distinct user-scoped keys for profile, friends, Stories, Story media, and Inbox', () => {
    const uid = 'user-1'
    const keys = [
      queryKeys.profile(uid),
      queryKeys.friends(uid),
      queryKeys.relationships(uid),
      queryKeys.stories(uid),
      queryKeys.storyMedia(uid, 'story-1'),
      queryKeys.inbox(uid),
    ]
    assert.equal(new Set(keys.map((key) => JSON.stringify(key))).size, keys.length)
    assert.notDeepEqual(queryKeys.storyMedia('user-1', 'story-1'), queryKeys.storyMedia('user-2', 'story-1'))
  })

  it('reuses a loaded Stories feed across navigation for the signed-in cache lifetime', async () => {
    const client = new QueryClient()
    const key = queryKeys.stories('user-1')
    let requests = 0
    const options = {
      queryKey: key,
      staleTime: storiesFeedStaleTime,
      gcTime: storiesFeedGcTime,
      queryFn: async () => {
        requests += 1
        return { items: ['loaded-story'] }
      },
    }

    await client.fetchQuery(options)
    await client.fetchQuery(options)

    assert.equal(requests, 1)
    assert.deepEqual(client.getQueryData(key), { items: ['loaded-story'] })
    client.clear()
  })
})
