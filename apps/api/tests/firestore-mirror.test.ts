import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { describe, it } from 'node:test'
import { decodeJwt } from 'jose'
import { FirestoreRestStore } from '../src/firestore/rest-store.ts'

const mirror = {
  blinkId: 'blink-1',
  senderId: 'sender-1',
  recipientId: 'recipient-1',
  status: 'DELIVERED' as const,
  durationSeconds: 5,
  createdAt: 1,
  updatedAt: 2,
  version: 1,
}

const story = {
  storyId: 'story-1',
  ownerId: 'owner-1',
  objectKey: 'stories/owner-1/story-1/image',
  contentType: 'image/webp' as const,
  sizeBytes: 100,
  audience: 'FRIENDS' as const,
  createdAt: 1_000,
  expiresAt: 86_401_000,
  status: 'ACTIVE' as const,
  cleanupStatus: 'PENDING' as const,
  cleanupAttempts: 0,
  nextCleanupAt: 86_401_000,
  idempotencyKey: 'story-request-1',
  version: 1,
}

function privateKey(): string {
  const { privateKey: key } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return key.export({ type: 'pkcs8', format: 'pem' }).toString()
}

describe('Firestore mirror REST adapter', () => {
  it('authenticates and conditionally creates a missing mirror document', async () => {
    const originalFetch = globalThis.fetch
    const calls: Array<{ url: string; init?: RequestInit }> = []
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      calls.push({ url, init })
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      if (init?.method === 'PATCH') return new Response('{}', { status: 200 })
      return new Response('{}', { status: 404 })
    }

    try {
      await new FirestoreRestStore('project-1', 'service@example.com', privateKey()).upsertBlink(mirror)
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(calls.length, 3)
    const assertion = new URLSearchParams(String(calls[0]?.init?.body)).get('assertion')
    assert.equal(assertion ? Object.hasOwn(decodeJwt(assertion), 'sub') : true, false)
    assert.equal(calls[1]?.url.endsWith('/documents/blinks/blink-1'), true)
    assert.equal(calls[2]?.init?.method, 'PATCH')
    assert.equal(calls[2]?.url.includes('currentDocument.exists=false'), true)
    assert.equal(String(calls[2]?.init?.body).includes('currentDocument'), false)
  })

  it('does not write an older mirror version', async () => {
    const originalFetch = globalThis.fetch
    let patchCalled = false
    globalThis.fetch = async (input, init) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      if (init?.method === 'PATCH') patchCalled = true
      return new Response(JSON.stringify({
        fields: { version: { integerValue: '2' } },
        updateTime: '2026-01-01T00:00:00Z',
      }), { status: 200 })
    }

    try {
      await new FirestoreRestStore('project-1', 'service@example.com', privateKey()).upsertBlink(mirror)
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(patchCalled, false)
  })

  it('refreshes the access token once after an authentication failure', async () => {
    const originalFetch = globalThis.fetch
    let tokenRequests = 0
    let documentReads = 0
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenRequests += 1
        return new Response(JSON.stringify({ access_token: `access-token-${tokenRequests}`, expires_in: 3600 }), { status: 200 })
      }
      documentReads += 1
      if (documentReads === 1) return new Response('{}', { status: 401 })
      if (init?.method === 'PATCH') return new Response('{}', { status: 200 })
      return new Response('{}', { status: 404 })
    }

    try {
      await new FirestoreRestStore('project-1', 'refresh@example.com', privateKey()).upsertBlink(mirror)
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(tokenRequests, 2)
    assert.equal(documentReads, 3)
  })

  it('rejects a conflicting document with the same version', async () => {
    const originalFetch = globalThis.fetch
    let patchCalled = false
    globalThis.fetch = async (input, init) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      if (init?.method === 'PATCH') patchCalled = true
      return new Response(JSON.stringify({
        fields: {
          blinkId: { stringValue: 'blink-1' },
          senderId: { stringValue: 'different-sender' },
          recipientId: { stringValue: 'recipient-1' },
          status: { stringValue: 'DELIVERED' },
          durationSeconds: { integerValue: '5' },
          createdAt: { integerValue: '1' },
          updatedAt: { integerValue: '2' },
          version: { integerValue: '1' },
        },
        updateTime: '2026-01-01T00:00:00Z',
      }), { status: 200 })
    }

    try {
      await assert.rejects(
        new FirestoreRestStore('project-1', 'conflict@example.com', privateKey()).upsertBlink(mirror),
        /conflicting version 1/,
      )
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(patchCalled, false)
  })

  it('queries the recipient inbox, retains opened history, and filters malformed documents', async () => {
    const originalFetch = globalThis.fetch
    let queryBody: Record<string, unknown> | undefined
    globalThis.fetch = async (input, init) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      queryBody = JSON.parse(String(init?.body)) as Record<string, unknown>
      return new Response(JSON.stringify([
        { document: { fields: {
          blinkId: { stringValue: 'blink-1' }, senderId: { stringValue: 'sender-1' }, recipientId: { stringValue: 'recipient-1' },
          status: { stringValue: 'DELIVERED' }, durationSeconds: { integerValue: '5' }, createdAt: { integerValue: '1' }, updatedAt: { integerValue: '1' }, version: { integerValue: '1' },
        } } },
        { document: { fields: {
          blinkId: { stringValue: 'blink-2' }, senderId: { stringValue: 'sender-2' }, recipientId: { stringValue: 'recipient-1' },
          status: { stringValue: 'EXPIRED' }, durationSeconds: { integerValue: '5' }, createdAt: { integerValue: '2' }, updatedAt: { integerValue: '2' }, version: { integerValue: '2' },
        } } },
        { document: { fields: {
          blinkId: { stringValue: 'blink-3' }, senderId: { stringValue: 'sender-3' }, recipientId: { stringValue: 'other-user' },
          status: { stringValue: 'OPENED' }, durationSeconds: { integerValue: '5' }, createdAt: { integerValue: '3' }, updatedAt: { integerValue: '3' }, version: { integerValue: '1' },
        } } },
      ]), { status: 200 })
    }

    try {
      const items = await new FirestoreRestStore('project-1', 'inbox@example.com', privateKey()).listInbox('recipient-1')
      assert.deepEqual(items.map((item) => item.blinkId), ['blink-1', 'blink-2'])
      assert.equal(items[1]?.status, 'OPENED')
    } finally {
      globalThis.fetch = originalFetch
    }

    const structuredQuery = queryBody?.structuredQuery as { where?: { fieldFilter?: { value?: { stringValue?: string } } }; limit?: number } | undefined
    assert.equal(structuredQuery?.where?.fieldFilter?.value?.stringValue, 'recipient-1')
    assert.equal(structuredQuery?.limit, 50)
  })

  it('includes Firestore details when the Inbox query is rejected', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      return new Response('{"error":{"message":"The query requires an index. Create it here: https://console.firebase.google.com/example"}}', { status: 400 })
    }

    try {
      await assert.rejects(
        new FirestoreRestStore('project-1', 'inbox@example.com', privateKey()).listInbox('recipient-1'),
        /Firestore inbox query failed with 400: .*requires an index/,
      )
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('returns a sorted conversation only for reciprocal unblocked friends', async () => {
    const originalFetch = globalThis.fetch
    const queryFields: string[] = []
    let friendshipsExist = false
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.href === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }

      if (url.pathname.endsWith(':runQuery')) {
        const body = JSON.parse(String(init?.body)) as {
          structuredQuery: { where: { fieldFilter: { field: { fieldPath: string } } }; orderBy?: unknown }
        }
        const field = body.structuredQuery.where.fieldFilter.field.fieldPath
        queryFields.push(field)
        assert.equal(body.structuredQuery.orderBy, undefined)
        const conversationItems = [
          { blinkId: 'sent-to-friend', senderId: 'alice', recipientId: 'bob', status: 'OPENED', createdAt: 1, updatedAt: 8 },
          { blinkId: 'received-from-friend', senderId: 'bob', recipientId: 'alice', status: 'DELIVERED', createdAt: 2, updatedAt: 5 },
        ]
        const matching = conversationItems.filter((item) => item[field as 'senderId' | 'recipientId'] === 'alice')
        return new Response(JSON.stringify(matching.map((item) => ({ document: { fields: {
          blinkId: { stringValue: item.blinkId },
          senderId: { stringValue: item.senderId },
          recipientId: { stringValue: item.recipientId },
          status: { stringValue: item.status },
          durationSeconds: { integerValue: '5' },
          createdAt: { integerValue: String(item.createdAt) },
          updatedAt: { integerValue: String(item.updatedAt) },
          version: { integerValue: '1' },
        } } }))), { status: 200 })
      }

      if (url.pathname.includes('/friends/') && friendshipsExist) return new Response('{}', { status: 200 })
      return new Response('{}', { status: 404 })
    }

    try {
      const store = new FirestoreRestStore('project-1', 'conversation@example.com', privateKey())
      assert.equal(await store.listConversation('alice', 'bob'), null)
      assert.deepEqual(queryFields, [])

      friendshipsExist = true
      const items = await store.listConversation('alice', 'bob')
      assert.deepEqual(items?.map((item) => item.blinkId), ['sent-to-friend', 'received-from-friend'])
      assert.deepEqual(queryFields.sort(), ['recipientId', 'senderId'])
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('authorizes only reciprocal friendships without either-direction blocks', async () => {
    const originalFetch = globalThis.fetch
    const requestedPaths: string[] = []
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      requestedPaths.push(url)
      if (url.includes('/usernames/bob')) return new Response('{}', { status: 404 })
      if (url.includes('/friends/alice/list/bob') || url.includes('/friends/bob/list/alice')) return new Response('{}', { status: 200 })
      return new Response('{}', { status: 404 })
    }

    try {
      const store = new FirestoreRestStore('project-1', 'authorization@example.com', privateKey())
      assert.equal(await store.authorizeBlinkRecipient('alice', 'bob'), 'bob')
      assert.equal(requestedPaths.some((path) => path.includes('/blocks/alice/list/bob')), true)
      assert.equal(requestedPaths.some((path) => path.includes('/blocks/bob/list/alice')), true)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('resolves a username before checking the relationship', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      if (url.includes('/usernames/bob')) return new Response(JSON.stringify({ fields: { uid: { stringValue: 'user-b' } } }), { status: 200 })
      if (url.includes('/friends/alice/list/user-b') || url.includes('/friends/user-b/list/alice')) return new Response('{}', { status: 200 })
      return new Response('{}', { status: 404 })
    }

    try {
      const store = new FirestoreRestStore('project-1', 'username@example.com', privateKey())
      assert.equal(await store.authorizeBlinkRecipient('alice', ' Bob '), 'user-b')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('creates and lists strict Story metadata', async () => {
    const originalFetch = globalThis.fetch
    const calls: Array<{ url: string; init?: RequestInit }> = []
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      calls.push({ url, init })
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      if (init?.method === 'PATCH') return new Response('{}', { status: 200 })
      if (init?.method === 'POST') return new Response(JSON.stringify([{ document: { fields: {
        storyId: { stringValue: story.storyId }, ownerId: { stringValue: story.ownerId }, objectKey: { stringValue: story.objectKey },
        contentType: { stringValue: story.contentType }, sizeBytes: { integerValue: String(story.sizeBytes) }, audience: { stringValue: story.audience },
        createdAt: { integerValue: String(story.createdAt) }, expiresAt: { integerValue: String(story.expiresAt) }, status: { stringValue: story.status },
        cleanupStatus: { stringValue: story.cleanupStatus }, cleanupAttempts: { integerValue: String(story.cleanupAttempts) }, nextCleanupAt: { integerValue: String(story.nextCleanupAt) },
        idempotencyKey: { stringValue: story.idempotencyKey }, version: { integerValue: String(story.version) },
      } } }]), { status: 200 })
      return new Response('{}', { status: 404 })
    }

    try {
      const store = new FirestoreRestStore('project-1', 'stories@example.com', privateKey())
      assert.equal(await store.createStory(story), true)
      const items = await store.listStories(50, 'ACTIVE')
      assert.deepEqual(items, [story])
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(calls.some((call) => call.init?.method === 'PATCH' && call.url.includes('/stories/story-1')), true)
    const query = calls.find((call) => call.init?.method === 'POST' && call.url.endsWith('/documents:runQuery'))
    assert.match(String(query?.init?.body), /"collectionId":"stories"/)
  })

  it('checks both friendship directions and blocks for Story access', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      if (url.includes('/friends/viewer/list/owner') || url.includes('/friends/owner/list/viewer')) return new Response('{}', { status: 200 })
      return new Response('{}', { status: 404 })
    }

    try {
      const store = new FirestoreRestStore('project-1', 'story-auth@example.com', privateKey())
      assert.equal(await store.canViewerAccessStory('viewer', 'owner'), true)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('records a Story view once for each viewer and Story pair', async () => {
    const originalFetch = globalThis.fetch
    const calls: Array<{ url: string; init?: RequestInit }> = []
    let viewExists = false
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      calls.push({ url, init })
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600 }), { status: 200 })
      }
      if (url.endsWith('/documents/storyViews/story-1_viewer-1') && !init?.method) {
        return viewExists ? new Response('{}', { status: 200 }) : new Response('{}', { status: 404 })
      }
      if (url.includes('/documents/storyViews/story-1_viewer-1') && init?.method === 'PATCH') {
        if (viewExists) return new Response('{}', { status: 412 })
        viewExists = true
        return new Response('{}', { status: 200 })
      }
      return new Response('{}', { status: 404 })
    }

    try {
      const store = new FirestoreRestStore('project-1', 'story-views@example.com', privateKey())
      assert.equal(await store.hasViewerViewedStory('viewer-1', 'story-1'), false)
      await store.recordStoryView('viewer-1', 'story-1', 1_700_000_000_000)
      await store.recordStoryView('viewer-1', 'story-1', 1_700_000_000_100)
      assert.equal(await store.hasViewerViewedStory('viewer-1', 'story-1'), true)
    } finally {
      globalThis.fetch = originalFetch
    }

    const writes = calls.filter((call) => call.init?.method === 'PATCH')
    assert.equal(writes.length, 2)
    assert.equal(writes[0]?.url.includes('currentDocument.exists=false'), true)
    assert.match(String(writes[0]?.init?.body), /"viewedAt":\{"integerValue":"1700000000000"\}/)
  })
})
