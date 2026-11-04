import { createBlinkRequestSchema, createBlinkResponseSchema, healthResponseSchema, inboxResponseSchema } from '@blinkweb/shared'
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
