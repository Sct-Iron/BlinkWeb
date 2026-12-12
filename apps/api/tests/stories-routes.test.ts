import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { handleRequest, type WorkerDependencies } from '../src/index.ts'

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

const storyRoutes = [
  { method: 'POST', path: '/stories' },
  { method: 'GET', path: '/stories' },
  { method: 'GET', path: '/stories/story-1/image' },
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
})
