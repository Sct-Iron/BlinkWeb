import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import type { UserProfile } from '@blinkweb/shared'
import {
  checkUsernameAvailability,
  getAvatar,
  getProfile,
  removeAvatar,
  updateUsername,
  uploadAvatar,
} from './apiClient'

interface ProfileTestPanelProps {
  user: User
}

export function ProfileTestPanel({ user }: ProfileTestPanelProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [username, setUsername] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [availability, setAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle')

  useEffect(() => {
    let active = true

    async function loadProfile() {
      setMessage('Loading profile...')
      try {
        const nextProfile = await getProfile(user)
        if (!active) return
        setProfile(nextProfile)
        setUsername(nextProfile.username ?? '')
        setMessage('Profile loaded.')
        if (nextProfile.avatarPath) {
          const blob = await getAvatar(user)
          if (!active) return
          setAvatarUrl(URL.createObjectURL(blob))
        }
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : 'Profile could not be loaded.')
      }
    }

    void loadProfile()
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    const value = username.trim().toLowerCase()
    const isValid = /^[a-z0-9_]{3,20}$/.test(value) && !/^\d+$/.test(value)
    setAvailability(value.length === 0 ? 'idle' : isValid ? 'checking' : 'invalid')
    if (!isValid) return undefined

    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(user, value)
        .then((result) => setAvailability(result.available ? 'available' : 'taken'))
        .catch(() => setAvailability('invalid'))
    }, 350)

    return () => window.clearTimeout(timer)
  }, [user, username])

  useEffect(() => {
    return () => {
      if (avatarUrl) URL.revokeObjectURL(avatarUrl)
    }
  }, [avatarUrl])

  async function run(action: () => Promise<void>) {
    setIsBusy(true)
    try {
      await action()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The profile action failed.')
    } finally {
      setIsBusy(false)
    }
  }

  function setPreview(blob: Blob) {
    setAvatarUrl((current) => {
      if (current) URL.revokeObjectURL(current)
      return URL.createObjectURL(blob)
    })
  }

  return (
    <section className="profile-test-panel">
      <h2>Profile test panel</h2>
      <p>Temporary controls for testing the profile API.</p>

      <div className="profile-test-values">
        <span>Email: {user.email ?? 'Unavailable'}</span>
        <span>Stored username: {profile?.username ?? 'Not set'}</span>
        <span>Display name: {profile?.displayName ?? 'Not loaded'}</span>
      </div>

      <div className="profile-test-row">
        <input
          aria-label="Test username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="username"
          disabled={isBusy}
        />
        <span className={`profile-username-status profile-username-status-${availability}`} aria-live="polite">
          {availability === 'checking' ? '…' : availability === 'available' ? '✓' : availability === 'taken' ? '×' : availability === 'invalid' ? '!' : ''}
          <span className="profile-username-status-text">
            {availability === 'checking' ? 'Checking' : availability === 'available' ? 'Available' : availability === 'taken' ? 'Taken' : availability === 'invalid' ? 'Invalid username' : ''}
          </span>
        </span>
        <button type="button" disabled={isBusy || availability !== 'available'} onClick={() => void run(async () => {
          const nextProfile = await updateUsername(user, username)
          setProfile(nextProfile)
          setUsername(nextProfile.username ?? '')
          setMessage('Username updated.')
        })}>
          {profile?.username ? 'Change username' : 'Save username'}
        </button>
      </div>

      <div className="profile-test-row">
        <input
          aria-label="Test avatar file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
          disabled={isBusy}
        />
        <button type="button" disabled={isBusy || !selectedFile} onClick={() => void run(async () => {
          if (!selectedFile) return
          const nextProfile = await uploadAvatar(user, selectedFile)
          setProfile(nextProfile)
          const blob = await getAvatar(user)
          setPreview(blob)
          setSelectedFile(null)
          setMessage('Avatar uploaded and confirmed.')
        })}>
          Upload avatar
        </button>
        <button type="button" disabled={isBusy || !profile?.avatarPath} onClick={() => void run(async () => {
          await removeAvatar(user)
          setProfile((current) => current ? { ...current, avatarPath: null } : current)
          setAvatarUrl((current) => {
            if (current) URL.revokeObjectURL(current)
            return null
          })
          setMessage('Avatar removed.')
        })}>
          Remove avatar
        </button>
      </div>

      {avatarUrl ? <img className="profile-test-avatar" src={avatarUrl} alt="Current profile avatar" /> : null}
      <p className="profile-test-message" role="status">{message}</p>
    </section>
  )
}
