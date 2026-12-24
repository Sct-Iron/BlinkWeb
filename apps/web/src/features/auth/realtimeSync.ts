import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type FirestoreError,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { inboxItemSchema, type InboxItem } from '@blinkweb/shared'
import type { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../app/queryClient'
import { mergeRealtimeItems } from '../inbox/conversation-utils'
import type { FriendRecord } from './friendService'
import { getFirestoreDb } from './firestoreClient'

interface InboxData { items: InboxItem[] }

function numberField(document: QueryDocumentSnapshot, name: string): number | undefined {
  const value = document.get(name)
  return typeof value === 'number' ? value : undefined
}

function blinkFromDocument(document: QueryDocumentSnapshot): InboxItem | null {
  const rawStatus = document.get('status')
  const status = rawStatus === 'EXPIRED' ? 'OPENED' : rawStatus === 'CLAIMED' ? 'DELIVERED' : rawStatus
  const result = inboxItemSchema.safeParse({
    blinkId: document.get('blinkId') ?? document.id,
    senderId: document.get('senderId'),
    recipientId: document.get('recipientId'),
    status,
    durationSeconds: numberField(document, 'durationSeconds'),
    createdAt: numberField(document, 'createdAt'),
    updatedAt: numberField(document, 'updatedAt'),
    version: numberField(document, 'version'),
  })
  return result.success ? result.data : null
}

function newest(items: Iterable<InboxItem>, max = 100): InboxItem[] {
  return [...items]
    .sort((left, right) => right.updatedAt - left.updatedAt || right.createdAt - left.createdAt)
    .slice(0, max)
}

function reportListenerError(section: string, error: FirestoreError) {
  console.error(`Live ${section} updates stopped.`, { code: error.code })
}

/** Bridges permitted Firestore change feeds into the existing user-scoped query cache. */
export function subscribeToRealtimeData(user: User, client: QueryClient): () => void {
  const firestore = getFirestoreDb()
  if (!firestore) return () => undefined

  const unsubscribers: Array<() => void> = []
  let storyUnsubscribers: Array<() => void> = []
  let storyOwnersKey = ''
  const sentItems: InboxItem[] = []
  const receivedItems: InboxItem[] = []
  let sentReady = false
  let receivedReady = false

  function updateConversationCaches() {
    // Either side of the feed can arrive or fail independently. In particular,
    // an incoming Inbox snapshot must update the active conversation without
    // waiting for the separate sent-Blink listener to finish initializing.
    if (!sentReady && !receivedReady) return
    const allItems = newest([...sentItems, ...receivedItems])
    const friendIds = new Set(allItems.flatMap((item) =>
      item.senderId === user.uid ? [item.recipientId] : item.recipientId === user.uid ? [item.senderId] : []))

    for (const friendId of friendIds) {
      const conversationItems = allItems.filter((item) =>
        (item.senderId === user.uid && item.recipientId === friendId)
        || (item.recipientId === user.uid && item.senderId === friendId))
      client.setQueryData<InboxData>(queryKeys.conversation(user.uid, friendId), (current) => ({
        items: newest(mergeRealtimeItems(current?.items ?? [], conversationItems)),
      }))
    }
  }

  const receivedQuery = query(
    collection(firestore, 'blinks'),
    where('recipientId', '==', user.uid),
    orderBy('createdAt', 'desc'),
    limit(50),
  )
  unsubscribers.push(onSnapshot(receivedQuery, (snapshot) => {
    const items = snapshot.docs.map(blinkFromDocument).filter((item): item is InboxItem => item !== null)
    receivedItems.splice(0, receivedItems.length, ...items)
    receivedReady = true
    client.setQueryData<InboxData>(queryKeys.inbox(user.uid), (current) => ({
      items: newest(mergeRealtimeItems(current?.items ?? [], items).filter((item) => item.recipientId === user.uid), 50),
    }))
    updateConversationCaches()
  }, (error) => reportListenerError('Inbox', error)))

  const sentQuery = query(
    collection(firestore, 'blinks'),
    where('senderId', '==', user.uid),
    orderBy('createdAt', 'desc'),
    limit(100),
  )
  unsubscribers.push(onSnapshot(sentQuery, (snapshot) => {
    sentItems.splice(0, sentItems.length, ...snapshot.docs.map(blinkFromDocument).filter((item): item is InboxItem => item !== null))
    sentReady = true
    updateConversationCaches()
  }, (error) => reportListenerError('sent Blink', error)))

  let relationshipsReady = false
  const friendsQuery = collection(firestore, 'friends', user.uid, 'list')
  unsubscribers.push(onSnapshot(friendsQuery, (snapshot) => {
    const friends: FriendRecord[] = snapshot.docs.map((document) => ({ uid: document.id, since: document.get('since') ?? null }))
    client.setQueryData(queryKeys.friends(user.uid), friends)

    const owners = [...new Set([user.uid, ...friends.map((friend) => friend.uid)])]
    const nextKey = owners.slice().sort().join('|')
    if (nextKey !== storyOwnersKey) {
      const hadPreviousOwners = storyOwnersKey.length > 0
      storyOwnersKey = nextKey
      storyUnsubscribers.forEach((unsubscribe) => unsubscribe())
      storyUnsubscribers = []

      for (const ownerId of owners) {
        const storyQuery = query(
          collection(firestore, 'stories'),
          where('ownerId', '==', ownerId),
          where('status', '==', 'ACTIVE'),
        )
        let initial = true
        storyUnsubscribers.push(onSnapshot(storyQuery, () => {
          if (initial) {
            initial = false
            return
          }
          void client.invalidateQueries({ queryKey: queryKeys.stories(user.uid) })
        }, (error) => reportListenerError('Stories', error)))
      }
      if (hadPreviousOwners) void client.invalidateQueries({ queryKey: queryKeys.stories(user.uid) })
    }

    if (relationshipsReady) {
      void client.invalidateQueries({ queryKey: queryKeys.relationships(user.uid) })
    }
    relationshipsReady = true
  }, (error) => reportListenerError('friends', error)))

  const blocksQuery = collection(firestore, 'blocks', user.uid, 'list')
  let initialBlockSnapshot = true
  unsubscribers.push(onSnapshot(blocksQuery, () => {
    if (initialBlockSnapshot) {
      initialBlockSnapshot = false
      return
    }
    void client.invalidateQueries({ queryKey: queryKeys.relationships(user.uid) })
    void client.invalidateQueries({ queryKey: queryKeys.stories(user.uid) })
  }, (error) => reportListenerError('blocked users', error)))

  for (const [field, value] of [['from', user.uid], ['to', user.uid]] as const) {
    const requestsQuery = query(collection(firestore, 'friendRequests'), where(field, '==', value))
    let initial = true
    unsubscribers.push(onSnapshot(requestsQuery, () => {
      if (initial) {
        initial = false
        return
      }
      void client.invalidateQueries({ queryKey: queryKeys.relationships(user.uid) })
    }, (error) => reportListenerError('friend request', error)))
  }

  const storyViewsQuery = query(
    collection(firestore, 'storyViews'),
    where('viewerId', '==', user.uid),
    where('viewedAt', '>=', Date.now() - 24 * 60 * 60 * 1000),
    orderBy('viewedAt', 'desc'),
    limit(100),
  )
  let initialViewSnapshot = true
  unsubscribers.push(onSnapshot(storyViewsQuery, () => {
    if (initialViewSnapshot) {
      initialViewSnapshot = false
      return
    }
    void client.invalidateQueries({ queryKey: queryKeys.stories(user.uid) })
  }, (error) => reportListenerError('Story view', error)))

  return () => {
    unsubscribers.forEach((unsubscribe) => unsubscribe())
    storyUnsubscribers.forEach((unsubscribe) => unsubscribe())
  }
}
