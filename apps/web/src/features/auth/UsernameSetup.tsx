import { useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { claimUsername, IdentityServiceError } from './identityService'

interface UsernameSetupProps {
  user: User
  onSignOut: () => Promise<void>
  onComplete: () => Promise<void>
}

function usernameError(error: unknown): string {
  if (error instanceof IdentityServiceError) {
    if (error.code === 'USERNAME_TAKEN') return 'That username is already taken. Try another one.'
    if (error.code === 'INVALID_USERNAME') return 'Use 3–20 lowercase letters, numbers, or underscores.'
    if (error.code === 'PROFILE_EXISTS') return 'Your profile already exists. Refresh the page to continue.'
    if (error.code === 'UNAVAILABLE') return 'Username setup is temporarily unavailable. Try again shortly.'
  }
  return 'We could not save your username. Check your connection and try again.'
}

export function UsernameSetup({ user, onSignOut, onComplete }: UsernameSetupProps) {
  const [username, setUsername] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsBusy(true)
    setMessage(null)
    try {
      await claimUsername(user, username)
      await onComplete()
    } catch (error) {
      setMessage(usernameError(error))
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <section className="auth-panel" aria-labelledby="username-setup-title">
      <div>
        <h2 id="username-setup-title">Choose your username</h2>
        <p className="status-message">This is how friends will find you on BlinkWeb.</p>
      </div>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          Username
          <input
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value.toLowerCase())}
            placeholder="e.g. alex_7"
            minLength={3}
            maxLength={20}
            pattern="[a-z0-9_]{3,20}"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="username"
            required
            disabled={isBusy}
          />
        </label>
        <button type="submit" disabled={isBusy}>
          {isBusy ? 'Saving...' : 'Continue'}
        </button>
      </form>
      {message && <p className="status-message" role="alert">{message}</p>}
      <button type="button" onClick={() => void onSignOut()} disabled={isBusy}>
        Sign out
      </button>
    </section>
  )
}
