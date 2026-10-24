import { AppShell } from './AppShell'

export function App() {
  return (
    <AppShell>
      <main className="page-content">
        <p className="eyebrow">BlinkWeb</p>
        <h1>Ephemeral photo sharing</h1>
        <p className="intro">
          The application foundation is ready. Authentication, the camera, and
          the server-authoritative Blink lifecycle will be added in sequence.
        </p>
      </main>
    </AppShell>
  )
}
