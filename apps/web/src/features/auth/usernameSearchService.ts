import { doc, getDoc } from 'firebase/firestore'
import { usernameClaimSchema } from '@blinkweb/shared'
import { getFirestoreDb } from './firestoreClient'
import { IdentityServiceError } from './identityService'

export interface UsernameSearchResult {
  uid: string
  username: string
  displayName: string
  photoURL: string | null
}

function requireFirestore() {
  const firestore = getFirestoreDb()
  if (!firestore) throw new IdentityServiceError('UNAVAILABLE', 'Firestore is not configured.')
  return firestore
}

function parseUsernameReservation(value: unknown): { uid: string } | null {
  if (!value || typeof value !== 'object') return null
  const reservation = value as Record<string, unknown>
  return typeof reservation.uid === 'string' && reservation.uid.length > 0
    ? { uid: reservation.uid }
    : null
}

function parsePublicProfile(value: unknown, uid: string, expectedUsername?: string): UsernameSearchResult | null {
  if (!value || typeof value !== 'object') return null
  const profile = value as Record<string, unknown>
  if (typeof profile.username !== 'string') return null
  const parsedUsername = usernameClaimSchema.safeParse({ username: profile.username })
  if (!parsedUsername.success || (expectedUsername && parsedUsername.data.username !== expectedUsername)) return null
  if (typeof profile.displayName !== 'string' || profile.displayName.length === 0) return null
  if (profile.photoURL !== null && typeof profile.photoURL !== 'string') return null

  return {
    uid,
    username: parsedUsername.data.username,
    displayName: profile.displayName,
    photoURL: profile.photoURL,
  }
}

/**
 * Looks up one normalized username without using a collection query.
 * A missing reservation, missing profile, or inconsistent pair is treated as not found.
 */
export async function findUserByUsername(rawUsername: string): Promise<UsernameSearchResult | null> {
  const parsed = usernameClaimSchema.safeParse({ username: rawUsername })
  if (!parsed.success) return null

  const firestore = requireFirestore()
  const username = parsed.data.username
  const reservationSnapshot = await getDoc(doc(firestore, 'usernames', username))
  if (!reservationSnapshot.exists()) return null

  const reservation = parseUsernameReservation(reservationSnapshot.data())
  if (!reservation) return null

  const profileSnapshot = await getDoc(doc(firestore, 'users', reservation.uid))
  if (!profileSnapshot.exists()) return null

  return parsePublicProfile(profileSnapshot.data(), reservation.uid, username)
}

export async function getPublicProfileByUid(uid: string): Promise<UsernameSearchResult | null> {
  if (!uid) return null
  const snapshot = await getDoc(doc(requireFirestore(), 'users', uid))
  return snapshot.exists() ? parsePublicProfile(snapshot.data(), uid) : null
}
