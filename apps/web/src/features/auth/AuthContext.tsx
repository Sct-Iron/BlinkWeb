import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { onAuthStateChanged, reload, type User } from 'firebase/auth'
import { getFirebaseAuth, isFirebaseConfigured } from './authClient'
import type { BootstrapProfile } from './profileService'
import { AuthContext, type AuthContextValue, type AuthStatus } from './authState'
import { queryClient } from '../../app/queryClient'
import { clearCachedStoryMediaForUser } from '../stories/storyMediaCache'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => isFirebaseConfigured() ? 'loading' : 'signedOut')
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<BootstrapProfile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const sessionVersionRef = useRef(0)
  const signOutRequestedRef = useRef(false)
  const previousUidRef = useRef<string | null>(null)

  const refreshProfile = useCallback(async () => {
    const currentUser = getFirebaseAuth()?.currentUser
    if (!currentUser) return
    const sessionVersion = sessionVersionRef.current
    setError(null)
    setStatus('loading')
    try {
      const { initializeProfile } = await import('./apiClient')
      const nextProfile = await initializeProfile(currentUser)
      if (sessionVersion !== sessionVersionRef.current) return
      const bootstrap: BootstrapProfile | null = nextProfile.username
        ? { username: nextProfile.username }
        : null
      setProfile(bootstrap)
      setError(null)
      setStatus(bootstrap ? 'ready' : 'needsUsername')
    } catch (profileError: unknown) {
      if (sessionVersion !== sessionVersionRef.current) return
      setError('Your account profile could not be loaded. Check your connection and try again.')
      setStatus('profileError')
      console.error('Profile refresh failed.', { reason: profileError instanceof Error ? profileError.message : String(profileError) })
      throw profileError
    }
  }, [])

  useEffect(() => {
    if (!isFirebaseConfigured()) {
      return undefined
    }
    const auth = getFirebaseAuth()
    if (!auth) return undefined

    const unsubscribeAuth = onAuthStateChanged(auth, (nextUser) => {
      if (signOutRequestedRef.current && nextUser) return
      const previousUid = previousUidRef.current
      const nextUid = nextUser?.uid ?? null
      if (previousUid && previousUid !== nextUid) void clearCachedStoryMediaForUser(previousUid)
      previousUidRef.current = nextUid
      if (!nextUser) signOutRequestedRef.current = false
      if (!nextUser) queryClient.clear()
      const sessionVersion = sessionVersionRef.current + 1
      sessionVersionRef.current = sessionVersion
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
      void import('./apiClient').then(({ initializeProfile }) => initializeProfile(nextUser)).then((nextProfile) => {
        if (sessionVersion !== sessionVersionRef.current) return
        const bootstrap: BootstrapProfile | null = nextProfile.username
          ? { username: nextProfile.username }
          : null
        setProfile(bootstrap)
        setStatus(bootstrap ? 'ready' : 'needsUsername')
      }).catch((profileError: unknown) => {
        if (sessionVersion !== sessionVersionRef.current) return
        setError('Your account profile could not be loaded. Check your connection and try again.')
        setStatus('profileError')
        console.error('Profile bootstrap failed.', { reason: profileError instanceof Error ? profileError.message : String(profileError) })
      })
    })
    return () => {
      sessionVersionRef.current += 1
      unsubscribeAuth()
    }
  }, [])

  const signOut = useCallback(async () => {
    signOutRequestedRef.current = true
    sessionVersionRef.current += 1
    setStatus('signedOut')
    setUser(null)
    setProfile(null)
    setError(null)
    queryClient.clear()
    if (user) void clearCachedStoryMediaForUser(user.uid)
    const { signOutCurrentUser } = await import('./authService')
    await signOutCurrentUser()
  }, [user])

  const refreshVerification = useCallback(async () => {
    const auth = getFirebaseAuth()
    if (!auth?.currentUser) return false

    await reload(auth.currentUser)
    const refreshedUser = auth.currentUser
    if (!refreshedUser || !refreshedUser.emailVerified) return false

    const sessionVersion = sessionVersionRef.current + 1
    sessionVersionRef.current = sessionVersion
    setUser(refreshedUser)
    setProfile(null)
    setError(null)
    setStatus('loading')
    void import('./apiClient').then(({ initializeProfile }) => initializeProfile(refreshedUser)).then((nextProfile) => {
      if (sessionVersion !== sessionVersionRef.current) return
      const bootstrap: BootstrapProfile | null = nextProfile.username
        ? { username: nextProfile.username }
        : null
      setProfile(bootstrap)
      setStatus(bootstrap ? 'ready' : 'needsUsername')
    }).catch(() => {
      if (sessionVersion === sessionVersionRef.current) {
        setError('Your account profile could not be loaded. Check your connection and try again.')
        setStatus('profileError')
      }
    })
    return true
  }, [])

  const value = useMemo<AuthContextValue>(() => ({ status, user, profile, error, signOut, refreshVerification, refreshProfile }), [error, profile, refreshProfile, refreshVerification, signOut, status, user])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
