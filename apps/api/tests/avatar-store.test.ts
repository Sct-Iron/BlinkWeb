import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SupabaseAvatarStore } from '../src/avatar-store.ts'

describe('Supabase avatar store', () => {
  it('creates a short-lived signed upload URL without exposing credentials', async () => {
    const originalFetch = globalThis.fetch
    let request: { url: string; init?: RequestInit } | undefined
    globalThis.fetch = async (input, init) => {
      request = { url: String(input), init }
      return new Response(JSON.stringify({ url: '/storage/v1/object/upload/sign/blink-avatars/avatars/user-1/avatar-test', token: 'signed-token' }), { status: 200 })
    }
    try {
      const grant = await new SupabaseAvatarStore({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'private-key', SUPABASE_AVATAR_BUCKET: 'blink-avatars' }).createUploadGrant('user-1')
      assert.match(grant.objectKey, /^avatars\/user-1\/avatar-/)
      assert.equal(new URL(grant.uploadUrl).searchParams.get('token'), 'signed-token')
      assert.equal(new Headers(request?.init?.headers).get('Authorization'), 'Bearer private-key')
      assert.equal(grant.expiresIn, 600)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('adds the Storage API prefix when Supabase returns a relative object URL', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response(JSON.stringify({ url: '/object/upload/sign/blink-avatars/avatars/user-1/avatar-test', token: 'signed-token' }), { status: 200 })
    try {
      const grant = await new SupabaseAvatarStore({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'private-key', SUPABASE_AVATAR_BUCKET: 'blink-avatars' }).createUploadGrant('user-1')
      assert.equal(new URL(grant.uploadUrl).pathname, '/storage/v1/object/upload/sign/blink-avatars/avatars/user-1/avatar-test')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
