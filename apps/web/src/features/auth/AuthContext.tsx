import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { getFirebaseAuth, isFirebaseConfigured } from './authClient'
import { subscribeToProfile, type BootstrapProfile } from './profileService'
import { signOutCurrentUser } from './authService'
import { AuthContext, type AuthContextValue, type AuthStatus } from './authState'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => isFirebaseConfigured() ? 'loading' : 'signedOut')
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<BootstrapProfile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isFirebaseConfigured()) {
      return undefined
    }
    const auth = getFirebaseAuth()
    if (!auth) return undefined

    const profileUnsubscribeRef = { current: undefined as (() => void) | undefined }
    const unsubscribeAuth = onAuthStateChanged(auth, (nextUser) => {
      profileUnsubscribeRef.current?.()
      profileUnsubscribeRef.current = undefined
      setError(null)
      setUser(nextUser)
      setProfile(null)
      if (!nextUser) {
        setStatus('signedOut')
        return
      }
      setStatus('loading')
      try {
        profileUnsubscribeRef.current = subscribeToProfile(
          nextUser,
          (nextProfile) => {
            setProfile(nextProfile)
            setStatus(nextProfile ? 'ready' : 'needsUsername')
          },
          (profileError) => {
            setError('Your account profile could not be loaded. Check your connection and try again.')
            console.error('Profile bootstrap failed.', { reason: profileError.message })
          },
        )
      } catch (profileError) {
        setError(profileError instanceof Error ? profileError.message : 'Firestore is not configured.')
      }
    })
    return () => {
      profileUnsubscribeRef.current?.()
      unsubscribeAuth()
    }
  }, [])

  const signOut = useCallback(async () => {
    setStatus('signedOut')
    setUser(null)
    setProfile(null)
    setError(null)
    await signOutCurrentUser()
  }, [])

  const value = useMemo<AuthContextValue>(() => ({ status, user, profile, error, signOut }), [error, profile, signOut, status, user])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
