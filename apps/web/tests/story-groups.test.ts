import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { StoryListItem } from '@blinkweb/shared'
import { organizeStoryUpdates } from '../src/features/stories/storyGroups.ts'

function story(storyId: string, username: string, createdAt: number, isViewed: boolean, isOwner = false): StoryListItem {
  return {
    storyId,
    owner: { username, displayName: username, photoURL: null },
    contentType: 'image/webp',
    createdAt,
    expiresAt: createdAt + 86_400_000,
    isOwner,
    isViewed,
  }
}

describe('Story status groups', () => {
  it('keeps multiple Stories from one friend in Recent until all have been viewed', () => {
    const updates = organizeStoryUpdates([
      story('newer', 'alice', 20, false),
      story('older', 'alice', 10, true),
      story('seen', 'bob', 15, true),
    ])

    assert.equal(updates.recent.length, 1)
    assert.equal(updates.recent[0]?.key, 'alice')
    assert.deepEqual(updates.recent[0]?.stories.map((item) => item.storyId), ['older', 'newer'])
    assert.equal(updates.viewed.length, 1)
    assert.equal(updates.viewed[0]?.key, 'bob')
  })

  it('keeps the user’s own status separate from friend updates', () => {
    const updates = organizeStoryUpdates([
      story('mine', 'me', 20, true, true),
      story('friend', 'alice', 10, false),
    ])

    assert.equal(updates.own?.key, 'me')
    assert.equal(updates.recent[0]?.key, 'alice')
    assert.equal(updates.viewed.length, 0)
  })
})
