import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { AuthProvider } from '../features/auth/AuthContext'
import { useAuth } from '../features/auth/useAuth'
import { LoadingScreen } from '../components/ui/LoadingScreen'

const AuthPanel = lazy(async () => {
  const module = await import('../features/auth/AuthPanel')
  return { default: module.AuthPanel }
})

const LandingPage = lazy(async () => {
  const module = await import('../features/landing/LandingPage')
  return { default: module.LandingPage }
})

const AuthenticatedContent = lazy(async () => {
  const module = await import('./AuthenticatedContent')
  return { default: module.AuthenticatedContent }
})

const BlinkLinkViewer = lazy(async () => {
  const module = await import('../features/viewer/BlinkLinkViewer')
  return { default: module.BlinkLinkViewer }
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

  if (status === 'needsUsername' && user) return <Suspense fallback={<LoadingScreen />}><AuthPanel /></Suspense>
  if (status === 'ready' && user) {
    return <Suspense fallback={<LoadingScreen />}><AuthenticatedContent key={user.uid} user={user} /></Suspense>
  }
  return <AuthPanel />
}

function AuthenticatedApp() {
  const { status, user } = useAuth()
  const { pathname, navigate } = usePathname()

  useEffect(() => {
    if (pathname === '/auth' && user && (status === 'ready' || status === 'needsUsername')) navigate('/app')
    if (pathname === '/app' && (!user || status === 'needsVerification') && status !== 'loading') navigate('/auth')
  }, [navigate, pathname, status, user])

  const blinkLinkMatch = /^\/blink\/([^/]+)\/([^/]+)$/.exec(pathname)
  if (blinkLinkMatch) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <BlinkLinkViewer blinkId={decodeURIComponent(blinkLinkMatch[1]!)} shareToken={decodeURIComponent(blinkLinkMatch[2]!)} />
      </Suspense>
    )
  }

  if (pathname === '/auth') {
    if (status === 'loading' && !user) return <LoadingScreen />
    return <Suspense fallback={<LoadingScreen />}><AuthPanel /></Suspense>
  }

  if (pathname === '/app') {
    if (status === 'loading' && !user) return <LoadingScreen />
    return user ? <Workspace /> : <LoadingScreen />
  }

  return <Suspense fallback={<LoadingScreen />}><LandingPage /></Suspense>
}

export function App() {
  return (
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  )
}
