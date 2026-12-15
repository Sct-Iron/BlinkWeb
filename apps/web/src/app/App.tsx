import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { AppShell } from './AppShell'
import { AuthPanel } from '../features/auth/AuthPanel'
import { AuthProvider } from '../features/auth/AuthContext'
import { useAuth } from '../features/auth/useAuth'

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

  return (
    <AppShell>
      <main className="page-content">
        <p className="eyebrow">BlinkWeb</p>
        <h1>Ephemeral photo sharing</h1>
        <p className="intro">
          The foundation is ready. Sign in to verify the browser-to-Worker
          authentication boundary before we build the Blink lifecycle.
        </p>
        <AuthPanel />
        {status === 'ready' && user ? (
          <Suspense fallback={<p className="status-message" role="status">Loading your BlinkWeb workspace...</p>}>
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
    if (status === 'loading' && !user) return <div className="landing-loading" role="status">Loading BlinkWeb...</div>
    return <AuthPanel />
  }

  if (pathname === '/app') {
    if (status === 'loading' && !user) return <div className="landing-loading" role="status">Loading BlinkWeb...</div>
    return user ? <Workspace /> : <div className="landing-loading" role="status">Taking you to sign in...</div>
  }

  return <Suspense fallback={<div className="landing-loading" role="status">Loading BlinkWeb...</div>}><LandingPage /></Suspense>
}

export function App() {
  return (
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  )
}
