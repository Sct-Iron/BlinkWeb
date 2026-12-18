import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { findUserByUsername, getPublicProfileByUid, type UsernameSearchResult } from '../auth/usernameSearchService'
import {
  acceptFriendRequest,
  blockUser,
  cancelFriendRequest,
  declineFriendRequest,
  listBlockedUsers,
  listFriends,
  listIncomingFriendRequests,
  listOutgoingFriendRequests,
  unblockUser,
  unfriend,
  sendFriendRequest,
  type FriendRequestRecord,
} from '../auth/friendService'
import { IdentityServiceError } from '../auth/identityService'
import { WorkspaceIcon } from '../../app/workspaceIcons'

interface RelationshipPanelProps {
  user: User
}

function actionError(error: unknown): string {
  if (error instanceof IdentityServiceError) return error.message
  return 'The relationship action could not be completed. Try again.'
}

export function RelationshipPanel({ user }: RelationshipPanelProps) {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState<UsernameSearchResult | null>(null)
  const [searchMessage, setSearchMessage] = useState<string | null>(null)
  const [friends, setFriends] = useState<string[]>([])
  const [incoming, setIncoming] = useState<FriendRequestRecord[]>([])
  const [outgoing, setOutgoing] = useState<FriendRequestRecord[]>([])
  const [blocked, setBlocked] = useState<string[]>([])
  const [profiles, setProfiles] = useState<Record<string, UsernameSearchResult>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const [confirmingUnfriend, setConfirmingUnfriend] = useState<string | null>(null)

  const refreshRelationships = useCallback(async () => {
    setIsLoading(true)
    try {
      const [nextFriends, nextIncoming, nextOutgoing, nextBlocked] = await Promise.all([
        listFriends(user.uid),
        listIncomingFriendRequests(user.uid),
        listOutgoingFriendRequests(user.uid),
        listBlockedUsers(user.uid),
      ])
      setFriends(nextFriends.map((item) => item.uid))
      setIncoming(nextIncoming)
      setOutgoing(nextOutgoing)
      setBlocked(nextBlocked)
      const relatedUids = [...new Set([
        ...nextFriends.map((item) => item.uid),
        ...nextIncoming.map((item) => item.from),
        ...nextOutgoing.map((item) => item.to),
        ...nextBlocked,
      ])]
      const profileEntries = await Promise.all(relatedUids.map(async (uid) => {
        try {
          const profile = await getPublicProfileByUid(user, uid)
          return profile ? [uid, profile] as const : null
        } catch {
          return null
        }
      }))
      setProfiles(Object.fromEntries(profileEntries.filter((entry): entry is readonly [string, UsernameSearchResult] => entry !== null)))
      setMessage(null)
    } catch (error) {
      setMessage(actionError(error))
    } finally {
      setIsLoading(false)
    }
  }, [user])

  useEffect(() => {
    void Promise.resolve().then(() => refreshRelationships())
  }, [refreshRelationships])

  const relationship = useMemo(() => {
    if (!result) return 'NONE'
    if (result.uid === user.uid) return 'SELF'
    if (blocked.includes(result.uid)) return 'BLOCKED'
    if (friends.includes(result.uid)) return 'FRIENDS'
    if (incoming.some((item) => item.from === result.uid)) return 'INCOMING_PENDING'
    if (outgoing.some((item) => item.to === result.uid)) return 'OUTGOING_PENDING'
    return 'NONE'
  }, [blocked, friends, incoming, outgoing, result, user.uid])

  function profileLabel(uid: string): string {
    return profiles[uid]?.displayName ?? 'Unavailable user'
  }

  function profileHandle(uid: string): string {
    const username = profiles[uid]?.username
    return username ? `@${username}` : 'Profile unavailable'
  }

  async function runAction(key: string, action: () => Promise<void>) {
    setBusyKey(key)
    setMessage(null)
    try {
      await action()
      if (key.startsWith('unfriend-')) setConfirmingUnfriend(null)
      await refreshRelationships()
    } catch (error) {
      setMessage(actionError(error))
    } finally {
      setBusyKey(null)
    }
  }

  async function searchUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearchMessage(null)
    setResult(null)
    setIsSearching(true)
    try {
      const username = search.trim().toLowerCase().replace(/^@/, '')
      const nextResult = await findUserByUsername(user, username)
      if (!nextResult) setSearchMessage('No user was found with that username.')
      else setResult(nextResult)
    } catch {
      setSearchMessage('Search could not be completed. Try again.')
    } finally {
      setIsSearching(false)
    }
  }

  return (
    <section className="relationship-panel" aria-labelledby="relationship-title">
      <div className="relationship-heading">
        <h2 id="relationship-title">Friends</h2>
        <button
          type="button"
          className={`bw-icon-btn bw-tilt-hover${isLoading ? ' is-spinning' : ''}`}
          onClick={() => void refreshRelationships()}
          disabled={isLoading}
          aria-label="Refresh friends"
          title="Refresh friends"
        >
          <WorkspaceIcon name="refresh" size={18} />
        </button>
      </div>

      <form className="relationship-search" onSubmit={(event) => void searchUsername(event)}>
        <label htmlFor="username-search">Find someone by username</label>
        <div>
          <span className="bw-friend-search-field">
            <WorkspaceIcon name="search" size={18} />
            <input
              id="username-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="username"
              autoCapitalize="none"
              autoCorrect="off"
              required
            />
          </span>
          <button type="submit" className="bw-btn bw-btn-primary" disabled={isLoading || isSearching}>
            <WorkspaceIcon name="search" size={16} />{isSearching ? 'Searching…' : 'Search'}
          </button>
        </div>
      </form>

      {searchMessage && <p className="status-message" role="status">{searchMessage}</p>}
      {result && (
        <div className="relationship-result">
          <RelationshipAvatar profile={result} />
          <div className="bw-friend-result-main">
            <strong>{result.displayName}</strong>
            <p>@{result.username}</p>
          </div>
          {relationship === 'SELF' && <span className="relationship-state">You</span>}
          {relationship === 'FRIENDS' && (confirmingUnfriend === result.uid
            ? <div className="relationship-actions">
              <button type="button" className="bw-btn bw-btn-ghost" onClick={() => setConfirmingUnfriend(null)}>Keep</button>
              <button type="button" className="bw-btn bw-btn-danger" disabled={busyKey !== null} onClick={() => void runAction(`unfriend-${result.uid}`, () => unfriend(user.uid, result.uid))}>Unfriend</button>
            </div>
            : <button type="button" className="bw-btn bw-btn-danger" disabled={busyKey !== null} onClick={() => setConfirmingUnfriend(result.uid)}>Unfriend</button>)}
          {relationship === 'INCOMING_PENDING' && <div className="relationship-actions">
            <button type="button" disabled={busyKey !== null} onClick={() => void runAction(`accept-${result.uid}`, () => acceptFriendRequest(user.uid, result.uid))}>Accept</button>
            <button type="button" disabled={busyKey !== null} onClick={() => void runAction(`decline-${result.uid}`, () => declineFriendRequest(user.uid, result.uid))}>Decline</button>
          </div>}
          {relationship === 'OUTGOING_PENDING' && <button type="button" disabled={busyKey !== null} onClick={() => void runAction(`cancel-${result.uid}`, () => cancelFriendRequest(user.uid, result.uid))}>Cancel request</button>}
          {relationship === 'BLOCKED' && <button type="button" disabled={busyKey !== null} onClick={() => void runAction(`unblock-${result.uid}`, () => unblockUser(user.uid, result.uid))}>Unblock</button>}
          {relationship === 'NONE' && <button type="button" className="bw-add-friend-action" disabled={busyKey !== null} onClick={() => void runAction(`send-${result.uid}`, () => sendFriendRequest(user.uid, result.uid))}>Add</button>}
          {relationship !== 'SELF' && relationship !== 'BLOCKED' && <button type="button" disabled={busyKey !== null} onClick={() => void runAction(`block-${result.uid}`, () => blockUser(user.uid, result.uid))}>Block</button>}
        </div>
      )}

      {message && <p className="status-message" role="alert">{message}</p>}
      {isLoading && <p className="status-message">Loading relationships...</p>}
      {!isLoading && incoming.length > 0 && <div>
        <h3>Incoming requests</h3>
        <ul className="relationship-list">
          {incoming.map((request) => <li key={request.id}>
            <div className="relationship-person"><RelationshipAvatar profile={profiles[request.from]} fallback={profileLabel(request.from)} /><div><strong>{profileLabel(request.from)}</strong><p>{profileHandle(request.from)}</p></div></div>
            <div className="relationship-actions">
              <button type="button" className="bw-btn bw-btn-primary bw-btn-small" disabled={busyKey !== null} onClick={() => void runAction(`accept-${request.from}`, () => acceptFriendRequest(user.uid, request.from))}>Accept</button>
              <button type="button" className="bw-btn bw-btn-ghost bw-btn-small" disabled={busyKey !== null} onClick={() => void runAction(`decline-${request.from}`, () => declineFriendRequest(user.uid, request.from))}>Decline</button>
            </div>
          </li>)}
        </ul>
      </div>}
      {!isLoading && <div>
        <h3>Your friends <span className="bw-count-chip">{friends.length}</span></h3>
        {friends.length === 0 ? <p className="status-message">No friends yet. Search a username to add someone.</p> : <ul className="relationship-list">{friends.map((friendUid) => <li key={friendUid}>
          <div className="relationship-person"><RelationshipAvatar profile={profiles[friendUid]} fallback={profileLabel(friendUid)} /><div><strong>{profileLabel(friendUid)}</strong><p>{profileHandle(friendUid)}</p></div></div>
          {confirmingUnfriend === friendUid
            ? <div className="relationship-actions">
              <button type="button" className="bw-btn bw-btn-ghost bw-btn-small" onClick={() => setConfirmingUnfriend(null)}>Keep</button>
              <button type="button" className="bw-btn bw-btn-danger bw-btn-small" disabled={busyKey !== null} onClick={() => void runAction(`unfriend-${friendUid}`, () => unfriend(user.uid, friendUid))}>Unfriend</button>
            </div>
            : <button type="button" className="bw-btn bw-btn-danger bw-btn-small bw-unfriend" aria-label={`Unfriend ${profileLabel(friendUid)}`} disabled={busyKey !== null} onClick={() => setConfirmingUnfriend(friendUid)}>
              <WorkspaceIcon name="userMinus" size={16} /><span>Unfriend</span>
            </button>}
        </li>)}</ul>}
      </div>}
      {!isLoading && blocked.length > 0 && <div>
        <h3>Blocked users</h3>
        <ul className="relationship-list">{blocked.map((blockedUid) => <li key={blockedUid}>
          <div className="relationship-person"><RelationshipAvatar profile={profiles[blockedUid]} fallback={profileLabel(blockedUid)} /><div><strong>{profileLabel(blockedUid)}</strong><p>{profileHandle(blockedUid)}</p></div></div>
          <button type="button" className="bw-btn bw-btn-ghost bw-btn-small" disabled={busyKey !== null} onClick={() => void runAction(`unblock-${blockedUid}`, () => unblockUser(user.uid, blockedUid))}>Unblock</button>
        </li>)}</ul>
      </div>}
    </section>
  )
}

function RelationshipAvatar({ profile, fallback }: { profile?: UsernameSearchResult | null; fallback?: string }) {
  const displayName = profile?.displayName ?? fallback ?? '?'
  const initial = displayName.trim().charAt(0).toUpperCase() || '?'
  return profile?.photoURL
    ? <img className="bw-avatar bw-friend-avatar" src={profile.photoURL} alt="" width={44} height={44} loading="lazy" decoding="async" />
    : <span className={`bw-avatar bw-friend-avatar bw-avatar-fallback bw-tone-${displayName.charCodeAt(0) % 3}`} aria-hidden="true">{initial}</span>
}
