import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import type { InboxItem } from '@blinkweb/shared'
import { getInbox } from '../auth/apiClient'
import { getPublicProfileByUid, type UsernameSearchResult } from '../auth/usernameSearchService'
import { BlinkViewer } from '../viewer/BlinkViewer'

interface InboxPanelProps {
  user: User
}

export function InboxPanel({ user }: InboxPanelProps) {
  const [items, setItems] = useState<InboxItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)
  const [selectedItem, setSelectedItem] = useState<InboxItem | null>(null)
  const [senderProfiles, setSenderProfiles] = useState<Record<string, UsernameSearchResult>>({})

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
        <button type="button" onClick={refresh} disabled={isLoading}>Refresh</button>
      </div>
      {isLoading && <p className="status-message">Loading Blinks...</p>}
      {!isLoading && message && <p className="status-message" role="alert">{message}</p>}
      {!isLoading && !message && items.length === 0 && <p className="status-message">No active Blinks yet.</p>}
      {!isLoading && !message && items.length > 0 && (
        <ul className="inbox-list">
          {items.map((item) => (
            <li key={item.blinkId} className="inbox-item">
              <div>
                <strong>Blink from {senderLabel(item.senderId)}</strong>
                <p>{senderHandle(item.senderId)} · {new Date(item.createdAt).toLocaleString()} · {item.durationSeconds}s view</p>
              </div>
              <button type="button" onClick={() => setSelectedItem(item)}>Open</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
