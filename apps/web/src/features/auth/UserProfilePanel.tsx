import { useEffect, useId, useState } from 'react'
import type { User } from 'firebase/auth'
import type { UserProfile } from '@blinkweb/shared'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { checkUsernameAvailability } from './apiClient'
import { useProfileMutations, useProfileQuery } from './queries'
import { useAuth } from './useAuth'
import '../../styles/features/profile.css'

interface UserProfilePanelProps {
  user: User
  onProfileChange: (change: { username?: string }) => void
}

type Availability = 'idle' | 'checking' | 'available' | 'taken' | 'invalid'

function friendlyProfileError(error: unknown): string {
  const detail = error instanceof Error ? error.message : ''
  if (/409|USERNAME_TAKEN|already taken/i.test(detail)) return 'That username is taken. Try another one.'
  if (/401|403|UNAUTHENTICATED/i.test(detail)) return 'Your session needs to be refreshed. Please sign in again.'
  return detail || 'Your profile could not be updated. Please try again.'
}

export function UserProfilePanel({ user, onProfileChange }: UserProfilePanelProps) {
  const { signOut } = useAuth()
  const id = useId()
  const profileQuery = useProfileQuery(user)
  const profileMutations = useProfileMutations(user)
  const profile: UserProfile | null = profileQuery.data ?? null
  const [usernameDraft, setUsernameDraft] = useState<string | null>(null)
  const [availability, setAvailability] = useState<Availability>('idle')
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  const username = usernameDraft ?? profile?.username ?? ''
  const normalizedUsername = username.trim().toLowerCase().replace(/^@/, '')
  const isValidUsername = /^[a-z0-9_]{3,20}$/.test(normalizedUsername) && !/^\d+$/.test(normalizedUsername)
  const usernameChanged = normalizedUsername !== (profile?.username ?? '')
  const initial = (profile?.username ?? username ?? '?').trim().charAt(0).toUpperCase() || '?'

  useEffect(() => {
    if (!isValidUsername || !usernameChanged) {
      setAvailability('idle')
      return undefined
    }
    setAvailability('checking')
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(user, normalizedUsername)
        .then((result) => setAvailability(result.available ? 'available' : 'taken'))
        .catch(() => setAvailability('invalid'))
    }, 350)
    return () => window.clearTimeout(timer)
  }, [isValidUsername, normalizedUsername, user, usernameChanged])

  async function saveUsername() {
    setIsBusy(true)
    setMessage('')
    setMessageIsError(false)
    try {
      const nextProfile = await profileMutations.update.mutateAsync(normalizedUsername)
      const savedUsername = nextProfile.username ?? normalizedUsername
      setUsernameDraft(savedUsername)
      onProfileChange({ username: savedUsername })
      setMessage('Username saved.')
    } catch (error) {
      setMessage(friendlyProfileError(error))
      setMessageIsError(true)
    } finally {
      setIsBusy(false)
    }
  }

  async function checkUsername() {
    setAvailability('checking')
    setMessage('')
    setMessageIsError(false)
    try {
      const result = await checkUsernameAvailability(user, normalizedUsername)
      setAvailability(result.available ? 'available' : 'taken')
    } catch (error) {
      setAvailability('invalid')
      setMessage(friendlyProfileError(error))
      setMessageIsError(true)
    }
  }

  async function handleSignOut() {
    setIsBusy(true)
    setMessage('')
    setMessageIsError(false)
    try {
      await signOut()
    } catch (error) {
      setMessage(friendlyProfileError(error))
      setMessageIsError(true)
      setIsBusy(false)
    }
  }

  return (
    <section className="workspace-panel workspace-profile" aria-labelledby={`${id}-profile-title`} aria-busy={profileQuery.isLoading || isBusy}>
      <header className="workspace-panel-head">
        <div>
          <h2 className="workspace-heading" id={`${id}-profile-title`}>User Profile</h2>
          <p className="workspace-description">Your username is how friends recognize you.</p>
        </div>
      </header>

      <div className="workspace-avatar workspace-profile-avatar" aria-label={`Username initial ${initial}`}>
        {initial}
      </div>

      <dl className="workspace-key-value-list">
        <div><dt>Display name</dt><dd>{profile?.username ?? 'Choose a username'}</dd></div>
        <div><dt>Email</dt><dd>{user.email ?? 'Email unavailable'}</dd></div>
      </dl>

      <div className="workspace-field-block">
        <label htmlFor={`${id}-username`}>Username</label>
        <div className="workspace-input-row">
          <span className="workspace-username-prefix" aria-hidden="true">@</span>
          <input
            id={`${id}-username`}
            value={username}
            onChange={(event) => { setUsernameDraft(event.currentTarget.value.toLowerCase()); setMessage(''); setMessageIsError(false) }}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={20}
            disabled={profileQuery.isLoading || isBusy}
            aria-describedby={`${id}-hint ${id}-availability`}
            aria-invalid={username.length > 0 && !isValidUsername}
          />
        </div>
        <p className="workspace-hint" id={`${id}-hint`}>3 to 20 letters, numbers or underscores.</p>
        <p className={`workspace-status-message workspace-status-message-${availability}`} id={`${id}-availability`} aria-live="polite">
          {availability === 'checking' ? 'Checking availability…'
            : availability === 'available' ? 'Username is available'
              : availability === 'taken' ? 'That username is taken'
                : availability === 'invalid' ? 'Could not check username availability'
                  : ''}
        </p>
        <div className="workspace-button-row">
          <button type="button" className="workspace-button workspace-button-ghost" onClick={() => void checkUsername()} disabled={profileQuery.isLoading || isBusy || !isValidUsername || !usernameChanged || availability === 'checking'}>
            <span><WorkspaceIcon name="search" size={16} />Check username</span>
          </button>
          <button type="button" className="workspace-button workspace-button-primary" onClick={() => void saveUsername()} disabled={profileQuery.isLoading || isBusy || !isValidUsername || !usernameChanged || availability !== 'available'}>
            <span><WorkspaceIcon name="check" size={16} />{isBusy ? 'Saving…' : 'Save username'}</span>
          </button>
        </div>
      </div>

      {(message || profileQuery.isError) && <p className={`workspace-note${messageIsError || profileQuery.isError ? ' workspace-note-error' : ''}`} role={messageIsError || profileQuery.isError ? 'alert' : 'status'}>{message || friendlyProfileError(profileQuery.error)}</p>}
      <button type="button" className="workspace-button workspace-button-ghost workspace-signout" onClick={() => void handleSignOut()} disabled={isBusy}>
        <span><WorkspaceIcon name="logout" size={16} />Sign out</span>
      </button>
    </section>
  )
}
