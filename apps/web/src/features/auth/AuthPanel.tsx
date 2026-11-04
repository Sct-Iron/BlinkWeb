import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth'
import { getFirebaseAuth, isFirebaseConfigured } from './authClient'
import { getHealth } from './apiClient'

interface AuthPanelProps {
  onUserChange?: Dispatch<SetStateAction<User | null>>
}

export function AuthPanel({ onUserChange }: AuthPanelProps) {
  const [user, setUser] = useState<User | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    const auth = getFirebaseAuth()
    if (!auth) return undefined

    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser)
      onUserChange?.(nextUser)
    })
  }, [onUserChange])

  async function verifySignedInUser(user: User) {
    const health = await getHealth(user)
    setMessage(`Authenticated as ${health.userId}.`)
  }

  async function handleGoogleSignIn() {
    const auth = getFirebaseAuth()
    if (!auth) return

    setIsBusy(true)
    setMessage('')

    try {
      const credential = await signInWithPopup(auth, new GoogleAuthProvider())
      await verifySignedInUser(credential.user)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Google sign-in failed.')
    } finally {
      setIsBusy(false)
    }
  }

  async function handleEmailSignIn() {
    const auth = getFirebaseAuth()
    if (!auth) return

    setIsBusy(true)
    setMessage('')

    try {
      const credential = await signInWithEmailAndPassword(auth, email, password)
      await verifySignedInUser(credential.user)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sign-in failed.')
    } finally {
      setIsBusy(false)
    }
  }

  if (!isFirebaseConfigured()) {
    return <p className="status-message">Copy `.env.example` to `.env.local` and add Firebase configuration.</p>
  }

  if (user) {
    return (
      <div className="auth-panel">
        <p className="status-message">Signed in as {user.email ?? user.uid}.</p>
        <button type="button" onClick={() => signOut(getFirebaseAuth()!)}>
          Sign out
        </button>
      </div>
    )
  }

  return (
    <div className="auth-panel">
      <button type="button" onClick={() => void handleGoogleSignIn()} disabled={isBusy}>
        {isBusy ? 'Signing in...' : 'Continue with Google'}
      </button>
      <p className="auth-divider">or use email</p>
      <form onSubmit={(event) => { event.preventDefault(); void handleEmailSignIn() }}>
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <button type="submit" disabled={isBusy}>
          {isBusy ? 'Signing in...' : 'Sign in with email'}
        </button>
      </form>
      {message && <p className="status-message">{message}</p>}
    </div>
  )
}
