import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { useAvatarQuery, useProfileMutations, useProfileQuery } from './queries'
import { optimizeAvatarImage } from './avatar-optimization'
import type { User } from 'firebase/auth'
import type { UserProfile } from '@blinkweb/shared'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import {
  checkUsernameAvailability,
} from './apiClient'
import { useAuth } from './useAuth'

interface UserProfilePanelProps {
  user: User
  onProfileChange: (change: { username?: string; avatarUrl?: string | null }) => void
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
  const fileInput = useRef<HTMLInputElement>(null)
  const profileQuery = useProfileQuery(user)
  const profileMutations = useProfileMutations(user)
  const avatarQuery = useAvatarQuery(user, Boolean(profileQuery.data?.avatarPath))
  const profile: UserProfile | null = profileQuery.data ?? null
  const [usernameDraft, setUsernameDraft] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState<string | null>(null)
  const avatarUrl = avatarQuery.data ?? null
  const [availability, setAvailability] = useState<Availability>('idle')
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)
  const isLoading = profileQuery.isLoading
  const [isBusy, setIsBusy] = useState(false)

  const username = usernameDraft ?? profile?.username ?? ''

  useEffect(() => { onProfileChange({ avatarUrl }) }, [avatarUrl, onProfileChange])

  useEffect(() => {
    if (!selectedFile) {
      setSelectedPreviewUrl(null)
      return undefined
    }
    const url = URL.createObjectURL(selectedFile)
    setSelectedPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [selectedFile])

  const normalizedUsername = username.trim().toLowerCase().replace(/^@/, '')
  const isValidUsername = /^[a-z0-9_]{3,20}$/.test(normalizedUsername) && !/^\d+$/.test(normalizedUsername)
  const usernameChanged = normalizedUsername !== (profile?.username ?? '')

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

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null
    event.currentTarget.value = ''
    setSelectedFile(file)
    setMessage('')
    setMessageIsError(false)
  }

  async function saveUsername() {
    setIsBusy(true)
    setMessage('')
    setMessageIsError(false)
    try {
      const nextProfile = await profileMutations.update.mutateAsync(normalizedUsername)
      setUsernameDraft(nextProfile.username ?? normalizedUsername)
      onProfileChange({ username: nextProfile.username ?? normalizedUsername })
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

  async function saveAvatar() {
    if (!selectedFile) return
    setIsBusy(true)
    setMessage('')
    setMessageIsError(false)
    try {
      await profileMutations.avatar.mutateAsync(await optimizeAvatarImage(selectedFile))
      setSelectedFile(null)
      setMessage('Profile picture updated.')
    } catch (error) {
      setMessage(friendlyProfileError(error))
      setMessageIsError(true)
    } finally {
      setIsBusy(false)
    }
  }

  async function clearAvatar() {
    setIsBusy(true)
    setMessage('')
    setMessageIsError(false)
    try {
      await profileMutations.removeAvatar.mutateAsync()
      setMessage('Profile picture removed.')
    } catch (error) {
      setMessage(friendlyProfileError(error))
      setMessageIsError(true)
    } finally {
      setIsBusy(false)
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

  const avatarPerson = {
    username: profile?.username ?? user.email?.split('@')[0] ?? 'you',
    displayName: profile?.displayName ?? profile?.username ?? 'You',
    avatarUrl: selectedPreviewUrl ?? avatarUrl,
  }

  return (
    <section className="workspace-panel workspace-profile" aria-labelledby={`${id}-profile-title`} aria-busy={isLoading || isBusy}>
      <header className="workspace-panel-head">
        <div>
          <h2 className="workspace-heading" id={`${id}-profile-title`}>User Profile</h2>
          <p className="workspace-description">Set up how friends see you.</p>
        </div>
      </header>

      <div className="workspace-avatar-edit">
        <button type="button" className="workspace-avatar-pick" onClick={() => fileInput.current?.click()} disabled={isLoading || isBusy} aria-label="Choose a profile picture">
          <span className="workspace-avatar workspace-profile-avatar" aria-hidden="true">
            {avatarPerson.avatarUrl
              ? <img src={avatarPerson.avatarUrl} alt="" />
              : avatarPerson.displayName.slice(0, 1).toUpperCase()}
          </span>
          <span className="workspace-avatar-badge"><WorkspaceIcon name="camera" size={16} /></span>
        </button>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={handleFileChange} />
        <div className="workspace-avatar-actions">
          <button type="button" className="workspace-button workspace-button-ghost workspace-button-small" onClick={() => fileInput.current?.click()} disabled={isLoading || isBusy}>
            <span><WorkspaceIcon name="paperclip" size={16} />{selectedFile ? 'Change image' : 'Choose image'}</span>
          </button>
          <button type="button" className="workspace-button workspace-button-primary workspace-button-small" onClick={() => void saveAvatar()} disabled={isLoading || isBusy || !selectedFile}>
            <span><WorkspaceIcon name="upload" size={16} />{isBusy ? 'Uploading…' : 'Upload avatar'}</span>
          </button>
          <button type="button" className="workspace-button workspace-button-ghost workspace-button-small" onClick={() => void clearAvatar()} disabled={isLoading || isBusy || !profile?.avatarPath}>
            <span><Trash2 size={16} aria-hidden="true" />Remove avatar</span>
          </button>
        </div>
        {selectedFile && <p className="workspace-file-chip"><WorkspaceIcon name="image" size={14} />{selectedFile.name}</p>}
      </div>

      <dl className="workspace-key-value-list">
        <div><dt>Display name</dt><dd>{profile?.displayName ?? 'Not available'}</dd></div>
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
            disabled={isLoading || isBusy}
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
          <button type="button" className="workspace-button workspace-button-ghost" onClick={() => void checkUsername()} disabled={isLoading || isBusy || !isValidUsername || !usernameChanged || availability === 'checking'}>
            <span><WorkspaceIcon name="search" size={16} />Check username</span>
          </button>
          <button type="button" className="workspace-button workspace-button-primary" onClick={() => void saveUsername()} disabled={isLoading || isBusy || !isValidUsername || !usernameChanged || availability !== 'available'}>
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
import '../../styles/features/profile.css'
