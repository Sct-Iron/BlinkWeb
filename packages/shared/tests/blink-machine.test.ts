import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  claimWindowMs,
  transition,
  type BlinkRecord,
} from '../src/index.ts'

const now = 1_700_000_000_000

function makeRecord(overrides: Partial<BlinkRecord> = {}): BlinkRecord {
  return {
    id: 'blink-1',
    senderId: 'sender-1',
    recipientId: 'recipient-1',
    deliveryMode: 'FRIEND',
    objectKey: 'blinks/blink-1/image.webp',
    durationSeconds: 5,
    status: 'DELIVERED',
    createdAt: now,
    version: 1,
    claimAttempts: 0,
    unopenedExpiresAt: now + 30 * 24 * 60 * 60 * 1000,
    idempotencyKey: 'send-1',
    cleanupStatus: 'NOT_REQUIRED',
    cleanupAttempts: 0,
    ...overrides,
  }
}

describe('Blink state machine', () => {
  it('claims a delivered Blink and starts the claim alarm', () => {
    const result = transition(makeRecord(), { type: 'claim' }, 'recipient-1', now + 100)

    assert.equal(result.ok, true)
    if (!result.ok) return

    assert.equal(result.next.status, 'CLAIMED')
    assert.equal(result.next.claimedAt, now + 100)
    assert.equal(result.next.claimTokenExpiresAt, now + 100 + claimWindowMs)
    assert.deepEqual(result.effects, [
      { type: 'issueImageToken', expiresAt: now + 100 + claimWindowMs },
      { type: 'setAlarm', at: now + 100 + claimWindowMs },
      { type: 'mirror', status: 'CLAIMED' },
    ])
  })

  it('rejects a non-recipient before changing state', () => {
    const record = makeRecord()
    const result = transition(record, { type: 'claim' }, 'someone-else', now)

    assert.deepEqual(result, { ok: false, code: 'FORBIDDEN' })
  })

  it('retries a claim without resetting the claim deadline', () => {
    const claimTokenExpiresAt = now + claimWindowMs
    const record = makeRecord({
      status: 'CLAIMED',
      version: 2,
      claimAttempts: 1,
      claimedAt: now,
      claimTokenExpiresAt,
    })

    const result = transition(record, { type: 'claim' }, 'recipient-1', now + 1_000)

    assert.equal(result.ok, true)
    if (!result.ok) return

    assert.equal(result.next.claimTokenExpiresAt, claimTokenExpiresAt)
    assert.equal(result.next.claimAttempts, 2)
  })

  it('opens a claimed Blink once and never extends an opened deadline', () => {
    const claimed = makeRecord({
      status: 'CLAIMED',
      version: 2,
      claimAttempts: 1,
      claimedAt: now,
      claimTokenExpiresAt: now + claimWindowMs,
    })
    const opened = transition(claimed, { type: 'ack' }, 'recipient-1', now + 5_000)

    assert.equal(opened.ok, true)
    if (!opened.ok) return

    assert.equal(opened.next.status, 'OPENED')
    assert.equal(opened.next.openedAt, now + 5_000)
    assert.equal(opened.next.expiresAt, now + 10_000)

    const repeated = transition(opened.next, { type: 'ack' }, 'recipient-1', now + 6_000)
    assert.deepEqual(repeated, { ok: true, next: opened.next, effects: [] })
  })

  it('expires an opened Blink and requests object deletion', () => {
    const record = makeRecord({
      status: 'OPENED',
      version: 3,
      claimAttempts: 1,
      claimedAt: now,
      openedAt: now + 5_000,
      expiresAt: now + 10_000,
      claimTokenExpiresAt: now + 10_000,
    })

    const result = transition(record, { type: 'alarm' }, 'recipient-1', now + 10_000)

    assert.equal(result.ok, true)
    if (!result.ok) return

    assert.equal(result.next.status, 'EXPIRED')
    assert.deepEqual(result.effects, [
      { type: 'deleteObject', objectKey: record.objectKey },
      { type: 'mirror', status: 'EXPIRED' },
    ])
  })

  it('expires an unopened link Blink at its link lifetime deadline', () => {
    const value = makeRecord({
      deliveryMode: 'LINK',
      recipientId: undefined,
      shareTokenHash: 'hashed-share-token',
      unopenedExpiresAt: 200,
    })
    const result = transition(value, { type: 'alarm' }, 'sender-1', 200)
    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.equal(result.next.status, 'EXPIRED')
    assert.equal(result.effects.some((effect) => effect.type === 'deleteObject'), true)
  })

  it('does not expire or reschedule an unopened Blink', () => {
    const record = makeRecord()
    const result = transition(record, { type: 'alarm' }, 'recipient-1', now + 1_000)

    assert.deepEqual(result, {
      ok: true,
      next: record,
      effects: [],
    })
  })

  it('keeps an unopened Blink available beyond its legacy delivery deadline', () => {
    const record = makeRecord({ unopenedExpiresAt: now })
    const result = transition(record, { type: 'alarm' }, 'recipient-1', now + 10_000_000)

    assert.equal(result.ok, true)
    if (!result.ok) return

    assert.equal(result.next.status, 'DELIVERED')
    assert.deepEqual(result.effects, [])
  })

  it('returns an abandoned claim to the inbox when its claim window has elapsed', () => {
    const record = makeRecord({
      status: 'CLAIMED',
      version: 2,
      claimAttempts: 1,
      claimedAt: now,
      claimTokenExpiresAt: now + claimWindowMs,
    })
    const result = transition(record, { type: 'alarm' }, 'recipient-1', now + claimWindowMs)

    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.equal(result.next.status, 'DELIVERED')
    assert.equal(result.next.claimTokenExpiresAt, undefined)
  })

  it('allows repeated claim attempts and does not consume a claimed Blink on close', () => {
    const record = makeRecord({
      status: 'CLAIMED',
      version: 2,
      claimAttempts: 5,
      claimedAt: now,
      claimTokenExpiresAt: now + claimWindowMs,
    })

    const retry = transition(record, { type: 'claim' }, 'recipient-1', now + 1_000)
    assert.equal(retry.ok, true)
    if (retry.ok) assert.equal(retry.next.claimAttempts, 6)
    assert.deepEqual(
      transition(record, { type: 'close' }, 'recipient-1', now + 1_000),
      { ok: true, next: record, effects: [] },
    )
  })

  it('returns gone for expired Blinks and conflict for invalid transitions', () => {
    const expired = transition(
      makeRecord({ status: 'EXPIRED', version: 4 }),
      { type: 'claim' },
      'recipient-1',
      now,
    )
    const invalid = transition(makeRecord(), { type: 'ack' }, 'recipient-1', now)

    assert.deepEqual(expired, { ok: false, code: 'GONE' })
    assert.deepEqual(invalid, { ok: false, code: 'CONFLICT' })
  })
})
