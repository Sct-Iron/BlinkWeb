import type { User } from 'firebase/auth'
import { usernameClaimSchema } from '@blinkweb/shared'
import { publicProfileResultSchema } from '@blinkweb/shared'

export interface UsernameSearchResult {
  uid: string
  username: string
  displayName: string
  photoURL: string | null
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8787'

async function publicProfileRequest(user: User, path: string, signal?: AbortSignal): Promise<UsernameSearchResult | null> {
  const token = await user.getIdToken()
  const response = await fetch(`${apiBaseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Public profile request failed with status ${response.status}.`)
  return publicProfileResultSchema.parse(await response.json())
}

/**
 * Looks up one normalized username without using a collection query.
 * A missing reservation, missing profile, or inconsistent pair is treated as not found.
 */
export async function findUserByUsername(user: User, rawUsername: string): Promise<UsernameSearchResult | null> {
  const parsed = usernameClaimSchema.safeParse({ username: rawUsername })
  if (!parsed.success) return null

  const username = parsed.data.username
  return publicProfileRequest(user, `/profile/public/lookup?username=${encodeURIComponent(username)}`)
}

export async function getPublicProfileByUid(user: User, uid: string, signal?: AbortSignal): Promise<UsernameSearchResult | null> {
  if (!uid) return null
  return publicProfileRequest(user, `/profile/public/${encodeURIComponent(uid)}`, signal)
}
