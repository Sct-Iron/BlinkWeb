import {
  ackResponseSchema,
  claimResponseSchema,
  closeResponseSchema,
  createBlinkRequestSchema,
  createBlinkResponseSchema,
  healthResponseSchema,
  inboxResponseSchema,
  createStoryResponseSchema,
  deleteStoryResponseSchema,
  storiesResponseSchema,
  emailDeliveryResponseSchema,
} from '@blinkweb/shared'
import type { User } from 'firebase/auth'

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

export async function createBlink(user: User, input: {
  image: File
  recipientId: string
  durationSeconds: number
  idempotencyKey: string
}) {
  const payload = createBlinkRequestSchema.parse({
    recipientId: input.recipientId,
    durationSeconds: input.durationSeconds,
    idempotencyKey: input.idempotencyKey,
  })
  const token = await user.getIdToken()
  const form = new FormData()
  form.set('image', input.image)
  form.set('recipientId', payload.recipientId)
  form.set('durationSeconds', String(payload.durationSeconds))
  form.set('idempotencyKey', payload.idempotencyKey)

  const response = await fetch(`${apiBaseUrl}/blinks`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })

  if (!response.ok) throw new Error(`Blink creation failed with status ${response.status}.`)
  return createBlinkResponseSchema.parse(await response.json())
}

export async function getInbox(user: User) {
  const token = await user.getIdToken()
  const response = await fetch(`${apiBaseUrl}/inbox`, {
    headers: { Authorization: `Bearer ${token}` },
  })

  if (!response.ok) throw new Error(`Inbox request failed with status ${response.status}.`)
  return inboxResponseSchema.parse(await response.json())
}

export async function getStories(user: User) {
  const token = await user.getIdToken()
  const response = await fetch(`${apiBaseUrl}/stories`, {
    headers: { Authorization: `Bearer ${token}` },
  })

  if (!response.ok) throw new Error(`Stories request failed with status ${response.status}.`)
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

export async function getStoryImage(user: User, storyId: string): Promise<Blob> {
  const token = await user.getIdToken()
  const response = await fetch(`${apiBaseUrl}/stories/${encodeURIComponent(storyId)}/image`, {
    headers: { Authorization: `Bearer ${token}` },
  })

  if (!response.ok) throw new Error(`Story image could not be loaded (status ${response.status}).`)
  return response.blob()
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

  if (!response.ok) throw new Error(`Blink claim failed with status ${response.status}.`)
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

  if (!response.ok) throw new Error(`Blink image could not be loaded (status ${response.status}).`)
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

  if (!response.ok) throw new Error(`Blink could not be opened (status ${response.status}).`)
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

  if (!response.ok) throw new Error(`Blink could not be closed (status ${response.status}).`)
  return closeResponseSchema.parse(await response.json())
}
