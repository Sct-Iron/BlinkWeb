import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { handleRequest } from '../src/index.ts'

const env = { FIREBASE_PROJECT_ID: 'blinkweb-test', CORS_ORIGINS: 'http://localhost:5173', BLINK_INTERNAL_SECRET: 'test-secret' }

describe('API routes', () => {
  it('rejects an unauthenticated health request', async () => {
    const response = await handleRequest(new Request('http://localhost/health'), env)

    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), {
      code: 'UNAUTHENTICATED',
      message: 'Authentication is required.',
    })
  })

  it('rejects an unauthenticated inbox request', async () => {
    const response = await handleRequest(new Request('http://localhost/inbox'), env)

    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), {
      code: 'UNAUTHENTICATED',
      message: 'Authentication is required.',
    })
  })

  it('requires authentication for a conversation history request', async () => {
    const response = await handleRequest(new Request('http://localhost/conversations/user-a~user-b'), env)
    assert.equal(response.status, 401)
    assert.equal((await response.json() as { code: string }).code, 'UNAUTHENTICATED')
  })

  it('serves token-authorized link claims without Firebase auth and marks the response private', async () => {
    const token = 'a-cryptographically-random-share-token-with-32-bytes'
    let forwardedBody = ''
    const linkEnv = {
      ...env,
      BLINK_LINK_RATE_LIMITER: { limit: async () => ({ success: true }) },
      BLINKS: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
            forwardedBody = String(init?.body ?? '')
            return Response.json({ blinkId: 'blink-1', imageToken: 'claim-token', remainingMs: 30_000 })
          },
        }),
      },
    }
    const response = await handleRequest(new Request('http://localhost/blinks/blink-1/link/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareToken: token }),
    }), linkEnv as never)

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'no-store, max-age=0')
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer')
    assert.match(forwardedBody, new RegExp(token))
  })

  it('fails closed when the link rate limiter is not configured', async () => {
    const response = await handleRequest(new Request('http://localhost/blinks/blink-1/link/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareToken: 'a-cryptographically-random-share-token-with-32-bytes' }),
    }), env)
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Cache-Control'), 'no-store, max-age=0')
  })

  it('maps an invalid bearer token to a generic 401 response', async () => {
    const originalConsoleError = console.error
    const logged: unknown[] = []
    console.error = (...args: unknown[]) => logged.push(args)

    try {
      const response = await handleRequest(
        new Request('http://localhost/health', {
          headers: { Authorization: 'Bearer not-a-jwt' },
        }),
        env,
      )

      assert.equal(response.status, 401)
      assert.deepEqual(await response.json(), {
        code: 'UNAUTHENTICATED',
        message: 'The Firebase ID token is invalid.',
      })
      assert.equal(logged.length, 1)
    } finally {
      console.error = originalConsoleError
    }
  })

  it('returns a typed not-found error', async () => {
    const response = await handleRequest(new Request('http://localhost/unknown'), env)

    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), {
      code: 'NOT_FOUND',
      message: 'Route not found.',
    })
    assert.match(response.headers.get('X-Request-ID') ?? '', /^[0-9a-f-]{36}$/)
  })

  it('preserves a safe caller request ID for correlation', async () => {
    const response = await handleRequest(
      new Request('http://localhost/unknown', { headers: { 'X-Request-ID': 'browser-request-42' } }),
      env,
    )

    assert.equal(response.headers.get('X-Request-ID'), 'browser-request-42')
  })

  it('echoes only allowed origins and caches preflight responses', async () => {
    const response = await handleRequest(
      new Request('http://localhost/unknown', {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' },
      }),
      env,
    )

    assert.equal(response.status, 204)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173')
    assert.equal(response.headers.get('Vary'), 'Origin')
    assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type, X-Image-Token, X-Blink-Share-Token')
    assert.equal(response.headers.get('Access-Control-Max-Age'), '600')
  })

  it('returns a typed 500 when CORS configuration is missing', async () => {
    const response = await handleRequest(
      new Request('http://localhost/unknown', { headers: { Origin: 'http://localhost:5173' } }),
      { FIREBASE_PROJECT_ID: 'blinkweb-test', CORS_ORIGINS: '', BLINK_INTERNAL_SECRET: 'test-secret' },
    )

    assert.equal(response.status, 500)
    assert.deepEqual(await response.json(), {
      code: 'INTERNAL',
      message: 'An unexpected server error occurred.',
    })
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null)
  })
})
