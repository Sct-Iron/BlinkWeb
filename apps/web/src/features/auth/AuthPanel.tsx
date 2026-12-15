import { lazy, Suspense, useId, useState, type FormEvent } from 'react'
import { BlinkLogo } from '../landing/BlinkLogo'
import { isFirebaseConfigured } from './authClient'
import { useAuth } from './useAuth'
import { mapAuthError } from './authErrors'
import { requestPasswordReset, signInWithEmail, signInWithGoogle, signUpWithEmail } from './authService'

const UsernameSetup = lazy(async () => {
  const module = await import('./UsernameSetup')
  return { default: module.UsernameSetup }
})

type AuthMode = 'signin' | 'signup' | 'reset'

const copy: Record<AuthMode, { title: string; subtitle: string; action: string }> = {
  signin: { title: 'Welcome back', subtitle: 'Sign in to share a moment with your friends.', action: 'Sign in' },
  signup: { title: 'Create your account', subtitle: 'Start sharing photos that do not stick around.', action: 'Create account' },
  reset: { title: 'Reset your password', subtitle: 'We will email you a link to choose a new one.', action: 'Send reset link' },
}

export function AuthPanel() {
  const { status, user, profile, error, signOut } = useAuth()
  const id = useId()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [mode, setMode] = useState<AuthMode>('signin')
  const [showPassword, setShowPassword] = useState(false)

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

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode)
    setMessage('')
    setShowPassword(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const normalizedEmail = email.trim()
    if (mode === 'reset') {
      void run(() => requestPasswordReset(normalizedEmail), 'If an account exists, a reset email was sent.')
      return
    }
    void run(() => mode === 'signup'
      ? signUpWithEmail(normalizedEmail, password)
      : signInWithEmail(normalizedEmail, password))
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
        <button type="button" onClick={() => void run(signOut)} disabled={isBusy}>Sign out</button>
      </div>
    )
  }

  const currentCopy = copy[mode]
  const authMessage = message || error

  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <BlinkLogo />
        <div className="auth-aside-body">
          <p className="auth-overline">Share moments, not permanent copies</p>
          <h2>Some moments are better left <span>fleeting.</span></h2>
          <p>Send a photo, choose how long it can be viewed, and let it go. Recipients can open a Blink in their browser without an account.</p>
        </div>
        <div className="auth-ticket" aria-hidden="true">
          <span>FROM MAYA</span>
          <strong>A Blink is waiting</strong>
          <small>View once · 15 seconds</small>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-mobile-logo"><BlinkLogo /></div>
        <div className="auth-card">
          {mode !== 'reset' && (
            <div className="auth-tabs" role="tablist" aria-label="Account">
              <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => switchMode('signin')}>Sign in</button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => switchMode('signup')}>Create account</button>
            </div>
          )}

          <h1>{currentCopy.title}</h1>
          <p className="auth-sub">{currentCopy.subtitle}</p>

          {authMessage && <p className="auth-alert" role="alert">{authMessage}</p>}

          {mode !== 'reset' && (
            <>
              <button type="button" className="auth-google" disabled={isBusy} onClick={() => void run(signInWithGoogle)}>
                {isBusy ? 'One moment...' : 'Continue with Google'}
              </button>
              <div className="auth-divider"><span>or use email</span></div>
            </>
          )}

          <form onSubmit={submit}>
            <div className="auth-field">
              <label htmlFor={`${id}-email`}>Email</label>
              <input id={`${id}-email`} type="email" autoComplete="email" inputMode="email" required placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} />
            </div>

            {mode !== 'reset' && (
              <div className="auth-field">
                <div className="auth-label-row">
                  <label htmlFor={`${id}-password`}>Password</label>
                  {mode === 'signin' && <button type="button" className="auth-link" onClick={() => switchMode('reset')}>Forgot password?</button>}
                </div>
                <div className="auth-password">
                  <input id={`${id}-password`} type={showPassword ? 'text' : 'password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={mode === 'signup' ? 8 : undefined} value={password} onChange={(event) => setPassword(event.target.value)} />
                  <button type="button" className="auth-toggle" aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button>
                </div>
                {mode === 'signup' && <p className="auth-hint">At least 8 characters.</p>}
              </div>
            )}

            <button type="submit" className="auth-submit" disabled={isBusy}>{isBusy ? 'One moment...' : currentCopy.action}</button>
          </form>

          {mode === 'reset' && <button type="button" className="auth-link auth-back" onClick={() => switchMode('signin')}>← Back to sign in</button>}
          {mode === 'signup' && <p className="auth-fine">Next, you will choose a unique username.</p>}
        </div>
        <p className="auth-fine auth-privacy">Temporary sharing controls availability. It cannot prevent screenshots or external copies.</p>
      </main>
    </div>
  )
}
