import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ackResponseSchema,
  apiErrorSchema,
  blinkSchema,
  claimResponseSchema,
  conversationSchema,
  storySchema,
} from '../src/index.ts'

describe('shared contracts', () => {
  it('accepts a delivered Blink', () => {
    const result = blinkSchema.safeParse({
      id: 'blink-1',
      senderId: 'sender-1',
      recipientId: 'recipient-1',
      objectKey: 'blinks/blink-1/image.webp',
      durationSeconds: 5,
      status: 'DELIVERED',
      createdAt: 1_700_000_000_000,
    })

    assert.equal(result.success, true)
  })

  it('rejects a Blink with an invalid duration', () => {
    const result = blinkSchema.safeParse({
      id: 'blink-1',
      senderId: 'sender-1',
      recipientId: 'recipient-1',
      objectKey: 'blinks/blink-1/image.webp',
      durationSeconds: 11,
      status: 'DELIVERED',
      createdAt: 1_700_000_000_000,
    })

    assert.equal(result.success, false)
  })

  it('accepts the remaining shared contracts', () => {
    assert.equal(storySchema.safeParse({
      id: 'story-1', ownerId: 'user-1', objectKey: 'stories/story-1',
      createdAt: 1, expiresAt: 2,
    }).success, true)

    assert.equal(conversationSchema.safeParse({
      pairId: 'pair-1', members: ['user-1', 'user-2'], lastActivityAt: 1,
      status: 'NEW',
    }).success, true)

    assert.equal(apiErrorSchema.safeParse({ code: 'EXPIRED', message: 'Expired' }).success, true)
    assert.equal(claimResponseSchema.safeParse({ blinkId: 'blink-1', imageToken: 'token', remainingMs: 5_000 }).success, true)
    assert.equal(ackResponseSchema.safeParse({ blinkId: 'blink-1', remainingMs: 4_000 }).success, true)
  })

  it('rejects a conversation with the wrong member count', () => {
    const result = conversationSchema.safeParse({
      pairId: 'pair-1', members: ['user-1'], lastActivityAt: 1, status: 'NEW',
    })

    assert.equal(result.success, false)
  })
})
