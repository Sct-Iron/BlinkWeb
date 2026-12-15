import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth'
import { getFirebaseAuth } from './authClient'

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
  return (await createUserWithEmailAndPassword(requireAuth(), email, password)).user
}

export async function sendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user)
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(requireAuth(), email)
}

export async function signOutCurrentUser(): Promise<void> {
  await signOut(requireAuth())
}
