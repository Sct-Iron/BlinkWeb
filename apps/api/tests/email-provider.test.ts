import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sendBrandedEmail } from '../src/email.ts'

describe('Brevo email provider', () => {
  it('sends the branded email using Brevo’s request format', async () => {
    const originalFetch = globalThis.fetch
    let request: Request | undefined

    globalThis.fetch = async (input, init) => {
      request = new Request(input, init)
      return new Response('{}', { status: 201 })
    }

    try {
      await sendBrandedEmail(
        {
          FIREBASE_PROJECT_ID: 'blinkweb-test',
          BREVO_API_KEY: 'test-brevo-key',
          BREVO_FROM_EMAIL: 'BlinkWeb <sender@example.com>',
        },
        'recipient@example.com',
        'Verify your BlinkWeb email',
        '<p>Verify</p>',
      )
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.ok(request)
    assert.equal(request.url, 'https://api.brevo.com/v3/smtp/email')
    assert.equal(request.headers.get('api-key'), 'test-brevo-key')
    assert.deepEqual(await request.json(), {
      sender: { name: 'BlinkWeb', email: 'sender@example.com' },
      to: [{ email: 'recipient@example.com' }],
      subject: 'Verify your BlinkWeb email',
      htmlContent: '<p>Verify</p>',
    })
  })

  it('fails when Brevo rejects the request', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response('{}', { status: 403 })

    try {
      await assert.rejects(
        sendBrandedEmail(
          {
            FIREBASE_PROJECT_ID: 'blinkweb-test',
            BREVO_API_KEY: 'test-brevo-key',
            BREVO_FROM_EMAIL: 'sender@example.com',
          },
          'recipient@example.com',
          'Subject',
          '<p>Body</p>',
        ),
        /Brevo email request failed with 403/,
      )
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
