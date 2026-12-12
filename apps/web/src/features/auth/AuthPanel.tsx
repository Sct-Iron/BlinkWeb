import { lazy, Suspense, useState } from 'react'
import { isFirebaseConfigured } from './authClient'
import { useAuth } from './useAuth'
import { mapAuthError } from './authErrors'
import { requestPasswordReset, signInWithEmail, signInWithGoogle, signUpWithEmail } from './authService'

const UsernameSetup = lazy(async () => {
  const module = await import('./UsernameSetup')
  return { default: module.UsernameSetup }
})

export function AuthPanel() {
  const { status, user, profile, error, signOut } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [isSignUp, setIsSignUp] = useState(false)

  async function run(action: () => Promise<unknown>, successMessage?: string) {
    setIsBusy(true)
    setMessage('')
    try {
      await action()
      if (successMessage) setMessage(successMessage)
    } catch (caughtError) {
      setMessage(mapAuthError(caughtError).message)
    } finally {
      setIsBusy(false)
    }
  }

  if (!isFirebaseConfigured()) {
    return <p className="status-message">Copy `.env.example` to `.env` and add Firebase configuration.</p>
  }

  if (status === 'loading' && !user) return <p className="status-message">Restoring your session...</p>

  if (user) {
    if (status === 'needsUsername') {
      return (
        <Suspense fallback={<p className="status-message" role="status">Loading profile setup...</p>}>
          <UsernameSetup user={user} onSignOut={signOut} />
        </Suspense>
      )
    }

    return (
      <div className="auth-panel">
        <p className="status-message">Signed in as {status === 'ready' && profile ? `@${profile.username}` : user.email ?? 'your account'}.</p>
        {error && <p className="status-message" role="alert">{error}</p>}
        <button type="button" onClick={() => void run(signOut)} disabled={isBusy}>
          Sign out
        </button>
      </div>
    )
  }

  return (
    <div className="auth-panel">
      <button type="button" onClick={() => void run(signInWithGoogle)} disabled={isBusy}>
        {isBusy ? 'Signing in...' : 'Continue with Google'}
      </button>
      <p className="auth-divider">or use email</p>
      <form onSubmit={(event) => {
        event.preventDefault()
        void run(() => isSignUp ? signUpWithEmail(email, password) : signInWithEmail(email, password))
      }}>
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Password
          <input type="password" minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <button type="submit" disabled={isBusy}>
          {isBusy ? 'Working...' : isSignUp ? 'Create email account' : 'Sign in with email'}
        </button>
      </form>
      <div className="auth-links">
        <button type="button" onClick={() => setIsSignUp((value) => !value)} disabled={isBusy}>
          {isSignUp ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </button>
        {!isSignUp && (
          <button type="button" onClick={() => void run(() => requestPasswordReset(email), 'If an account exists, a reset email was sent.')} disabled={isBusy || !email}>
            Reset password
          </button>
        )}
      </div>
      {message && <p className="status-message" role="status">{message}</p>}
    </div>
  )
}
