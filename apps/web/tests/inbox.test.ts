import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { InboxItem } from '@blinkweb/shared'
import { mergeConversationItems } from '../src/features/inbox/conversation-utils.ts'

function item(overrides: Partial<InboxItem> & Pick<InboxItem, 'blinkId' | 'senderId' | 'recipientId' | 'updatedAt' | 'version'>): InboxItem {
  return {
    blinkId: overrides.blinkId,
    senderId: overrides.senderId,
    recipientId: overrides.recipientId,
    status: overrides.status ?? 'DELIVERED',
    durationSeconds: overrides.durationSeconds ?? 5,
    createdAt: overrides.createdAt ?? overrides.updatedAt,
    updatedAt: overrides.updatedAt,
    version: overrides.version,
  }
}

describe('Inbox conversation activity', () => {
  it('merges current incoming items without duplicates or unrelated Blinks', () => {
    const history = [
      item({ blinkId: 'blink-1', senderId: 'bob', recipientId: 'alice', updatedAt: 20, version: 1 }),
      item({ blinkId: 'blink-2', senderId: 'bob', recipientId: 'alice', updatedAt: 30, version: 2, status: 'OPENED' }),
      item({ blinkId: 'other-conversation', senderId: 'carol', recipientId: 'alice', updatedAt: 40, version: 1 }),
      item({ blinkId: 'other-user', senderId: 'bob', recipientId: 'carol', updatedAt: 50, version: 1 }),
    ]
    const inbox = [
      item({ blinkId: 'blink-2', senderId: 'bob', recipientId: 'alice', updatedAt: 25, version: 1 }),
      item({ blinkId: 'blink-3', senderId: 'bob', recipientId: 'alice', updatedAt: 60, version: 1 }),
    ]

    const merged = mergeConversationItems(history, inbox, 'alice', 'bob')

    assert.deepEqual(merged.map(({ blinkId }) => blinkId), ['blink-3', 'blink-2', 'blink-1'])
    assert.equal(merged[1]?.status, 'OPENED')
    assert.equal(merged[1]?.version, 2)
  })
})
