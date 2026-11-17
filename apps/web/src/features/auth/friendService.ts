import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Timestamp,
} from 'firebase/firestore'
import { getFirestoreDb } from './firestoreClient'
import { IdentityServiceError } from './identityService'
import { friendRequestId } from './friendIds'

export { friendRequestId } from './friendIds'

export type FriendRequestStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED'

export interface FriendRequestRecord {
  id: string
  from: string
  to: string
  status: FriendRequestStatus
  createdAt: Timestamp | null
  updatedAt: Timestamp | null
}

export interface FriendRecord {
  uid: string
  since: Timestamp | null
}

function requireFirestore() {
  const firestore = getFirestoreDb()
  if (!firestore) throw new IdentityServiceError('UNAVAILABLE', 'Firestore is not configured.')
  return firestore
}

function blockRef(ownerUid: string, blockedUid: string) {
  return doc(requireFirestore(), 'blocks', ownerUid, 'list', blockedUid)
}

function requestFromSnapshot(id: string, value: Record<string, unknown>): FriendRequestRecord | null {
  if (
    typeof value.from !== 'string'
    || typeof value.to !== 'string'
    || !['PENDING', 'ACCEPTED', 'DECLINED'].includes(String(value.status))
  ) return null

  return {
    id,
    from: value.from,
    to: value.to,
    status: value.status as FriendRequestStatus,
    createdAt: value.createdAt && typeof value.createdAt === 'object' ? value.createdAt as Timestamp : null,
    updatedAt: value.updatedAt && typeof value.updatedAt === 'object' ? value.updatedAt as Timestamp : null,
  }
}

export async function sendFriendRequest(fromUid: string, toUid: string): Promise<void> {
  if (!fromUid || !toUid || fromUid === toUid) throw new IdentityServiceError('SELF_REQUEST', 'You cannot send a friend request to yourself.')
  const firestore = requireFirestore()

  await runTransaction(firestore, async (transaction) => {
    const outgoingRef = doc(firestore, 'friendRequests', friendRequestId(fromUid, toUid))
    const incomingRef = doc(firestore, 'friendRequests', friendRequestId(toUid, fromUid))
    const outgoingSnapshot = await transaction.get(outgoingRef)
    const incomingSnapshot = await transaction.get(incomingRef)
    const ownFriendSnapshot = await transaction.get(doc(firestore, 'friends', fromUid, 'list', toUid))
    const ownBlockSnapshot = await transaction.get(doc(firestore, 'blocks', fromUid, 'list', toUid))

    if (ownBlockSnapshot.exists()) throw new IdentityServiceError('BLOCKED', 'This relationship is blocked.')
    if (ownFriendSnapshot.exists()) throw new IdentityServiceError('ALREADY_FRIENDS', 'You are already friends.')
    if (outgoingSnapshot.exists() || incomingSnapshot.exists()) throw new IdentityServiceError('REQUEST_EXISTS', 'A friend request already exists.')

    transaction.set(outgoingRef, {
      from: fromUid,
      to: toUid,
      status: 'PENDING',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })
}

export async function cancelFriendRequest(fromUid: string, toUid: string): Promise<void> {
  const firestore = requireFirestore()
  await runTransaction(firestore, async (transaction) => {
    const ref = doc(firestore, 'friendRequests', friendRequestId(fromUid, toUid))
    const snapshot = await transaction.get(ref)
    const data = snapshot.data()
    if (!snapshot.exists() || data?.from !== fromUid || data?.status !== 'PENDING') {
      throw new IdentityServiceError('REQUEST_NOT_FOUND', 'That pending request no longer exists.')
    }
    transaction.delete(ref)
  })
}

export async function acceptFriendRequest(currentUid: string, fromUid: string): Promise<void> {
  const firestore = requireFirestore()
  await runTransaction(firestore, async (transaction) => {
    const request = doc(firestore, 'friendRequests', friendRequestId(fromUid, currentUid))
    const reverseRequest = doc(firestore, 'friendRequests', friendRequestId(currentUid, fromUid))
    const firstFriend = doc(firestore, 'friends', fromUid, 'list', currentUid)
    const secondFriend = doc(firestore, 'friends', currentUid, 'list', fromUid)
    const requestSnapshot = await transaction.get(request)
    const reverseSnapshot = await transaction.get(reverseRequest)
    const firstFriendSnapshot = await transaction.get(firstFriend)
    const secondFriendSnapshot = await transaction.get(secondFriend)

    const requestData = requestSnapshot.data()
    if (!requestSnapshot.exists() || requestData?.to !== currentUid || requestData?.status !== 'PENDING') {
      throw new IdentityServiceError('REQUEST_NOT_FOUND', 'That pending request no longer exists.')
    }
    if (firstFriendSnapshot.exists() || secondFriendSnapshot.exists()) {
      throw new IdentityServiceError('ALREADY_FRIENDS', 'You are already friends.')
    }

    transaction.update(request, { status: 'ACCEPTED', updatedAt: serverTimestamp() })
    transaction.set(firstFriend, { since: serverTimestamp() })
    transaction.set(secondFriend, { since: serverTimestamp() })

    if (reverseSnapshot.exists() && reverseSnapshot.data()?.status === 'PENDING') transaction.delete(reverseRequest)
  })
}

export async function declineFriendRequest(currentUid: string, fromUid: string): Promise<void> {
  const firestore = requireFirestore()
  await runTransaction(firestore, async (transaction) => {
    const ref = doc(firestore, 'friendRequests', friendRequestId(fromUid, currentUid))
    const snapshot = await transaction.get(ref)
    const data = snapshot.data()
    if (!snapshot.exists() || data?.to !== currentUid || data?.status !== 'PENDING') {
      throw new IdentityServiceError('REQUEST_NOT_FOUND', 'That pending request no longer exists.')
    }
    transaction.update(ref, { status: 'DECLINED', updatedAt: serverTimestamp() })
  })
}

export async function listFriends(uid: string): Promise<FriendRecord[]> {
  const firestore = requireFirestore()
  const snapshot = await getDocs(collection(firestore, 'friends', uid, 'list'))
  return snapshot.docs.map((item) => ({
    uid: item.id,
    since: (item.data().since ?? null) as Timestamp | null,
  }))
}

export async function listIncomingFriendRequests(uid: string): Promise<FriendRequestRecord[]> {
  const firestore = requireFirestore()
  const snapshot = await getDocs(query(
    collection(firestore, 'friendRequests'),
    where('to', '==', uid),
  ))

  return snapshot.docs
    .map((item) => requestFromSnapshot(item.id, item.data() as Record<string, unknown>))
    .filter((item): item is FriendRequestRecord => item !== null && item.status === 'PENDING')
}

async function listRequests(uid: string, field: 'from' | 'to'): Promise<FriendRequestRecord[]> {
  const firestore = requireFirestore()
  const snapshot = await getDocs(query(
    collection(firestore, 'friendRequests'),
    where(field, '==', uid),
  ))

  return snapshot.docs
    .map((item) => requestFromSnapshot(item.id, item.data() as Record<string, unknown>))
    .filter((item): item is FriendRequestRecord => item !== null && item.status === 'PENDING')
}

export function listOutgoingFriendRequests(uid: string): Promise<FriendRequestRecord[]> {
  return listRequests(uid, 'from')
}

export async function listBlockedUsers(uid: string): Promise<string[]> {
  const firestore = requireFirestore()
  const snapshot = await getDocs(collection(firestore, 'blocks', uid, 'list'))
  return snapshot.docs.map((item) => item.id)
}

export async function unfriend(currentUid: string, friendUid: string): Promise<void> {
  const firestore = requireFirestore()
  await runTransaction(firestore, async (transaction) => {
    const ownRef = doc(firestore, 'friends', currentUid, 'list', friendUid)
    const otherRef = doc(firestore, 'friends', friendUid, 'list', currentUid)
    const ownSnapshot = await transaction.get(ownRef)
    const otherSnapshot = await transaction.get(otherRef)
    if (!ownSnapshot.exists() && !otherSnapshot.exists()) throw new IdentityServiceError('REQUEST_NOT_FOUND', 'That friendship no longer exists.')
    if (ownSnapshot.exists()) transaction.delete(ownRef)
    if (otherSnapshot.exists()) transaction.delete(otherRef)
  })
}

export async function blockUser(currentUid: string, blockedUid: string): Promise<void> {
  if (!currentUid || !blockedUid || currentUid === blockedUid) throw new IdentityServiceError('FORBIDDEN', 'This relationship cannot be blocked.')
  const firestore = requireFirestore()

  await runTransaction(firestore, async (transaction) => {
    const ownBlock = doc(firestore, 'blocks', currentUid, 'list', blockedUid)
    const ownFriend = doc(firestore, 'friends', currentUid, 'list', blockedUid)
    const otherFriend = doc(firestore, 'friends', blockedUid, 'list', currentUid)
    const outgoing = doc(firestore, 'friendRequests', friendRequestId(currentUid, blockedUid))
    const incoming = doc(firestore, 'friendRequests', friendRequestId(blockedUid, currentUid))
    const blockSnapshot = await transaction.get(ownBlock)
    const ownFriendSnapshot = await transaction.get(ownFriend)
    const otherFriendSnapshot = await transaction.get(otherFriend)
    const outgoingSnapshot = await transaction.get(outgoing)
    const incomingSnapshot = await transaction.get(incoming)

    if (!blockSnapshot.exists()) transaction.set(ownBlock, { createdAt: serverTimestamp() })
    if (ownFriendSnapshot.exists()) transaction.delete(ownFriend)
    if (otherFriendSnapshot.exists()) transaction.delete(otherFriend)
    if (outgoingSnapshot.exists() && outgoingSnapshot.data()?.status === 'PENDING') transaction.delete(outgoing)
    if (incomingSnapshot.exists() && incomingSnapshot.data()?.status === 'PENDING') transaction.delete(incoming)
  })
}

export async function unblockUser(currentUid: string, blockedUid: string): Promise<void> {
  await deleteDoc(blockRef(currentUid, blockedUid))
}
