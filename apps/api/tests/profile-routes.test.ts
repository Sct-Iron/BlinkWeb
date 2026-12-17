import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { handleRequest } from '../src/index.ts'
import type { ProfileStore } from '../src/firestore/mirror.ts'
import type { UserProfile } from '@blinkweb/shared'
import type { AvatarStore } from '../src/avatar-store.ts'

const env = {
  FIREBASE_PROJECT_ID: 'blinkweb-test',
  CORS_ORIGINS: 'http://localhost:5173',
  BLINK_INTERNAL_SECRET: 'test-secret',
} as const

function profileStore(initial?: UserProfile): ProfileStore & { profile?: UserProfile } {
  return {
    profile: initial,
    async getProfile() {
      return this.profile ?? null
    },
    async initializeProfile(uid, displayName) {
      if (!this.profile) {
        this.profile = {
          uid,
          username: null,
          normalizedUsername: null,
          displayName: 'A user',
          avatarPath: null,
          createdAt: 1,
          updatedAt: 1,
        }
      }
      assert.equal(displayName, 'A user')
      return this.profile
    },
    async isUsernameAvailable(username, uid) {
      return username !== 'taken' || uid === 'owner'
    },
    async updateUsername(uid, username) {
      if (username === 'taken') throw new Error('USERNAME_TAKEN')
      this.profile = { ...(this.profile as UserProfile), uid, username, normalizedUsername: username, displayName: username, updatedAt: 2 }
      return this.profile
    },
    async updateAvatarPath(uid, avatarPath) {
      this.profile = { ...(this.profile as UserProfile), uid, avatarPath, updatedAt: 2 }
      return this.profile
    },
  }
}

function avatarStore(): AvatarStore {
  return {
    async createUploadGrant(uid) { return { objectKey: `avatars/${uid}/avatar-test`, uploadUrl: 'https://upload.example.test/signed', expiresIn: 600 } },
    async get() { return { body: new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).body!, contentType: 'image/jpeg', contentLength: 4 } },
    async delete() {},
  }
}

describe('profile routes', () => {
  it('initializes a profile from the verified Firebase identity', async () => {
    const store = profileStore()
    const response = await handleRequest(
      new Request('http://localhost/profile/initialize', {
        method: 'POST',
        headers: { Authorization: 'Bearer test-token' },
      }),
      env,
      {
        authenticate: async () => ({ uid: 'user-1', displayName: 'A user' }),
        profileStore: store,
      },
    )

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      uid: 'user-1',
      username: null,
      normalizedUsername: null,
      avatarPath: null,
      displayName: 'A user',
      createdAt: 1,
      updatedAt: 1,
    })
  })

  it('returns the authenticated user profile only', async () => {
    const store = profileStore({
      uid: 'user-1',
      username: 'blinkuser',
      normalizedUsername: 'blinkuser',
      avatarPath: null,
      displayName: 'A user',
      createdAt: 1,
      updatedAt: 2,
    })
    const response = await handleRequest(
      new Request('http://localhost/profile/me', {
        headers: { Authorization: 'Bearer test-token' },
      }),
      env,
      {
        authenticate: async () => ({ uid: 'user-1' }),
        profileStore: store,
      },
    )

    assert.equal(response.status, 200)
    assert.equal((await response.json()).uid, 'user-1')
  })

  it('requires authentication for profile initialization', async () => {
    const response = await handleRequest(
      new Request('http://localhost/profile/initialize', { method: 'POST' }),
      env,
      { profileStore: profileStore() },
    )

    assert.equal(response.status, 401)
  })

  it('checks and updates usernames through authenticated Worker routes', async () => {
    const store = profileStore({ uid: 'user-1', username: null, normalizedUsername: null, displayName: 'A user', avatarPath: null, createdAt: 1, updatedAt: 1 })
    const dependencies = { authenticate: async () => ({ uid: 'user-1' }), profileStore: store }
    const available = await handleRequest(new Request('http://localhost/profile/username/availability?username=New_Name', { headers: { Authorization: 'Bearer test-token' } }), env, dependencies)
    assert.deepEqual(await available.json(), { username: 'new_name', available: true })
    const updated = await handleRequest(new Request('http://localhost/profile/username', { method: 'PATCH', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'new_name' }) }), env, dependencies)
    assert.equal(updated.status, 200)
    assert.equal((await updated.clone().json()).displayName, 'new_name')
  })

  it('authorizes and confirms an avatar without making storage public', async () => {
    const store = profileStore({ uid: 'user-1', username: 'blinkuser', normalizedUsername: 'blinkuser', displayName: 'A user', avatarPath: null, createdAt: 1, updatedAt: 1 })
    const dependencies = { authenticate: async () => ({ uid: 'user-1' }), profileStore: store, avatarStore: avatarStore() }
    const grant = await handleRequest(new Request('http://localhost/profile/avatar/upload', { method: 'POST', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }, body: JSON.stringify({ sizeBytes: 4 }) }), env, dependencies)
    assert.equal(grant.status, 201)
    const confirmed = await handleRequest(new Request('http://localhost/profile/avatar/confirm', { method: 'POST', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }, body: JSON.stringify({ objectKey: 'avatars/user-1/avatar-test' }) }), env, dependencies)
    assert.equal(confirmed.status, 200)
    assert.equal((await confirmed.json()).avatarPath, 'avatars/user-1/avatar-test')
    const retrieved = await handleRequest(new Request('http://localhost/profile/avatar', { headers: { Authorization: 'Bearer test-token' } }), env, dependencies)
    assert.equal(retrieved.status, 200)
    assert.equal(retrieved.headers.get('Content-Type'), 'image/jpeg')
  })

  it('adds the requesting origin to the private avatar response', async () => {
    const store = profileStore({ uid: 'user-1', username: 'blinkuser', normalizedUsername: 'blinkuser', displayName: 'A user', avatarPath: 'avatars/user-1/avatar-test', createdAt: 1, updatedAt: 1 })
    const dependencies = { authenticate: async () => ({ uid: 'user-1' }), profileStore: store, avatarStore: avatarStore() }
    const response = await handleRequest(new Request('http://localhost/profile/avatar', { headers: { Authorization: 'Bearer test-token', Origin: 'http://localhost:5173' } }), env, dependencies)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173')
  })
})
