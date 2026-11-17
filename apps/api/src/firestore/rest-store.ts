import { importPKCS8, SignJWT } from 'jose'
import { inboxItemSchema, type InboxItem } from '@blinkweb/shared'
import { UnconfiguredBlinkMirrorStore, type BlinkAuthorizationReader, type BlinkMirror, type BlinkMirrorStore } from './mirror.ts'

const tokenUrl = 'https://oauth2.googleapis.com/token'
const firestoreScope = 'https://www.googleapis.com/auth/datastore'

interface AccessToken {
  value: string
  expiresAt: number
  credentialFingerprint: string
}

interface FirestoreDocument {
  name?: string
  fields?: Record<string, { stringValue?: string; integerValue?: string }>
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
    status: fields?.status?.stringValue,
    durationSeconds: fieldNumber(document, 'durationSeconds'),
    createdAt: fieldNumber(document, 'createdAt'),
    updatedAt: fieldNumber(document, 'updatedAt'),
    version: fieldNumber(document, 'version'),
  })
  return item.success ? item.data : null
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

export class FirestoreRestStore implements BlinkMirrorStore {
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
      if (!response.ok) throw new Error(`Firestore inbox query failed with ${response.status}.`)

      const body = await response.json() as unknown
      if (!Array.isArray(body)) throw new Error('Firestore inbox response was invalid.')

      return body
        .map((result) => result as FirestoreQueryResult)
        .map((result) => result.document ? inboxItemFromDocument(result.document) : null)
        .filter((item): item is InboxItem => item !== null && item.recipientId === recipientId)
    }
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
}): BlinkMirrorStore & BlinkAuthorizationReader {
  if (!env.FIRESTORE_PROJECT_ID || !env.FIRESTORE_CLIENT_EMAIL || !env.FIRESTORE_PRIVATE_KEY) {
    return new UnconfiguredBlinkMirrorStore()
  }
  return new FirestoreRestStore(
    required(env.FIRESTORE_PROJECT_ID, 'FIRESTORE_PROJECT_ID'),
    required(env.FIRESTORE_CLIENT_EMAIL, 'FIRESTORE_CLIENT_EMAIL'),
    required(env.FIRESTORE_PRIVATE_KEY, 'FIRESTORE_PRIVATE_KEY'),
  )
}
