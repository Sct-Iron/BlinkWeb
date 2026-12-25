import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { Square, TriangleAlert } from 'lucide-react'
import type { User } from 'firebase/auth'
import type { InboxItem } from '@blinkweb/shared'
import { conversationQueryOptions, friendsQueryOptions, publicProfileQueryOptions, useConversationQuery, useInboxQuery } from '../auth/queries'
import { createBlink } from '../auth/apiClient'
import { ApiRequestError } from '../auth/api-error'
import type { UsernameSearchResult } from '../auth/usernameSearchService'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { queryKeys } from '../../app/queryClient'
import { blinkStatusLabel, mergeConversationItems } from './conversation-utils'
import '../../styles/features/inbox.css'

const BlinkViewer = lazy(async () => {
  const module = await import('../viewer/BlinkViewer')
  return { default: module.BlinkViewer }
})

const BlinkComposer = lazy(async () => {
  const module = await import('../send/BlinkComposer')
  return { default: module.BlinkComposer }
})

interface InboxPanelProps {
  user: User
  onUnreadCountChange?: (count: number) => void
  onConversationActiveChange?: (active: boolean) => void
  onSuccess?: (message: string) => void
}

const emptyItems: InboxItem[] = []

type BlinkStatus = 'opened' | 'delivered' | 'failed'

interface FailedBlink {
  localId: string
  recipientId: string
  image: File
  durationSeconds: number
  idempotencyKey: string
  createdAt: number
  status: 'failed' | 'delivered'
}

function initials(name: string) {
  return name.trim().charAt(0).toUpperCase() || '?'
}

function activityLabel(timestamp: number | undefined) {
  if (!timestamp) return 'No activity yet'
  const date = new Date(timestamp)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)

  if (date.toDateString() === today.toDateString()) return `Today, ${time}`
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)
}

function friendlyError(error: unknown, fallback: string) {
  if (error instanceof ApiRequestError && error.status === 403) {
    return 'This conversation is no longer available. Try again after your friends list updates.'
  }
  if (error instanceof ApiRequestError && error.status >= 500 && error.requestId) {
    return `${fallback} Reference ID: ${error.requestId}.`
  }
  return fallback
}

export function InboxPanel({ user, onUnreadCountChange, onConversationActiveChange, onSuccess }: InboxPanelProps) {
  const client = useQueryClient()
  const inboxQuery = useInboxQuery(user)
  const friendsQuery = useQueries({ queries: [friendsQueryOptions(user)] })[0]!
  const friends = useMemo(() => Array.from(new Map((friendsQuery.data ?? []).map((friend) => [friend.uid, friend])).values()), [friendsQuery.data])
  const profilesQueries = useQueries({ queries: friends.map((friend) => publicProfileQueryOptions(user, friend.uid)) })
  const profiles = useMemo(() => Object.fromEntries(profilesQueries.flatMap((query, index) =>
    query.data ? [[friends[index]!.uid, query.data] as const] : [])) as Record<string, UsernameSearchResult>, [friends, profilesQueries])
  const inboxItems = inboxQuery.data?.items ?? emptyItems
  const conversationQueries = useQueries({
    queries: friends.map((friend) => conversationQueryOptions(user, friend.uid, client)),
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
  const [failedBlinks, setFailedBlinks] = useState<FailedBlink[]>([])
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

  async function retryBlink(blink: FailedBlink) {
    const updatedAt = Date.now()
    setFailedBlinks((current) => current.map((entry) =>
      entry.localId === blink.localId ? { ...entry, status: 'delivered', createdAt: updatedAt } : entry))
    try {
      await createBlink(user, {
        image: blink.image,
        recipientId: blink.recipientId,
        durationSeconds: blink.durationSeconds,
        idempotencyKey: blink.idempotencyKey,
      })
    } catch (error) {
      console.error('Blink retry could not be sent.', {
        status: error instanceof ApiRequestError ? error.status : undefined,
        code: error instanceof ApiRequestError ? error.code : undefined,
        reason: error instanceof Error ? error.message : String(error),
      })
      setFailedBlinks((current) => current.map((entry) =>
        entry.localId === blink.localId ? { ...entry, status: 'failed' } : entry))
      return
    }

    try {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.inbox(user.uid) }),
        client.invalidateQueries({ queryKey: queryKeys.conversation(user.uid, blink.recipientId) }),
      ])
      setFailedBlinks((current) => current.filter((entry) => entry.localId !== blink.localId))
    } catch (error) {
      console.error('Blink was sent, but the conversation could not be refreshed.', error)
    }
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
        <Suspense fallback={null}>
          <BlinkViewer user={user} item={selectedBlink} senderName={senderName} onFinished={finishBlink} />
        </Suspense>
      </div>
    )
  }

  return (
    <div className="inbox-workspace">
      <section className="conversation-list-pane" aria-labelledby="inbox-title">
        <header className="conversation-list-heading">
          <div>
            <p className="conversation-eyebrow">Conversations</p>
            <h2 id="inbox-title">Inbox</h2>
          </div>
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
              <p>{friendlyError(inboxQuery.error, 'Your Inbox could not be loaded. Check your connection and try again.')}</p>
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
                    onClick={() => {
                      setActiveFriendId(friend.uid)
                      onConversationActiveChange?.(true)
                    }}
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
                      {latest?.status === 'DELIVERED' && latest.senderId !== user.uid
                        ? <b className="conversation-new">NEW</b>
                        : <small>{activityLabel(latest?.updatedAt)}</small>}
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
          items={mergeConversationItems(activeConversation.data?.items ?? emptyItems, inboxItems, user.uid, activeFriendId)}
          isLoading={activeConversation.isLoading}
          isError={activeConversation.isError}
          errorMessage={activeConversation.isError
            ? friendlyError(activeConversation.error, 'We couldn’t load this conversation.')
            : ''}
          onRetry={() => void activeConversation.refetch()}
          onBack={() => {
            setActiveFriendId(null)
            onConversationActiveChange?.(false)
          }}
          onCompose={() => setIsComposing(true)}
          onOpenBlink={setSelectedBlink}
          pendingBlinks={failedBlinks.filter((blink) => blink.recipientId === activeFriendId)}
          onRetryBlink={(blink) => void retryBlink(blink)}
          isComposing={isComposing}
          onCloseComposer={() => setIsComposing(false)}
          onComposerSuccess={(message) => {
            onSuccess?.(message)
            setIsComposing(false)
            void refresh()
          }}
          onSendFailure={(attempt) => {
            setFailedBlinks((current) => [...current, {
              ...attempt,
              localId: attempt.idempotencyKey,
              createdAt: Date.now(),
              status: 'failed',
            }])
            setIsComposing(false)
          }}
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

function BlinkStatus({ status, isMine, senderName }: { status: Exclude<BlinkStatus, 'failed'>; isMine: boolean; senderName: string }) {
  const opened = status === 'opened'
  return (
    <span className={`conversation-status-bubble${isMine ? ' is-sent' : ' is-received'}`}>
      <Square size={12} strokeWidth={2.5} fill={opened ? 'none' : 'currentColor'} aria-hidden="true" />
      {blinkStatusLabel(status, isMine, senderName)}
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
  pendingBlinks,
  onRetryBlink,
  isComposing,
  onCloseComposer,
  onComposerSuccess,
  onSendFailure,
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
  pendingBlinks: FailedBlink[]
  onRetryBlink: (blink: FailedBlink) => void
  isComposing: boolean
  onCloseComposer: () => void
  onComposerSuccess: (message: string) => void
  onSendFailure: (attempt: Omit<FailedBlink, 'localId' | 'createdAt' | 'status'>) => void
}) {
  const historyRef = useRef<HTMLDivElement>(null)
  const chronologicalItems = useMemo(() => [...items].sort((a, b) => a.createdAt - b.createdAt), [items])

  const threadItems = [
    ...chronologicalItems.map((item) => ({ key: item.blinkId, createdAt: item.createdAt, item, pending: null })),
    ...pendingBlinks.map((pending) => ({ key: pending.localId, createdAt: pending.createdAt, item: null, pending })),
  ].sort((left, right) => left.createdAt - right.createdAt)

  useEffect(() => {
    if (!isLoading && !isError && historyRef.current) {
      historyRef.current.scrollTop = historyRef.current.scrollHeight
    }
  }, [chronologicalItems.length, friendId, isError, isLoading, pendingBlinks.length])

  return (
    <section className="conversation-thread" aria-label={`Conversation with ${friendName}`}>
      <header className="conversation-header">
        <button
          type="button"
          className="conversation-back"
          onClick={onBack}
          aria-label="Back to chat list"
          title="Back to chat list"
        >
          <WorkspaceIcon name="back" size={18} />
          <span>Chats</span>
        </button>
        <span className="conversation-avatar" aria-hidden="true">{initials(friendName)}</span>
        <span className="conversation-person">
          <strong>{friendName}</strong>
          <small>@{friendUsername}</small>
        </span>
      </header>
      <div className="conversation-history" aria-label="Blink history" aria-live="polite" ref={historyRef}>
        {isLoading && <ConversationHistorySkeleton />}
        {isError && (
          <div className="conversation-error" role="alert">
            <p>{errorMessage}</p>
            <button type="button" onClick={onRetry}>Try again</button>
          </div>
        )}
        {!isLoading && !isError && chronologicalItems.length === 0 && pendingBlinks.length === 0 && (
          <div className="conversation-history-empty">
            <span className="conversation-empty-icon"><WorkspaceIcon name="camera" size={22} /></span>
            <strong>No Blinks shared yet</strong>
            <p>Send the first one whenever you’re ready.</p>
          </div>
        )}
        {threadItems.map(({ key, item, pending }) => {
          const isMine = pending !== null || item?.senderId === user.uid
          const status = pending?.status ?? (item?.status === 'OPENED' ? 'opened' : 'delivered')
          const canOpen = item !== null && !isMine && item.status === 'DELIVERED'
          return (
            <div className={`conversation-message-row${isMine ? ' is-sent' : ' is-received'}`} key={key}>
              {status === 'failed'
                ? <div className="conversation-status-bubble is-failed" role="status">
                    <TriangleAlert size={14} strokeWidth={2.5} aria-hidden="true" />
                    <span>Not sent</span>
                  </div>
                : canOpen
                  ? <button
                      type="button"
                      className="conversation-status-button"
                      onClick={() => item && onOpenBlink(item)}
                      aria-label={`Received Blink, ${status}. Open Blink`}
                    >
                      <BlinkStatus status={status} isMine={isMine} senderName={friendName} />
                    </button>
                  : <BlinkStatus status={status} isMine={isMine} senderName={friendName} />}
              <time className="conversation-message-time" dateTime={new Date(pending?.createdAt ?? item!.updatedAt).toISOString()}>
                {activityLabel(pending?.createdAt ?? item!.updatedAt)}
              </time>
              {pending && status === 'failed' && (
                <button
                  type="button"
                  className="conversation-retry"
                  onClick={() => onRetryBlink(pending)}
                  aria-label="Retry sending Blink"
                >
                  Tap to retry
                </button>
              )}
            </div>
          )
        })}
      </div>
      <footer className="conversation-footer">
        <button type="button" className="conversation-compose" onClick={onCompose}>
          <WorkspaceIcon name="camera" size={19} /> Send a Blink to {friendName}
        </button>
      </footer>
      {isComposing && (
        <div className="conversation-composer-overlay">
          <Suspense fallback={null}>
            <BlinkComposer
              user={user}
              directRecipientId={friendId}
              directRecipientName={friendUsername}
              onSuccess={onComposerSuccess}
              onSendFailure={onSendFailure}
              onClose={onCloseComposer}
            />
          </Suspense>
        </div>
      )}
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
