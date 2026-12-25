import {
  ackResponseSchema,
  claimResponseSchema,
  closeResponseSchema,
  createBlinkRequestSchema,
  createBlinkResponseSchema,
  healthResponseSchema,
  inboxResponseSchema,
  conversationResponseSchema,
  createConversationId,
  createStoryResponseSchema,
  deleteStoryResponseSchema,
  storiesResponseSchema,
  emailDeliveryResponseSchema,
  userProfileSchema,
  usernameAvailabilityResponseSchema,
} from '@blinkweb/shared'
import type { User } from 'firebase/auth'
import { ApiRequestError } from './api-error.ts'
export { ApiRequestError } from './api-error.ts'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8787'

export async function getHealth(user: User) {
  const token = await user.getIdToken()
  const response = await fetch(`${apiBaseUrl}/health`, {
    headers: { Authorization: `Bearer ${token}` },
  })

  if (!response.ok) {
    throw new Error(`API health check failed with status ${response.status}.`)
  }

  return healthResponseSchema.parse(await response.json())
}

export async function requestPasswordResetEmail(email: string) {
  const response = await fetch(`${apiBaseUrl}/auth/request-password-reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })

  if (!response.ok) throw new Error(`Password reset request failed with status ${response.status}.`)
  return emailDeliveryResponseSchema.parse(await response.json())
}

export async function sendVerificationEmail(user: User) {
  const token = await user.getIdToken()
  const response = await fetch(`${apiBaseUrl}/auth/send-verification`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })

  if (!response.ok) throw new Error(`Verification email request failed with status ${response.status}.`)
  return emailDeliveryResponseSchema.parse(await response.json())
}

export async function authenticatedRequest(user: User, path: string, init: RequestInit = {}) {
  const token = await user.getIdToken()
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  return fetch(`${apiBaseUrl}${path}`, { ...init, headers })
}

async function apiError(response: Response, fallback: string): Promise<ApiRequestError> {
  const requestId = response.headers.get('X-Request-ID') ?? undefined
  try {
    const body = await response.json() as { message?: unknown; code?: unknown }
    if (typeof body.message === 'string' && body.message.length > 0) {
      return new ApiRequestError(`${body.message} (HTTP ${response.status}${typeof body.code === 'string' ? `, ${body.code}` : ''}).`, response.status, typeof body.code === 'string' ? body.code : undefined, requestId)
    }
  } catch {
    // Some provider responses are not JSON. The HTTP status remains useful.
  }
  return new ApiRequestError(`${fallback} (HTTP ${response.status}).`, response.status, undefined, requestId)
}

export async function initializeProfile(user: User) {
  const response = await authenticatedRequest(user, '/profile/initialize', { method: 'POST' })
  if (!response.ok) throw await apiError(response, 'Profile initialization failed.')
  return userProfileSchema.parse(await response.json())
}

export async function getProfile(user: User, signal?: AbortSignal) {
  const response = await authenticatedRequest(user, '/profile/me', { signal })
  if (!response.ok) throw await apiError(response, 'Profile request failed.')
  return userProfileSchema.parse(await response.json())
}

export async function checkUsernameAvailability(user: User, username: string, signal?: AbortSignal) {
  const response = await authenticatedRequest(user, `/profile/username/availability?username=${encodeURIComponent(username)}`, { signal })
  if (!response.ok) throw await apiError(response, 'Username availability request failed.')
  return usernameAvailabilityResponseSchema.parse(await response.json())
}

export async function updateUsername(user: User, username: string) {
  const response = await authenticatedRequest(user, '/profile/username', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username }),
  })
  if (!response.ok) throw await apiError(response, 'Username update failed.')
  return userProfileSchema.parse(await response.json())
}

export async function createBlink(user: User, input: {
  image: File
  deliveryMode?: 'FRIEND' | 'LINK'
  recipientId?: string
  durationSeconds: number
  idempotencyKey: string
}) {
  const payload = createBlinkRequestSchema.parse({
    deliveryMode: input.deliveryMode ?? 'FRIEND',
    recipientId: input.recipientId,
    durationSeconds: input.durationSeconds,
    idempotencyKey: input.idempotencyKey,
  })
  const token = await user.getIdToken()
  const form = new FormData()
  form.set('image', input.image)
  form.set('deliveryMode', payload.deliveryMode)
  if (payload.recipientId) form.set('recipientId', payload.recipientId)
  form.set('durationSeconds', String(payload.durationSeconds))
  form.set('idempotencyKey', payload.idempotencyKey)

  const response = await fetch(`${apiBaseUrl}/blinks`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  })

  if (!response.ok) throw await apiError(response, 'Blink creation failed.')
  return createBlinkResponseSchema.parse(await response.json())
}

export async function getInbox(user: User, signal?: AbortSignal) {
  const response = await authenticatedRequest(user, '/inbox', { signal })

  if (!response.ok) throw await apiError(response, 'Inbox request failed.')
  return inboxResponseSchema.parse(await response.json())
}

export async function getConversation(user: User, friendId: string, signal?: AbortSignal) {
  const id = createConversationId(user.uid, friendId)
  const response = await authenticatedRequest(user, `/conversations/${encodeURIComponent(id)}`, { signal })
  if (!response.ok) throw await apiError(response, 'Conversation request failed.')
  return conversationResponseSchema.parse(await response.json())
}

export async function getStories(user: User, signal?: AbortSignal) {
  const response = await authenticatedRequest(user, '/stories', { signal })

  if (!response.ok) throw await apiError(response, 'Stories request failed.')
  return storiesResponseSchema.parse(await response.json())
}

export async function createStory(user: User, image: File, idempotencyKey: string) {
  const token = await user.getIdToken()
  const form = new FormData()
  form.set('image', image)
  form.set('idempotencyKey', idempotencyKey)
  const response = await fetch(`${apiBaseUrl}/stories`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })

  if (!response.ok) throw new Error(`Story creation failed with status ${response.status}.`)
  return createStoryResponseSchema.parse(await response.json())
}

export class StoryUnavailableError extends Error {
  constructor() {
    super('This Story is no longer available.')
    this.name = 'StoryUnavailableError'
  }
}

export async function getStoryImage(user: User, storyId: string, preload = false): Promise<Blob> {
  const token = await user.getIdToken()
  const preloadQuery = preload ? '?preload=1' : ''
  const response = await fetch(`${apiBaseUrl}/stories/${encodeURIComponent(storyId)}/image${preloadQuery}`, {
    headers: { Authorization: `Bearer ${token}` },
  })

  if (response.status === 404 || response.status === 410) throw new StoryUnavailableError()
  if (!response.ok) throw new Error(`Story image could not be loaded (status ${response.status}).`)
  return response.blob()
}

export async function reauthorizeStoryImage(user: User, storyId: string): Promise<void> {
  const response = await authenticatedRequest(user, `/stories/${encodeURIComponent(storyId)}/authorize-image`, { method: 'POST' })
  if (response.status === 403 || response.status === 404 || response.status === 410) {
    throw new StoryUnavailableError()
  }
  if (!response.ok) throw new Error(`Story access could not be verified (status ${response.status}).`)
}

export async function deleteStory(user: User, storyId: string) {
  const token = await user.getIdToken()
  const response = await fetch(`${apiBaseUrl}/stories/${encodeURIComponent(storyId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })

  if (!response.ok) throw new Error(`Story deletion failed with status ${response.status}.`)
  return deleteStoryResponseSchema.parse(await response.json())
}

async function getIdToken(user: User): Promise<string> {
  return user.getIdToken()
}

export async function claimBlink(user: User, blinkId: string) {
  const token = await getIdToken(user)
  const response = await fetch(`${apiBaseUrl}/blinks/${encodeURIComponent(blinkId)}/claim`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })

  if (!response.ok) throw await apiError(response, 'Blink claim failed.')
  return claimResponseSchema.parse(await response.json())
}

export async function getBlinkImage(user: User, blinkId: string, imageToken: string): Promise<Blob> {
  const token = await getIdToken(user)
  const response = await fetch(`${apiBaseUrl}/blinks/${encodeURIComponent(blinkId)}/image`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Image-Token': imageToken,
    },
  })

  if (!response.ok) throw await apiError(response, 'Blink image could not be loaded.')
  return response.blob()
}

export async function acknowledgeBlink(user: User, blinkId: string, imageToken: string) {
  const token = await getIdToken(user)
  const response = await fetch(`${apiBaseUrl}/blinks/${encodeURIComponent(blinkId)}/ack`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ imageToken }),
  })

  if (!response.ok) throw await apiError(response, 'Blink could not be opened.')
  return ackResponseSchema.parse(await response.json())
}

export async function closeBlink(user: User, blinkId: string, imageToken: string) {
  const token = await getIdToken(user)
  const response = await fetch(`${apiBaseUrl}/blinks/${encodeURIComponent(blinkId)}/close`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ imageToken }),
  })

  if (!response.ok) throw await apiError(response, 'Blink could not be closed.')
  return closeResponseSchema.parse(await response.json())
}

async function linkRequest(path: string, init: RequestInit, fallback: string): Promise<Response> {
  const response = await fetch(`${apiBaseUrl}${path}`, { ...init, referrerPolicy: 'no-referrer' })
  if (!response.ok) throw await apiError(response, fallback)
  return response
}

export async function claimLinkBlink(blinkId: string, shareToken: string) {
  const response = await linkRequest(`/blinks/${encodeURIComponent(blinkId)}/link/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shareToken }),
  }, 'Blink claim failed.')
  return claimResponseSchema.parse(await response.json())
}

export async function getLinkBlinkImage(blinkId: string, shareToken: string, imageToken: string): Promise<Blob> {
  const response = await linkRequest(`/blinks/${encodeURIComponent(blinkId)}/link/image`, {
    headers: { 'X-Blink-Share-Token': shareToken, 'X-Image-Token': imageToken },
  }, 'Blink image could not be loaded.')
  return response.blob()
}

export async function acknowledgeLinkBlink(blinkId: string, shareToken: string, imageToken: string) {
  const response = await linkRequest(`/blinks/${encodeURIComponent(blinkId)}/link/ack`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shareToken, imageToken }),
  }, 'Blink could not be opened.')
  return ackResponseSchema.parse(await response.json())
}

export async function closeLinkBlink(blinkId: string, shareToken: string, imageToken: string) {
  const response = await linkRequest(`/blinks/${encodeURIComponent(blinkId)}/link/close`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shareToken, imageToken }),
  }, 'Blink could not be closed.')
  return closeResponseSchema.parse(await response.json())
}
