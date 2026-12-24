import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import type { InboxItem } from '@blinkweb/shared'
import { conversationQueryOptions, friendsQueryOptions, publicProfileQueryOptions, useConversationQuery, useInboxQuery } from '../auth/queries'
import { ApiRequestError } from '../auth/api-error'
import type { UsernameSearchResult } from '../auth/usernameSearchService'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { BlinkViewer } from '../viewer/BlinkViewer'
import { BlinkComposer } from '../send/BlinkComposer'
import { queryKeys } from '../../app/queryClient'
import { mergeConversationItems } from './conversation-utils'

interface InboxPanelProps {
  user: User
  onUnreadCountChange?: (count: number) => void
  onSuccess?: (message: string) => void
}

const emptyItems: InboxItem[] = []

function initials(name: string) {
  return name.trim().charAt(0).toUpperCase() || '?'
}

function activityLabel(timestamp: number | undefined) {
  if (!timestamp) return 'No activity yet'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' }).format(timestamp)
}

function friendlyError(error: unknown, fallback: string) {
  if (error instanceof ApiRequestError && error.status === 403) {
    return 'This conversation is no longer available. Refresh your friends and try again.'
  }
  if (error instanceof ApiRequestError && error.status >= 500 && error.requestId) {
    return `${fallback} Reference ID: ${error.requestId}.`
  }
  return fallback
}

export function InboxPanel({ user, onUnreadCountChange, onSuccess }: InboxPanelProps) {
  const client = useQueryClient()
  const inboxQuery = useInboxQuery(user)
  const friendsQuery = useQueries({ queries: [friendsQueryOptions(user)] })[0]!
  const friends = useMemo(() => Array.from(new Map((friendsQuery.data ?? []).map((friend) => [friend.uid, friend])).values()), [friendsQuery.data])
  const profilesQueries = useQueries({ queries: friends.map((friend) => publicProfileQueryOptions(user, friend.uid)) })
  const profiles = useMemo(() => Object.fromEntries(profilesQueries.flatMap((query, index) =>
    query.data ? [[friends[index]!.uid, query.data] as const] : [])) as Record<string, UsernameSearchResult>, [friends, profilesQueries])
  const inboxItems = inboxQuery.data?.items ?? emptyItems
  const conversationQueries = useQueries({
    queries: friends.map((friend) => conversationQueryOptions(user, friend.uid)),
  })
  const conversations = useMemo(() => friends.map((friend, index) => ({
    friend,
    username: profiles[friend.uid]?.username ?? 'Friend',
    displayName: profiles[friend.uid]?.displayName ?? profiles[friend.uid]?.username ?? 'Friend',
    items: mergeConversationItems(conversationQueries[index]?.data?.items ?? emptyItems, inboxItems, user.uid, friend.uid),
    loading: conversationQueries[index]?.isLoading ?? false,
    failed: conversationQueries[index]?.isError ?? false,
  })).sort((left, right) => (right.items[0]?.updatedAt ?? 0) - (left.items[0]?.updatedAt ?? 0)), [conversationQueries, friends, inboxItems, profiles, user.uid])
  const [activeFriendId, setActiveFriendId] = useState<string | null>(null)
  const [selectedBlink, setSelectedBlink] = useState<InboxItem | null>(null)
  const [isComposing, setIsComposing] = useState(false)
  const [search, setSearch] = useState('')
  const activeConversation = useConversationQuery(user, activeFriendId ?? '')
  const activeProfile = activeFriendId ? profiles[activeFriendId] : undefined
  const incomingUnread = inboxItems.filter((item) => item.status === 'DELIVERED').length
  const normalizedSearch = search.trim().replace(/^@/, '').toLowerCase()
  const filteredConversations = useMemo(() => conversations.filter(({ username, displayName }) =>
    !normalizedSearch || username.toLowerCase().includes(normalizedSearch) || displayName.toLowerCase().includes(normalizedSearch)),
  [conversations, normalizedSearch])

  useEffect(() => onUnreadCountChange?.(incomingUnread), [incomingUnread, onUnreadCountChange])

  async function refresh() {
    await Promise.all([
      inboxQuery.refetch(),
      friendsQuery.refetch(),
      client.invalidateQueries({ queryKey: ['conversation', user.uid] }),
    ])
  }

  function finishBlink() {
    setSelectedBlink(null)
    void Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.inbox(user.uid) }),
      activeFriendId
        ? client.invalidateQueries({ queryKey: queryKeys.conversation(user.uid, activeFriendId) })
        : Promise.resolve(),
    ])
  }

  if (selectedBlink) {
    const senderName = selectedBlink.senderId === user.uid
      ? activeProfile?.displayName ?? activeProfile?.username ?? 'Friend'
      : profiles[selectedBlink.senderId]?.displayName ?? profiles[selectedBlink.senderId]?.username ?? 'Friend'
    return (
      <div className="inbox-viewer-overlay">
        <BlinkViewer user={user} item={selectedBlink} senderName={senderName} onFinished={finishBlink} />
      </div>
    )
  }

  if (isComposing && activeFriendId) {
    return <BlinkComposer
      user={user}
      directRecipientId={activeFriendId}
      directRecipientName={activeProfile?.username}
      onSuccess={(message) => { onSuccess?.(message); setIsComposing(false); refresh() }}
      onClose={() => setIsComposing(false)}
    />
  }

  return (
    <div className="inbox-workspace">
      <section className="conversation-list-pane" aria-labelledby="inbox-title">
        <header className="conversation-list-heading">
          <div>
            <p className="conversation-eyebrow">BlinkWeb</p>
            <h2 id="inbox-title">Inbox</h2>
          </div>
          <button
            type="button"
            className={`workspace-icon-button${inboxQuery.isFetching || friendsQuery.isFetching ? ' is-spinning' : ''}`}
            onClick={() => void refresh()}
            disabled={inboxQuery.isFetching || friendsQuery.isFetching}
            aria-label="Refresh conversations"
            title="Refresh conversations"
          >
            <WorkspaceIcon name="refresh" size={18} />
          </button>
        </header>
        <label className="conversation-search">
          <WorkspaceIcon name="search" size={18} />
          <span className="workspace-screen-reader-only">Search conversations</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search friends"
            autoComplete="off"
          />
        </label>

        <div className="conversation-list-scroll">
          {inboxQuery.isError && !inboxQuery.data && (
            <div className="conversation-error" role="alert">
              <p>{friendlyError(inboxQuery.error, 'We couldn’t refresh your Inbox. Check your connection and try again.')}</p>
              <button type="button" onClick={() => void inboxQuery.refetch()}>Retry</button>
            </div>
          )}
          {friendsQuery.isLoading && <ConversationListSkeleton />}
          {friendsQuery.isError && !friendsQuery.data && (
            <div className="conversation-empty">
              <p>{friendlyError(friendsQuery.error, 'We couldn’t load your conversations.')}</p>
              <button type="button" onClick={() => void friendsQuery.refetch()}>Try again</button>
            </div>
          )}
          {!friendsQuery.isLoading && !friendsQuery.isError && conversations.length === 0 && (
            <p className="conversation-empty">Add a friend to start sharing Blinks.</p>
          )}
          {!friendsQuery.isLoading && conversations.length > 0 && filteredConversations.length === 0 && (
            <p className="conversation-empty">No conversations match “{search}”.</p>
          )}
          <ul className="conversation-list">
            {filteredConversations.map(({ friend, username, displayName, items, loading, failed }) => {
              const latest = items[0]
              return (
                <li key={friend.uid}>
                  <button
                    type="button"
                    className="conversation-list-item"
                    onClick={() => setActiveFriendId(friend.uid)}
                    aria-current={activeFriendId === friend.uid ? 'true' : undefined}
                  >
                    <span className="conversation-avatar" aria-hidden="true">{initials(displayName)}</span>
                    <span className="conversation-list-copy">
                      <strong>{displayName}</strong>
                      <small>
                        {loading ? 'Loading activity…' : failed ? 'Recent activity unavailable' : !latest
                          ? 'Start a conversation'
                          : latest.senderId === user.uid ? 'You sent a Blink' : `${username} sent a Blink`}
                      </small>
                    </span>
                    <span className="conversation-list-meta">
                      {latest && <BlinkStatus status={latest.status} />}
                      {latest?.status === 'DELIVERED' && latest.senderId !== user.uid && <b className="conversation-new">NEW</b>}
                      <small>{activityLabel(latest?.updatedAt)}</small>
                    </span>
                    <WorkspaceIcon className="conversation-chevron" name="back" size={16} />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </section>

      {activeFriendId ? (
        <ConversationThread
          user={user}
          friendId={activeFriendId}
          friendName={activeProfile?.displayName ?? activeProfile?.username ?? 'Friend'}
          friendUsername={activeProfile?.username ?? 'friend'}
          items={activeConversation.data?.items ?? emptyItems}
          isLoading={activeConversation.isLoading}
          isError={activeConversation.isError}
          errorMessage={activeConversation.isError
            ? friendlyError(activeConversation.error, 'We couldn’t load this conversation.')
            : ''}
          onRetry={() => void activeConversation.refetch()}
          onBack={() => setActiveFriendId(null)}
          onCompose={() => setIsComposing(true)}
          onOpenBlink={setSelectedBlink}
        />
      ) : (
        <section className="conversation-empty-state" aria-label="No conversation selected">
          <span className="conversation-empty-icon"><WorkspaceIcon name="inbox" size={26} /></span>
          <h2>Your Blinks, together</h2>
          <p>Select a conversation to see your shared Blinks, or choose Camera to create one.</p>
        </section>
      )}
    </div>
  )
}

function ConversationListSkeleton() {
  return (
    <div className="conversation-skeleton-list" aria-label="Loading conversations" aria-busy="true">
      {[0, 1, 2, 3, 4].map((row) => (
        <div className="conversation-skeleton-row" key={row} aria-hidden="true">
          <span />
          <div><i /><i /></div>
          <b />
        </div>
      ))}
    </div>
  )
}

function BlinkStatus({ status }: { status: InboxItem['status'] }) {
  const opened = status === 'OPENED'
  return (
    <span className={`conversation-status${opened ? ' is-opened' : ' is-delivered'}`}>
      <WorkspaceIcon name={opened ? 'eye' : 'send'} size={13} />
      {opened ? 'Opened' : 'Delivered'}
    </span>
  )
}

function ConversationThread({
  user,
  friendId,
  friendName,
  friendUsername,
  items,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onBack,
  onCompose,
  onOpenBlink,
}: {
  user: User
  friendId: string
  friendName: string
  friendUsername: string
  items: InboxItem[]
  isLoading: boolean
  isError: boolean
  errorMessage: string
  onRetry: () => void
  onBack: () => void
  onCompose: () => void
  onOpenBlink: (item: InboxItem) => void
}) {
  const historyRef = useRef<HTMLDivElement>(null)
  const chronologicalItems = useMemo(() => [...items].sort((a, b) => a.createdAt - b.createdAt), [items])

  useEffect(() => {
    if (!isLoading && !isError && historyRef.current) {
      historyRef.current.scrollTop = historyRef.current.scrollHeight
    }
  }, [chronologicalItems.length, friendId, isError, isLoading])

  return (
    <section className="conversation-thread" aria-label={`Conversation with ${friendName}`}>
      <header className="conversation-header">
        <button type="button" className="conversation-back" onClick={onBack} aria-label="Back to conversations">
          <WorkspaceIcon name="back" size={18} />
        </button>
        <span className="conversation-avatar" aria-hidden="true">{initials(friendName)}</span>
        <span className="conversation-person">
          <strong>{friendName}</strong>
          <small>@{friendUsername}</small>
        </span>
        <button type="button" className="conversation-send" onClick={onCompose}>
          <WorkspaceIcon name="camera" size={17} /> Send a Blink
        </button>
      </header>
      <div className="conversation-history" aria-label="Blink history" aria-live="polite" ref={historyRef}>
        {isLoading && <ConversationHistorySkeleton />}
        {isError && (
          <div className="conversation-error" role="alert">
            <p>{errorMessage}</p>
            <button type="button" onClick={onRetry}>Try again</button>
          </div>
        )}
        {!isLoading && !isError && chronologicalItems.length === 0 && (
          <p className="conversation-empty">No Blinks here yet. Send one to get things started.</p>
        )}
        {chronologicalItems.map((item) => {
          const isMine = item.senderId === user.uid
          const canOpen = !isMine && item.status === 'DELIVERED'
          return (
            <button
              key={item.blinkId}
              type="button"
              className={`conversation-blink${isMine ? ' conversation-blink-sent' : ' conversation-blink-received'}`}
              onClick={() => canOpen && onOpenBlink(item)}
              disabled={!canOpen}
              aria-label={`${isMine ? 'Sent' : 'Received'} Blink, ${item.status === 'DELIVERED' ? 'Delivered' : 'Opened'}`}
            >
              <span className="conversation-blink-icon"><WorkspaceIcon name="camera" size={19} /></span>
              <span className="conversation-blink-copy">
                <strong>{isMine ? 'You sent a Blink' : `${friendName} sent a Blink`}</strong>
                <small>{activityLabel(item.updatedAt)}</small>
              </span>
              <BlinkStatus status={item.status} />
            </button>
          )
        })}
      </div>
      <footer className="conversation-footer">
        <button type="button" className="conversation-compose" onClick={onCompose}>
          <WorkspaceIcon name="camera" size={19} /> Send a Blink to {friendName}
        </button>
      </footer>
    </section>
  )
}

function ConversationHistorySkeleton() {
  return (
    <div className="conversation-history-skeleton" aria-label="Loading Blink history" aria-busy="true">
      <span />
      <span />
      <span />
    </div>
  )
}
