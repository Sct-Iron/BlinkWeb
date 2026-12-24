import { importPKCS8, SignJWT } from 'jose'
import { inboxItemSchema, storySchema, storyViewSchema, type InboxItem, type Story, normalizeUsername } from '@blinkweb/shared'
import { UnconfiguredBlinkMirrorStore, type BlinkAuthorizationReader, type BlinkMirror, type BlinkMirrorStore, type ProfileStore, type StoryStore } from './mirror.ts'
import { userProfileSchema, type UserProfile } from '@blinkweb/shared'

const tokenUrl = 'https://oauth2.googleapis.com/token'
const firestoreScope = 'https://www.googleapis.com/auth/datastore'

interface AccessToken {
  value: string
  expiresAt: number
  credentialFingerprint: string
}

interface FirestoreDocument {
  name?: string
  fields?: Record<string, { stringValue?: string; integerValue?: string; timestampValue?: string; nullValue?: string }>
  createTime?: string
  updateTime?: string
}

interface FirestoreQueryResult {
  document?: FirestoreDocument
}

let cachedAccessToken: AccessToken | undefined

class FirestoreAuthenticationError extends Error {}

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is not configured.`)
  return value
}

function firestoreValue(value: string | number) {
  return typeof value === 'number' ? { integerValue: String(value) } : { stringValue: value }
}

function firestoreTimestamp(value: number) {
  return { timestampValue: new Date(value).toISOString() }
}

function documentFields(mirror: BlinkMirror): FirestoreDocument['fields'] {
  return {
    blinkId: firestoreValue(mirror.blinkId),
    senderId: firestoreValue(mirror.senderId),
    recipientId: firestoreValue(mirror.recipientId),
    status: firestoreValue(mirror.status),
    durationSeconds: firestoreValue(mirror.durationSeconds),
    createdAt: firestoreValue(mirror.createdAt),
    updatedAt: firestoreValue(mirror.updatedAt),
    version: firestoreValue(mirror.version),
  }
}

function storyDocumentFields(story: Story): FirestoreDocument['fields'] {
  return {
    storyId: firestoreValue(story.storyId),
    ownerId: firestoreValue(story.ownerId),
    objectKey: firestoreValue(story.objectKey),
    contentType: firestoreValue(story.contentType),
    sizeBytes: firestoreValue(story.sizeBytes),
    audience: firestoreValue(story.audience),
    createdAt: firestoreValue(story.createdAt),
    expiresAt: firestoreValue(story.expiresAt),
    status: firestoreValue(story.status),
    cleanupStatus: firestoreValue(story.cleanupStatus),
    cleanupAttempts: firestoreValue(story.cleanupAttempts),
    nextCleanupAt: firestoreValue(story.nextCleanupAt),
    idempotencyKey: firestoreValue(story.idempotencyKey),
    version: firestoreValue(story.version),
  }
}

function storyViewDocumentFields(view: { storyId: string; viewerId: string; viewedAt: number }): FirestoreDocument['fields'] {
  return {
    storyId: firestoreValue(view.storyId),
    viewerId: firestoreValue(view.viewerId),
    viewedAt: firestoreValue(view.viewedAt),
  }
}

async function credentialFingerprint(clientEmail: string, privateKey: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${clientEmail}\u0000${privateKey}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function fieldString(document: FirestoreDocument, name: string): string | undefined {
  return document.fields?.[name]?.stringValue
}

function fieldNumber(document: FirestoreDocument, name: string): number | undefined {
  const value = document.fields?.[name]?.integerValue
  return value === undefined ? undefined : Number(value)
}

function fieldTimestamp(document: FirestoreDocument, name: string): number | undefined {
  const value = document.fields?.[name]?.timestampValue
  if (!value) return undefined
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function profileFromDocument(document: FirestoreDocument, uid: string): UserProfile {
  const username = fieldString(document, 'username') ?? null
  const displayName = username ?? 'user'
  const createdAt = fieldTimestamp(document, 'createdAt') ?? fieldNumber(document, 'createdAt')
  const updatedAt = fieldTimestamp(document, 'updatedAt') ?? fieldNumber(document, 'updatedAt') ?? createdAt
  return userProfileSchema.parse({
    uid,
    username,
    normalizedUsername: username ? username.toLowerCase() : null,
    displayName,
    createdAt,
    updatedAt,
  })
}

function profileDocumentFields(uid: string, displayName: string, now: number): FirestoreDocument['fields'] {
  return {
    uid: firestoreValue(uid),
    username: { nullValue: 'NULL_VALUE' },
    normalizedUsername: { nullValue: 'NULL_VALUE' },
    displayName: firestoreValue(displayName),
    createdAt: firestoreTimestamp(now),
    updatedAt: firestoreTimestamp(now),
  }
}

function usernameDocumentFields(uid: string, createdAt: number): FirestoreDocument['fields'] {
  return { uid: firestoreValue(uid), createdAt: firestoreTimestamp(createdAt) }
}

function documentMatchesMirror(document: FirestoreDocument, mirror: BlinkMirror): boolean {
  return fieldString(document, 'blinkId') === mirror.blinkId &&
    fieldString(document, 'senderId') === mirror.senderId &&
    fieldString(document, 'recipientId') === mirror.recipientId &&
    fieldString(document, 'status') === mirror.status &&
    fieldNumber(document, 'durationSeconds') === mirror.durationSeconds &&
    fieldNumber(document, 'createdAt') === mirror.createdAt &&
    fieldNumber(document, 'updatedAt') === mirror.updatedAt &&
    fieldNumber(document, 'version') === mirror.version
}

function inboxItemFromDocument(document: FirestoreDocument): InboxItem | null {
  const fields = document.fields
  const item = inboxItemSchema.safeParse({
    blinkId: fields?.blinkId?.stringValue,
    senderId: fields?.senderId?.stringValue,
    recipientId: fields?.recipientId?.stringValue,
    // Expired media remains part of the conversation history as an opened Blink.
    status: fields?.status?.stringValue === 'EXPIRED' ? 'OPENED' : fields?.status?.stringValue,
    durationSeconds: fieldNumber(document, 'durationSeconds'),
    createdAt: fieldNumber(document, 'createdAt'),
    updatedAt: fieldNumber(document, 'updatedAt'),
    version: fieldNumber(document, 'version'),
  })
  return item.success ? item.data : null
}

function storyFromDocument(document: FirestoreDocument): Story {
  return storySchema.parse({
    storyId: fieldString(document, 'storyId'),
    ownerId: fieldString(document, 'ownerId'),
    objectKey: fieldString(document, 'objectKey'),
    contentType: fieldString(document, 'contentType'),
    sizeBytes: fieldNumber(document, 'sizeBytes'),
    audience: fieldString(document, 'audience'),
    createdAt: fieldNumber(document, 'createdAt'),
    expiresAt: fieldNumber(document, 'expiresAt'),
    status: fieldString(document, 'status'),
    cleanupStatus: fieldString(document, 'cleanupStatus'),
    cleanupAttempts: fieldNumber(document, 'cleanupAttempts'),
    nextCleanupAt: fieldNumber(document, 'nextCleanupAt'),
    idempotencyKey: fieldString(document, 'idempotencyKey'),
    version: fieldNumber(document, 'version'),
  })
}

async function getAccessToken(clientEmail: string, privateKey: string, forceRefresh = false): Promise<string> {
  const fingerprint = await credentialFingerprint(clientEmail, privateKey)
  if (!forceRefresh && cachedAccessToken && cachedAccessToken.credentialFingerprint === fingerprint && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.value
  }

  const key = await importPKCS8(privateKey.replaceAll('\\n', '\n'), 'RS256')
  const assertion = await new SignJWT({ scope: firestoreScope })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(clientEmail)
    .setAudience(tokenUrl)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key)

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  if (!response.ok) throw new Error(`Google access-token request failed with ${response.status}.`)
  const body = await response.json() as { access_token?: string; expires_in?: number }
  if (!body.access_token || !body.expires_in) throw new Error('Google access-token response was invalid.')

  cachedAccessToken = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000, credentialFingerprint: fingerprint }
  return body.access_token
}

async function fetchWithFirestoreAuth(
  endpoint: string,
  clientEmail: string,
  privateKey: string,
  init: RequestInit & { search?: Record<string, string | string[]> } = {},
): Promise<Response> {
  const url = new URL(endpoint)
  for (const [key, value] of Object.entries(init.search ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) url.searchParams.append(key, item)
  }
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${await getAccessToken(clientEmail, privateKey)}`)
  return fetch(url, { ...init, headers })
}

export class FirestoreRestStore implements BlinkMirrorStore, BlinkAuthorizationReader, StoryStore, ProfileStore {
  private readonly projectId: string
  private readonly clientEmail: string
  private readonly privateKey: string

  constructor(
    projectId: string,
    clientEmail: string,
    privateKey: string,
  ) {
    this.projectId = projectId
    this.clientEmail = clientEmail
    this.privateKey = privateKey
  }

  async upsertBlink(mirror: BlinkMirror): Promise<void> {
    const documentUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents/blinks/${encodeURIComponent(mirror.blinkId)}`
    let authenticationRetried = false
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
      const current = await fetch(documentUrl, { headers: { Authorization: `Bearer ${token}` } })

      if (current.status === 401 || current.status === 403) {
        if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${current.status}.`)
        cachedAccessToken = undefined
        authenticationRetried = true
        continue
      }

      if (current.ok) {
        const existing = await current.json() as FirestoreDocument
        const version = Number(existing.fields?.version?.integerValue ?? 0)
        if (version > mirror.version) return
        if (version === mirror.version) {
          if (!documentMatchesMirror(existing, mirror)) throw new Error(`Firestore mirror has conflicting version ${mirror.version}.`)
          return
        }
        try {
          if (await this.write(documentUrl, token, mirror, existing.updateTime)) return
        } catch (error) {
          if (error instanceof FirestoreAuthenticationError && !authenticationRetried) {
            cachedAccessToken = undefined
            authenticationRetried = true
            continue
          }
          throw error
        }
        continue
      }

      if (current.status !== 404) throw new Error(`Firestore read failed with ${current.status}.`)
      try {
        if (await this.write(documentUrl, token, mirror)) return
      } catch (error) {
        if (error instanceof FirestoreAuthenticationError && !authenticationRetried) {
          cachedAccessToken = undefined
          authenticationRetried = true
          continue
        }
        throw error
      }
    }
    throw new Error('Firestore mirror update conflicted repeatedly.')
  }

  async listInbox(recipientId: string): Promise<InboxItem[]> {
    const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents:runQuery`
    let authenticationRetried = false

    for (;;) {
      const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
      const response = await fetch(queryUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'blinks' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'recipientId' },
                op: 'EQUAL',
                value: { stringValue: recipientId },
              },
            },
            orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
            limit: 50,
          },
        }),
      })

      if (response.status === 401 || response.status === 403) {
        if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
        cachedAccessToken = undefined
        authenticationRetried = true
        continue
      }
      if (!response.ok) {
        const details = (await response.text()).slice(0, 600)
        throw new Error(`Firestore inbox query failed with ${response.status}: ${details}`)
      }

      const body = await response.json() as unknown
      if (!Array.isArray(body)) throw new Error('Firestore inbox response was invalid.')

      return body
        .map((result) => result as FirestoreQueryResult)
        .map((result) => result.document ? inboxItemFromDocument(result.document) : null)
        .filter((item): item is InboxItem => item !== null && item.recipientId === recipientId)
    }
  }

  async listConversation(userId: string, friendId: string): Promise<InboxItem[] | null> {
    if (!userId || !friendId || userId === friendId) return null
    const [ownFriend, theirFriend, ownBlock, theirBlock] = await Promise.all([
      this.readDocument(`friends/${encodeURIComponent(userId)}/list/${encodeURIComponent(friendId)}`),
      this.readDocument(`friends/${encodeURIComponent(friendId)}/list/${encodeURIComponent(userId)}`),
      this.readDocument(`blocks/${encodeURIComponent(userId)}/list/${encodeURIComponent(friendId)}`),
      this.readDocument(`blocks/${encodeURIComponent(friendId)}/list/${encodeURIComponent(userId)}`),
    ])
    if (!ownFriend || !theirFriend || ownBlock || theirBlock) return null

    const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents:runQuery`
    const listDirection = async (field: 'senderId' | 'recipientId') => {
      let authenticationRetried = false
      for (;;) {
        const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
        const response = await fetch(queryUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery: {
            from: [{ collectionId: 'blinks' }],
            where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: userId } } },
            limit: 100,
          } }),
        })
        if (response.status === 401 || response.status === 403) {
          if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
          cachedAccessToken = undefined
          authenticationRetried = true
          continue
        }
        if (!response.ok) {
          const details = (await response.text()).slice(0, 600)
          throw new Error(`Firestore conversation query failed with ${response.status}: ${details}`)
        }
        const body = await response.json() as unknown
        if (!Array.isArray(body)) throw new Error('Firestore conversation response was invalid.')
        return body.map((result) => (result as FirestoreQueryResult).document)
          .filter((document): document is FirestoreDocument => Boolean(document))
          .map(inboxItemFromDocument)
          .filter((item): item is InboxItem => item !== null && (item.senderId === friendId || item.recipientId === friendId))
      }
    }
    const [sent, received] = await Promise.all([listDirection('senderId'), listDirection('recipientId')])
    return [...new Map([...sent, ...received].map((item) => [item.blinkId, item])).values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 100)
  }

  async authorizeBlinkRecipient(senderId: string, recipientInput: string): Promise<string | null> {
    const normalizedInput = recipientInput.trim()
    if (!senderId || !normalizedInput) return null

    const usernameDocument = await this.readDocument(`usernames/${encodeURIComponent(normalizedInput.toLowerCase())}`)
    const resolvedRecipient = usernameDocument?.fields?.uid?.stringValue ?? normalizedInput
    if (!resolvedRecipient || resolvedRecipient === senderId) return null

    const [senderFriend, recipientFriend, senderBlock, recipientBlock] = await Promise.all([
      this.readDocument(`friends/${encodeURIComponent(senderId)}/list/${encodeURIComponent(resolvedRecipient)}`),
      this.readDocument(`friends/${encodeURIComponent(resolvedRecipient)}/list/${encodeURIComponent(senderId)}`),
      this.readDocument(`blocks/${encodeURIComponent(senderId)}/list/${encodeURIComponent(resolvedRecipient)}`),
      this.readDocument(`blocks/${encodeURIComponent(resolvedRecipient)}/list/${encodeURIComponent(senderId)}`),
    ])

    return senderFriend && recipientFriend && !senderBlock && !recipientBlock ? resolvedRecipient : null
  }

  async getStory(storyId: string): Promise<Story | null> {
    const document = await this.readDocument(`stories/${encodeURIComponent(storyId)}`)
    return document ? storyFromDocument(document) : null
  }

  async createStory(story: Story): Promise<boolean> {
    const documentUrl = this.storyDocumentUrl(story.storyId)
    let authenticationRetried = false
    for (;;) {
      const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
      const url = new URL(documentUrl)
      for (const fieldPath of this.storyFieldNames()) url.searchParams.append('updateMask.fieldPaths', fieldPath)
      url.searchParams.set('currentDocument.exists', 'false')
      const response = await fetch(url, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: documentUrl.split('/v1/')[1], fields: storyDocumentFields(story) }),
      })
      if (response.status === 401 || response.status === 403) {
        if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
        cachedAccessToken = undefined
        authenticationRetried = true
        continue
      }
      if (response.status === 409 || response.status === 412) return false
      if (!response.ok) throw new Error(`Firestore Story creation failed with ${response.status}.`)
      return true
    }
  }

  async listStories(limit: number, status?: Story['status'], expiresAtBefore?: number): Promise<Story[]> {
    const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents:runQuery`
    let authenticationRetried = false
    const boundedLimit = Math.max(1, Math.min(50, Math.floor(limit)))

    for (;;) {
      const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
      const filters: Array<Record<string, unknown>> = []
      if (status) filters.push({ fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: status } } })
      if (expiresAtBefore !== undefined) filters.push({ fieldFilter: { field: { fieldPath: 'expiresAt' }, op: 'LESS_THAN_OR_EQUAL', value: { integerValue: String(expiresAtBefore) } } })
      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: 'stories' }],
        orderBy: [{ field: { fieldPath: expiresAtBefore === undefined ? 'createdAt' : 'expiresAt' }, direction: expiresAtBefore === undefined ? 'DESCENDING' : 'ASCENDING' }],
        limit: boundedLimit,
      }
      if (filters.length === 1) structuredQuery.where = filters[0]
      if (filters.length > 1) structuredQuery.where = { compositeFilter: { op: 'AND', filters } }
      const response = await fetch(queryUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery }),
      })
      if (response.status === 401 || response.status === 403) {
        if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
        cachedAccessToken = undefined
        authenticationRetried = true
        continue
      }
      if (!response.ok) throw new Error(`Firestore Story query failed with ${response.status}.`)
      const body = await response.json() as unknown
      if (!Array.isArray(body)) throw new Error('Firestore Story query response was invalid.')
      return body
        .map((result) => (result as FirestoreQueryResult).document)
        .filter((document): document is FirestoreDocument => document !== undefined)
        .map(storyFromDocument)
    }
  }

  async canViewerAccessStory(viewerId: string, ownerId: string): Promise<boolean> {
    if (!viewerId || !ownerId || viewerId === ownerId) return viewerId === ownerId
    const [viewerFriend, ownerFriend, viewerBlock, ownerBlock] = await Promise.all([
      this.readDocument(`friends/${encodeURIComponent(viewerId)}/list/${encodeURIComponent(ownerId)}`),
      this.readDocument(`friends/${encodeURIComponent(ownerId)}/list/${encodeURIComponent(viewerId)}`),
      this.readDocument(`blocks/${encodeURIComponent(viewerId)}/list/${encodeURIComponent(ownerId)}`),
      this.readDocument(`blocks/${encodeURIComponent(ownerId)}/list/${encodeURIComponent(viewerId)}`),
    ])
    return Boolean(viewerFriend && ownerFriend && !viewerBlock && !ownerBlock)
  }

  async hasViewerViewedStory(viewerId: string, storyId: string): Promise<boolean> {
    return (await this.readDocument(this.storyViewPath(viewerId, storyId))) !== null
  }

  async recordStoryView(viewerId: string, storyId: string, viewedAt: number): Promise<void> {
    const view = storyViewSchema.parse({ storyId, viewerId, viewedAt })
    const documentUrl = this.documentUrl(this.storyViewPath(viewerId, storyId))
    let authenticationRetried = false

    for (;;) {
      const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
      const url = new URL(documentUrl)
      for (const fieldPath of ['storyId', 'viewerId', 'viewedAt']) url.searchParams.append('updateMask.fieldPaths', fieldPath)
      url.searchParams.set('currentDocument.exists', 'false')
      const response = await fetch(url, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: documentUrl.split('/v1/')[1], fields: storyViewDocumentFields(view) }),
      })
      if (response.status === 401 || response.status === 403) {
        if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
        cachedAccessToken = undefined
        authenticationRetried = true
        continue
      }
      if (response.status === 409 || response.status === 412) return
      if (!response.ok) throw new Error(`Firestore Story view creation failed with ${response.status}.`)
      return
    }
  }

  private storyViewPath(viewerId: string, storyId: string): string {
    return `storyViews/${encodeURIComponent(storyId)}_${encodeURIComponent(viewerId)}`
  }

  async getPublicProfile(uid: string): Promise<{ username: string; displayName: string } | null> {
    const document = await this.readDocument(`users/${encodeURIComponent(uid)}`)
    const username = fieldString(document ?? {}, 'username')
    return username ? { username, displayName: username } : null
  }

  async findPublicProfile(username: string): Promise<{ uid: string; username: string; displayName: string } | null> {
    const reservation = await this.readDocument(`usernames/${encodeURIComponent(normalizeUsername(username))}`)
    const uid = reservation ? fieldString(reservation, 'uid') : undefined
    if (!uid) return null
    const profile = await this.getPublicProfile(uid)
    return profile ? { uid, ...profile } : null
  }

  async getProfile(uid: string): Promise<UserProfile | null> {
    const document = await this.readDocument(`users/${encodeURIComponent(uid)}`)
    return document ? profileFromDocument(document, uid) : null
  }

  async initializeProfile(uid: string): Promise<UserProfile> {
    const existing = await this.getProfile(uid)
    if (existing) return existing

    const now = Date.now()
    const documentUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents/users/${encodeURIComponent(uid)}`
    const url = new URL(documentUrl)
    url.searchParams.set('currentDocument.exists', 'false')
    const token = await getAccessToken(this.clientEmail, this.privateKey)
    const response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: documentUrl.split('/v1/')[1], fields: profileDocumentFields(uid, 'user', now) }),
    })

    if (response.status === 409 || response.status === 412) {
      const racedProfile = await this.getProfile(uid)
      if (racedProfile) return racedProfile
    }
    if (!response.ok) throw new Error(`Firestore profile initialization failed with ${response.status}.`)
    return profileFromDocument(await response.json() as FirestoreDocument, uid)
  }

  async isUsernameAvailable(username: string, uid: string): Promise<boolean> {
    const reservation = await this.readDocument(`usernames/${encodeURIComponent(normalizeUsername(username))}`)
    return !reservation || fieldString(reservation, 'uid') === uid
  }

  async updateUsername(uid: string, username: string): Promise<UserProfile> {
    const normalized = normalizeUsername(username)
    const current = await this.getProfile(uid)
    if (!current) throw new Error('PROFILE_NOT_FOUND')
    if (current.normalizedUsername === normalized) return current

    const reservationPath = `usernames/${encodeURIComponent(normalized)}`
    const existingReservation = await this.readDocument(reservationPath)
    if (existingReservation && fieldString(existingReservation, 'uid') !== uid) throw new Error('USERNAME_TAKEN')

    const profileDocument = await this.readDocument(`users/${encodeURIComponent(uid)}`)
    if (!profileDocument?.updateTime) throw new Error('PROFILE_NOT_FOUND')
    const profileUrl = this.profileDocumentUrl(uid)
    const reservationUrl = this.documentUrl(reservationPath)
    const fields: FirestoreDocument['fields'] = {
      username: firestoreValue(normalized),
      normalizedUsername: firestoreValue(normalized),
      displayName: firestoreValue(normalized),
      updatedAt: firestoreTimestamp(Date.now()),
    }
    const writes: unknown[] = [{
      update: { name: reservationUrl.split('/v1/')[1], fields: usernameDocumentFields(uid, Date.now()) },
      currentDocument: { exists: false },
    }, {
      update: { name: profileUrl.split('/v1/')[1], fields },
      updateMask: { fieldPaths: ['username', 'normalizedUsername', 'displayName', 'updatedAt'] },
      currentDocument: { updateTime: profileDocument.updateTime },
    }]
    if (current.normalizedUsername) {
      const oldReservation = await this.readDocument(`usernames/${encodeURIComponent(current.normalizedUsername)}`)
      const oldDelete: { delete: string; currentDocument?: { updateTime: string } } = {
        delete: this.documentUrl(`usernames/${encodeURIComponent(current.normalizedUsername)}`).split('/v1/')[1],
      }
      if (oldReservation?.updateTime) oldDelete.currentDocument = { updateTime: oldReservation.updateTime }
      writes.push(oldDelete)
    }
    await this.commit(writes)
    return (await this.getProfile(uid)) ?? { ...current, username: normalized, normalizedUsername: normalized, displayName: normalized, updatedAt: Date.now() }
  }

  async updateStoryIfVersion(story: Story, expectedVersion: number): Promise<boolean> {
    const currentDocument = await this.readDocument(`stories/${encodeURIComponent(story.storyId)}`)
    if (!currentDocument || fieldNumber(currentDocument, 'version') !== expectedVersion) return false
    const updateTime = currentDocument.updateTime
    if (!updateTime) throw new Error('Firestore Story document has no update time.')

    const documentUrl = this.storyDocumentUrl(story.storyId)
    let authenticationRetried = false
    for (;;) {
      const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
      const url = new URL(documentUrl)
      for (const fieldPath of this.storyFieldNames()) url.searchParams.append('updateMask.fieldPaths', fieldPath)
      url.searchParams.set('currentDocument.updateTime', updateTime)
      const response = await fetch(url, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: documentUrl.split('/v1/')[1], fields: storyDocumentFields(story) }),
      })
      if (response.status === 409 || response.status === 412) return false
      if (response.status === 401 || response.status === 403) {
        if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
        cachedAccessToken = undefined
        authenticationRetried = true
        continue
      }
      if (!response.ok) throw new Error(`Firestore Story update failed with ${response.status}.`)
      return true
    }
  }

  private storyDocumentUrl(storyId: string): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents/stories/${encodeURIComponent(storyId)}`
  }

  private profileDocumentUrl(uid: string): string {
    return this.documentUrl(`users/${encodeURIComponent(uid)}`)
  }

  private documentUrl(path: string): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents/${path}`
  }

  private async commit(writes: unknown[]): Promise<void> {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents:commit`
    const response = await fetchWithFirestoreAuth(url, this.clientEmail, this.privateKey, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }),
    })
    if (response.status === 409 || response.status === 412) throw new Error('USERNAME_TAKEN')
    if (!response.ok) throw new Error(`Firestore profile commit failed with ${response.status}.`)
  }

  private storyFieldNames(): string[] {
    return ['storyId', 'ownerId', 'objectKey', 'contentType', 'sizeBytes', 'audience', 'createdAt', 'expiresAt', 'status', 'cleanupStatus', 'cleanupAttempts', 'nextCleanupAt', 'idempotencyKey', 'version']
  }

  private async write(documentUrl: string, token: string, mirror: BlinkMirror, updateTime?: string): Promise<boolean> {
    const url = new URL(documentUrl)
    for (const fieldPath of ['blinkId', 'senderId', 'recipientId', 'status', 'durationSeconds', 'createdAt', 'updatedAt', 'version']) {
      url.searchParams.append('updateMask.fieldPaths', fieldPath)
    }
    if (updateTime) url.searchParams.set('currentDocument.updateTime', updateTime)
    else url.searchParams.set('currentDocument.exists', 'false')

    const body: FirestoreDocument = {
      name: documentUrl.split('/v1/')[1],
      fields: documentFields(mirror),
    }
    const response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.status === 409 || response.status === 412) return false
    if (response.status === 401 || response.status === 403) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
    if (!response.ok) throw new Error(`Firestore write failed with ${response.status}.`)
    return true
  }

  private async readDocument(path: string): Promise<FirestoreDocument | null> {
    const documentUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/databases/(default)/documents/${path}`
    let authenticationRetried = false

    for (;;) {
      const token = await getAccessToken(this.clientEmail, this.privateKey, authenticationRetried)
      const response = await fetch(documentUrl, { headers: { Authorization: `Bearer ${token}` } })
      if (response.status === 404) return null
      if (response.status === 401 || response.status === 403) {
        if (authenticationRetried) throw new FirestoreAuthenticationError(`Firestore authentication failed with ${response.status}.`)
        cachedAccessToken = undefined
        authenticationRetried = true
        continue
      }
      if (!response.ok) throw new Error(`Firestore document read failed with ${response.status}.`)
      return await response.json() as FirestoreDocument
    }
  }
}

export function createFirestoreStore(env: {
  FIRESTORE_PROJECT_ID?: string
  FIRESTORE_CLIENT_EMAIL?: string
  FIRESTORE_PRIVATE_KEY?: string
}): BlinkMirrorStore & BlinkAuthorizationReader & StoryStore & ProfileStore {
  if (!env.FIRESTORE_PROJECT_ID || !env.FIRESTORE_CLIENT_EMAIL || !env.FIRESTORE_PRIVATE_KEY) {
    return new UnconfiguredBlinkMirrorStore()
  }
  return new FirestoreRestStore(
    required(env.FIRESTORE_PROJECT_ID, 'FIRESTORE_PROJECT_ID'),
    required(env.FIRESTORE_CLIENT_EMAIL, 'FIRESTORE_CLIENT_EMAIL'),
    required(env.FIRESTORE_PRIVATE_KEY, 'FIRESTORE_PRIVATE_KEY'),
  )
}
