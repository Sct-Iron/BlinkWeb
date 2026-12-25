import {
  apiErrorSchema,
  blinkRecordSchema,
  createBlinkRequestSchema,
  createBlinkResponseSchema,
  blinkInitializationSchema,
  healthResponseSchema,
  imageAccessRequestSchema,
  imageAccessResponseSchema,
  linkTransitionRequestSchema,
  inboxResponseSchema,
  conversationResponseSchema,
  createConversationId,
  createStoryResponseSchema,
  deleteStoryResponseSchema,
  storiesResponseSchema,
  storySchema,
  emailDeliveryResponseSchema,
  passwordResetRequestSchema,
  userProfileSchema,
  usernameClaimSchema,
  usernameAvailabilityResponseSchema,
  publicProfileResultSchema,
} from '@blinkweb/shared'
import { parseBearerToken, verifyFirebaseIdToken, type AuthenticatedUser } from './auth.ts'
import { BlinkDurableObject } from './blink-object.ts'
import type { Env } from './env.ts'
import { createFirestoreStore } from './firestore/rest-store.ts'
import { hashImageToken, issueImageToken } from './image-token.ts'
import { createSupabaseMediaStore, type MediaStore } from './media-store.ts'
import { MediaValidationError, validateUploadedMedia } from './media-validation.ts'
import type { ScheduledController } from '@cloudflare/workers-types'
import { FirebaseActionLinkError, generateFirebaseActionLink, sendBrandedEmail } from './email.ts'
import { passwordResetEmailHtml, verificationEmailHtml } from './email-templates.ts'
import type { ProfileStore, StoryStore } from './firestore/mirror.ts'

export type { Env } from './env.ts'
export { BlinkDurableObject }

const preflightMaxAgeSeconds = 600
const internalSecretHeader = 'X-Blink-Internal-Secret'
const requestIdPattern = /^[A-Za-z0-9._-]{1,64}$/
const storyCleanupRetryBaseMs = 60_000
const storyCleanupRetryMaxMs = 60 * 60 * 1000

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
  headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Image-Token, X-Blink-Share-Token')
  headers.set('Access-Control-Allow-Methods', 'DELETE, GET, PATCH, POST, OPTIONS')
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

export interface WorkerDependencies {
  authenticate?: (request: Request, env: Env, origin: string | null) => Promise<AuthenticatedUser | Response>
  generateFirebaseActionLink?: typeof generateFirebaseActionLink
  sendBrandedEmail?: typeof sendBrandedEmail
  profileStore?: ProfileStore
  storyStore?: StoryStore
  storyMediaStore?: MediaStore
}

async function allowEmailRequest(env: Env, key: string): Promise<boolean> {
  if (!env.EMAIL_RATE_LIMITER) return true
  return (await env.EMAIL_RATE_LIMITER.limit({ key })).success
}

async function allowProfileRequest(env: Env, key: string): Promise<boolean> {
  if (!env.EMAIL_RATE_LIMITER) return true
  return (await env.EMAIL_RATE_LIMITER.limit({ key: `profile:${key}` })).success
}

async function allowLinkRequest(env: Env, request: Request): Promise<boolean> {
  if (!env.BLINK_LINK_RATE_LIMITER) return false
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local-development'
  return (await env.BLINK_LINK_RATE_LIMITER.limit({ key: `blink-link:${ip}` })).success
}

function emailEnvironment(env: Env) {
  return env
}

function profileStore(env: Env, dependencies: WorkerDependencies): ProfileStore {
  return dependencies.profileStore ?? createFirestoreStore(env)
}

function storyStore(env: Env, dependencies: WorkerDependencies): StoryStore {
  return dependencies.storyStore ?? createFirestoreStore(env)
}

function storyMediaStore(env: Env, dependencies: WorkerDependencies): MediaStore {
  return dependencies.storyMediaStore ?? createSupabaseMediaStore(env)
}

async function initializeProfile(
  env: Env,
  user: AuthenticatedUser,
  origin: string | null,
  dependencies: WorkerDependencies,
): Promise<Response> {
  const profile = await profileStore(env, dependencies).initializeProfile(user.uid)
  return jsonResponse(userProfileSchema.parse(profile), 200, origin)
}

async function getProfile(
  env: Env,
  user: AuthenticatedUser,
  origin: string | null,
  dependencies: WorkerDependencies,
): Promise<Response> {
  const profile = await profileStore(env, dependencies).getProfile(user.uid)
  if (!profile) return errorResponse('NOT_FOUND', 'Profile not found.', 404, origin)
  return jsonResponse(userProfileSchema.parse(profile), 200, origin)
}

async function getPublicProfileByUid(env: Env, uid: string, origin: string | null, dependencies: WorkerDependencies): Promise<Response> {
  const profile = await profileStore(env, dependencies).getPublicProfile(uid)
  if (!profile) return errorResponse('NOT_FOUND', 'Profile not found.', 404, origin)
  return jsonResponse(publicProfileResultSchema.parse({ uid, ...profile }), 200, origin)
}

async function findPublicProfile(request: Request, env: Env, origin: string | null, dependencies: WorkerDependencies): Promise<Response> {
  const username = new URL(request.url).searchParams.get('username') ?? ''
  const parsed = usernameClaimSchema.safeParse({ username })
  if (!parsed.success) return errorResponse('INVALID_INPUT', 'Choose a valid username.', 400, origin)
  const profile = await profileStore(env, dependencies).findPublicProfile(parsed.data.username)
  if (!profile) return errorResponse('NOT_FOUND', 'Profile not found.', 404, origin)
  return jsonResponse(publicProfileResultSchema.parse(profile), 200, origin)
}

async function usernameAvailability(request: Request, env: Env, user: AuthenticatedUser, origin: string | null, dependencies: WorkerDependencies): Promise<Response> {
  if (!(await allowProfileRequest(env, `username-availability:${user.uid}`))) return errorResponse('TOO_MANY_REQUESTS', 'Please wait before checking another username.', 429, origin)
  const value = new URL(request.url).searchParams.get('username') ?? ''
  const parsed = usernameClaimSchema.safeParse({ username: value })
  if (!parsed.success) return errorResponse('INVALID_INPUT', 'Choose a valid username.', 400, origin)
  const available = await profileStore(env, dependencies).isUsernameAvailable(parsed.data.username, user.uid)
  return jsonResponse(usernameAvailabilityResponseSchema.parse({ username: parsed.data.username, available }), 200, origin)
}

async function updateUsername(request: Request, env: Env, user: AuthenticatedUser, origin: string | null, dependencies: WorkerDependencies): Promise<Response> {
  if (!(await allowProfileRequest(env, `username-update:${user.uid}`))) return errorResponse('TOO_MANY_REQUESTS', 'Please wait before changing your username.', 429, origin)
  let body: unknown
  try { body = await request.json() } catch { return errorResponse('INVALID_INPUT', 'Choose a valid username.', 400, origin) }
  const parsed = usernameClaimSchema.safeParse(body)
  if (!parsed.success) return errorResponse('INVALID_INPUT', 'Choose a valid username.', 400, origin)
  try {
    return jsonResponse(userProfileSchema.parse(await profileStore(env, dependencies).updateUsername(user.uid, parsed.data.username)), 200, origin)
  } catch (error) {
    if (error instanceof Error && error.message === 'USERNAME_TAKEN') return errorResponse('USERNAME_TAKEN', 'That username is already taken.', 409, origin)
    if (error instanceof Error && error.message === 'PROFILE_EXISTS') return errorResponse('PROFILE_EXISTS', 'This account already has a username.', 409, origin)
    if (error instanceof Error && error.message === 'PROFILE_NOT_FOUND') return errorResponse('NOT_FOUND', 'Profile not found.', 404, origin)
    throw error
  }
}

async function sendVerificationEmail(
  env: Env,
  user: AuthenticatedUser,
  origin: string | null,
  dependencies: WorkerDependencies,
): Promise<Response> {
  if (!user.email) return errorResponse('INVALID_INPUT', 'The authenticated account has no email address.', 400, origin)
  if (!(await allowEmailRequest(env, `verification:${user.uid}`))) {
    return errorResponse('TOO_MANY_REQUESTS', 'Please wait before requesting another email.', 429, origin)
  }

  const generateLink = dependencies.generateFirebaseActionLink ?? generateFirebaseActionLink
  const sendEmail = dependencies.sendBrandedEmail ?? sendBrandedEmail
  const link = await generateLink(emailEnvironment(env), 'VERIFY_EMAIL', user.email)
  await sendEmail(env, user.email, 'Verify your BlinkWeb email', verificationEmailHtml(link))
  return jsonResponse(emailDeliveryResponseSchema.parse({ accepted: true }), 202, origin)
}

async function sendPasswordResetEmail(
  request: Request,
  env: Env,
  origin: string | null,
  dependencies: WorkerDependencies,
): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return errorResponse('INVALID_INPUT', 'A valid email address is required.', 400, origin)
  }

  const payload = passwordResetRequestSchema.safeParse(body)
  if (!payload.success) return errorResponse('INVALID_INPUT', 'A valid email address is required.', 400, origin)

  const email = payload.data.email.toLowerCase()
  const key = await hashImageToken(`password-reset:${email}`)
  const clientIp = request.headers.get('CF-Connecting-IP')
  const emailAllowed = await allowEmailRequest(env, `password-reset:${key}`)
  const ipAllowed = clientIp
    ? await allowEmailRequest(env, `password-reset:ip:${clientIp}`)
    : true
  if (!emailAllowed || !ipAllowed) {
    return jsonResponse(emailDeliveryResponseSchema.parse({ accepted: true }), 202, origin)
  }

  try {
    const generateLink = dependencies.generateFirebaseActionLink ?? generateFirebaseActionLink
    const sendEmail = dependencies.sendBrandedEmail ?? sendBrandedEmail
    const link = await generateLink(emailEnvironment(env), 'PASSWORD_RESET', email)
    await sendEmail(env, email, 'Reset your BlinkWeb password', passwordResetEmailHtml(link))
  } catch (error) {
    if (!(error instanceof FirebaseActionLinkError) || ![400, 404].includes(error.status)) throw error
    console.info('Password reset requested for an unavailable account.')
  }

  return jsonResponse(emailDeliveryResponseSchema.parse({ accepted: true }), 202, origin)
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

async function deriveStoryId(ownerId: string, idempotencyKey: string): Promise<string> {
  const digest = await hashImageToken(`story:${ownerId}:${idempotencyKey}`)
  return `story-${digest.slice(0, 32)}`
}

async function createBlink(request: Request, env: Env, sender: AuthenticatedUser, origin: string | null): Promise<Response> {
  requireBinding(env.BLINKS, 'BLINKS')
  const mediaStore = createSupabaseMediaStore(env)

  const form = await request.formData()
  const image = form.get('image')
  if (!image || typeof image === 'string' || typeof image !== 'object') return errorResponse('INVALID_INPUT', 'An image file is required.', 400, origin)
  const imageFile = image as File
  let validatedMedia: { contentType: string }
  try {
    validatedMedia = await validateUploadedMedia(imageFile)
  } catch (error) {
    if (error instanceof MediaValidationError) return errorResponse('INVALID_INPUT', error.message, 400, origin)
    throw error
  }

  const payload = createBlinkRequestSchema.safeParse({
    deliveryMode: form.get('deliveryMode') ?? 'FRIEND',
    recipientId: form.get('recipientId') ?? undefined,
    durationSeconds: Number(form.get('durationSeconds')),
    idempotencyKey: form.get('idempotencyKey'),
  })
  if (!payload.success) return errorResponse('INVALID_INPUT', 'The Blink metadata is invalid.', 400, origin)

  let recipientId: string | undefined
  if (payload.data.deliveryMode === 'FRIEND') {
    const firestore = createFirestoreStore(env)
    try {
      recipientId = await firestore.authorizeBlinkRecipient(sender.uid, payload.data.recipientId!) ?? undefined
    } catch (error) {
      console.error('Blink relationship authorization failed.', {
        senderId: sender.uid,
        reason: error instanceof Error ? error.message : String(error),
      })
      return errorResponse('UNAVAILABLE', 'Blink sending is temporarily unavailable.', 503, origin)
    }
    if (!recipientId) return errorResponse('FORBIDDEN', 'Blinks can only be sent to friends.', 403, origin)
  }

  let publicAppUrl: URL | undefined
  if (payload.data.deliveryMode === 'LINK') {
    if (!env.BLINK_PUBLIC_APP_URL) return errorResponse('UNAVAILABLE', 'Blink links are not configured yet.', 503, origin)
    publicAppUrl = new URL(env.BLINK_PUBLIC_APP_URL)
    if (!['https:', 'http:'].includes(publicAppUrl.protocol) || (publicAppUrl.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(publicAppUrl.hostname))) {
      return errorResponse('UNAVAILABLE', 'Blink links are not configured yet.', 503, origin)
    }
  }

  const blinkId = await deriveBlinkId(sender.uid, payload.data.idempotencyKey)
  const objectKey = `blinks/${blinkId}/image`
  const stub = getBlinkStub(env, blinkId)
  const existing = await stub.fetch('https://blink-object/record', {
    headers: internalHeaders(env),
  })

  if (existing.ok) {
    const record = blinkRecordSchema.parse(await readJsonResponse(existing))
    if (record.senderId !== sender.uid || record.deliveryMode !== payload.data.deliveryMode || record.recipientId !== recipientId || record.durationSeconds !== payload.data.durationSeconds) {
      return errorResponse('CONFLICT', 'The idempotency key was already used with different Blink data.', 409, origin)
    }
    if (record.deliveryMode === 'LINK') {
      return errorResponse('LINK_ALREADY_CREATED', 'This link was already created but cannot be reissued. Create a new link.', 409, origin)
    }
    return jsonResponse({ blinkId, deliveryMode: 'FRIEND' }, 200, origin)
  }

  if (existing.status !== 404) return jsonResponse(await readJsonResponse(existing), existing.status, origin)

  const issuedShareToken = payload.data.deliveryMode === 'LINK' ? await issueImageToken() : undefined

  try {
    await mediaStore.put(objectKey, imageFile.stream(), validatedMedia.contentType)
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
      deliveryMode: payload.data.deliveryMode,
      shareTokenHash: issuedShareToken?.tokenHash,
      durationSeconds: payload.data.durationSeconds,
      idempotencyKey: payload.data.idempotencyKey,
      objectKey,
    })),
  })

  if (!initialized.ok) {
    const racedRecordResponse = await stub.fetch('https://blink-object/record', { headers: internalHeaders(env) })
    const racedRecord = racedRecordResponse.ok ? blinkRecordSchema.parse(await readJsonResponse(racedRecordResponse)) : null
    const sameLinkWasCreated = payload.data.deliveryMode === 'LINK' && racedRecord?.senderId === sender.uid && racedRecord.deliveryMode === 'LINK' && racedRecord.idempotencyKey === payload.data.idempotencyKey
    if (sameLinkWasCreated) return errorResponse('LINK_ALREADY_CREATED', 'This link was already created but cannot be reissued. Create a new link.', 409, origin)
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

  const result = createBlinkResponseSchema.parse({
    blinkId,
    deliveryMode: payload.data.deliveryMode,
    ...(issuedShareToken && publicAppUrl ? { shareUrl: new URL(`/blink/${encodeURIComponent(blinkId)}/${encodeURIComponent(issuedShareToken.token)}`, publicAppUrl).toString() } : {}),
  })
  const response = jsonResponse(result, initialized.status, origin)
  return payload.data.deliveryMode === 'LINK' ? withLinkPrivacy(response, origin) : response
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

function withLinkPrivacy(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store, max-age=0')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('X-Content-Type-Options', 'nosniff')
  return withCors(new Response(response.body, { status: response.status, headers }), origin)
}

async function forwardLinkTransition(request: Request, env: Env, blinkId: string, event: 'claim' | 'ack' | 'close', origin: string | null): Promise<Response> {
  let input: unknown
  try { input = await request.json() } catch { return errorResponse('INVALID_INPUT', 'A valid link token is required.', 400, origin) }
  const parsed = linkTransitionRequestSchema.safeParse({ ...(input as object), event })
  if (!parsed.success) return errorResponse('INVALID_INPUT', 'A valid link token is required.', 400, origin)
  return getBlinkStub(env, blinkId).fetch('https://blink-object/link/transition', {
    method: 'POST',
    headers: internalHeaders(env),
    body: JSON.stringify(parsed.data),
  })
}

async function getLinkImage(request: Request, env: Env, blinkId: string, origin: string | null): Promise<Response> {
  const shareToken = request.headers.get('X-Blink-Share-Token')?.trim() ?? ''
  const imageToken = parseImageToken(request.headers.get('X-Image-Token'))
  if (!shareToken || !imageToken) return errorResponse('INVALID_INPUT', 'Blink access is invalid.', 400, origin)
  const authorized = await getBlinkStub(env, blinkId).fetch('https://blink-object/link/authorize-image', {
    method: 'POST',
    headers: internalHeaders(env),
    body: JSON.stringify({ shareToken, imageToken }),
  })
  if (!authorized.ok) return withLinkPrivacy(await readJsonResponse(authorized).then((body) => jsonResponse(body, authorized.status, origin)), origin)
  const authorization = imageAccessResponseSchema.parse(await readJsonResponse(authorized))
  let object
  try {
    object = await createSupabaseMediaStore(env).get(authorization.objectKey)
  } catch (error) {
    console.error('Link Blink media retrieval failed.', { blinkId, reason: error instanceof Error ? error.message : String(error) })
    return withLinkPrivacy(errorResponse('UNAVAILABLE', 'Blink media is temporarily unavailable.', 503, origin), origin)
  }
  if (!object) return withLinkPrivacy(errorResponse('GONE', 'The Blink is no longer available.', 410, origin), origin)
  const headers = new Headers()
  if (object.contentType) headers.set('Content-Type', object.contentType)
  if (object.contentLength !== null) headers.set('Content-Length', String(object.contentLength))
  return withLinkPrivacy(new Response(object.body, { headers }), origin)
}

async function checkLinkRateLimit(request: Request, env: Env, origin: string | null): Promise<Response | null> {
  if (!env.BLINK_LINK_RATE_LIMITER) return errorResponse('UNAVAILABLE', 'Blink links are temporarily unavailable.', 503, origin)
  if (!(await allowLinkRequest(env, request))) return errorResponse('TOO_MANY_REQUESTS', 'Please wait before trying this Blink link again.', 429, origin)
  return null
}

async function createStory(request: Request, env: Env, owner: AuthenticatedUser, origin: string | null): Promise<Response> {
  const mediaStore = createSupabaseMediaStore(env)
  const form = await request.formData()
  const image = form.get('image')
  if (!image || typeof image === 'string' || typeof image !== 'object') return errorResponse('INVALID_INPUT', 'An image file is required.', 400, origin)

  const idempotencyKey = form.get('idempotencyKey')
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(idempotencyKey)) {
    return errorResponse('INVALID_INPUT', 'A valid idempotency key is required.', 400, origin)
  }

  const imageFile = image as File
  let validatedMedia: { contentType: string }
  try {
    validatedMedia = await validateUploadedMedia(imageFile)
  } catch (error) {
    if (error instanceof MediaValidationError) return errorResponse('INVALID_INPUT', error.message, 400, origin)
    throw error
  }

  const storyId = await deriveStoryId(owner.uid, idempotencyKey)
  const objectKey = `stories/${owner.uid}/${storyId}/image`
  const firestore = createFirestoreStore(env)
  const existing = await firestore.getStory(storyId)
  if (existing) {
    if (existing.ownerId !== owner.uid || existing.idempotencyKey !== idempotencyKey || existing.contentType !== validatedMedia.contentType || existing.sizeBytes !== imageFile.size) {
      return errorResponse('CONFLICT', 'The idempotency key was already used with different Story data.', 409, origin)
    }
    return jsonResponse(createStoryResponseSchema.parse({ storyId: existing.storyId, expiresAt: existing.expiresAt }), 200, origin)
  }

  const createdAt = Date.now()
  const expiresAt = createdAt + 24 * 60 * 60 * 1000
  const story = storySchema.parse({
    storyId,
    ownerId: owner.uid,
    objectKey,
    contentType: validatedMedia.contentType,
    sizeBytes: imageFile.size,
    audience: 'FRIENDS',
    createdAt,
    expiresAt,
    status: 'ACTIVE',
    cleanupStatus: 'PENDING',
    cleanupAttempts: 0,
    nextCleanupAt: expiresAt,
    idempotencyKey,
    version: 1,
  })

  try {
    await mediaStore.put(objectKey, imageFile.stream(), validatedMedia.contentType, false)
  } catch (error) {
    console.error('Story media upload failed.', {
      storyId,
      operation: 'put',
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAVAILABLE', 'Story media storage is temporarily unavailable.', 503, origin)
  }

  try {
    const created = await firestore.createStory(story)
    if (!created) {
      const raced = await firestore.getStory(storyId)
      if (!raced || raced.ownerId !== owner.uid || raced.idempotencyKey !== idempotencyKey || raced.contentType !== story.contentType || raced.sizeBytes !== story.sizeBytes) {
        return errorResponse('CONFLICT', 'The idempotency key was already used with different Story data.', 409, origin)
      }
      return jsonResponse(createStoryResponseSchema.parse({ storyId: raced.storyId, expiresAt: raced.expiresAt }), 200, origin)
    }
  } catch (error) {
    try {
      await mediaStore.delete(objectKey)
    } catch (cleanupError) {
      console.error('Failed to remove media after Story metadata failure.', {
        storyId,
        operation: 'delete',
        reason: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      })
    }
    console.error('Story metadata creation failed.', {
      storyId,
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAVAILABLE', 'Story creation is temporarily unavailable.', 503, origin)
  }

  return jsonResponse(createStoryResponseSchema.parse({ storyId, expiresAt }), 201, origin)
}

async function listStories(env: Env, viewer: AuthenticatedUser, origin: string | null, dependencies: WorkerDependencies): Promise<Response> {
  const firestore = storyStore(env, dependencies)
  const now = Date.now()
  const candidates = await firestore.listStories(50, 'ACTIVE')
  const visible = await Promise.all(candidates.map(async (story) => {
    if (story.status !== 'ACTIVE' || story.expiresAt <= now) return null
    if (!(await firestore.canViewerAccessStory(viewer.uid, story.ownerId))) return null
    const [owner, isViewed] = await Promise.all([
      firestore.getPublicProfile(story.ownerId),
      firestore.hasViewerViewedStory(viewer.uid, story.storyId),
    ])
    if (!owner) return null
    return {
      storyId: story.storyId,
      owner,
      contentType: story.contentType,
      createdAt: story.createdAt,
      expiresAt: story.expiresAt,
      isOwner: story.ownerId === viewer.uid,
      isViewed,
    }
  }))

  return jsonResponse(storiesResponseSchema.parse({
    items: visible.filter((item): item is NonNullable<typeof item> => item !== null),
  }), 200, origin)
}

async function getStoryImage(env: Env, viewer: AuthenticatedUser, storyId: string, origin: string | null, dependencies: WorkerDependencies, recordView = true): Promise<Response> {
  const firestore = storyStore(env, dependencies)
  const story = await firestore.getStory(storyId)
  if (!story) return errorResponse('NOT_FOUND', 'Story not found.', 404, origin)

  if (story.status !== 'ACTIVE' || story.expiresAt <= Date.now()) {
    return errorResponse('GONE', 'Story is no longer available.', 410, origin)
  }
  if (!(await firestore.canViewerAccessStory(viewer.uid, story.ownerId))) {
    return errorResponse('FORBIDDEN', 'Access to this Story is forbidden.', 403, origin)
  }

  let object
  try {
    object = await storyMediaStore(env, dependencies).get(story.objectKey)
  } catch (error) {
    console.error('Story media retrieval failed.', {
      storyId,
      operation: 'get',
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAVAILABLE', 'Story media is temporarily unavailable.', 503, origin)
  }
  if (!object) return errorResponse('GONE', 'Story media is no longer available.', 410, origin)

  if (recordView) {
    try {
      await firestore.recordStoryView(viewer.uid, storyId, Date.now())
    } catch (error) {
      console.error('Story view recording failed.', {
        storyId,
        viewerId: viewer.uid,
        reason: error instanceof Error ? error.message : String(error),
      })
      return errorResponse('UNAVAILABLE', 'Story view could not be recorded.', 503, origin)
    }
  }

  const headers = new Headers({
    'Content-Type': story.contentType,
    'Cache-Control': 'no-store',
  })
  if (object.contentLength !== null) headers.set('Content-Length', String(object.contentLength))
  return withCors(new Response(object.body, { headers }), origin)
}

async function reauthorizeStoryImage(env: Env, viewer: AuthenticatedUser, storyId: string, origin: string | null, dependencies: WorkerDependencies): Promise<Response> {
  const firestore = storyStore(env, dependencies)
  const story = await firestore.getStory(storyId)
  if (!story) return errorResponse('NOT_FOUND', 'Story not found.', 404, origin)
  if (story.status !== 'ACTIVE' || story.expiresAt <= Date.now()) {
    return errorResponse('GONE', 'Story is no longer available.', 410, origin)
  }
  if (!(await firestore.canViewerAccessStory(viewer.uid, story.ownerId))) {
    return errorResponse('FORBIDDEN', 'Access to this Story is forbidden.', 403, origin)
  }
  try {
    await firestore.recordStoryView(viewer.uid, storyId, Date.now())
  } catch (error) {
    console.error('Story view recording failed.', {
      storyId,
      viewerId: viewer.uid,
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('UNAVAILABLE', 'Story view could not be recorded.', 503, origin)
  }
  return withCors(new Response(null, {
    status: 204,
    headers: { 'Cache-Control': 'no-store' },
  }), origin)
}

async function deleteStory(env: Env, owner: AuthenticatedUser, storyId: string, origin: string | null): Promise<Response> {
  const firestore = createFirestoreStore(env)
  const story = await firestore.getStory(storyId)
  if (!story) return errorResponse('NOT_FOUND', 'Story not found.', 404, origin)
  if (story.ownerId !== owner.uid) return errorResponse('FORBIDDEN', 'Only the Story owner can delete it.', 403, origin)

  if (story.status === 'EXPIRED') {
    return jsonResponse(deleteStoryResponseSchema.parse({ storyId: story.storyId, status: story.status }), 200, origin)
  }

  const now = Date.now()
  const expiredStory = storySchema.parse({
    ...story,
    status: 'EXPIRED',
    cleanupStatus: 'PENDING',
    cleanupAttempts: story.cleanupAttempts + 1,
    nextCleanupAt: now,
    version: story.version + 1,
  })
  if (!(await firestore.updateStoryIfVersion(expiredStory, story.version))) {
    const current = await firestore.getStory(storyId)
    if (!current || current.ownerId !== owner.uid) return errorResponse('CONFLICT', 'The Story changed while it was being deleted.', 409, origin)
    return jsonResponse(deleteStoryResponseSchema.parse({ storyId: current.storyId, status: 'EXPIRED' }), 200, origin)
  }

  try {
    await createSupabaseMediaStore(env).delete(expiredStory.objectKey)
  } catch (error) {
    console.error('Story early-deletion cleanup failed.', {
      storyId,
      operation: 'delete',
      reason: error instanceof Error ? error.message : String(error),
    })
    return jsonResponse(deleteStoryResponseSchema.parse({ storyId, status: 'EXPIRED' }), 202, origin)
  }

  const completedStory = storySchema.parse({
    ...expiredStory,
    cleanupStatus: 'COMPLETE',
    version: expiredStory.version + 1,
  })
  if (!(await firestore.updateStoryIfVersion(completedStory, expiredStory.version))) {
    console.error('Story cleanup completed but metadata update conflicted.', { storyId })
  }
  return jsonResponse(deleteStoryResponseSchema.parse({ storyId, status: 'EXPIRED' }), 200, origin)
}

export async function cleanupStories(env: Env, now = Date.now()): Promise<void> {
  const firestore = createFirestoreStore(env)
  const [expiredByTime, explicitlyExpired] = await Promise.all([
    firestore.listStories(50, undefined, now),
    firestore.listStories(50, 'EXPIRED'),
  ])
  const candidates = new Map(expiredByTime.concat(explicitlyExpired).map((story) => [story.storyId, story]))

  for (const candidate of candidates.values()) {
    let story = candidate
    if (story.status === 'ACTIVE') {
      if (story.expiresAt > now) continue
      const pending = storySchema.parse({
        ...story,
        status: 'EXPIRED',
        cleanupStatus: 'PENDING',
        cleanupAttempts: story.cleanupAttempts + 1,
        nextCleanupAt: now,
        version: story.version + 1,
      })
      if (!(await firestore.updateStoryIfVersion(pending, story.version))) continue
      story = pending
    } else if (story.cleanupStatus === 'COMPLETE' || story.nextCleanupAt > now) {
      continue
    }

    try {
      await createSupabaseMediaStore(env).delete(story.objectKey)
    } catch (error) {
      const retryDelay = Math.min(
        storyCleanupRetryMaxMs,
        storyCleanupRetryBaseMs * 2 ** Math.min(story.cleanupAttempts - 1, 6),
      )
      const retry = storySchema.parse({ ...story, nextCleanupAt: now + retryDelay, version: story.version + 1 })
      await firestore.updateStoryIfVersion(retry, story.version)
      console.error('Story cleanup failed; retry scheduled.', {
        storyId: story.storyId,
        operation: 'delete',
        retryAt: retry.nextCleanupAt,
        reason: error instanceof Error ? error.message : String(error),
      })
      continue
    }

    const complete = storySchema.parse({
      ...story,
      cleanupStatus: 'COMPLETE',
      nextCleanupAt: now,
      version: story.version + 1,
    })
    if (!(await firestore.updateStoryIfVersion(complete, story.version))) {
      console.error('Story cleanup completed but metadata update conflicted.', { storyId: story.storyId })
    }
  }
}

async function getInbox(env: Env, user: AuthenticatedUser, origin: string | null): Promise<Response> {
  try {
    const items = await createFirestoreStore(env).listInbox(user.uid)
    return jsonResponse(inboxResponseSchema.parse({ items }), 200, origin)
  } catch (error) {
    console.error('Inbox lookup failed.', {
      userId: user.uid,
      reason: error instanceof Error ? error.message : String(error),
    })
    return errorResponse('INBOX_UNAVAILABLE', 'Your Inbox is temporarily unavailable.', 503, origin)
  }
}

export async function handleRequest(request: Request, env: Env, dependencies: WorkerDependencies = {}): Promise<Response> {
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

    const authenticateRequest = dependencies.authenticate ?? authenticate

    const pathMatch = /^\/blinks\/([^/]+)(?:\/(claim|ack|close|image))?$/.exec(url.pathname)
    const linkOperationMatch = /^\/blinks\/([^/]+)\/link\/(claim|ack|close|image)$/.exec(url.pathname)

    if (request.method === 'GET' && url.pathname === '/health') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(jsonResponse(healthResponseSchema.parse({ ok: true, userId: user.uid }), 200, origin))
    }

    if (request.method === 'POST' && url.pathname === '/blinks') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await createBlink(request, env, user, origin))
    }

    if (linkOperationMatch && ['POST', 'GET'].includes(request.method)) {
      const limited = await checkLinkRateLimit(request, env, origin)
      if (limited) return finish(withLinkPrivacy(limited, origin))
      const blinkId = linkOperationMatch[1]!
      const operation = linkOperationMatch[2]!
      if (request.method === 'GET' && operation === 'image') return finish(await getLinkImage(request, env, blinkId, origin))
      if (request.method === 'POST' && (operation === 'claim' || operation === 'ack' || operation === 'close')) {
        return finish(withLinkPrivacy(await forwardLinkTransition(request, env, blinkId, operation, origin), origin))
      }
    }

    if (request.method === 'POST' && url.pathname === '/auth/send-verification') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await sendVerificationEmail(env, user, origin, dependencies))
    }

    if (request.method === 'POST' && url.pathname === '/auth/request-password-reset') {
      return finish(await sendPasswordResetEmail(request, env, origin, dependencies))
    }

    if (request.method === 'POST' && url.pathname === '/profile/initialize') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await initializeProfile(env, user, origin, dependencies))
    }

    if (request.method === 'GET' && url.pathname === '/profile/me') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await getProfile(env, user, origin, dependencies))
    }

    if (request.method === 'GET' && url.pathname === '/profile/public/lookup') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await findPublicProfile(request, env, origin, dependencies))
    }

    const publicProfileMatch = /^\/profile\/public\/([^/]+)$/.exec(url.pathname)
    if (request.method === 'GET' && publicProfileMatch) {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await getPublicProfileByUid(env, publicProfileMatch[1], origin, dependencies))
    }

    if (request.method === 'GET' && url.pathname === '/profile/username/availability') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await usernameAvailability(request, env, user, origin, dependencies))
    }

    if (request.method === 'PATCH' && url.pathname === '/profile/username') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await updateUsername(request, env, user, origin, dependencies))
    }

    if (request.method === 'POST' && url.pathname === '/stories') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await createStory(request, env, user, origin))
    }

    if (request.method === 'GET' && url.pathname === '/stories') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await listStories(env, user, origin, dependencies))
    }

    const storyImageMatch = /^\/stories\/([^/]+)\/image$/.exec(url.pathname)
    if (request.method === 'GET' && storyImageMatch) {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await getStoryImage(env, user, storyImageMatch[1], origin, dependencies, url.searchParams.get('preload') !== '1'))
    }

    const storyAuthorizationMatch = /^\/stories\/([^/]+)\/authorize-image$/.exec(url.pathname)
    if (request.method === 'POST' && storyAuthorizationMatch) {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await reauthorizeStoryImage(env, user, storyAuthorizationMatch[1], origin, dependencies))
    }

    const storyMatch = /^\/stories\/([^/]+)$/.exec(url.pathname)
    if (request.method === 'DELETE' && storyMatch) {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await deleteStory(env, user, storyMatch[1], origin))
    }

    if (request.method === 'GET' && url.pathname === '/inbox') {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      return finish(await getInbox(env, user, origin))
    }

    const conversationMatch = /^\/conversations\/([^/]+)$/.exec(url.pathname)
    if (request.method === 'GET' && conversationMatch) {
      const user = await authenticateRequest(request, env, origin)
      if (user instanceof Response) return finish(user)
      const conversationId = decodeURIComponent(conversationMatch[1])
      const participants = conversationId.split('~')
      if (participants.length !== 2 || createConversationId(participants[0]!, participants[1]!) !== conversationId || !participants.includes(user.uid)) {
        return finish(errorResponse('INVALID_INPUT', 'The conversation identifier is invalid.', 400, origin))
      }
      const friendId = participants.find((participant) => participant !== user.uid)!
      let items
      try {
        items = await createFirestoreStore(env).listConversation(user.uid, friendId)
      } catch (error) {
        console.error('Conversation history lookup failed.', {
          reason: error instanceof Error ? error.message : String(error),
        })
        return finish(errorResponse('CONVERSATION_UNAVAILABLE', 'Conversation history is temporarily unavailable.', 503, origin))
      }
      if (items === null) return finish(errorResponse('FORBIDDEN', 'Conversations are only available between friends.', 403, origin))
      return finish(jsonResponse(conversationResponseSchema.parse({ items }), 200, origin))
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

export async function scheduled(controller: ScheduledController, env: Env): Promise<void> {
  console.log('Story cleanup scheduled.', { cron: controller.cron })
  await cleanupStories(env)
}

export default { fetch: handleRequest, scheduled }
