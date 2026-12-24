import { lazy, Suspense, useId, useState, type FormEvent } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Eye, EyeOff } from 'lucide-react'
import { BlinkLogo } from '../landing/BlinkLogo'
import { isFirebaseConfigured } from './authClient'
import { useAuth } from './useAuth'
import { mapAuthError } from './authErrors'
import { requestPasswordReset, sendVerificationEmail, signInWithEmail, signInWithGoogle, signUpWithEmail } from './authService'
import { LoadingScreen } from '../../components/ui/LoadingScreen'

const UsernameSetup = lazy(async () => {
  const module = await import('./UsernameSetup')
  return { default: module.UsernameSetup }
})

type AuthMode = 'signin' | 'signup' | 'reset'

function ProfileRecovery({
  user,
  message,
  isBusy,
  onRetry,
  onSignOut,
}: {
  user: NonNullable<ReturnType<typeof useAuth>['user']>
  message: string
  isBusy: boolean
  onRetry: () => void
  onSignOut: () => void
}) {
  return (
    <div className="auth-page">
      <div className="auth-dots" aria-hidden="true" />
      <div className="auth-slab auth-slab-deep" aria-hidden="true" />
      <div className="auth-slab auth-slab-bright" aria-hidden="true" />
      <div className="auth-badge"><BlinkLogo /></div>
      <main className="auth-stage">
        <div className="auth-art" aria-hidden="true">
          <p className="auth-art-line">Back</p>
          <p className="auth-art-line auth-art-line-2">soon</p>
        </div>
        <div className="auth-card-wrap">
          <section className="auth-card" role="alert">
            <h1>One moment</h1>
            <p className="auth-sub">We signed you in, but could not finish loading your Blink profile.</p>
            <p className="auth-alert">{message}</p>
            <button type="button" className="auth-submit" disabled={isBusy} onClick={onRetry}>
              <span>{isBusy ? 'Trying again...' : 'Try again'}</span>
            </button>
            <button type="button" className="auth-link auth-back" disabled={isBusy} onClick={onSignOut}>
              Sign out and use a different account
            </button>
            <p className="auth-fine">Signed in as {user.email ?? 'your account'}.</p>
          </section>
        </div>
      </main>
    </div>
  )
}

const copy: Record<AuthMode, { title: string; subtitle: string; action: string; art: [string, string] }> = {
  signin: { title: 'Welcome back', subtitle: 'Sign in to share a moment with your friends.', action: 'Sign in', art: ['Welcome', 'back'] },
  signup: { title: 'Create your account', subtitle: 'Start sharing photos that do not stick around.', action: 'Create account', art: ['Join the', 'moment'] },
  reset: { title: 'Reset your password', subtitle: 'We will email you a link to choose a new one.', action: 'Send reset link', art: ['Get back', 'in'] },
}

export function AuthPanel() {
  const { status, user, profile, error, signOut, refreshVerification, refreshProfile } = useAuth()
  const id = useId()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [messageKind, setMessageKind] = useState<'success' | 'error' | ''>('')
  const [isBusy, setIsBusy] = useState(false)
  const [mode, setMode] = useState<AuthMode>('signin')
  const [wipe, setWipe] = useState(0)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const reduceMotion = useReducedMotion() ?? false

  async function run(action: () => Promise<unknown>, successMessage?: string) {
    setIsBusy(true)
    setMessage('')
    setMessageKind('')
    try {
      await action()
      if (successMessage) {
        setMessage(successMessage)
        setMessageKind('success')
      }
    } catch (caughtError) {
      setMessage(mapAuthError(caughtError).message)
      setMessageKind('error')
    } finally {
      setIsBusy(false)
    }
  }

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode)
    setWipe((value) => value + 1)
    setMessage('')
    setMessageKind('')
    setShowPassword(false)
    setShowConfirmPassword(false)
    setConfirmPassword('')
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const normalizedEmail = email.trim()
    if (mode === 'reset') {
      void run(
        () => requestPasswordReset(normalizedEmail),
        'If an account exists, a reset email was sent. Check your spam or junk folder if it does not appear in your inbox.',
      )
      return
    }
    if (mode === 'signup' && password !== confirmPassword) {
      setMessage('Passwords do not match.')
      return
    }
    void run(() => mode === 'signup'
      ? signUpWithEmail(normalizedEmail, password)
      : signInWithEmail(normalizedEmail, password))
  }

  if (!isFirebaseConfigured()) {
    return <p className="status-message">Copy `.env.example` to `.env` and add Firebase configuration.</p>
  }

  if (isBusy && !user && mode === 'signin') {
    return <LoadingScreen />
  }

  if (status === 'loading') return <LoadingScreen />

  if (user) {
    if (status === 'profileError') {
      return (
        <ProfileRecovery
          user={user}
          message={message || error || 'Your profile could not be loaded. Please try again.'}
          isBusy={isBusy}
          onRetry={() => void run(refreshProfile)}
          onSignOut={() => void run(signOut)}
        />
      )
    }

    if (status === 'needsVerification') {
      return (
        <div className="auth-page">
          <main className="auth-main auth-verification-main">
            <div className="auth-mobile-logo"><BlinkLogo /></div>
            <div className="auth-card" role="status">
              <h1>Check your email</h1>
              <p className="auth-sub">
                We sent a verification link to <strong>{user.email}</strong>.
                Verify your address, then return here.
              </p>
              <p className="auth-email-help">
                If you do not see it in your inbox, check your spam or junk folder.
              </p>

              {message && (
                <p className={`auth-notice auth-verification-message ${messageKind === 'error' ? 'auth-notice-error' : ''}`} role={messageKind === 'error' ? 'alert' : 'status'}>
                  {message}
                </p>
              )}

              <button
                type="button"
                className="auth-submit"
                disabled={isBusy}
                onClick={() => void run(async () => {
                  const verified = await refreshVerification()

                  if (!verified) {
                    throw new Error(
                      'Your email is not verified yet. Open the link in your email, then try again.',
                    )
                  }
                })}
              >
                <span>{isBusy ? 'Checking...' : 'I verified my email'}</span>
              </button>

              <button
                type="button"
                className="auth-link auth-verification-resend"
                disabled={isBusy}
                onClick={() => void run(
                  () => sendVerificationEmail(user),
                  'A new verification email was sent.',
                )}
              >
                Resend verification email
              </button>

              <button
                type="button"
                className="auth-link auth-back"
                disabled={isBusy}
                onClick={() => void run(signOut)}
              >
                Use a different account
              </button>
            </div>
          </main>
        </div>
      )
    }
    if (status === 'needsUsername') {
      return (
        <Suspense fallback={<p className="status-message" role="status">Loading profile setup...</p>}>
          <UsernameSetup user={user} onSignOut={signOut} onComplete={refreshProfile} />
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
    <motion.div className="auth-page" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      <motion.div className="auth-dots" aria-hidden="true" animate={reduceMotion ? undefined : { backgroundPosition: ['0 0', '140px 70px'] }} transition={reduceMotion ? undefined : { duration: 14, repeat: Infinity, ease: 'linear' }} />
      <motion.div className="auth-slab auth-slab-deep" aria-hidden="true" initial={reduceMotion ? false : { x: '-105%' }} animate={{ x: 0 }} transition={{ duration: 0.7, delay: 0.18, ease: [0.2, 0.9, 0.2, 1] }} />
      <motion.div className="auth-slab auth-slab-bright" aria-hidden="true" initial={reduceMotion ? false : { x: '-105%' }} animate={{ x: 0 }} transition={{ duration: 0.7, delay: 0.05, ease: [0.2, 0.9, 0.2, 1] }} />
      <motion.svg className="auth-star" viewBox="0 0 100 100" aria-hidden="true" focusable="false" animate={reduceMotion ? undefined : { rotate: 360 }} transition={reduceMotion ? undefined : { duration: 24, repeat: Infinity, ease: 'linear' }}>
        <path d="M50 0L58 38L100 50L58 58L50 100L42 58L0 50L42 38Z" />
      </motion.svg>
      {wipe > 0 && <motion.span key={wipe} className="auth-slash" aria-hidden="true" initial={reduceMotion ? false : { x: '-130%', skewX: -18 }} animate={reduceMotion ? undefined : { x: '190%', skewX: -18 }} transition={reduceMotion ? undefined : { duration: 0.6, ease: [0.7, 0, 0.3, 1] }} />}
      <motion.div className="auth-badge" initial={reduceMotion ? false : { opacity: 0, x: -60 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5, delay: 0.3 }}><BlinkLogo /></motion.div>
      <div className="auth-stage">
        <div className="auth-art" aria-hidden="true">
          <motion.p key={`${mode}-a`} className="auth-art-line" initial={reduceMotion ? false : { opacity: 0, x: -90, skewX: -18 }} animate={{ opacity: 1, x: 0, skewX: -8 }} transition={{ duration: 0.55, ease: [0.2, 1, 0.3, 1] }}>{currentCopy.art[0]}</motion.p>
          <motion.p key={`${mode}-b`} className="auth-art-line auth-art-line-2" initial={reduceMotion ? false : { opacity: 0, x: -90, skewX: -18 }} animate={{ opacity: 1, x: 0, skewX: -8 }} transition={{ duration: 0.55, delay: 0.09, ease: [0.2, 1, 0.3, 1] }}>{currentCopy.art[1]}</motion.p>
        </div>
        <motion.div className="auth-card-wrap" initial={reduceMotion ? false : { opacity: 0, x: 70, rotate: 2.5, scale: 0.95 }} animate={{ opacity: 1, x: 0, rotate: 0, scale: 1 }} transition={{ duration: 0.65, delay: 0.25, ease: [0.2, 1.3, 0.4, 1] }}>
          <main className="auth-card">
          <motion.div key={mode} className="auth-card-body" initial={reduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.2, 1, 0.3, 1] }}>
          {mode !== 'reset' && (
            <div className="auth-tabs" role="tablist" aria-label="Account">
              <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => switchMode('signin')}>Sign in</button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => switchMode('signup')}>Create account</button>
            </div>
          )}

          <h1>{currentCopy.title}</h1>
          <p className="auth-sub">{currentCopy.subtitle}</p>

          {authMessage && (
            <motion.p
              className={`auth-alert ${messageKind === 'success' ? 'auth-alert-success' : ''}`}
              role={messageKind === 'success' ? 'status' : 'alert'}
              initial={reduceMotion ? false : { x: 0 }}
              animate={reduceMotion ? undefined : { x: [0, -6, 6, -6, 6, 0] }}
              transition={reduceMotion ? undefined : { duration: 0.4 }}
            >
              {authMessage}
            </motion.p>
          )}

          {mode !== 'reset' && (
            <>
              <button type="button" className="auth-google" disabled={isBusy} onClick={() => void run(signInWithGoogle)}>
                <span>{isBusy ? 'One moment...' : 'Continue with Google'}</span>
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
                  <button
                    type="button"
                    className="auth-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? <EyeOff aria-hidden="true" size={18} strokeWidth={2} /> : <Eye aria-hidden="true" size={18} strokeWidth={2} />}
                  </button>
                </div>
                {mode === 'signup' && <p className="auth-hint">At least 8 characters.</p>}
              </div>
            )}

            {mode === 'signup' && (
              <div className="auth-field">
                <label htmlFor={`${id}-confirm-password`}>Confirm password</label>
                <div className="auth-password">
                  <input
                    id={`${id}-confirm-password`}
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="auth-toggle"
                    aria-label={showConfirmPassword ? 'Hide confirmed password' : 'Show confirmed password'}
                    aria-pressed={showConfirmPassword}
                    title={showConfirmPassword ? 'Hide confirmed password' : 'Show confirmed password'}
                    onClick={() => setShowConfirmPassword((value) => !value)}
                  >
                    {showConfirmPassword ? <EyeOff aria-hidden="true" size={18} strokeWidth={2} /> : <Eye aria-hidden="true" size={18} strokeWidth={2} />}
                  </button>
                </div>
              </div>
            )}

            <motion.button type="submit" className="auth-submit" data-busy={isBusy ? 'true' : 'false'} disabled={isBusy} animate={isBusy && !reduceMotion ? { backgroundPosition: ['0 0', '40px 0'] } : undefined} transition={isBusy && !reduceMotion ? { duration: 0.6, repeat: Infinity, ease: 'linear' } : undefined}><span>{isBusy ? 'One moment...' : currentCopy.action}</span></motion.button>
          </form>

          {mode === 'reset' && <button type="button" className="auth-link auth-back" onClick={() => switchMode('signin')}>&larr; Back to sign in</button>}
          {mode === 'signup' && <p className="auth-fine">Next, you will choose a unique username.</p>}
          </motion.div>
          </main>
        </motion.div>
      </div>
      <p className="auth-fine auth-privacy">Temporary sharing controls availability. It cannot prevent screenshots or external copies.</p>
    </motion.div>
  )
}


import '../../styles/auth.css'
