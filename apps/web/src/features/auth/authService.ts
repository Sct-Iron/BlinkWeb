import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth'
import { getFirebaseAuth } from './authClient'
import { requestPasswordResetEmail, sendVerificationEmail as sendVerificationEmailFromApi } from './apiClient'

function requireAuth() {
  const auth = getFirebaseAuth()
  if (!auth) throw new Error('Firebase Authentication is not configured.')
  return auth
}

export async function signInWithGoogle(): Promise<User | null> {
  const auth = requireAuth()
  try {
    const result = await signInWithPopup(auth, new GoogleAuthProvider())
    return result.user
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, new GoogleAuthProvider())
      return null
    }
    throw error
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  return (await signInWithEmailAndPassword(requireAuth(), email, password)).user
}

export async function signUpWithEmail(email: string, password: string): Promise<User> {
  const user = (await createUserWithEmailAndPassword(requireAuth(), email, password)).user
  await sendVerificationEmailFromApi(user)
  return user
}

export async function sendVerificationEmail(user: User): Promise<void> {
  await sendVerificationEmailFromApi(user)
}

export async function requestPasswordReset(email: string): Promise<void> {
  await requestPasswordResetEmail(email)
}

export async function signOutCurrentUser(): Promise<void> {
  await signOut(requireAuth())
}
