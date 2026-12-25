import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { DurableObjectState } from '@cloudflare/workers-types'
import { BlinkDurableObject } from '../src/blink-object.ts'
import type { BlinkMirror } from '../src/firestore/mirror.ts'
import type { MediaStore } from '../src/media-store.ts'
import { hashImageToken } from '../src/image-token.ts'

class MemoryStorage {
  private readonly values = new Map<string, unknown>()
  alarm: number | null = null

  async get<T>(key: string): Promise<T | undefined> {
    return this.values.get(key) as T | undefined
  }

  async put<T>(key: string, value: T): Promise<void> {
    this.values.set(key, value)
  }

  async list<T>(options: { prefix?: string } = {}): Promise<Map<string, T>> {
    return new Map([...this.values.entries()]
      .filter(([key]) => !options.prefix || key.startsWith(options.prefix))
      .map(([key, value]) => [key, value as T]))
  }

  async transaction<T>(callback: (storage: this) => Promise<T>): Promise<T> {
    return callback(this)
  }

  async setAlarm(alarm: number): Promise<void> {
    this.alarm = alarm
  }

  async getAlarm(): Promise<number | null> {
    return this.alarm
  }

  async deleteAlarm(): Promise<void> {
    this.alarm = null
  }
}

function createObject(options: { mirrorFails?: boolean } = {}) {
  const storage = new MemoryStorage()
  const deleted: string[] = []
  const mirrored: BlinkMirror[] = []
  const mediaStore: MediaStore = {
    put: async () => undefined,
    get: async () => null,
    delete: async (key: string) => { deleted.push(key) },
  }
  const state = { storage } as unknown as DurableObjectState
  const object = new BlinkDurableObject(state, {
    MEDIA_STORE: mediaStore,
    BLINK_INTERNAL_SECRET: 'test-secret',
    MIRROR_STORE: {
      upsertBlink: async (mirror) => {
        if (options.mirrorFails) throw new Error('mirror unavailable')
        mirrored.push(mirror)
      },
    },
  })

  return { object, storage, deleted, mirrored }
}

function internalRequest(url: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  headers.set('X-Blink-Internal-Secret', 'test-secret')
  return new Request(url, { ...init, headers })
}

function record(overrides: Record<string, unknown> = {}) {
  return {
    blinkId: 'blink-1',
    senderId: 'sender-1',
    recipientId: 'recipient-1',
    objectKey: 'blinks/blink-1/image',
    durationSeconds: 1,
    idempotencyKey: 'send-1',
    ...overrides,
  }
}

describe('Blink Durable Object', () => {
  it('rejects direct calls without the Worker capability', async () => {
    const { object } = createObject()
    const response = await object.fetch(new Request('https://blink-object/record'))

    assert.equal(response.status, 403)
  })

  it('makes initialization idempotent and rejects conflicting retries', async () => {
    const { object } = createObject()
    const first = await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))
    const retry = await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))
    const conflict = await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record({ durationSeconds: 2 })),
    }))

    assert.equal(first.status, 201)
    assert.equal(retry.status, 200)
    assert.equal(conflict.status, 409)
  })

  it('completes a mirror outbox entry after successful delivery', async () => {
    const { object, storage, mirrored } = createObject()
    await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))

    const outbox = await storage.get<{ status: string }>('mirror-outbox:1')
    assert.equal(outbox?.status, 'COMPLETE')
    assert.deepEqual(mirrored.map((item) => ({ blinkId: item.blinkId, version: item.version, status: item.status })), [
      { blinkId: 'blink-1', version: 1, status: 'DELIVERED' },
    ])
  })

  it('keeps a failed mirror pending and schedules a retry', async () => {
    const { object, storage } = createObject({ mirrorFails: true })
    await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))

    const outbox = await storage.get<{ status: string; attempts: number; nextAttemptAt: number }>('mirror-outbox:1')
    assert.equal(outbox?.status, 'PENDING')
    assert.equal(outbox?.attempts, 1)
    assert.equal((outbox?.nextAttemptAt ?? 0) > Date.now(), true)
    assert.equal((storage.alarm ?? 0) > Date.now(), true)
  })

  it('persists a Blink, issues a token on claim, and authorizes image access', async () => {
    const { object, storage } = createObject()
    const initialized = await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))

    assert.equal(initialized.status, 201)
    assert.equal(storage.alarm, null)

    const claimed = await object.fetch(internalRequest('https://blink-object/transition', {
      method: 'POST',
      body: JSON.stringify({ event: { type: 'claim' }, actorId: 'recipient-1' }),
    }))
    assert.equal(claimed.status, 200)

    const claimBody = await claimed.json() as { blinkId: string; imageToken: string; remainingMs: number }
    assert.equal(claimBody.blinkId, 'blink-1')
    assert.equal(claimBody.imageToken.length > 20, true)
    assert.equal(claimBody.remainingMs > 0, true)

    const authorized = await object.fetch(internalRequest('https://blink-object/authorize-image', {
      method: 'POST',
      body: JSON.stringify({ actorId: 'recipient-1', imageToken: claimBody.imageToken }),
    }))
    assert.equal(authorized.status, 200)
    const authorization = await authorized.json() as { objectKey: string; remainingMs: number }
    assert.equal(authorization.objectKey, 'blinks/blink-1/image')
    assert.equal(authorization.remainingMs > 0, true)
  })

  it('authorizes a link Blink with its share token and keeps it out of the Firestore mirror', async () => {
    const { object, storage, mirrored } = createObject()
    const shareToken = 'random-link-token-with-at-least-32-characters'
    const initialization = record({
      deliveryMode: 'LINK',
      recipientId: undefined,
      shareTokenHash: await hashImageToken(shareToken),
    })
    const initialized = await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(initialization),
    }))
    assert.equal(initialized.status, 201)
    assert.equal((await storage.list({ prefix: 'mirror-outbox:' })).size, 0)
    assert.equal(mirrored.length, 0)

    const authenticatedRouteAttempt = await object.fetch(internalRequest('https://blink-object/transition', {
      method: 'POST',
      body: JSON.stringify({ actorId: 'sender-1', event: { type: 'claim' } }),
    }))
    assert.equal(authenticatedRouteAttempt.status, 403)

    const denied = await object.fetch(internalRequest('https://blink-object/link/transition', {
      method: 'POST',
      body: JSON.stringify({ event: 'claim', shareToken: 'wrong-token-with-at-least-32-characters' }),
    }))
    assert.equal(denied.status, 403)

    const claimed = await object.fetch(internalRequest('https://blink-object/link/transition', {
      method: 'POST',
      body: JSON.stringify({ event: 'claim', shareToken }),
    }))
    assert.equal(claimed.status, 200)
    const claimBody = await claimed.json() as { imageToken: string }

    const authorized = await object.fetch(internalRequest('https://blink-object/link/authorize-image', {
      method: 'POST',
      body: JSON.stringify({ shareToken, imageToken: claimBody.imageToken }),
    }))
    assert.equal(authorized.status, 200)

    const acknowledged = await object.fetch(internalRequest('https://blink-object/link/transition', {
      method: 'POST',
      body: JSON.stringify({ event: 'ack', shareToken, imageToken: claimBody.imageToken }),
    }))
    assert.equal(acknowledged.status, 200)
    const closed = await object.fetch(internalRequest('https://blink-object/link/transition', {
      method: 'POST',
      body: JSON.stringify({ event: 'close', shareToken, imageToken: claimBody.imageToken }),
    }))
    assert.equal(closed.status, 200)
  })

  it('rejects an invalid image token without changing the Blink', async () => {
    const { object } = createObject()
    await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))
    await object.fetch(internalRequest('https://blink-object/transition', {
      method: 'POST',
      body: JSON.stringify({ event: { type: 'claim' }, actorId: 'recipient-1' }),
    }))

    const response = await object.fetch(internalRequest('https://blink-object/authorize-image', {
      method: 'POST',
      body: JSON.stringify({ actorId: 'recipient-1', imageToken: 'wrong-token' }),
    }))

    assert.equal(response.status, 403)
  })

  it('rejects image access for a different recipient', async () => {
    const { object } = createObject()
    await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))

    const claimed = await object.fetch(internalRequest('https://blink-object/transition', {
      method: 'POST',
      body: JSON.stringify({ event: { type: 'claim' }, actorId: 'recipient-1' }),
    }))
    const claimBody = await claimed.json() as { imageToken: string }

    const response = await object.fetch(internalRequest('https://blink-object/authorize-image', {
      method: 'POST',
      body: JSON.stringify({ actorId: 'other-recipient', imageToken: claimBody.imageToken }),
    }))

    assert.equal(response.status, 403)
  })

  it('invalidates the image token when the recipient closes the Blink', async () => {
    const { object } = createObject()
    await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))

    const claimed = await object.fetch(internalRequest('https://blink-object/transition', {
      method: 'POST',
      body: JSON.stringify({ event: { type: 'claim' }, actorId: 'recipient-1' }),
    }))
    const claimBody = await claimed.json() as { imageToken: string }

    const acknowledged = await object.fetch(internalRequest('https://blink-object/transition', {
      method: 'POST',
      body: JSON.stringify({
        event: { type: 'ack' },
        actorId: 'recipient-1',
        imageToken: claimBody.imageToken,
      }),
    }))
    assert.equal(acknowledged.status, 200)

    const closed = await object.fetch(internalRequest('https://blink-object/transition', {
      method: 'POST',
      body: JSON.stringify({
        event: { type: 'close' },
        actorId: 'recipient-1',
        imageToken: claimBody.imageToken,
      }),
    }))
    assert.equal(closed.status, 200)

    const response = await object.fetch(internalRequest('https://blink-object/authorize-image', {
      method: 'POST',
      body: JSON.stringify({ actorId: 'recipient-1', imageToken: claimBody.imageToken }),
    }))

    assert.equal(response.status, 410)
  })

  it('deletes the media object when an expired record alarm runs', async () => {
    const { object, storage, deleted } = createObject()
    await object.fetch(internalRequest('https://blink-object/initialize', {
      method: 'POST',
      body: JSON.stringify(record()),
    }))

    await storage.put('blink-record', {
      ...(await storage.get('blink-record') as Record<string, unknown>),
      status: 'OPENED',
      expiresAt: Date.now() - 1,
      claimedAt: Date.now() - 2,
      openedAt: Date.now() - 2,
      claimTokenExpiresAt: Date.now() - 1,
    })

    await object.alarm()

    assert.deepEqual(deleted, ['blinks/blink-1/image'])
    const stored = await object.fetch(internalRequest('https://blink-object/record'))
    assert.equal((await stored.json() as { status: string }).status, 'EXPIRED')
  })
})
