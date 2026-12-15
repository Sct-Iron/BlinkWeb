import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { onAuthStateChanged, reload, type User } from 'firebase/auth'
import { getFirebaseAuth, isFirebaseConfigured } from './authClient'
import type { BootstrapProfile } from './profileService'
import { signOutCurrentUser } from './authService'
import { AuthContext, type AuthContextValue, type AuthStatus } from './authState'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => isFirebaseConfigured() ? 'loading' : 'signedOut')
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<BootstrapProfile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const profileUnsubscribeRef = useRef<(() => void) | undefined>(undefined)
  const sessionVersionRef = useRef(0)
  const signOutRequestedRef = useRef(false)

  useEffect(() => {
    if (!isFirebaseConfigured()) {
      return undefined
    }
    const auth = getFirebaseAuth()
    if (!auth) return undefined

    const unsubscribeAuth = onAuthStateChanged(auth, (nextUser) => {
      if (signOutRequestedRef.current && nextUser) return
      if (!nextUser) signOutRequestedRef.current = false
      const sessionVersion = sessionVersionRef.current + 1
      sessionVersionRef.current = sessionVersion
      profileUnsubscribeRef.current?.()
      profileUnsubscribeRef.current = undefined
      setError(null)
      setUser(nextUser)
      setProfile(null)
      if (!nextUser) {
        setStatus('signedOut')
        return
      }
      if (nextUser.providerData.some((provider) => provider.providerId === 'password') && !nextUser.emailVerified) {
        setStatus('needsVerification')
        return
      }
      setStatus('loading')
      void import('./profileService').then(({ subscribeToProfile }) => {
        if (sessionVersion !== sessionVersionRef.current) return
        profileUnsubscribeRef.current = subscribeToProfile(
          nextUser,
          (nextProfile) => {
            if (sessionVersion !== sessionVersionRef.current) return
            setProfile(nextProfile)
            setStatus(nextProfile ? 'ready' : 'needsUsername')
          },
          (profileError) => {
            if (sessionVersion !== sessionVersionRef.current) return
            setError('Your account profile could not be loaded. Check your connection and try again.')
            console.error('Profile bootstrap failed.', { reason: profileError.message })
          },
        )
      }).catch((profileError: unknown) => {
        if (sessionVersion !== sessionVersionRef.current) return
        setError(profileError instanceof Error ? profileError.message : 'Firestore is not configured.')
      })
    })
    return () => {
      sessionVersionRef.current += 1
      profileUnsubscribeRef.current?.()
      profileUnsubscribeRef.current = undefined
      unsubscribeAuth()
    }
  }, [])

  const signOut = useCallback(async () => {
    signOutRequestedRef.current = true
    sessionVersionRef.current += 1
    profileUnsubscribeRef.current?.()
    profileUnsubscribeRef.current = undefined
    setStatus('signedOut')
    setUser(null)
    setProfile(null)
    setError(null)
    await signOutCurrentUser()
  }, [])

  const refreshVerification = useCallback(async () => {
    const auth = getFirebaseAuth()
    if (!auth?.currentUser) return false

    await reload(auth.currentUser)
    const refreshedUser = auth.currentUser
    if (!refreshedUser || !refreshedUser.emailVerified) return false

    const sessionVersion = sessionVersionRef.current + 1
    sessionVersionRef.current = sessionVersion
    profileUnsubscribeRef.current?.()
    profileUnsubscribeRef.current = undefined
    setUser(refreshedUser)
    setProfile(null)
    setError(null)
    setStatus('loading')
    void import('./profileService').then(({ subscribeToProfile }) => {
      if (sessionVersion !== sessionVersionRef.current) return
      profileUnsubscribeRef.current = subscribeToProfile(
        refreshedUser,
        (nextProfile) => {
          if (sessionVersion !== sessionVersionRef.current) return
          setProfile(nextProfile)
          setStatus(nextProfile ? 'ready' : 'needsUsername')
        },
        () => {
          if (sessionVersion === sessionVersionRef.current) setError('Your account profile could not be loaded. Check your connection and try again.')
        },
      )
    })
    return true
  }, [])

  const value = useMemo<AuthContextValue>(() => ({ status, user, profile, error, signOut, refreshVerification }), [error, profile, refreshVerification, signOut, status, user])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
