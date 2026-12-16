import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { handleRequest } from '../src/index.ts'
import { FirebaseActionLinkError } from '../src/email.ts'

const env = {
  FIREBASE_PROJECT_ID: 'blinkweb-test',
  CORS_ORIGINS: 'http://localhost:5173',
  BLINK_INTERNAL_SECRET: 'test-secret',
} as const

describe('custom authentication email routes', () => {
  it('rejects malformed password reset requests', async () => {
    const response = await handleRequest(
      new Request('http://localhost/auth/request-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email' }),
      }),
      env,
    )

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), {
      code: 'INVALID_INPUT',
      message: 'A valid email address is required.',
    })
  })

  it('sends a branded verification email for the authenticated account', async () => {
    let sentTo = ''
    let sentHtml = ''
    const response = await handleRequest(
      new Request('http://localhost/auth/send-verification', {
        method: 'POST',
        headers: { Authorization: 'Bearer test-token' },
      }),
      env,
      {
        authenticate: async () => ({ uid: 'user-1', email: 'person@example.com' }),
        generateFirebaseActionLink: async () => 'https://firebase.example/verify?oobCode=secret',
        sendBrandedEmail: async (_environment, recipient, _subject, html) => {
          sentTo = recipient
          sentHtml = html
        },
      },
    )

    assert.equal(response.status, 202)
    assert.deepEqual(await response.json(), { accepted: true })
    assert.equal(sentTo, 'person@example.com')
    assert.match(sentHtml, /Verify email address/)
    assert.match(sentHtml, /firebase\.example\/verify/)
  })

  it('returns the same accepted response when a reset email is not registered', async () => {
    let sent = false
    const response = await handleRequest(
      new Request('http://localhost/auth/request-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'unknown@example.com' }),
      }),
      env,
      {
        generateFirebaseActionLink: async () => {
          throw new FirebaseActionLinkError(400)
        },
        sendBrandedEmail: async () => {
          sent = true
        },
      },
    )

    assert.equal(response.status, 202)
    assert.deepEqual(await response.json(), { accepted: true })
    assert.equal(sent, false)
  })

  it('does not reveal the reset email when delivery configuration fails', async () => {
    const response = await handleRequest(
      new Request('http://localhost/auth/request-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'person@example.com' }),
      }),
      env,
      {
        generateFirebaseActionLink: async () => 'https://firebase.example/reset?oobCode=secret',
        sendBrandedEmail: async () => {
          throw new Error('Resend unavailable')
        },
      },
    )

    assert.equal(response.status, 500)
    assert.deepEqual(await response.json(), {
      code: 'INTERNAL',
      message: 'An unexpected server error occurred.',
    })
  })

  it('throttles verification requests when the Cloudflare limiter rejects them', async () => {
    const response = await handleRequest(
      new Request('http://localhost/auth/send-verification', {
        method: 'POST',
        headers: { Authorization: 'Bearer test-token' },
      }),
      {
        ...env,
        EMAIL_RATE_LIMITER: { limit: async () => ({ success: false }) },
      },
      {
        authenticate: async () => ({ uid: 'user-1', email: 'person@example.com' }),
      },
    )

    assert.equal(response.status, 429)
    assert.deepEqual(await response.json(), {
      code: 'TOO_MANY_REQUESTS',
      message: 'Please wait before requesting another email.',
    })
  })
})
