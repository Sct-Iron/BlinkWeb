import { doc, onSnapshot, type Unsubscribe } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { getFirestoreDb } from './firestoreClient'

export interface BootstrapProfile {
  username: string
}

function parseProfile(value: unknown): BootstrapProfile | null {
  if (!value || typeof value !== 'object') return null
  const profile = value as Record<string, unknown>
  if (typeof profile.username !== 'string' || profile.username.trim().length === 0) return null
  return {
    username: profile.username,
  }
}

export function subscribeToProfile(user: User, onProfile: (profile: BootstrapProfile | null) => void, onError: (error: Error) => void): Unsubscribe {
  const firestore = getFirestoreDb()
  if (!firestore) throw new Error('Firestore is not configured.')
  return onSnapshot(
    doc(firestore, 'users', user.uid),
    (snapshot) => onProfile(snapshot.exists() ? parseProfile(snapshot.data()) : null),
    (error) => onError(error),
  )
}
