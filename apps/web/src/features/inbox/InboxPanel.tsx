import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import type { InboxItem } from '@blinkweb/shared'
import { getInbox } from '../auth/apiClient'
import { getPublicProfileByUid, type UsernameSearchResult } from '../auth/usernameSearchService'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { BlinkViewer } from '../viewer/BlinkViewer'

interface InboxPanelProps {
  user: User
  onUnreadCountChange?: (count: number) => void
}

export function InboxPanel({ user, onUnreadCountChange }: InboxPanelProps) {
  const [items, setItems] = useState<InboxItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)
  const [selectedItem, setSelectedItem] = useState<InboxItem | null>(null)
  const [senderProfiles, setSenderProfiles] = useState<Record<string, UsernameSearchResult>>({})

  useEffect(() => {
    onUnreadCountChange?.(items.filter((item) => item.status === 'DELIVERED').length)
  }, [items, onUnreadCountChange])

  useEffect(() => {
    let isCurrent = true

    void getInbox(user)
      .then(async (result) => {
        if (!isCurrent) return
        setItems(result.items)
        const senderIds = [...new Set(result.items.map((item) => item.senderId))]
        const profiles = await Promise.all(senderIds.map(async (senderId) => {
          try {
            const profile = await getPublicProfileByUid(user, senderId)
            return profile ? [senderId, profile] as const : null
          } catch {
            return null
          }
        }))
        if (isCurrent) setSenderProfiles(Object.fromEntries(profiles.filter((entry): entry is readonly [string, UsernameSearchResult] => entry !== null)))
      })
      .catch((error: unknown) => {
        if (isCurrent) setMessage(error instanceof Error ? error.message : 'Inbox could not be loaded.')
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false)
      })

    return () => { isCurrent = false }
  }, [user, refreshToken])

  function refresh() {
    setMessage('')
    setIsLoading(true)
    setRefreshToken((value) => value + 1)
  }

  function senderLabel(senderId: string): string {
    return senderProfiles[senderId]?.displayName ?? 'Unavailable user'
  }

  function senderHandle(senderId: string): string {
    const username = senderProfiles[senderId]?.username
    return username ? `@${username}` : 'Profile unavailable'
  }

  function timeAgo(timestamp: number): string {
    const minutes = Math.max(1, Math.floor((Date.now() - timestamp) / 60_000))
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    return `${Math.floor(hours / 24)}d ago`
  }

  function statusLabel(status: InboxItem['status']): string {
    if (status === 'DELIVERED') return 'New'
    if (status === 'CLAIMED') return 'Opening'
    return 'Opened'
  }

  function senderAvatar(senderId: string) {
    const profile = senderProfiles[senderId]
    const displayName = profile?.displayName ?? 'Unavailable user'
    const initial = displayName.trim().charAt(0).toUpperCase() || '?'
    return profile?.photoURL
      ? <img className="bw-avatar bw-inbox-avatar" src={profile.photoURL} alt="" />
      : <span className={`bw-avatar bw-inbox-avatar bw-avatar-fallback bw-tone-${displayName.charCodeAt(0) % 3}`} aria-hidden="true">{initial}</span>
  }

  if (selectedItem) {
    return <BlinkViewer user={user} item={selectedItem} senderName={senderLabel(selectedItem.senderId)} onFinished={() => {
      setSelectedItem(null)
      refresh()
    }} />
  }

  return (
    <section className="inbox-panel" aria-labelledby="inbox-title">
      <div className="inbox-heading">
        <h2 id="inbox-title">Your inbox</h2>
        <button
          type="button"
          className={`bw-icon-btn bw-tilt-hover${isLoading ? ' is-spinning' : ''}`}
          onClick={refresh}
          disabled={isLoading}
          aria-label="Refresh inbox"
          title="Refresh inbox"
        >
          <WorkspaceIcon name="refresh" size={18} />
        </button>
      </div>
      {isLoading && <p className="status-message">Loading Blinks...</p>}
      {!isLoading && message && <p className="status-message" role="alert">{message}</p>}
      {!isLoading && !message && items.length === 0 && <p className="status-message">No active Blinks yet.</p>}
      {!isLoading && !message && items.length > 0 && (
        <ul className="inbox-list">
          {items.map((item) => (
            <li key={item.blinkId} className="inbox-item" data-status={item.status.toLowerCase()}>
              {senderAvatar(item.senderId)}
              <div className="bw-inbox-copy">
                <strong>Blink from {senderLabel(item.senderId)}</strong>
                <p><WorkspaceIcon name="camera" size={14} />Photo · {timeAgo(item.createdAt)} · {item.durationSeconds}s view · {senderHandle(item.senderId)}</p>
              </div>
              <span className={`bw-inbox-status bw-inbox-status-${item.status.toLowerCase()}`}>
                {statusLabel(item.status)}
              </span>
              <button
                type="button"
                className={`bw-btn bw-btn-small${item.status === 'DELIVERED' ? ' bw-btn-primary' : ' bw-btn-ghost'}`}
                onClick={() => setSelectedItem(item)}
                aria-label={`Open Blink from ${senderLabel(item.senderId)}`}
              >
                Open
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
