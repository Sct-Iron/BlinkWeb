import {
  ackResponseSchema,
  blinkInitializationSchema,
  blinkRecordSchema,
  blinkTransitionRequestSchema,
  claimResponseSchema,
  closeResponseSchema,
  createBlinkResponseSchema,
  imageAccessResponseSchema,
  imageAuthorizationRequestSchema,
  linkImageAuthorizationRequestSchema,
  linkTransitionRequestSchema,
  mirrorOutboxEntrySchema,
  transition,
  type BlinkEvent,
  type MirrorOutboxEntry,
  type BlinkRecord,
  type BlinkTransitionResult,
} from '@blinkweb/shared'
import type { DurableObjectState } from '@cloudflare/workers-types'
import { mirrorFromOutbox, type BlinkMirrorWriter } from './firestore/mirror.ts'
import { createFirestoreStore } from './firestore/rest-store.ts'
import { issueImageToken, matchesImageToken } from './image-token.ts'
import { createSupabaseMediaStore, type MediaStore } from './media-store.ts'

const blinkRecordKey = 'blink-record'
const outboxKeyPrefix = 'mirror-outbox:'
const outboxRetryBaseMs = 5_000
const outboxRetryMaxMs = 15 * 60_000
const unopenedLinkLifetimeMs = 7 * 24 * 60 * 60_000

interface BlinkObjectEnvironment {
  BLINK_INTERNAL_SECRET: string
  FIRESTORE_PROJECT_ID?: string
  FIRESTORE_CLIENT_EMAIL?: string
  FIRESTORE_PRIVATE_KEY?: string
  MIRROR_STORE?: BlinkMirrorWriter
  MEDIA_STORE?: MediaStore
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  SUPABASE_STORAGE_BUCKET?: string
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function statusForTransition(code: string): number {
  if (code === 'FORBIDDEN') return 403
  if (code === 'GONE') return 410
  if (code === 'CONFLICT') return 409
  return 400
}

function remainingMs(record: BlinkRecord, now: number): number {
  const deadline = record.status === 'CLAIMED' ? record.claimTokenExpiresAt : record.expiresAt
  return deadline === undefined ? 0 : Math.max(0, deadline - now)
}

export class BlinkDurableObject {
  private readonly state: DurableObjectState
  private readonly env: BlinkObjectEnvironment
  private readonly mirrorStore: BlinkMirrorWriter
  private readonly mediaStore: MediaStore

  constructor(
    state: DurableObjectState,
    env: BlinkObjectEnvironment,
  ) {
    this.state = state
    this.env = env
    this.mirrorStore = env.MIRROR_STORE ?? createFirestoreStore(env)
    this.mediaStore = env.MEDIA_STORE ?? createSupabaseMediaStore(env)
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    try {
      if (!this.isInternalRequest(request)) return json({ code: 'FORBIDDEN', message: 'Internal access required.' }, 403)
      if (request.method === 'POST' && url.pathname === '/initialize') return await this.initialize(request)
      if (request.method === 'GET' && url.pathname === '/record') {
        const record = await this.loadRecord()
        return record ? json(record) : json({ code: 'NOT_FOUND', message: 'Blink not found.' }, 404)
      }
      if (request.method === 'POST' && url.pathname === '/transition') return await this.handleTransition(request)
      if (request.method === 'POST' && url.pathname === '/authorize-image') return await this.authorizeImage(request)
      if (request.method === 'POST' && url.pathname === '/link/transition') return await this.handleLinkTransition(request)
      if (request.method === 'POST' && url.pathname === '/link/authorize-image') return await this.authorizeLinkImage(request)

      return json({ code: 'NOT_FOUND', message: 'Durable Object route not found.' }, 404)
    } catch (error) {
      console.error('Blink Durable Object request failed.', {
        reason: error instanceof Error ? error.message : String(error),
      })
      return json({ code: 'INTERNAL', message: 'An unexpected server error occurred.' }, 500)
    }
  }

  async alarm(): Promise<void> {
    const now = Date.now()
    const outcome = await this.state.storage.transaction(async (transaction) => {
      const value = await transaction.get<unknown>(blinkRecordKey)
      if (!value) return null
      const record = blinkRecordSchema.parse(value)
      const result = transition(record, { type: 'alarm' }, record.deliveryMode === 'LINK' ? record.senderId : record.recipientId!, now)
      if (!result.ok) return null
      await transaction.put(blinkRecordKey, result.next)
      for (const effect of result.effects) {
        if (effect.type === 'mirror' && result.next.deliveryMode === 'FRIEND') {
          await transaction.put(`${outboxKeyPrefix}${result.next.version}`, {
            id: `${result.next.id}:${result.next.version}`, kind: 'MIRROR_BLINK', blinkId: result.next.id, status: 'PENDING', state: effect.status,
            version: result.next.version, attempts: 0, createdAt: now, nextAttemptAt: now,
          } satisfies MirrorOutboxEntry)
        }
      }
      return { record: result.next, effects: result.effects }
    })

    if (outcome) await this.runEffects(outcome.record, outcome.effects, { type: 'alarm' })
    await this.processOutbox(now)
  }

  private async initialize(request: Request): Promise<Response> {
    const input = blinkInitializationSchema.parse(await request.json())
    if (input.objectKey !== `blinks/${input.blinkId}/image`) return json({ code: 'INVALID_INPUT', message: 'Invalid object key.' }, 400)
    if (input.deliveryMode === 'FRIEND' && input.senderId === input.recipientId) return json({ code: 'INVALID_INPUT', message: 'Sender and recipient must differ.' }, 400)

    const now = Date.now()
    const record = blinkRecordSchema.parse({
      id: input.blinkId,
      senderId: input.senderId,
      recipientId: input.recipientId,
      deliveryMode: input.deliveryMode,
      shareTokenHash: input.shareTokenHash,
      objectKey: input.objectKey,
      durationSeconds: input.durationSeconds,
      idempotencyKey: input.idempotencyKey,
      status: 'DELIVERED',
      createdAt: now,
      version: 1,
      claimAttempts: 0,
      cleanupStatus: 'NOT_REQUIRED',
      cleanupAttempts: 0,
      ...(input.deliveryMode === 'LINK' ? { unopenedExpiresAt: now + unopenedLinkLifetimeMs } : {}),
    })
    const outbox: MirrorOutboxEntry = {
      id: `${record.id}:${record.version}`, kind: 'MIRROR_BLINK', blinkId: record.id, status: 'PENDING', state: record.status,
      version: record.version, attempts: 0, createdAt: now, nextAttemptAt: now,
    }

    const initialization = await this.state.storage.transaction(async (transaction) => {
      const existingValue = await transaction.get<unknown>(blinkRecordKey)
      if (existingValue !== undefined) {
        const existing = blinkRecordSchema.parse(existingValue)
        const matches = existing.id === input.blinkId &&
          existing.senderId === input.senderId &&
          existing.idempotencyKey === input.idempotencyKey &&
          existing.recipientId === input.recipientId &&
          existing.deliveryMode === input.deliveryMode &&
          existing.shareTokenHash === input.shareTokenHash &&
          existing.durationSeconds === input.durationSeconds &&
          existing.objectKey === input.objectKey

        return matches ? { kind: 'existing' as const, blinkId: existing.id } : { kind: 'conflict' as const }
      }

      await transaction.put(blinkRecordKey, record)
      if (record.deliveryMode === 'FRIEND') await transaction.put(`${outboxKeyPrefix}${record.version}`, outbox)
      return { kind: 'created' as const, blinkId: record.id }
    })

    if (initialization.kind === 'conflict') {
      return json({ code: 'CONFLICT', message: 'Blink already exists with different data.' }, 409)
    }

    if (initialization.kind === 'existing') {
      return json(createBlinkResponseSchema.parse({ blinkId: initialization.blinkId }))
    }

    if (record.unopenedExpiresAt !== undefined) await this.state.storage.setAlarm(record.unopenedExpiresAt)
    await this.processOutbox(now)
    return json(createBlinkResponseSchema.parse({ blinkId: record.id }), 201)
  }

  private async handleTransition(request: Request): Promise<Response> {
    const body = blinkTransitionRequestSchema.parse(await request.json())
    const now = Date.now()
    const outcome = await this.state.storage.transaction(async (transaction) => {
      const value = await transaction.get<unknown>(blinkRecordKey)
      if (value === undefined) return { kind: 'not-found' as const }
      const record = blinkRecordSchema.parse(value)
      if (record.deliveryMode !== 'FRIEND') return { kind: 'error' as const, code: 'FORBIDDEN' as const }

      if (body.event.type === 'ack' || body.event.type === 'close') {
        if (!body.imageToken || !record.claimTokenHash || !(await matchesImageToken(body.imageToken, record.claimTokenHash))) {
          return { kind: 'error' as const, code: 'FORBIDDEN' as const }
        }
      }

      const result = transition(record, body.event, body.actorId, now)
      if (!result.ok) return { kind: 'error' as const, code: result.code }

      let next = result.next
      let imageToken: string | undefined
      for (const effect of result.effects) {
        if (effect.type === 'issueImageToken') {
          const issued = await issueImageToken()
          imageToken = issued.token
          next = { ...next, claimTokenHash: issued.tokenHash }
        }
      }

      await transaction.put(blinkRecordKey, next)
      for (const effect of result.effects) {
        if (effect.type === 'mirror' && next.deliveryMode === 'FRIEND') {
          await transaction.put(`${outboxKeyPrefix}${next.version}`, {
            id: `${next.id}:${next.version}`, kind: 'MIRROR_BLINK', blinkId: next.id, status: 'PENDING', state: effect.status,
            version: next.version, attempts: 0, createdAt: now, nextAttemptAt: now,
          } satisfies MirrorOutboxEntry)
        }
      }

      return { kind: 'committed' as const, next, imageToken, effects: result.effects }
    })

    if (outcome.kind === 'not-found') return json({ code: 'NOT_FOUND', message: 'Blink not found.' }, 404)
    if (outcome.kind === 'error') return json({ code: outcome.code, message: `Blink transition failed: ${outcome.code}.` }, statusForTransition(outcome.code))

    const committed = await this.runEffects(outcome.next, outcome.effects, body.event)
    await this.processOutbox(now)
    const event = body.event

    if ((event.type === 'claim' || event.type === 'ack') && committed.status === 'EXPIRED') {
      return json({ code: 'GONE', message: 'Blink is no longer available.' }, 410)
    }

    if (event.type === 'claim') {
      return json(claimResponseSchema.parse({
        blinkId: committed.id,
        imageToken: outcome.imageToken,
        remainingMs: remainingMs(committed, Date.now()),
      }))
    }

    if (event.type === 'ack') {
      return json(ackResponseSchema.parse({
        blinkId: committed.id,
        remainingMs: remainingMs(committed, Date.now()),
      }))
    }

    if (event.type === 'close') {
      return json(closeResponseSchema.parse({ blinkId: committed.id, status: committed.status }))
    }

    return json({ status: committed.status })
  }

  private async handleLinkTransition(request: Request): Promise<Response> {
    const body = linkTransitionRequestSchema.parse(await request.json())
    const now = Date.now()
    const outcome = await this.state.storage.transaction(async (transaction) => {
      const value = await transaction.get<unknown>(blinkRecordKey)
      if (value === undefined) return { kind: 'not-found' as const }
      const record = blinkRecordSchema.parse(value)
      if (record.deliveryMode !== 'LINK' || !record.shareTokenHash || !(await matchesImageToken(body.shareToken, record.shareTokenHash))) {
        return { kind: 'error' as const, code: 'FORBIDDEN' as const }
      }
      if ((body.event === 'ack' || body.event === 'close') && (!body.imageToken || !record.claimTokenHash || !(await matchesImageToken(body.imageToken, record.claimTokenHash)))) {
        return { kind: 'error' as const, code: 'FORBIDDEN' as const }
      }

      const result = transition(record, { type: body.event }, record.senderId, now)
      if (!result.ok) return { kind: 'error' as const, code: result.code }
      let next = result.next
      let imageToken: string | undefined
      for (const effect of result.effects) {
        if (effect.type === 'issueImageToken') {
          const issued = await issueImageToken()
          imageToken = issued.token
          next = { ...next, claimTokenHash: issued.tokenHash }
        }
      }
      await transaction.put(blinkRecordKey, next)
      return { kind: 'committed' as const, next, imageToken, effects: result.effects }
    })

    if (outcome.kind === 'not-found') return json({ code: 'NOT_FOUND', message: 'Blink not found.' }, 404)
    if (outcome.kind === 'error') return json({ code: outcome.code, message: `Blink transition failed: ${outcome.code}.` }, statusForTransition(outcome.code))
    const committed = await this.runEffects(outcome.next, outcome.effects, { type: body.event })
    if ((body.event === 'claim' || body.event === 'ack') && committed.status === 'EXPIRED') {
      return json({ code: 'GONE', message: 'Blink is no longer available.' }, 410)
    }
    if (body.event === 'claim') return json(claimResponseSchema.parse({ blinkId: committed.id, imageToken: outcome.imageToken, remainingMs: remainingMs(committed, Date.now()) }))
    if (body.event === 'ack') return json(ackResponseSchema.parse({ blinkId: committed.id, remainingMs: remainingMs(committed, Date.now()) }))
    return json(closeResponseSchema.parse({ blinkId: committed.id, status: committed.status }))
  }

  private async authorizeImage(request: Request): Promise<Response> {
    const body = imageAuthorizationRequestSchema.parse(await request.json())
    const record = await this.loadRecord()

    if (!record) return json({ code: 'NOT_FOUND', message: 'Blink not found.' }, 404)
    if (record.deliveryMode !== 'FRIEND') return json({ code: 'FORBIDDEN', message: 'Access is forbidden.' }, 403)
    if (!body.actorId || body.actorId !== record.recipientId) return json({ code: 'FORBIDDEN', message: 'Access is forbidden.' }, 403)
    if (record.status !== 'CLAIMED' && record.status !== 'OPENED') return json({ code: 'GONE', message: 'Blink is no longer available.' }, 410)
    if (!body.imageToken || !record.claimTokenHash || !(await matchesImageToken(body.imageToken, record.claimTokenHash))) {
      return json({ code: 'FORBIDDEN', message: 'The image token is invalid.' }, 403)
    }

    const now = Date.now()
    const deadline = record.status === 'CLAIMED' ? record.claimTokenExpiresAt : record.expiresAt
    if (deadline === undefined || now >= deadline) return json({ code: 'GONE', message: 'Blink is no longer available.' }, 410)

    return json(imageAccessResponseSchema.parse({ objectKey: record.objectKey, remainingMs: deadline - now }))
  }

  private async authorizeLinkImage(request: Request): Promise<Response> {
    const body = linkImageAuthorizationRequestSchema.safeParse(await request.json())
    if (!body.success) return json({ code: 'INVALID_INPUT', message: 'A valid image token is required.' }, 400)
    const record = await this.loadRecord()
    if (!record) return json({ code: 'NOT_FOUND', message: 'Blink not found.' }, 404)
    if (record.deliveryMode !== 'LINK' || !record.shareTokenHash || !(await matchesImageToken(body.data.shareToken, record.shareTokenHash))) {
      return json({ code: 'FORBIDDEN', message: 'Access is forbidden.' }, 403)
    }
    if (record.status !== 'CLAIMED' && record.status !== 'OPENED') return json({ code: 'GONE', message: 'Blink is no longer available.' }, 410)
    if (!record.claimTokenHash || !(await matchesImageToken(body.data.imageToken, record.claimTokenHash))) {
      return json({ code: 'FORBIDDEN', message: 'The image token is invalid.' }, 403)
    }
    const now = Date.now()
    const deadline = record.status === 'CLAIMED' ? record.claimTokenExpiresAt : record.expiresAt
    if (deadline === undefined || now >= deadline) return json({ code: 'GONE', message: 'Blink is no longer available.' }, 410)
    return json(imageAccessResponseSchema.parse({ objectKey: record.objectKey, remainingMs: deadline - now }))
  }

  private async loadRecord(): Promise<BlinkRecord | undefined> {
    const value = await this.state.storage.get<unknown>(blinkRecordKey)
    return value === undefined ? undefined : blinkRecordSchema.parse(value)
  }

  private async processOutbox(now: number): Promise<void> {
    const entries = await this.state.storage.list<unknown>({ prefix: outboxKeyPrefix })
    let nextRetryAt: number | undefined
    const record = await this.loadRecord()
    if (!record) return

    for (const [key, value] of entries) {
      const entry = mirrorOutboxEntrySchema.parse(value)
      if (entry.status !== 'PENDING') continue
      if (entry.nextAttemptAt > now) {
        nextRetryAt = nextRetryAt === undefined ? entry.nextAttemptAt : Math.min(nextRetryAt, entry.nextAttemptAt)
        continue
      }

      try {
        await this.mirrorStore.upsertBlink(mirrorFromOutbox(entry, record))
        await this.state.storage.transaction(async (transaction) => {
          const currentValue = await transaction.get<unknown>(key)
          if (!currentValue) return
          const current = mirrorOutboxEntrySchema.parse(currentValue)
          if (current.status === 'PENDING' && current.id === entry.id) {
            await transaction.put(key, { ...current, status: 'COMPLETE' })
          }
        })
      } catch (error) {
        const attempts = entry.attempts + 1
        const delay = Math.min(outboxRetryMaxMs, outboxRetryBaseMs * 2 ** Math.min(attempts - 1, 8))
        const retryAt = now + delay
        nextRetryAt = nextRetryAt === undefined ? retryAt : Math.min(nextRetryAt, retryAt)
        console.error('Blink Firestore mirror failed.', {
          blinkId: entry.blinkId,
          version: entry.version,
          reason: error instanceof Error ? error.message : String(error),
        })
        await this.state.storage.put(key, {
          ...entry,
          attempts,
          nextAttemptAt: retryAt,
          lastError: error instanceof Error ? error.message.slice(0, 500) : 'Unknown mirror error',
        } satisfies MirrorOutboxEntry)
      }
    }

    if (nextRetryAt !== undefined) await this.scheduleEarliestAlarm(nextRetryAt)
  }

  private async scheduleEarliestAlarm(at: number): Promise<void> {
    const existing = await this.state.storage.getAlarm()
    if (existing === null || at < existing) await this.state.storage.setAlarm(at)
  }

  private async runEffects(
    record: BlinkRecord,
    effects: Extract<BlinkTransitionResult, { ok: true }>['effects'],
    event: BlinkEvent,
  ): Promise<BlinkRecord> {
    for (const effect of effects) {
      if (effect.type === 'setAlarm') await this.state.storage.setAlarm(effect.at)
      if (effect.type === 'deleteObject') {
        try {
          await this.state.storage.setAlarm(Date.now() + 5_000)
          await this.mediaStore.delete(effect.objectKey)
          await this.state.storage.transaction(async (transaction) => {
            const currentValue = await transaction.get<unknown>(blinkRecordKey)
            if (!currentValue) return
            const current = blinkRecordSchema.parse(currentValue)
            if (current.status !== 'EXPIRED' || current.cleanupStatus !== 'PENDING') return
            await transaction.put(blinkRecordKey, {
              ...current,
              cleanupStatus: 'COMPLETE',
              version: current.version + 1,
            })
          })
          await this.state.storage.deleteAlarm()
        } catch (error) {
          console.error('Blink image cleanup failed.', {
            reason: error instanceof Error ? error.message : String(error),
          })
          await this.state.storage.setAlarm(Date.now() + 5_000)
        }
      }
    }

    if (event.type === 'alarm' && record.status !== 'EXPIRED') {
      const deadline = record.deliveryMode === 'LINK' && record.status === 'DELIVERED'
        ? record.unopenedExpiresAt
        : record.status === 'CLAIMED'
          ? record.claimTokenExpiresAt
          : record.expiresAt
      if (deadline !== undefined) await this.state.storage.setAlarm(deadline)
    }

    return record
  }

  private isInternalRequest(request: Request): boolean {
    return this.env.BLINK_INTERNAL_SECRET.length > 0 && request.headers.get('X-Blink-Internal-Secret') === this.env.BLINK_INTERNAL_SECRET
  }
}
