import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MediaStoreError, SupabaseMediaStore } from '../src/media-store.ts'

const environment = {
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  SUPABASE_STORAGE_BUCKET: 'blink-media',
}

function body(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('image'))
      controller.close()
    },
  })
}

describe('Supabase media store', () => {
  it('uploads to the private bucket with server credentials and metadata', async () => {
    const originalFetch = globalThis.fetch
    let request: { url: string; init?: RequestInit } | undefined
    globalThis.fetch = async (input, init) => {
      request = { url: String(input), init }
      return new Response('{}', { status: 200 })
    }

    try {
      await new SupabaseMediaStore(environment).put('blinks/blink-1/image', body(), 'image/jpeg')
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(request?.url, 'https://project.supabase.co/storage/v1/object/blink-media/blinks/blink-1/image')
    assert.equal(request?.init?.method, 'POST')
    const headers = new Headers(request?.init?.headers)
    assert.equal(headers.get('Authorization'), 'Bearer service-role-key')
    assert.equal(headers.get('apikey'), 'service-role-key')
    assert.equal(headers.get('x-upsert'), 'true')
    assert.equal(headers.get('Content-Type'), 'image/jpeg')
  })

  it('streams an existing private object and exposes response metadata', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response('image', {
      status: 200,
      headers: { 'Content-Type': 'image/webp', 'Content-Length': '5' },
    })

    try {
      const media = await new SupabaseMediaStore(environment).get('blinks/blink-1/image')
      assert.ok(media)
      assert.equal(media.contentType, 'image/webp')
      assert.equal(media.contentLength, 5)
      assert.equal(await new Response(media.body).text(), 'image')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('supports create-only uploads for idempotent Story creation', async () => {
    const originalFetch = globalThis.fetch
    let request: { init?: RequestInit } | undefined
    globalThis.fetch = async (input, init) => {
      request = { init }
      assert.equal(String(input), 'https://project.supabase.co/storage/v1/object/blink-media/stories/story-1/image')
      return new Response('{}', { status: 200 })
    }

    try {
      await new SupabaseMediaStore(environment).put('stories/story-1/image', body(), 'image/webp', false)
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(new Headers(request?.init?.headers).get('x-upsert'), 'false')
  })

  it('returns null for a missing object', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response('{}', { status: 404 })

    try {
      assert.equal(await new SupabaseMediaStore(environment).get('blinks/missing/image'), null)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('deletes objects through the storage removal endpoint', async () => {
    const originalFetch = globalThis.fetch
    let request: { url: string; init?: RequestInit } | undefined
    globalThis.fetch = async (input, init) => {
      request = { url: String(input), init }
      return new Response('{}', { status: 200 })
    }

    try {
      await new SupabaseMediaStore(environment).delete('blinks/blink-1/image')
    } finally {
      globalThis.fetch = originalFetch
    }

    assert.equal(request?.url, 'https://project.supabase.co/storage/v1/object/remove/blink-media')
    assert.equal(request?.init?.method, 'POST')
    assert.deepEqual(JSON.parse(String(request?.init?.body)), { prefixes: ['blinks/blink-1/image'] })
  })

  it('rejects unsafe object keys before making a provider request', async () => {
    const originalFetch = globalThis.fetch
    let called = false
    globalThis.fetch = async () => {
      called = true
      return new Response('{}', { status: 200 })
    }

    try {
      await assert.rejects(
        () => new SupabaseMediaStore(environment).get('../private/image'),
        (error: unknown) => error instanceof MediaStoreError && error.operation === 'get',
      )
      assert.equal(called, false)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('surfaces provider failures without exposing credentials', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response(JSON.stringify({ message: 'permission denied' }), { status: 403 })

    try {
      await assert.rejects(
        () => new SupabaseMediaStore(environment).put('blinks/blink-1/image', body(), 'image/jpeg'),
        (error: unknown) => error instanceof MediaStoreError
          && error.operation === 'put'
          && error.status === 403
          && error.message === 'permission denied'
          && !error.message.includes('service-role-key'),
      )
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('surfaces deletion failures so the Durable Object can retry cleanup', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'temporary failure' }), { status: 503 })

    try {
      await assert.rejects(
        () => new SupabaseMediaStore(environment).delete('blinks/blink-1/image'),
        (error: unknown) => error instanceof MediaStoreError
          && error.operation === 'delete'
          && error.status === 503,
      )
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
