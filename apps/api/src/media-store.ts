export interface StoredMedia {
  body: ReadableStream<Uint8Array>
  contentType: string | null
  contentLength: number | null
}

export interface MediaStore {
  put(objectKey: string, body: ReadableStream<Uint8Array>, contentType: string, overwrite?: boolean): Promise<void>
  get(objectKey: string): Promise<StoredMedia | null>
  delete(objectKey: string): Promise<void>
}

export class MediaStoreError extends Error {
  readonly operation: 'put' | 'get' | 'delete'
  readonly status: number | null

  constructor(operation: 'put' | 'get' | 'delete', message: string, status: number | null = null) {
    super(message)
    this.name = 'MediaStoreError'
    this.operation = operation
    this.status = status
  }
}

interface SupabaseMediaEnvironment {
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  SUPABASE_STORAGE_BUCKET?: string
}

const maxObjectKeyLength = 512
const objectKeyPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,511}$/

function validateObjectKey(objectKey: string, operation: 'put' | 'get' | 'delete'): string {
  if (
    objectKey.length === 0
    || objectKey.length > maxObjectKeyLength
    || !objectKeyPattern.test(objectKey)
    || objectKey.includes('..')
    || objectKey.includes('//')
    || objectKey.startsWith('/')
    || objectKey.endsWith('/')
  ) {
    throw new MediaStoreError(operation, 'The media object key is invalid.')
  }

  return objectKey
}

function encodeObjectKey(objectKey: string, operation: 'put' | 'get' | 'delete'): string {
  return validateObjectKey(objectKey, operation)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function parseContentLength(value: string | null): number | null {
  if (!value) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

export class SupabaseMediaStore implements MediaStore {
  private readonly baseUrl: string
  private readonly serviceRoleKey: string
  private readonly bucket: string

  constructor(environment: SupabaseMediaEnvironment) {
    if (!environment.SUPABASE_URL) throw new Error('SUPABASE_URL is not configured.')
    if (!environment.SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured.')
    if (!environment.SUPABASE_STORAGE_BUCKET) throw new Error('SUPABASE_STORAGE_BUCKET is not configured.')

    const url = new URL(environment.SUPABASE_URL)
    if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('SUPABASE_URL must be an origin without a path, query, or hash.')
    }

    this.baseUrl = url.origin
    this.serviceRoleKey = environment.SUPABASE_SERVICE_ROLE_KEY
    this.bucket = environment.SUPABASE_STORAGE_BUCKET
  }

  async put(objectKey: string, body: ReadableStream<Uint8Array>, contentType: string, overwrite = true): Promise<void> {
    const response = await this.request('put', objectKey, {
      method: 'POST',
      headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store', 'x-upsert': String(overwrite) },
      body,
    })
    if (!response.ok) throw await this.errorFromResponse('put', response)
  }

  async get(objectKey: string): Promise<StoredMedia | null> {
    const response = await this.request('get', objectKey, { method: 'GET' })
    if (response.status === 404) return null
    if (!response.ok) throw await this.errorFromResponse('get', response)
    if (!response.body) throw new MediaStoreError('get', 'The storage provider returned an empty media body.', response.status)

    return {
      body: response.body,
      contentType: response.headers.get('Content-Type'),
      contentLength: parseContentLength(response.headers.get('Content-Length')),
    }
  }

  async delete(objectKey: string): Promise<void> {
    const encodedKey = encodeObjectKey(objectKey, 'delete')
    const response = await this.request('delete', objectKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [encodedKey] }),
      removeEndpoint: true,
    })
    if (response.status === 404 || response.ok) return
    throw await this.errorFromResponse('delete', response)
  }

  private async request(
    operation: 'put' | 'get' | 'delete',
    objectKey: string,
    init: RequestInit & { removeEndpoint?: boolean },
  ): Promise<Response> {
    const encodedKey = encodeObjectKey(objectKey, operation)
    const endpoint = init.removeEndpoint
      ? `${this.baseUrl}/storage/v1/object/remove/${encodeURIComponent(this.bucket)}`
      : `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${encodedKey}`
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${this.serviceRoleKey}`)
    headers.set('apikey', this.serviceRoleKey)

    try {
      return await fetch(endpoint, { ...init, headers })
    } catch (error) {
      throw new MediaStoreError(operation, error instanceof Error ? error.message : 'The storage provider request failed.')
    }
  }

  private async errorFromResponse(operation: 'put' | 'get' | 'delete', response: Response): Promise<MediaStoreError> {
    let providerMessage = `Storage provider returned HTTP ${response.status}.`
    try {
      const body = await response.json() as { message?: unknown; error?: unknown }
      const message = typeof body.message === 'string' ? body.message : typeof body.error === 'string' ? body.error : null
      if (message) providerMessage = message.slice(0, 300)
    } catch {
      // Keep the status-based message when the provider body is not JSON.
    }
    return new MediaStoreError(operation, providerMessage, response.status)
  }
}

export function createSupabaseMediaStore(environment: SupabaseMediaEnvironment): MediaStore {
  return new SupabaseMediaStore(environment)
}
