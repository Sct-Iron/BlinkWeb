import type { InboxItem } from '@blinkweb/shared'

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
