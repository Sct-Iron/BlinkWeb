import {
  apiErrorSchema,
  blinkRecordSchema,
  createBlinkRequestSchema,
  blinkInitializationSchema,
  healthResponseSchema,
  imageAccessRequestSchema,
  imageAccessResponseSchema,
  inboxResponseSchema,
  supportedImageMimeTypes,
} from '@blinkweb/shared'
import { parseBearerToken, verifyFirebaseIdToken, type AuthenticatedUser } from './auth.ts'
import { BlinkDurableObject } from './blink-object.ts'
import type { Env } from './env.ts'
import { createFirestoreStore } from './firestore/rest-store.ts'
import { hashImageToken } from './image-token.ts'
import { createSupabaseMediaStore } from './media-store.ts'

export type { Env } from './env.ts'
export { BlinkDurableObject }

const preflightMaxAgeSeconds = 600
const maxImageBytes = 10 * 1024 * 1024
const internalSecretHeader = 'X-Blink-Internal-Secret'
const requestIdPattern = /^[A-Za-z0-9._-]{1,64}$/

function getRequestId(request: Request): string {
  const supplied = request.headers.get('X-Request-ID')?.trim()
  return supplied && requestIdPattern.test(supplied) ? supplied : crypto.randomUUID()
}

function parseAllowedOrigins(value: string): Set<string> {
  const origins = value.split(',').map((origin) => origin.trim()).filter(Boolean)
  if (origins.length === 0) throw new Error('CORS_ORIGINS must contain at least one origin.')

  const normalizedOrigins = new Set<string>()
  for (const origin of origins) {
    const parsed = new URL(origin)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.pathname !== '/' || parsed.search || parsed.hash) {
      throw new Error(`CORS_ORIGINS contains an invalid origin: ${origin}`)
    }
    normalizedOrigins.add(parsed.origin)
  }
  return normalizedOrigins
}

function getRequestOrigin(request: Request, env: Env): string | null {
  const allowedOrigins = parseAllowedOrigins(env.CORS_ORIGINS)
  const requestOrigin = request.headers.get('Origin')
  if (!requestOrigin) return null
  return allowedOrigins.has(requestOrigin) ? requestOrigin : null
}

function withCors(response: Response, origin: string | null, isPreflight = false): Response {
  const headers = new Headers(response.headers)
  headers.append('Vary', 'Origin')
  if (origin) headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Image-Token')
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  headers.set('Access-Control-Expose-Headers', 'X-Request-ID')
  if (isPreflight) headers.set('Access-Control-Max-Age', String(preflightMaxAgeSeconds))
  return new Response(response.body, { status: response.status, headers })
}

function jsonResponse(body: unknown, status: number, origin: string | null, isPreflight = false): Response {
  return withCors(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }),
    origin,
    isPreflight,
  )
}

function errorResponse(code: string, message: string, status: number, origin: string | null): Response {
  return jsonResponse(apiErrorSchema.parse({ code, message }), status, origin)
}

async function authenticate(request: Request, env: Env, origin: string | null): Promise<AuthenticatedUser | Response> {
  const token = parseBearerToken(request.headers.get('Authorization'))
  if (!token) return errorResponse('UNAUTHENTICATED', 'Authentication is required.', 401, origin)

  try {
    return await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID)
  } catch (error) {
    console.error('Firebase ID token verification failed.', {
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAUTHENTICATED', 'The Firebase ID token is invalid.', 401, origin)
  }
}

function requireBinding<T>(binding: T | undefined, name: string): T {
  if (!binding) throw new Error(`${name} binding is not configured.`)
  return binding
}

function parseImageToken(header: string | null): string | null {
  const token = header?.trim()
  return token && !/\s/.test(token) ? token : null
}

function getBlinkStub(env: Env, blinkId: string): DurableObjectStub {
  const namespace = requireBinding(env.BLINKS, 'BLINKS')
  return namespace.get(namespace.idFromName(blinkId))
}

function internalHeaders(env: Env): Headers {
  return new Headers({
    'Content-Type': 'application/json',
    [internalSecretHeader]: env.BLINK_INTERNAL_SECRET,
  })
}

async function readJsonResponse(response: Response): Promise<unknown> {
  return response.json()
}

async function forwardTransition(
  request: Request,
  env: Env,
  blinkId: string,
  actorId: string,
  event: 'claim' | 'ack' | 'close',
): Promise<Response> {
  const body: { event: { type: typeof event }; actorId: string; imageToken?: string } = {
    event: { type: event },
    actorId,
  }

  if (event === 'ack' || event === 'close') {
    const payload = imageAccessRequestSchema.safeParse(await request.json())
    if (!payload.success) return errorResponse('INVALID_INPUT', 'A valid imageToken is required.', 400, null)
    body.imageToken = payload.data.imageToken
  }

  return getBlinkStub(env, blinkId).fetch('https://blink-object/transition', {
    method: 'POST',
    headers: internalHeaders(env),
    body: JSON.stringify(body),
  })
}

async function deriveBlinkId(senderId: string, idempotencyKey: string): Promise<string> {
  const digest = await hashImageToken(`${senderId}:${idempotencyKey}`)
  return `blink-${digest.slice(0, 32)}`
}

async function createBlink(request: Request, env: Env, sender: AuthenticatedUser, origin: string | null): Promise<Response> {
  requireBinding(env.BLINKS, 'BLINKS')
  const mediaStore = createSupabaseMediaStore(env)

  const form = await request.formData()
  const image = form.get('image')
  if (!image || typeof image === 'string' || typeof image !== 'object') return errorResponse('INVALID_INPUT', 'An image file is required.', 400, origin)
  const imageFile = image as File
  if (!(supportedImageMimeTypes as readonly string[]).includes(imageFile.type)) {
    return errorResponse('INVALID_INPUT', 'Only JPEG, PNG, and WebP images are supported.', 400, origin)
  }
  if (imageFile.size <= 0 || imageFile.size > maxImageBytes) return errorResponse('INVALID_INPUT', 'Image size must be between 1 byte and 10 MB.', 400, origin)

  const payload = createBlinkRequestSchema.safeParse({
    recipientId: form.get('recipientId'),
    durationSeconds: Number(form.get('durationSeconds')),
    idempotencyKey: form.get('idempotencyKey'),
  })
  if (!payload.success) return errorResponse('INVALID_INPUT', 'The Blink metadata is invalid.', 400, origin)

  const firestore = createFirestoreStore(env)
  let recipientId: string | null
  try {
    recipientId = await firestore.authorizeBlinkRecipient(sender.uid, payload.data.recipientId)
  } catch (error) {
    console.error('Blink relationship authorization failed.', {
      senderId: sender.uid,
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAVAILABLE', 'Blink sending is temporarily unavailable.', 503, origin)
  }
  if (!recipientId) return errorResponse('FORBIDDEN', 'Blinks can only be sent to friends.', 403, origin)

  const blinkId = await deriveBlinkId(sender.uid, payload.data.idempotencyKey)
  const objectKey = `blinks/${blinkId}/image`
  const stub = getBlinkStub(env, blinkId)
  const existing = await stub.fetch('https://blink-object/record', {
    headers: internalHeaders(env),
  })

  if (existing.ok) {
    const record = blinkRecordSchema.parse(await readJsonResponse(existing))
    if (record.senderId !== sender.uid || record.recipientId !== recipientId || record.durationSeconds !== payload.data.durationSeconds) {
      return errorResponse('CONFLICT', 'The idempotency key was already used with different Blink data.', 409, origin)
    }
    return jsonResponse({ blinkId }, 200, origin)
  }

  if (existing.status !== 404) return jsonResponse(await readJsonResponse(existing), existing.status, origin)

  try {
    await mediaStore.put(objectKey, imageFile.stream(), imageFile.type)
  } catch (error) {
    console.error('Blink media upload failed.', {
      blinkId,
      operation: 'put',
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAVAILABLE', 'Blink media storage is temporarily unavailable.', 503, origin)
  }

  const initialized = await stub.fetch('https://blink-object/initialize', {
    method: 'POST',
    headers: internalHeaders(env),
    body: JSON.stringify(blinkInitializationSchema.parse({
      blinkId,
      senderId: sender.uid,
      recipientId,
      durationSeconds: payload.data.durationSeconds,
      idempotencyKey: payload.data.idempotencyKey,
      objectKey,
    })),
  })

  if (!initialized.ok) {
    try {
      await mediaStore.delete(objectKey)
    } catch (error) {
      console.error('Failed to remove media after Blink initialization failure.', {
        blinkId,
        operation: 'delete',
        reason: error instanceof Error ? error.message : String(error),
      })
    }
    return jsonResponse(await readJsonResponse(initialized), initialized.status, origin)
  }

  return jsonResponse(await readJsonResponse(initialized), initialized.status, origin)
}

async function getImage(request: Request, env: Env, actor: AuthenticatedUser, blinkId: string, origin: string | null): Promise<Response> {
  const mediaStore = createSupabaseMediaStore(env)
  const token = parseImageToken(request.headers.get('X-Image-Token'))
  const payload = imageAccessRequestSchema.safeParse({ imageToken: token })
  if (!payload.success) return errorResponse('INVALID_INPUT', 'An image token is required.', 400, origin)

  const authorized = await getBlinkStub(env, blinkId).fetch('https://blink-object/authorize-image', {
    method: 'POST',
    headers: internalHeaders(env),
    body: JSON.stringify({ actorId: actor.uid, imageToken: payload.data.imageToken }),
  })
  if (!authorized.ok) return jsonResponse(await readJsonResponse(authorized), authorized.status, origin)

  const authorization = imageAccessResponseSchema.parse(await readJsonResponse(authorized))
  let object
  try {
    object = await mediaStore.get(authorization.objectKey)
  } catch (error) {
    console.error('Blink media retrieval failed.', {
      blinkId,
      operation: 'get',
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAVAILABLE', 'Blink media is temporarily unavailable.', 503, origin)
  }
  if (!object) return errorResponse('GONE', 'The image is no longer available.', 410, origin)

  const headers = new Headers()
  if (object.contentType) headers.set('Content-Type', object.contentType)
  headers.set('Cache-Control', 'no-store')
  if (object.contentLength !== null) headers.set('Content-Length', String(object.contentLength))
  return withCors(new Response(object.body, { headers }), origin)
}

async function getInbox(env: Env, user: AuthenticatedUser, origin: string | null): Promise<Response> {
  const items = await createFirestoreStore(env).listInbox(user.uid)
  return jsonResponse(inboxResponseSchema.parse({ items }), 200, origin)
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  let origin: string | null = null
  const requestId = getRequestId(request)
  const startedAt = Date.now()
  const url = new URL(request.url)

  function finish(response: Response): Response {
    const headers = new Headers(response.headers)
    headers.set('X-Request-ID', requestId)
    const completed = new Response(response.body, { status: response.status, headers })
    console.log('API request completed.', {
      requestId,
      method: request.method,
      path: url.pathname,
      status: completed.status,
      durationMs: Date.now() - startedAt,
    })
    return completed
  }

  try {
    origin = getRequestOrigin(request, env)
    if (request.method === 'OPTIONS') return finish(withCors(new Response(null, { status: 204 }), origin, true))

    const pathMatch = /^\/blinks\/([^/]+)(?:\/(claim|ack|close|image))?$/.exec(url.pathname)

    if (request.method === 'GET' && url.pathname === '/health') {
      const user = await authenticate(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(jsonResponse(healthResponseSchema.parse({ ok: true, userId: user.uid }), 200, origin))
    }

    if (request.method === 'POST' && url.pathname === '/blinks') {
      const user = await authenticate(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await createBlink(request, env, user, origin))
    }

    if (request.method === 'GET' && url.pathname === '/inbox') {
      const user = await authenticate(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await getInbox(env, user, origin))
    }

    if (pathMatch) {
      const user = await authenticate(request, env, origin)
      if (user instanceof Response) return finish(user)

      const blinkId = pathMatch[1]
      const operation = pathMatch[2]

      if (request.method === 'POST' && (operation === 'claim' || operation === 'ack' || operation === 'close')) {
        return finish(withCors(await forwardTransition(request, env, blinkId, user.uid, operation), origin))
      }
      if (request.method === 'GET' && operation === 'image') return finish(await getImage(request, env, user, blinkId, origin))
    }

    return finish(errorResponse('NOT_FOUND', 'Route not found.', 404, origin))
  } catch (error) {
    console.error('Unhandled API request error.', {
      requestId,
      method: request.method,
      path: url.pathname,
      reason: error instanceof Error ? error.message : String(error),
    })
    return finish(errorResponse('INTERNAL', 'An unexpected server error occurred.', 500, origin))
  }
}

export default { fetch: handleRequest }
