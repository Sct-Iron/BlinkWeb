import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Story } from '@blinkweb/shared'
import { handleRequest, type WorkerDependencies } from '../src/index.ts'
import type { StoryStore } from '../src/firestore/mirror.ts'
import type { MediaStore } from '../src/media-store.ts'

const env = {
  FIREBASE_PROJECT_ID: 'blinkweb-test',
  CORS_ORIGINS: 'http://localhost:5173',
  BLINK_INTERNAL_SECRET: 'test-secret',
  SUPABASE_URL: 'https://storage.example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  SUPABASE_STORAGE_BUCKET: 'blink-media',
}

const authenticatedTestDependencies: WorkerDependencies = {
  authenticate: async () => ({ uid: 'owner-1' }),
}

const activeStory: Story = {
  storyId: 'story-1',
  ownerId: 'friend-1',
  objectKey: 'stories/friend-1/story-1/image',
  contentType: 'image/webp',
  sizeBytes: 100,
  audience: 'FRIENDS',
  createdAt: Date.now() - 1_000,
  expiresAt: Date.now() + 86_399_000,
  status: 'ACTIVE',
  cleanupStatus: 'PENDING',
  cleanupAttempts: 0,
  nextCleanupAt: Date.now() + 86_399_000,
  idempotencyKey: 'story-request-1',
  version: 1,
}

function createStoryStore(overrides: Partial<StoryStore> = {}): StoryStore {
  return {
    getStory: async () => activeStory,
    createStory: async () => true,
    listStories: async () => [activeStory],
    canViewerAccessStory: async () => true,
    getPublicProfile: async () => ({ username: 'friend', displayName: 'friend' }),
    updateStoryIfVersion: async () => true,
    hasViewerViewedStory: async () => false,
    recordStoryView: async () => undefined,
    ...overrides,
  }
}

const storyRoutes = [
  { method: 'POST', path: '/stories' },
  { method: 'GET', path: '/stories' },
  { method: 'GET', path: '/stories/story-1/image' },
  { method: 'POST', path: '/stories/story-1/authorize-image' },
  { method: 'DELETE', path: '/stories/story-1' },
] as const

describe('Story Worker routes', () => {
  for (const route of storyRoutes) {
    it(`${route.method} ${route.path} requires Firebase authentication`, async () => {
      const response = await handleRequest(
        new Request(`http://localhost${route.path}`, {
          method: route.method,
          headers: { Origin: 'http://localhost:5173' },
        }),
        env,
      )

      assert.equal(response.status, 401)
      assert.deepEqual(await response.json(), {
        code: 'UNAUTHENTICATED',
        message: 'Authentication is required.',
      })
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173')
      assert.match(response.headers.get('X-Request-ID') ?? '', /^[0-9a-f-]{36}$/)
    })
  }

  it('does not treat unsupported Story methods as valid routes', async () => {
    const response = await handleRequest(
      new Request('http://localhost/stories', {
        method: 'DELETE',
        headers: { Origin: 'http://localhost:5173' },
      }),
      env,
    )

    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), {
      code: 'NOT_FOUND',
      message: 'Route not found.',
    })
  })

  it('rejects Story requests with an invalid bearer token before reaching storage', async () => {
    const originalConsoleError = console.error
    console.error = () => undefined

    try {
      const response = await handleRequest(
        new Request('http://localhost/stories', {
          headers: {
            Authorization: 'Bearer not-a-jwt',
            Origin: 'http://localhost:5173',
          },
        }),
        env,
      )

      assert.equal(response.status, 401)
      assert.deepEqual(await response.json(), {
        code: 'UNAUTHENTICATED',
        message: 'The Firebase ID token is invalid.',
      })
    } finally {
      console.error = originalConsoleError
    }
  })

  it('validates an authenticated Story upload before contacting storage', async () => {
    const response = await handleRequest(
      new Request('http://localhost/stories', {
        method: 'POST',
        body: new FormData(),
        headers: { Origin: 'http://localhost:5173' },
      }),
      env,
      authenticatedTestDependencies,
    )

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), {
      code: 'INVALID_INPUT',
      message: 'An image file is required.',
    })
  })

  it('returns per-Story viewed state without exposing the owner ID', async () => {
    const secondStory = { ...activeStory, storyId: 'story-2' }
    const storyStore = createStoryStore({
      listStories: async () => [activeStory, secondStory],
      hasViewerViewedStory: async (_viewerId, storyId) => storyId === 'story-2',
    })
    const response = await handleRequest(
      new Request('http://localhost/stories'),
      env,
      { ...authenticatedTestDependencies, storyStore },
    )

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      items: [
        {
          storyId: 'story-1',
          owner: { username: 'friend', displayName: 'friend' },
          contentType: 'image/webp',
          createdAt: activeStory.createdAt,
          expiresAt: activeStory.expiresAt,
          isOwner: false,
          isViewed: false,
        },
        {
          storyId: 'story-2',
          owner: { username: 'friend', displayName: 'friend' },
          contentType: 'image/webp',
          createdAt: activeStory.createdAt,
          expiresAt: activeStory.expiresAt,
          isOwner: false,
          isViewed: true,
        },
      ],
    })
  })

  it('records a view only after an authorized active Story image is available', async () => {
    const recorded: Array<{ viewerId: string; storyId: string; viewedAt: number }> = []
    let mediaReads = 0
    const storyStore = createStoryStore({
      recordStoryView: async (viewerId, storyId, viewedAt) => { recorded.push({ viewerId, storyId, viewedAt }) },
    })
    const storyMediaStore: MediaStore = {
      put: async () => undefined,
      get: async () => {
        mediaReads += 1
        return { body: new Response(new Uint8Array([1, 2, 3])).body!, contentType: 'image/webp', contentLength: 3 }
      },
      delete: async () => undefined,
    }

    const response = await handleRequest(
      new Request('http://localhost/stories/story-1/image'),
      env,
      {
        authenticate: async () => ({ uid: 'viewer-1' }),
        storyStore,
        storyMediaStore,
      },
    )

    assert.equal(response.status, 200)
    assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [1, 2, 3])
    assert.equal(mediaReads, 1)
    assert.equal(recorded.length, 1)
    assert.deepEqual(
      { viewerId: recorded[0]?.viewerId, storyId: recorded[0]?.storyId },
      { viewerId: 'viewer-1', storyId: 'story-1' },
    )
  })

  it('allows authorized media preloading without marking an unseen Story as viewed', async () => {
    let recorded = 0
    let mediaReads = 0
    const response = await handleRequest(
      new Request('http://localhost/stories/story-1/image?preload=1'),
      env,
      {
        authenticate: async () => ({ uid: 'viewer-1' }),
        storyStore: createStoryStore({ recordStoryView: async () => { recorded += 1 } }),
        storyMediaStore: {
          put: async () => undefined,
          get: async () => {
            mediaReads += 1
            return { body: new Response(new Uint8Array([1, 2, 3])).body!, contentType: 'image/webp', contentLength: 3 }
          },
          delete: async () => undefined,
        },
      },
    )

    assert.equal(response.status, 200)
    assert.equal(mediaReads, 1)
    assert.equal(recorded, 0)
  })

  it('does not record a Story view when access is denied', async () => {
    let viewRecords = 0
    const response = await handleRequest(
      new Request('http://localhost/stories/story-1/image'),
      env,
      {
        authenticate: async () => ({ uid: 'viewer-1' }),
        storyStore: createStoryStore({
          canViewerAccessStory: async () => false,
          recordStoryView: async () => { viewRecords += 1 },
        }),
        storyMediaStore: {
          put: async () => undefined,
          get: async () => { throw new Error('Media must not be read.') },
          delete: async () => undefined,
        },
      },
    )

    assert.equal(response.status, 403)
    assert.equal(viewRecords, 0)
  })

  it('reauthorizes cached Story media and records the view without downloading it again', async () => {
    let recorded = 0
    let mediaReads = 0
    const response = await handleRequest(
      new Request('http://localhost/stories/story-1/authorize-image', { method: 'POST' }),
      env,
      {
        authenticate: async () => ({ uid: 'viewer-1' }),
        storyStore: createStoryStore({ recordStoryView: async () => { recorded += 1 } }),
        storyMediaStore: {
          put: async () => undefined,
          get: async () => { mediaReads += 1; throw new Error('Cached reauthorization must not download media.') },
          delete: async () => undefined,
        },
      },
    )

    assert.equal(response.status, 204)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(recorded, 1)
    assert.equal(mediaReads, 0)
  })

  it('does not authorize cached Story media after friendship access is revoked', async () => {
    let recorded = 0
    const response = await handleRequest(
      new Request('http://localhost/stories/story-1/authorize-image', { method: 'POST' }),
      env,
      {
        authenticate: async () => ({ uid: 'viewer-1' }),
        storyStore: createStoryStore({
          canViewerAccessStory: async () => false,
          recordStoryView: async () => { recorded += 1 },
        }),
      },
    )

    assert.equal(response.status, 403)
    assert.equal(recorded, 0)
  })
})
