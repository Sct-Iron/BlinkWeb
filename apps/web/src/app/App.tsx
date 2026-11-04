import { useState } from 'react'
import type { User } from 'firebase/auth'
import { AppShell } from './AppShell'
import { AuthPanel } from '../features/auth/AuthPanel'
import { BlinkComposer } from '../features/send/BlinkComposer'
import { InboxPanel } from '../features/inbox/InboxPanel'

export function App() {
  const [user, setUser] = useState<User | null>(null)

  return (
    <AppShell>
      <main className="page-content">
        <p className="eyebrow">BlinkWeb</p>
        <h1>Ephemeral photo sharing</h1>
        <p className="intro">
          The foundation is ready. Sign in to verify the browser-to-Worker
          authentication boundary before we build the Blink lifecycle.
        </p>
        <AuthPanel onUserChange={setUser} />
        {user && <BlinkComposer user={user} />}
        {user && <InboxPanel key={user.uid} user={user} />}
      </main>
    </AppShell>
  )
}
