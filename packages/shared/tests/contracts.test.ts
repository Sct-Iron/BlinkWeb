import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ackResponseSchema,
  apiErrorSchema,
  blinkEventSchema,
  blinkRecordSchema,
  blinkSchema,
  claimResponseSchema,
  closeResponseSchema,
  conversationSchema,
  createBlinkRequestSchema,
  createBlinkResponseSchema,
  createConversationId,
  imageAccessRequestSchema,
  storySchema,
  storiesResponseSchema,
  blinkTransitionErrorCodeSchema,
  firestoreIdentityErrorCodeSchema,
  friendRequestSchema,
  publicProfileSchema,
  relationshipStateSchema,
  usernameClaimSchema,
  usernameDocumentSchema,
} from '../src/index.ts'
import { normalizeUsername, validateUsername } from '../src/index.ts'

describe('shared contracts', () => {
  it('builds the same stable conversation ID for either participant', () => {
    assert.equal(createConversationId('user-a', 'user-b'), createConversationId('user-b', 'user-a'))
    assert.equal(createConversationId('user-a', 'user-b'), 'user-a~user-b')
  })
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
      storyId: 'story-1', ownerId: 'user-1', objectKey: 'stories/user-1/story-1/image',
      contentType: 'image/webp', sizeBytes: 100, audience: 'FRIENDS',
      createdAt: 1, expiresAt: 86_400_001, status: 'ACTIVE',
      cleanupStatus: 'PENDING', cleanupAttempts: 0, nextCleanupAt: 86_400_001,
      idempotencyKey: 'story-1', version: 1,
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

  it('rejects Story records with storage or lifecycle fields missing', () => {
    assert.equal(storySchema.safeParse({
      storyId: 'story-1', ownerId: 'user-1', objectKey: 'stories/story-1',
      createdAt: 1, expiresAt: 2,
    }).success, false)
  })

  it('returns public Story owner details without exposing a UID', () => {
    const result = storiesResponseSchema.safeParse({
      items: [{
        storyId: 'story-1', owner: { username: 'alice', displayName: 'alice' }, contentType: 'image/webp', createdAt: 1,
        expiresAt: 86_400_001, isOwner: true, isViewed: true,
      }],
    })

    assert.equal(result.success, true)
    const legacyResponse = storiesResponseSchema.safeParse({
      items: [{
        storyId: 'story-1', owner: { username: 'alice', displayName: 'alice' }, contentType: 'image/webp', createdAt: 1,
        expiresAt: 86_400_001, isOwner: true,
      }],
    })
    assert.equal(legacyResponse.success, true)
    if (legacyResponse.success) assert.equal(legacyResponse.data.items[0]?.isViewed, false)
    assert.equal(storiesResponseSchema.safeParse({
      items: [{
        storyId: 'story-1', owner: { username: 'alice', displayName: 'alice' }, contentType: 'image/webp', createdAt: 1,
        expiresAt: 86_400_001, isOwner: true, isViewed: true, ownerId: 'user-1',
      }],
    }).success, false)
  })

  it('accepts a persisted Blink record and lifecycle event', () => {
    const record = blinkRecordSchema.safeParse({
      id: 'blink-1',
      senderId: 'sender-1',
      recipientId: 'recipient-1',
      objectKey: 'blinks/blink-1/image.webp',
      durationSeconds: 5,
      status: 'DELIVERED',
      createdAt: 1_700_000_000_000,
      version: 1,
      claimAttempts: 0,
      unopenedExpiresAt: 1_700_000_000_000 + 30 * 24 * 60 * 60 * 1000,
      idempotencyKey: 'send-1',
      cleanupStatus: 'NOT_REQUIRED',
      cleanupAttempts: 0,
    })

    assert.equal(record.success, true)
    assert.equal(blinkEventSchema.safeParse({ type: 'claim' }).success, true)
    assert.equal(blinkEventSchema.safeParse({ type: 'alarm' }).success, true)
  })

  it('rejects invalid transition codes and boundary payloads', () => {
    assert.equal(blinkTransitionErrorCodeSchema.safeParse('EXPIRED').success, false)
    assert.equal(createBlinkRequestSchema.safeParse({
      recipientId: 'recipient-1', durationSeconds: 11, idempotencyKey: 'send-1',
    }).success, false)
    assert.equal(createBlinkResponseSchema.safeParse({ blinkId: 'blink-1' }).success, true)
    assert.equal(closeResponseSchema.safeParse({ blinkId: 'blink-1', status: 'EXPIRED' }).success, true)
    assert.equal(imageAccessRequestSchema.safeParse({ imageToken: '' }).success, false)
  })

  it('validates friend and link Blink delivery modes without allowing mixed recipients', () => {
    const common = { durationSeconds: 5, idempotencyKey: 'delivery-1' }
    assert.equal(createBlinkRequestSchema.safeParse({ ...common, deliveryMode: 'FRIEND', recipientId: 'friend-1' }).success, true)
    assert.equal(createBlinkRequestSchema.safeParse({ ...common, deliveryMode: 'LINK' }).success, true)
    assert.equal(createBlinkRequestSchema.safeParse({ ...common, deliveryMode: 'FRIEND' }).success, false)
    assert.equal(createBlinkRequestSchema.safeParse({ ...common, deliveryMode: 'LINK', recipientId: 'friend-1' }).success, false)
    assert.equal(createBlinkResponseSchema.safeParse({ blinkId: 'blink-1', deliveryMode: 'LINK', shareUrl: 'https://blink.example/blink/blink-1/token' }).success, true)
    assert.equal(createBlinkResponseSchema.safeParse({ blinkId: 'blink-1', deliveryMode: 'LINK' }).success, false)
  })

  it('normalizes and validates usernames consistently', () => {
    assert.equal(normalizeUsername('  Alice_7 '), 'alice_7')
    assert.equal(validateUsername('alice_7'), null)
    assert.notEqual(validateUsername('12'), null)
    assert.notEqual(validateUsername('admin'), null)
    assert.equal(usernameClaimSchema.parse({ username: '  Alice_7 ' }).username, 'alice_7')
  })

  it('accepts identity contracts and rejects unsafe relationship data', () => {
    assert.equal(publicProfileSchema.safeParse({
      uid: 'user-1', username: 'alice_7', displayName: 'alice_7', createdAt: 1,
    }).success, true)
    assert.equal(usernameDocumentSchema.safeParse({ uid: 'user-1', createdAt: 1 }).success, true)
    assert.equal(friendRequestSchema.safeParse({
      from: 'user-1', to: 'user-2', status: 'pending', createdAt: 1, updatedAt: 1,
    }).success, true)
    assert.equal(friendRequestSchema.safeParse({
      from: 'user-1', to: 'user-1', status: 'pending', createdAt: 1, updatedAt: 1,
    }).success, false)
    assert.equal(relationshipStateSchema.safeParse('FRIENDS').success, true)
    assert.equal(firestoreIdentityErrorCodeSchema.safeParse('USERNAME_TAKEN').success, true)
  })
})
