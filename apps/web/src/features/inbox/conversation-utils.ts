import type { InboxItem } from '@blinkweb/shared'

export function blinkStatusLabel(status: 'opened' | 'delivered', isMine: boolean, senderName: string): string {
  if (status === 'opened') return 'Opened'
  return isMine ? 'Delivered' : `${senderName} sent a Blink`
}

export function mergeRealtimeItems(current: readonly InboxItem[], incoming: readonly InboxItem[]): InboxItem[] {
  const byId = new Map(current.map((item) => [item.blinkId, item]))
  for (const item of incoming) {
    const existing = byId.get(item.blinkId)
    if (!existing || item.version >= existing.version) byId.set(item.blinkId, item)
  }
  return [...byId.values()]
    .sort((left, right) => right.updatedAt - left.updatedAt || right.createdAt - left.createdAt)
    .slice(0, 100)
}

export function mergeConversationItems(
  historyItems: readonly InboxItem[],
  inboxItems: readonly InboxItem[],
  userId: string,
  friendId: string,
): InboxItem[] {
  const items = new Map<string, InboxItem>()

  for (const item of [...historyItems, ...inboxItems]) {
    const belongsToFriend = item.senderId === friendId || item.recipientId === friendId
    const belongsToUser = item.senderId === userId || item.recipientId === userId
    if (!belongsToFriend || !belongsToUser) continue

    const current = items.get(item.blinkId)
    if (!current || item.version > current.version) items.set(item.blinkId, item)
  }

  return [...items.values()].sort((left, right) =>
    right.updatedAt - left.updatedAt || right.createdAt - left.createdAt)
}
