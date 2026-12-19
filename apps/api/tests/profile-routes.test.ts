import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { handleRequest } from '../src/index.ts'
import type { ProfileStore } from '../src/firestore/mirror.ts'
import type { UserProfile } from '@blinkweb/shared'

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
    async initializeProfile(uid) {
      if (!this.profile) {
        this.profile = {
          uid,
          username: null,
          normalizedUsername: null,
          displayName: 'user',
          createdAt: 1,
          updatedAt: 1,
        }
      }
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
        authenticate: async () => ({ uid: 'user-1' }),
        profileStore: store,
      },
    )

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      uid: 'user-1',
      username: null,
      normalizedUsername: null,
      displayName: 'user',
      createdAt: 1,
      updatedAt: 1,
    })
  })

  it('returns the authenticated user profile only', async () => {
    const store = profileStore({
      uid: 'user-1',
      username: 'blinkuser',
      normalizedUsername: 'blinkuser',
      displayName: 'blinkuser',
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
    const profile = await response.json()
    assert.equal(profile.uid, 'user-1')
    assert.equal(profile.displayName, 'blinkuser')
  })

  it('requires authentication for profile initialization', async () => {
    const response = await handleRequest(
      new Request('http://localhost/profile/initialize', { method: 'POST' }),
      env,
      { profileStore: profileStore() },
    )

    assert.equal(response.status, 401)
  })

  it('does not expose profile photo upload or retrieval routes', async () => {
    const dependencies = { authenticate: async () => ({ uid: 'user-1' }), profileStore: profileStore() }
    const upload = await handleRequest(new Request('http://localhost/profile/avatar/upload', { method: 'POST', headers: { Authorization: 'Bearer test-token' } }), env, dependencies)
    const retrieval = await handleRequest(new Request('http://localhost/profile/avatar', { headers: { Authorization: 'Bearer test-token' } }), env, dependencies)

    assert.equal(upload.status, 404)
    assert.equal(retrieval.status, 404)
  })

  it('checks and updates usernames through authenticated Worker routes', async () => {
    const store = profileStore({ uid: 'user-1', username: null, normalizedUsername: null, displayName: 'user', createdAt: 1, updatedAt: 1 })
    const dependencies = { authenticate: async () => ({ uid: 'user-1' }), profileStore: store }
    const available = await handleRequest(new Request('http://localhost/profile/username/availability?username=New_Name', { headers: { Authorization: 'Bearer test-token' } }), env, dependencies)
    assert.deepEqual(await available.json(), { username: 'new_name', available: true })
    const updated = await handleRequest(new Request('http://localhost/profile/username', { method: 'PATCH', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'new_name' }) }), env, dependencies)
    assert.equal(updated.status, 200)
    assert.equal((await updated.clone().json()).displayName, 'new_name')
  })
})
