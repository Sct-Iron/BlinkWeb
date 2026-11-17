import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { usernameClaimSchema, normalizeUsername } from '@blinkweb/shared'
import { getFirestoreDb } from './firestoreClient'

export type IdentityServiceErrorCode =
  | 'INVALID_USERNAME'
  | 'USERNAME_TAKEN'
  | 'PROFILE_EXISTS'
  | 'UNAVAILABLE'
  | 'SELF_REQUEST'
  | 'ALREADY_FRIENDS'
  | 'REQUEST_EXISTS'
  | 'REQUEST_NOT_FOUND'
  | 'FORBIDDEN'
  | 'BLOCKED'

export class IdentityServiceError extends Error {
  readonly code: IdentityServiceErrorCode

  constructor(code: IdentityServiceErrorCode, message: string) {
    super(message)
    this.name = 'IdentityServiceError'
    this.code = code
  }
}

function requireFirestore() {
  const firestore = getFirestoreDb()
  if (!firestore) throw new IdentityServiceError('UNAVAILABLE', 'Firestore is not configured.')
  return firestore
}

function publicDisplayName(user: User): string {
  const displayName = user.displayName?.trim()
  return (displayName && displayName.length > 0 ? displayName : 'BlinkWeb user').slice(0, 80)
}

function publicPhotoUrl(user: User): string | null {
  if (!user.photoURL) return null
  try {
    const url = new URL(user.photoURL)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

export async function isUsernameAvailable(rawUsername: string): Promise<boolean> {
  const parsed = usernameClaimSchema.safeParse({ username: rawUsername })
  if (!parsed.success) return false

  const usernameRef = doc(requireFirestore(), 'usernames', parsed.data.username)
  const snapshot = await getDoc(usernameRef)
  return !snapshot.exists()
}

export async function claimUsername(user: User, rawUsername: string): Promise<string> {
  const parsed = usernameClaimSchema.safeParse({ username: rawUsername })
  if (!parsed.success) {
    throw new IdentityServiceError('INVALID_USERNAME', 'Choose a valid username.')
  }

  const username = normalizeUsername(parsed.data.username)
  const firestore = requireFirestore()
  const profileRef = doc(firestore, 'users', user.uid)
  const usernameRef = doc(firestore, 'usernames', username)

  await runTransaction(firestore, async (transaction) => {
    const profileSnapshot = await transaction.get(profileRef)
    const usernameSnapshot = await transaction.get(usernameRef)

    if (profileSnapshot.exists()) {
      throw new IdentityServiceError('PROFILE_EXISTS', 'This account already has a profile.')
    }
    if (usernameSnapshot.exists()) {
      throw new IdentityServiceError('USERNAME_TAKEN', 'That username is already taken.')
    }

    const createdAt = serverTimestamp()
    transaction.set(profileRef, {
      username,
      displayName: publicDisplayName(user),
      photoURL: publicPhotoUrl(user),
      createdAt,
    })
    transaction.set(usernameRef, {
      uid: user.uid,
      createdAt,
    })
  })

  return username
}
