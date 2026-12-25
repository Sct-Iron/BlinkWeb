import type {
  BlinkEvent,
  BlinkRecord,
  BlinkTransitionErrorCode,
} from './contracts.ts'

export const claimWindowMs = 30_000

export type BlinkEffect =
  | { type: 'issueImageToken'; expiresAt: number }
  | { type: 'setAlarm'; at: number }
  | { type: 'deleteObject'; objectKey: string }
  | { type: 'mirror'; status: BlinkRecord['status'] }

export type BlinkTransitionResult =
  | { ok: true; next: BlinkRecord; effects: BlinkEffect[] }
  | { ok: false; code: BlinkTransitionErrorCode }

function forbidden(): BlinkTransitionResult {
  return { ok: false, code: 'FORBIDDEN' }
}

function gone(): BlinkTransitionResult {
  return { ok: false, code: 'GONE' }
}

function conflict(): BlinkTransitionResult {
  return { ok: false, code: 'CONFLICT' }
}

function updateRecord(record: BlinkRecord, changes: Partial<BlinkRecord>): BlinkRecord {
  return {
    ...record,
    ...changes,
    version: record.version + 1,
  }
}

function expire(record: BlinkRecord): BlinkTransitionResult {
  return {
    ok: true,
    next: updateRecord(record, {
      status: 'EXPIRED',
      cleanupStatus: 'PENDING',
      claimTokenHash: undefined,
      claimTokenExpiresAt: undefined,
    }),
    effects: [
      { type: 'deleteObject', objectKey: record.objectKey },
      { type: 'mirror', status: 'EXPIRED' },
    ],
  }
}

function setAlarm(at: number): BlinkEffect {
  return { type: 'setAlarm', at }
}

export function transition(
  record: BlinkRecord,
  event: BlinkEvent,
  actorId: string,
  now: number,
): BlinkTransitionResult {
  const authorizedActor = record.deliveryMode === 'LINK'
    ? actorId === record.senderId
    : actorId === record.recipientId
  if (!authorizedActor) return forbidden()
  if (record.status === 'EXPIRED') {
    if (record.cleanupStatus === 'PENDING') {
      return {
        ok: true,
        next: updateRecord(record, { cleanupAttempts: record.cleanupAttempts + 1 }),
        effects: [{ type: 'deleteObject', objectKey: record.objectKey }],
      }
    }
    return gone()
  }

  if (event.type === 'alarm') {
    if (record.deliveryMode === 'LINK' && record.status === 'DELIVERED' && record.unopenedExpiresAt !== undefined && now >= record.unopenedExpiresAt) {
      return expire(record)
    }
    if (record.status === 'CLAIMED' && record.claimTokenExpiresAt !== undefined && now >= record.claimTokenExpiresAt) {
      return {
        ok: true,
        next: updateRecord(record, {
          status: 'DELIVERED',
          claimTokenHash: undefined,
          claimTokenExpiresAt: undefined,
        }),
        effects: [{ type: 'mirror', status: 'DELIVERED' }],
      }
    }
    if (record.status === 'OPENED' && record.expiresAt !== undefined && now >= record.expiresAt) {
      return expire(record)
    }

    const nextAlarm = record.deliveryMode === 'LINK' && record.status === 'DELIVERED'
      ? record.unopenedExpiresAt
      : record.status === 'CLAIMED'
        ? record.claimTokenExpiresAt
        : record.expiresAt

    return nextAlarm === undefined
      ? { ok: true, next: record, effects: [] }
      : { ok: true, next: record, effects: [setAlarm(nextAlarm)] }
  }

  if (event.type === 'claim') {
    if (record.status === 'DELIVERED') {
      if (record.deliveryMode === 'LINK' && record.unopenedExpiresAt !== undefined && now >= record.unopenedExpiresAt) return expire(record)
      const claimTokenExpiresAt = now + claimWindowMs
      return {
        ok: true,
        next: updateRecord(record, {
          status: 'CLAIMED',
          claimedAt: now,
          claimAttempts: record.claimAttempts + 1,
          claimTokenHash: undefined,
          claimTokenExpiresAt,
        }),
        effects: [
          { type: 'issueImageToken', expiresAt: claimTokenExpiresAt },
          setAlarm(claimTokenExpiresAt),
          { type: 'mirror', status: 'CLAIMED' },
        ],
      }
    }

    if (record.status === 'CLAIMED') {
      if (record.claimTokenExpiresAt === undefined || now >= record.claimTokenExpiresAt) {
        const claimTokenExpiresAt = now + claimWindowMs
        return {
          ok: true,
          next: updateRecord(record, { status: 'CLAIMED', claimedAt: now, claimAttempts: record.claimAttempts + 1, claimTokenHash: undefined, claimTokenExpiresAt }),
          effects: [
            { type: 'issueImageToken', expiresAt: claimTokenExpiresAt },
            setAlarm(claimTokenExpiresAt),
            { type: 'mirror', status: 'CLAIMED' },
          ],
        }
      }

      return {
        ok: true,
        next: updateRecord(record, {
          claimAttempts: record.claimAttempts + 1,
          claimTokenHash: undefined,
        }),
        effects: [{ type: 'issueImageToken', expiresAt: record.claimTokenExpiresAt }],
      }
    }

    if (record.status === 'OPENED') {
      if (record.expiresAt === undefined || now >= record.expiresAt) return expire(record)

      return {
        ok: true,
        next: updateRecord(record, { claimTokenHash: undefined }),
        effects: [{ type: 'issueImageToken', expiresAt: record.expiresAt }],
      }
    }

    return conflict()
  }

  if (event.type === 'ack') {
    if (record.status === 'CLAIMED') {
      if (record.claimTokenExpiresAt === undefined || now >= record.claimTokenExpiresAt) return expire(record)

      const expiresAt = now + record.durationSeconds * 1000
      return {
        ok: true,
        next: updateRecord(record, {
          status: 'OPENED',
          openedAt: now,
          expiresAt,
          claimTokenExpiresAt: expiresAt,
        }),
        effects: [
          setAlarm(expiresAt),
          { type: 'mirror', status: 'OPENED' },
        ],
      }
    }

    if (record.status === 'OPENED') {
      if (record.expiresAt === undefined || now >= record.expiresAt) return expire(record)

      return { ok: true, next: record, effects: [] }
    }

    return conflict()
  }

  if (event.type === 'close') {
    if (record.status === 'CLAIMED') {
      if (record.claimTokenExpiresAt !== undefined && now >= record.claimTokenExpiresAt) return expire(record)
      return { ok: true, next: record, effects: [] }
    }

    if (record.status === 'OPENED') {
      return expire(record)
    }

    return conflict()
  }

  return conflict()
}
