import { AppShell } from './AppShell'
import { AuthPanel } from '../features/auth/AuthPanel'

export function App() {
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
      </main>
    </AppShell>
  )
}
