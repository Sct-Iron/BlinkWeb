import { MediaStoreError, type StoredMedia } from './media-store.ts'

interface AvatarEnvironment {
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  SUPABASE_AVATAR_BUCKET?: string
}

const keyPattern = /^avatars\/[A-Za-z0-9_-]+\/avatar-[A-Za-z0-9_-]+$/

export interface AvatarUploadGrant {
  objectKey: string
  uploadUrl: string
  expiresIn: number
}

export interface AvatarStore {
  createUploadGrant(uid: string): Promise<AvatarUploadGrant>
  get(objectKey: string): Promise<StoredMedia | null>
  delete(objectKey: string): Promise<void>
}

function validKey(key: string): string {
  if (!keyPattern.test(key)) throw new MediaStoreError('get', 'The avatar object key is invalid.')
  return key
}

export class SupabaseAvatarStore implements AvatarStore {
  private readonly baseUrl: string
  private readonly serviceRoleKey: string
  private readonly bucket: string

  constructor(environment: AvatarEnvironment) {
    if (!environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY || !environment.SUPABASE_AVATAR_BUCKET) {
      throw new Error('Supabase avatar storage is not configured.')
    }
    const url = new URL(environment.SUPABASE_URL)
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) throw new Error('SUPABASE_URL must be an HTTPS origin.')
    this.baseUrl = url.origin
    this.serviceRoleKey = environment.SUPABASE_SERVICE_ROLE_KEY
    this.bucket = environment.SUPABASE_AVATAR_BUCKET
  }

  async createUploadGrant(uid: string): Promise<AvatarUploadGrant> {
    const objectKey = `avatars/${uid}/avatar-${crypto.randomUUID().replaceAll('-', '')}`
    const endpoint = `${this.baseUrl}/storage/v1/object/upload/sign/${encodeURIComponent(this.bucket)}/${objectKey.split('/').map(encodeURIComponent).join('/')}`
    const response = await this.request(endpoint, { method: 'POST', body: JSON.stringify({ expiresIn: 600 }) })
    if (!response.ok) throw await this.error(response, 'get')
    const body = await response.json() as { url?: string; signedURL?: string; token?: string }
    const path = body.url ?? body.signedURL
    if (!path || !body.token) throw new Error('Supabase did not return a signed avatar upload token.')
    const uploadUrl = new URL(this.normalizeSignedUploadUrl(path))
    uploadUrl.searchParams.set('token', body.token)
    return { objectKey, uploadUrl: uploadUrl.toString(), expiresIn: 600 }
  }

  private normalizeSignedUploadUrl(path: string): string {
    if (path.startsWith('http://') || path.startsWith('https://')) return path
    const normalizedPath = path.startsWith('/') ? path : `/${path}`
    const storagePath = normalizedPath.startsWith('/storage/v1/')
      ? normalizedPath
      : `/storage/v1${normalizedPath}`
    return `${this.baseUrl}${storagePath}`
  }

  async get(objectKey: string): Promise<StoredMedia | null> {
    validKey(objectKey)
    const endpoint = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${objectKey.split('/').map(encodeURIComponent).join('/')}`
    const response = await this.request(endpoint, { method: 'GET' })
    if (response.status === 404) return null
    if (!response.ok || !response.body) throw await this.error(response, 'get')
    return { body: response.body, contentType: response.headers.get('Content-Type'), contentLength: Number(response.headers.get('Content-Length')) || null }
  }

  async delete(objectKey: string): Promise<void> {
    validKey(objectKey)
    const endpoint = `${this.baseUrl}/storage/v1/object/remove/${encodeURIComponent(this.bucket)}`
    const response = await this.request(endpoint, { method: 'POST', body: JSON.stringify({ prefixes: [objectKey] }) })
    if (response.ok || response.status === 404) return
    throw await this.error(response, 'delete')
  }

  private request(endpoint: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${this.serviceRoleKey}`)
    headers.set('apikey', this.serviceRoleKey)
    headers.set('Content-Type', 'application/json')
    return fetch(endpoint, { ...init, headers })
  }

  private async error(response: Response, operation: 'get' | 'delete'): Promise<MediaStoreError> {
    let message = `Avatar storage returned HTTP ${response.status}.`
    try { const body = await response.json() as { message?: string }; if (body.message) message = body.message.slice(0, 300) } catch { /* status is enough */ }
    return new MediaStoreError(operation, message, response.status)
  }
}

