import { healthResponseSchema } from '@blinkweb/shared'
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
