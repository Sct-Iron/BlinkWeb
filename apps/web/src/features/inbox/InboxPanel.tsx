import { useEffect, useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import type { InboxItem } from '@blinkweb/shared'
import { publicProfileQueryOptions, useInboxQuery } from '../auth/queries'
import type { UsernameSearchResult } from '../auth/usernameSearchService'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { BlinkViewer } from '../viewer/BlinkViewer'

interface InboxPanelProps {
  user: User
  onUnreadCountChange?: (count: number) => void
}

const emptyInboxItems: InboxItem[] = []

export function InboxPanel({ user, onUnreadCountChange }: InboxPanelProps) {
  const [selectedItem, setSelectedItem] = useState<InboxItem | null>(null)
  const inboxQuery = useInboxQuery(user)
  const items = inboxQuery.data?.items ?? emptyInboxItems
  const senderIds = useMemo(() => [...new Set(items.map((item) => item.senderId))], [items])
  const senderQueries = useQueries({
    queries: senderIds.map((senderId) => publicProfileQueryOptions(user, senderId)),
  })
  const senderProfiles = useMemo(() => Object.fromEntries(
    senderQueries.flatMap((query, index) => query.data ? [[senderIds[index]!, query.data] as const] : []),
  ) as Record<string, UsernameSearchResult>, [senderIds, senderQueries])

  useEffect(() => {
    onUnreadCountChange?.(items.filter((item) => item.status === 'DELIVERED').length)
  }, [items, onUnreadCountChange])

  const isLoading = inboxQuery.isLoading
  const message = inboxQuery.isError ? inboxQuery.error.message : ''
  function refresh() { void inboxQuery.refetch() }

  function senderLabel(senderId: string): string {
    return senderProfiles[senderId]?.displayName ?? 'Unavailable user'
  }

  function timeAgo(timestamp: number): string {
    const minutes = Math.max(1, Math.floor((Date.now() - timestamp) / 60_000))
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    return `${Math.floor(hours / 24)}d ago`
  }

  function statusLabel(status: InboxItem['status']): string {
    if (status === 'DELIVERED') return 'NEW'
    if (status === 'CLAIMED') return 'OPENING'
    return 'OPENED'
  }

  function displayStatus(item: InboxItem): InboxItem['status'] | 'EXPIRED' {
    if (item.status === 'OPENED' && item.updatedAt + item.durationSeconds * 1000 <= Date.now()) return 'EXPIRED'
    return item.status
  }

  function remainingLabel(item: InboxItem): string {
    const status = displayStatus(item)
    if (status === 'DELIVERED') {
      const remainingMs = item.createdAt + 24 * 60 * 60 * 1000 - Date.now()
      if (remainingMs <= 0) return 'Expired'
      const hours = Math.ceil(remainingMs / 3_600_000)
      return `${hours}h left`
    }
    if (status === 'OPENED') return timeAgo(item.updatedAt).replace(' ago', '')
    if (status === 'EXPIRED') {
      const age = Math.floor((Date.now() - item.updatedAt) / 86_400_000)
      return age <= 1 ? 'Yesterday' : `${age}d ago`
    }
    return `${item.durationSeconds}s left`
  }

  function senderAvatar(senderId: string) {
    const profile = senderProfiles[senderId]
    const displayName = profile?.displayName ?? 'Unavailable user'
    const initial = displayName.trim().charAt(0).toUpperCase() || '?'
    return profile?.photoURL
      ? <img className="workspace-avatar workspace-inbox-avatar" src={profile.photoURL} alt="" width={44} height={44} loading="lazy" decoding="async" />
      : <span className={`workspace-avatar workspace-inbox-avatar workspace-avatar-fallback workspace-tone-${displayName.charCodeAt(0) % 3}`} aria-hidden="true">{initial}</span>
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
          className={`workspace-icon-button workspace-tilt-on-hover${inboxQuery.isFetching ? ' is-spinning' : ''}`}
          onClick={refresh}
          disabled={inboxQuery.isFetching}
          aria-label="Refresh inbox"
          title="Refresh inbox"
        >
          <WorkspaceIcon name="refresh" size={18} />
        </button>
      </div>
      {isLoading && (
        <ul className="workspace-loading-list" aria-label="Loading inbox" aria-busy="true">
          {[0, 1, 2].map((row) => <li className="workspace-loading-row" key={row}><span className="workspace-loading-avatar" /><span className="workspace-loading-copy"><i /><i /></span><i className="workspace-loading-chip" /></li>)}
        </ul>
      )}
      {!isLoading && inboxQuery.isError && !inboxQuery.data && <p className="status-message" role="alert">{message} <button type="button" onClick={refresh}>Try again</button></p>}
      {!isLoading && items.length === 0 && <p className="status-message">No active Blinks yet.</p>}
      {!isLoading && items.length > 0 && (
        <ul className="inbox-list">
          {items.map((item) => (
            <li key={item.blinkId}>
              <button
                type="button"
                className="inbox-item"
                data-status={displayStatus(item).toLowerCase()}
                onClick={() => setSelectedItem(item)}
                disabled={displayStatus(item) === 'EXPIRED'}
                aria-label={`Open Blink from ${senderLabel(item.senderId)}`}
              >
                {senderAvatar(item.senderId)}
                <span className="workspace-inbox-copy">
                  <strong>{senderLabel(item.senderId)}</strong>
                  <small><WorkspaceIcon name="camera" size={14} />Photo</small>
                </span>
                <span className="workspace-inbox-meta">
                  <strong className={`workspace-inbox-status workspace-inbox-status-${displayStatus(item).toLowerCase()}`}>
                    {displayStatus(item) === 'EXPIRED' ? 'EXPIRED' : statusLabel(item.status)}
                  </strong>
                  <small>{remainingLabel(item)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
import '../../styles/features/inbox.css'
import '../../styles/features/loading.css'
