import { AppShell } from './AppShell'
import { AuthPanel } from '../features/auth/AuthPanel'
import { AuthProvider } from '../features/auth/AuthContext'
import { useAuth } from '../features/auth/useAuth'
import { BlinkComposer } from '../features/send/BlinkComposer'
import { InboxPanel } from '../features/inbox/InboxPanel'
import { RelationshipPanel } from '../features/friends/RelationshipPanel'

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
        {status === 'ready' && user && <BlinkComposer user={user} />}
        {status === 'ready' && user && <RelationshipPanel key={user.uid} user={user} />}
        {status === 'ready' && user && <InboxPanel key={user.uid} user={user} />}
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
