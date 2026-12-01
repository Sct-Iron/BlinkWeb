import { AppShell } from './AppShell'
import { AuthenticatedContent } from './AuthenticatedContent'
import { AuthPanel } from '../features/auth/AuthPanel'
import { AuthProvider } from '../features/auth/AuthContext'
import { useAuth } from '../features/auth/useAuth'

function AuthenticatedApp() {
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
          <AuthenticatedContent key={user.uid} user={user} />
        ) : null}
      </main>
    </AppShell>
  )
}

export function App() {
  return (
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  )
}
