import { useEffect, useId, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { motion, useReducedMotion } from 'framer-motion'
import { BlinkLogo } from '../landing/BlinkLogo'
import { claimUsername, isUsernameAvailable } from './identityService'
import './username.css'

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'api',
  'blink',
  'blinkweb',
  'blinks',
  'help',
  'login',
  'me',
  'root',
  'settings',
  'signup',
  'support',
  'system',
])

type Availability = 'idle' | 'checking' | 'available' | 'taken' | 'unknown'

interface UsernameSetupProps {
  user: User
  onSignOut: () => Promise<void>
  onComplete: () => Promise<void>
}

function normalizeUsername(value: string): string {
  return value.trim().toLowerCase()
}

function getUsernameRules(name: string) {
  return {
    length: name.length >= 3 && name.length <= 20,
    characters: name.length > 0 && /^[a-z0-9_]+$/.test(name),
    notOnlyNumbers: name.length > 0 && !/^\d+$/.test(name),
    notReserved: !RESERVED_USERNAMES.has(name),
  }
}

export function UsernameSetup({ user, onSignOut, onComplete }: UsernameSetupProps) {
  const id = useId()
  const reduceMotion = useReducedMotion() ?? false
  const [value, setValue] = useState('')
  const [availability, setAvailability] = useState<Availability>('idle')
  const [availabilityUsername, setAvailabilityUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const username = normalizeUsername(value)
  const rules = getUsernameRules(username)
  const valid = Object.values(rules).every(Boolean)

  useEffect(() => {
    if (!valid) return

    let cancelled = false

    const timer = window.setTimeout(() => {
      setAvailability('checking')
      setAvailabilityUsername(username)
      void isUsernameAvailable(user, username)
        .then((available) => {
          if (!cancelled) setAvailability(available ? 'available' : 'taken')
        })
        .catch(() => {
          if (!cancelled) setAvailability('unknown')
        })
    }, 400)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [user, username, valid])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || busy || currentAvailability === 'taken') return

    setBusy(true)
    setError(null)

    try {
      await claimUsername(user, username)
      await onComplete()
    } catch (caughtError) {
      setError(caughtError instanceof Error
        ? caughtError.message
        : 'Your username could not be saved. Please try again.')
      setAvailability('unknown')
    } finally {
      setBusy(false)
    }
  }

  function rule(isMet: boolean, label: string) {
    return (
      <li data-state={username ? (isMet ? 'ok' : 'bad') : 'idle'}>
        {label}
        <span className="un-sr">
          {username ? (isMet ? ' (met)' : ' (not met)') : ''}
        </span>
      </li>
    )
  }

  const currentAvailability = availabilityUsername === username ? availability : 'checking'

  const status = rules.notReserved
    ? currentAvailability === 'checking'
      ? { state: 'idle', text: 'Checking availability…' }
      : currentAvailability === 'available'
        ? { state: 'ok', text: `@${username} is available.` }
        : currentAvailability === 'taken'
          ? { state: 'bad', text: `@${username} is taken. Try another.` }
          : currentAvailability === 'unknown'
            ? { state: 'idle', text: 'Availability could not be checked yet.' }
            : { state: 'idle', text: '' }
    : { state: 'bad', text: 'That name is reserved. Try another.' }

  return (
    <motion.div className="auth-page username-page" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      <motion.div className="auth-dots" aria-hidden="true" animate={reduceMotion ? undefined : { backgroundPosition: ['0 0', '140px 70px'] }} transition={reduceMotion ? undefined : { duration: 14, repeat: Infinity, ease: 'linear' }} />
      <motion.div className="auth-slab auth-slab-deep" aria-hidden="true" initial={reduceMotion ? false : { x: '-105%' }} animate={{ x: 0 }} transition={{ duration: 0.7, delay: 0.18, ease: [0.2, 0.9, 0.2, 1] }} />
      <motion.div className="auth-slab auth-slab-bright" aria-hidden="true" initial={reduceMotion ? false : { x: '-105%' }} animate={{ x: 0 }} transition={{ duration: 0.7, delay: 0.05, ease: [0.2, 0.9, 0.2, 1] }} />
      <motion.svg className="auth-star" viewBox="0 0 100 100" aria-hidden="true" focusable="false" animate={reduceMotion ? undefined : { rotate: 360 }} transition={reduceMotion ? undefined : { duration: 24, repeat: Infinity, ease: 'linear' }}>
        <path d="M50 0L61 39L100 50L61 61L50 100L39 61L0 50L39 39Z" />
      </motion.svg>
      <motion.div className="auth-badge" initial={reduceMotion ? false : { opacity: 0, x: -60 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5, delay: 0.3 }}><BlinkLogo /></motion.div>

      <div className="auth-stage">
        <div className="auth-art" aria-hidden="true">
          <motion.p className="auth-art-line" initial={reduceMotion ? false : { opacity: 0, x: -90, skewX: -18 }} animate={{ opacity: 1, x: 0, skewX: -8 }} transition={{ duration: 0.55, ease: [0.2, 1, 0.3, 1] }}>You'll need a name,</motion.p>
          <motion.p className="auth-art-line auth-art-line-2" initial={reduceMotion ? false : { opacity: 0, x: -90, skewX: -18 }} animate={{ opacity: 1, x: 0, skewX: -8 }} transition={{ duration: 0.55, delay: 0.09, ease: [0.2, 1, 0.3, 1] }}>Right?</motion.p>
        </div>

        <motion.div className="auth-card-wrap" initial={reduceMotion ? false : { opacity: 0, x: 70, rotate: 2.5, scale: 0.95 }} animate={{ opacity: 1, x: 0, rotate: 0, scale: 1 }} transition={{ duration: 0.65, delay: 0.25, ease: [0.2, 1.3, 0.4, 1] }}>
          <main className="auth-card">
            <div className="auth-card-body">
              <p className="un-step">Step 2 of 2</p>
              <h1>Choose your username</h1>
              <p className="auth-sub">This is how friends will find you on BlinkWeb.</p>

              {error && <p className="auth-alert" role="alert">{error}</p>}

              <form onSubmit={submit} noValidate>
                <div className="auth-field">
                  <label htmlFor={`${id}-username`}>Username</label>
                  <div className="un-row">
                    <span className="un-at" aria-hidden="true">@</span>
                    <input
                      id={`${id}-username`}
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      maxLength={20}
                      placeholder="iron_x5"
                      aria-describedby={`${id}-rules ${id}-status`}
                      aria-invalid={username ? !valid : undefined}
                      value={value}
                      onChange={(event) => setValue(event.target.value.toLowerCase())}
                      disabled={busy}
                    />
                  </div>
                  <p className="un-status" id={`${id}-status`} data-state={status.state} aria-live="polite">
                    {status.text}
                  </p>
                </div>

                <ul className="un-rules" id={`${id}-rules`}>
                  {rule(rules.length, '3 to 20 characters')}
                  {rule(rules.characters, 'Letters, numbers and underscores only')}
                  {rule(rules.notOnlyNumbers, 'Not only numbers')}
                </ul>

                <div className="un-preview" aria-hidden="true">
                  <span>Friends will find you as</span>
                  <strong>@{username || 'yourname'}</strong>
                </div>

                <button
                  type="submit"
                  className="auth-submit"
                  disabled={!valid || busy || currentAvailability === 'taken'}
                  data-busy={busy}
                >
                  <span>{busy ? 'One moment…' : 'Continue'}</span>
                </button>
              </form>

              <button type="button" className="auth-link auth-back" onClick={() => void onSignOut()} disabled={busy}>
                Sign out
              </button>
            </div>
          </main>
        </motion.div>
      </div>
    </motion.div>
  )
}
