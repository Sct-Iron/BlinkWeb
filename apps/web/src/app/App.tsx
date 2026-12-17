import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { AppShell } from './AppShell'
import { AuthPanel } from '../features/auth/AuthPanel'
import { AuthProvider } from '../features/auth/AuthContext'
import { useAuth } from '../features/auth/useAuth'
import { LoadingScreen } from '../components/ui/LoadingScreen'

const LandingPage = lazy(async () => {
  const module = await import('../features/landing/LandingPage')
  return { default: module.LandingPage }
})

const AuthenticatedContent = lazy(async () => {
  const module = await import('./AuthenticatedContent')
  return { default: module.AuthenticatedContent }
})

function usePathname() {
  const [pathname, setPathname] = useState(() => window.location.pathname)

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigate = useCallback((nextPath: string) => {
    window.history.pushState({}, '', nextPath)
    setPathname(nextPath)
  }, [])

  return { pathname, navigate }
}

function Workspace() {
  const { status, user } = useAuth()

  // Username setup is a full-screen auth experience. Keep it outside the
  // workspace's 720px page-content container so its layout can use the viewport.
  if (status === 'needsUsername' && user) return <AuthPanel />

  return (
    <AppShell>
      <main className="page-content">
        <AuthPanel />
        {status === 'ready' && user ? (
          <Suspense fallback={<p className="status-message" role="status">Loading your workspace...</p>}>
            <AuthenticatedContent key={user.uid} user={user} />
          </Suspense>
        ) : null}
      </main>
    </AppShell>
  )
}

function AuthenticatedApp() {
  const { status, user } = useAuth()
  const { pathname, navigate } = usePathname()

  useEffect(() => {
    if (pathname === '/auth' && user && (status === 'ready' || status === 'needsUsername')) navigate('/app')
    if (pathname === '/app' && (!user || status === 'needsVerification') && status !== 'loading') navigate('/auth')
  }, [navigate, pathname, status, user])

  if (pathname === '/auth') {
    if (status === 'loading' && !user) return <LoadingScreen label="Restoring your session" />
    return <AuthPanel />
  }

  if (pathname === '/app') {
    if (status === 'loading' && !user) return <LoadingScreen label="Restoring your session" />
    return user ? <Workspace /> : <LoadingScreen label="Taking you to sign in" />
  }

  return <Suspense fallback={<LoadingScreen label="Loading BlinkWeb" />}><LandingPage /></Suspense>
}

export function App() {
  return (
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  )
}
