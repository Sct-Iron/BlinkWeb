import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import type { InboxItem } from '@blinkweb/shared'
import { getInbox } from '../auth/apiClient'

interface InboxPanelProps {
  user: User
}

export function InboxPanel({ user }: InboxPanelProps) {
  const [items, setItems] = useState<InboxItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)

  useEffect(() => {
    let isCurrent = true

    void getInbox(user)
      .then((result) => {
        if (isCurrent) setItems(result.items)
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
                <strong>Blink from {item.senderId}</strong>
                <p>{new Date(item.createdAt).toLocaleString()} · {item.durationSeconds}s view</p>
              </div>
              <span>{item.status}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
